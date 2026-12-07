"""Archive the public counters and publishing activity for the official accounts."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import re
import subprocess
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlparse
from urllib.request import Request, urlopen

from bs4 import BeautifulSoup

from update_news import compact_count, vk_audience, vk_prefetch


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "social-data.json"
MOSCOW = timezone(timedelta(hours=3))
APIFY_PROFILES = "https://api.apify.com/v2/actors/apify~instagram-profile-scraper/run-sync-get-dataset-items"
ACCOUNTS = (
    ("luzhniki", "Telegram", "luzhniki_life"),
    ("luzhniki", "Instagram", "luzhniki_official"),
    ("luzhniki", "VK", "luzhniki"),
    ("luzhniki", "MAX", "luzhniki_life"),
    ("aqua", "Telegram", "aqualuzhniki_live"),
    ("aqua", "Instagram", "aqua.luzhniki"),
    ("aqua", "VK", "aqualuzhniki"),
    ("aqua", "MAX", "aqualuzhniki_live"),
    ("tennis", "Telegram", "tennis_luzhniki"),
    ("tennis", "Instagram", "tennis_luzhniki"),
    ("tennis", "VK", "tennis_luzhniki"),
    ("padel", "Telegram", "every_day_games"),
)
BASE = {
    "Telegram": "https://t.me/", "Instagram": "https://www.instagram.com/",
    "VK": "https://vk.ru/", "MAX": "https://max.ru/",
}


def stamp(value):
    return value.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def date_of(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(MOSCOW).date().isoformat()


def fetch(url):
    request = Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urlopen(request, timeout=16) as response:
        return response.read(3_000_000)


def number(raw):
    raw = re.sub(r"\s+", "", raw)
    if re.fullmatch(r"\d{1,3}(?:,\d{3})+", raw):
        return int(raw.replace(",", ""))
    return compact_count(raw)


def numeric(value):
    return type(value) is int and value >= 0


def profile(count, approximate=False, **extra):
    return {"value": count, "approximate": approximate, **extra} if numeric(count) else {}


def telegram_profile(page, is_group):
    extra = BeautifulSoup(page, "html.parser").select_one(".tgme_page_extra")
    if not extra:
        return {}
    counter = "members?" if is_group else "subscribers?"
    match = re.match(rf"([\d.,\s]+[KMB]?)\s+{counter}\b", extra.get_text(" ", strip=True), re.I)
    if not match:
        return {}
    raw = match.group(1).strip()
    return profile(number(raw), bool(re.search(r"[KMB]$", raw, re.I)))


def telegram_posts(page, handle):
    soup = BeautifulSoup(page, "html.parser")
    for row in soup.select(".tgme_widget_message[data-post]"):
        match = re.fullmatch(rf"{re.escape(handle)}/(\d+)", row["data-post"], re.I)
        published = row.select_one(".tgme_widget_message_date time[datetime]")
        if not match or not published:
            continue
        post = {"id": match.group(1), "at": stamp(datetime.fromisoformat(published["datetime"].replace("Z", "+00:00")))}
        views = row.select_one(".tgme_widget_message_views")
        if views and numeric(count := number(views.get_text(strip=True))):
            post["views"] = count
        reactions = []
        for reaction in row.select(".tgme_widget_message_reactions .tgme_reaction"):
            counter = re.search(r"([\d.,]+\s*[KMB]?)\s*$", reaction.get_text(" ", strip=True), re.I)
            if counter and numeric(count := number(counter.group(1))):
                reactions.append(count)
        if reactions:
            post["reactions"] = sum(reactions)
        yield post


def collect_telegram(handle, group, state):
    result = telegram_profile(fetch(f"https://t.me/{handle}"), group)
    posts = []
    if group:
        return result, posts
    before = None
    for _ in range(3 if state.get("postCoverageSince") else 9):
        suffix = f"?before={before}" if before else ""
        try:
            page = list(telegram_posts(fetch(f"https://t.me/s/{handle}{suffix}"), handle))
        except (OSError, ValueError):
            break
        if not page:
            break
        earliest = min(int(p["id"]) for p in page)
        if before is not None and earliest >= before:
            break
        posts.extend(page)
        before = earliest
    return result, posts


def collect_vk(handle):
    cache = vk_prefetch(fetch(f"https://vk.ru/{handle}"))
    audience = vk_audience(cache, handle)
    group_id = audience.get("profileId")
    posts = []
    for entry in cache:
        wall = entry.get("response")
        if entry.get("method") != "wall.get" or not isinstance(wall, dict):
            continue
        for row in wall.get("items", []):
            if not isinstance(row, dict) or not numeric(row.get("id")) or not numeric(row.get("date")):
                continue
            if group_id is None or row.get("owner_id") != -group_id or row.get("is_pinned"):
                continue
            post = {"id": str(row["id"]), "at": stamp(datetime.fromtimestamp(row["date"], timezone.utc))}
            for name, keys in {"views": ("views",), "reactions": ("reactions", "likes"), "reposts": ("reposts",), "comments": ("comments",)}.items():
                for key in keys:
                    metric = row.get(key)
                    if isinstance(metric, dict) and numeric(value := metric.get("count")):
                        post[name] = value
                        break
            posts.append(post)
    return profile(audience.get("subscribers")), posts


def collect_instagram(handle):
    page = BeautifulSoup(fetch(f"https://www.instagram.com/{handle}/"), "html.parser")
    title = page.title.get_text() if page.title else ""
    meta = page.select_one('meta[property="og:description"][content]')
    if not meta or f"(@{handle})".casefold() not in title.casefold():
        return {}, []
    numbers = re.match(
        r"([\d.,\s]+[KMB]?)\s+Followers,\s+[\d.,\sKMB]+\s+Following,\s+([\d.,\s]+[KMB]?)\s+Posts",
        meta["content"], re.I,
    )
    if not numbers:
        return {}, []
    raw, posts = numbers.groups()
    return profile(number(raw), bool(re.search(r"[KMB]$", raw.strip(), re.I)), totalPosts=number(posts)), []


def collect_apify_instagram(handles, token):
    query = urlencode({
        "timeout": 100,
        "maxTotalChargeUsd": "0.02",
        "restartOnError": "false",
        "fields": "username,followersCount,postsCount,error",
    })
    request = Request(
        f"{APIFY_PROFILES}?{query}",
        data=json.dumps({"usernames": handles, "includeAboutSection": False}).encode(),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
    )
    try:
        with urlopen(request, timeout=120) as response:
            rows = json.load(response)
    except HTTPError as error:
        print(f"Apify Instagram: HTTP {error.code}")
        return {}
    except (OSError, ValueError):
        print("Apify Instagram: не удалось получить данные")
        return {}
    if not isinstance(rows, list):
        print("Apify Instagram: ответ не содержит список профилей")
        return {}

    expected = {name.casefold(): name for name in handles}
    profiles = {}
    for row in rows:
        if not isinstance(row, dict) or row.get("error"):
            continue
        username = row.get("username")
        name = expected.get(username.casefold()) if isinstance(username, str) else None
        count = row.get("followersCount")
        if name is None or not numeric(count):
            continue
        posts = row.get("postsCount")
        measurements = {"totalPosts": posts} if numeric(posts) else {}
        profiles[name] = profile(count, source="apify", **measurements)
    print(f"Apify Instagram: точные значения для {len(profiles)} из {len(handles)} аккаунтов")
    return profiles


def collect_max(handle):
    raw = fetch(f"https://max.ru/{handle}")
    soup = BeautifulSoup(raw, "html.parser")
    matches = set(re.findall(rb"\bparticipantsCount:(\d+),channelId:", raw))
    result = profile(int(matches.pop())) if len(matches) == 1 else {}
    posts = []
    for link in soup.select("a.channel-post[href]"):
        path = urlparse(link["href"]).path
        match = re.fullmatch(rf"/{re.escape(handle)}/([\w-]+)", path)
        time = link.select_one("time[datetime]")
        if match and time:
            posts.append({"id": match.group(1), "at": stamp(datetime.fromisoformat(time["datetime"].replace("Z", "+00:00")))})
    return result, posts


def collect(state, apify_profiles=None):
    platform, handle = state["platform"], state["handle"]
    try:
        if platform == "Telegram":
            return collect_telegram(handle, state["isGroup"], state)
        if platform == "Instagram":
            if apify_profiles is not None:
                return apify_profiles.get(handle, {}), []
            if any(row.get("source") == "apify" for row in state.get("history", [])):
                return {}, []
            return collect_instagram(handle)
        return {"VK": collect_vk, "MAX": collect_max}[platform](handle)
    except (URLError, OSError, ValueError, OverflowError) as error:
        print(f"{platform} @{handle}: {error}")
        return {}, []


def save_profile(state, result, at):
    rows = {date_of(row["at"]): row for row in state.get("history", [])}
    day = date_of(at)
    if day not in rows or rows[day]["at"] <= at:
        rows[day] = {"at": at, **result}
    state["history"] = sorted(rows.values(), key=lambda row: row["at"])


def update(state, result, fresh_posts, at, cutoff):
    if result:
        save_profile(state, result, at)
    state["status"] = "ok" if result else "unavailable"
    state["checkedAt"] = at
    if fresh_posts:
        earliest = min(p["at"] for p in fresh_posts)
        previous_check = state.get("postsCheckedAt")
        old_coverage = state.get("postCoverageSince")
        if old_coverage and previous_check and earliest <= previous_check:
            earliest = min(earliest, old_coverage)
        state["postsCheckedAt"] = at
        state["postCoverageSince"] = max(earliest, cutoff)
    posts = {row["id"]: row for row in state.get("posts", [])}
    for row in fresh_posts:
        posts[row["id"]] = {**posts.get(row["id"], {}), **row}
    state["posts"] = sorted((p for p in posts.values() if cutoff <= p["at"] <= at), key=lambda row: row["at"])
    state["history"] = [row for row in state.get("history", []) if row["at"] >= cutoff]


def seed_vk_history(accounts):
    """Reuse exact counters from previous runs of the project's news collector."""
    commits = subprocess.check_output(
        ["git", "log", "--since=400 days ago", "--format=%H %cI", "--", "news-data.json"],
        cwd=ROOT, text=True,
    )
    days = set()
    by_url = {a["url"]: a for a in accounts if a["platform"] == "VK"}
    for line in commits.splitlines():
        sha, committed = line.split()
        day = date_of(committed)
        if day in days:
            continue
        days.add(day)
        snapshot = json.loads(subprocess.check_output(["git", "show", f"{sha}:news-data.json"], cwd=ROOT))
        for source in snapshot.get("sources", []):
            if source.get("url") not in by_url or not source.get("ok"):
                continue
            audience = source.get("audience", {})
            measured = audience.get("measuredAt")
            value = audience.get("subscribers")
            if measured and numeric(value) and not audience.get("approximate"):
                save_profile(by_url[source["url"]], profile(value), measured)


def main(seed):
    previous = json.loads(OUTPUT.read_text()) if OUTPUT.exists() else {}
    records = {row["id"]: row for row in previous.get("accounts", [])}
    accounts = []
    for brand, platform, handle in ACCOUNTS:
        key = f"{brand}-{platform.lower()}"
        old = records.get(key, {})
        if old.get("handle") != handle:
            old = {}
        url = BASE[platform] + handle + ("/" if platform == "Instagram" else "")
        accounts.append({**old, "id": key, "brand": brand, "platform": platform, "handle": handle, "url": url, "isGroup": brand == "padel"})
    if seed:
        seed_vk_history(accounts)
    token = os.environ.get("APIFY_TOKEN", "").strip()
    instagram = [account["handle"] for account in accounts if account["platform"] == "Instagram"]
    if not token:
        print("Apify Instagram: APIFY_TOKEN не задан")
    apify_profiles = collect_apify_instagram(instagram, token) if token else None
    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(lambda account: collect(account, apify_profiles), accounts))
    now = datetime.now(timezone.utc)
    at, cutoff = stamp(now), stamp(now - timedelta(days=400))
    for account, (result, posts) in zip(accounts, results):
        update(account, result, posts, at, cutoff)
        print(f"{account['id']}: {result.get('value', '—')} · {len(posts)} posts")
    OUTPUT.write_text(json.dumps({"generatedAt": at, "accounts": accounts}, ensure_ascii=False, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed-vk-history", action="store_true")
    main(parser.parse_args().seed_vk_history)
