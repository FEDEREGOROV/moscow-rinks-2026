#!/usr/bin/env python3
"""Discover recent Instagram publications across the configured news topics."""

import argparse
import hashlib
import json
import math
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from http.client import HTTPException
from zoneinfo import ZoneInfo

from bs4 import BeautifulSoup

if __package__:
    from . import update_news as news
else:
    import update_news as news


MOSCOW = ZoneInfo("Europe/Moscow")
CATALOG = news.OUTPUT.parent / "news-instagram-sources.json"
RECEIPT = news.DATABASE.with_name("instagram-discovery.json")
API = "https://api.apify.com/v2"
ACTOR = "themineworks~instagram-keyword-posts-scraper"
HASHTAG_ACTOR = "memo23~instagram-hashtag-scraper"
MAX_CREDIT = 0.10
HASHTAG_CREDIT = 0.03
SEARCH_TIMEOUT_SECONDS = 12 * 60
HASHTAG_TIMEOUT_SECONDS = 4 * 60
LOOKBACK_DAYS = 7
SEARCH_VERSION = 2
HASHTAGS = (
    "лужники", "катоклужники", "катоквлужниках", "лужникикаток", "luzhniki",
    "аквалужники", "стадионлужники", "теннислужники", "экскурсиивлужниках",
)
QUERY_VARIANTS = {
    **news.INSTAGRAM_LUZHNIKI_ALIASES,
    "катоквмоскве": "каток в Москве",
    "каткимосквы": "катки Москвы",
    "гумкаток": "ГУМ-каток",
    "вднхкаток": "каток ВДНХ",
    "аквапаркмосква": "аквапарк Москва",
    "мореон": "аквапарк Мореон",
    "лукойларена": "Лукойл Арена",
    "вэбарена": "ВЭБ Арена",
    "теннисныекорты": "теннисные корты",
    "экскурсиимосква": "экскурсии в Москве",
}
KEYWORDS = tuple(dict.fromkeys((
    "Лужники", "каток Лужники", "каток в Лужниках", "Аквакомплекс Лужники",
    "Дворец тенниса Лужники", "БСА Лужники", "экскурсии Лужники",
    *HASHTAGS, *QUERY_VARIANTS,
    *(query.removesuffix(" when:30d") for query, _ in news.GOOGLE_QUERIES),
)))
VARIANT_PATTERN = re.compile(r"(?<!\w)(?:" + "|".join(map(re.escape, QUERY_VARIANTS)) + r")(?!\w)", re.I)
HANDLE = re.compile(r"[a-z0-9._]{1,30}")
POST_FIELDS = "shortCode,url,caption,likesCount,commentsCount,videoPlayCount,timestamp,timestampIsExact,ownerUsername,ownerId"
SUMMARY_FIELDS = ("_type,keywords_requested,keywords_with_own_page,keywords_via_google,keywords_no_results,"
                  "posts_seen,posts_delivered,filtered_by_date,stopped_early,shortfall_reason")
HASHTAG_FIELDS = "shortCode,postUrl,caption,takenAt,ownerUsername,ownerId,likeCount,commentCount,playCount,error"


def apify_json(token, path, *, payload=None, timeout=15):
    request = urllib.request.Request(
        API + path,
        data=json.dumps(payload).encode() if payload is not None else None,
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        raise ValueError(f"Сервис поиска Instagram вернул HTTP {error.code}") from None


def run_actor(token, actor, payload, *, seconds, credit, fields):
    options = urllib.parse.urlencode({
        "timeout": seconds,
        "maxTotalChargeUsd": credit,
        "forcePermissionLevel": "LIMITED_PERMISSIONS",
    })
    run = apify_json(token, f"/actors/{actor}/runs?{options}", payload=payload)["data"]
    run_id = urllib.parse.quote(run["id"], safe="")
    deadline = time.monotonic() + seconds + 60
    while run["status"] not in {"SUCCEEDED", "TIMED-OUT", "FAILED", "ABORTED"}:
        if time.monotonic() >= deadline:
            raise ValueError("Истекло время ожидания результатов")
        run = apify_json(token, f"/actor-runs/{run_id}?waitForFinish=15", timeout=25)["data"]
    if run["status"] == "ABORTED" or not run.get("defaultDatasetId"):
        raise ValueError(f"Сервис остановил поиск со статусом {run['status']}")
    dataset = urllib.parse.quote(run["defaultDatasetId"], safe="")
    rows = []
    limit = 200
    while True:
        query = urllib.parse.urlencode({"fields": fields, "limit": limit, "offset": len(rows)})
        page = apify_json(token, f"/datasets/{dataset}/items?{query}")
        if not isinstance(page, list):
            raise ValueError("Сервис не вернул список публикаций")
        rows.extend(page)
        if len(page) < limit:
            break
    error = "Сервис завершил поиск с ошибкой. Сохранены доступные результаты." if run["status"] == "FAILED" else None
    return rows, run["status"], error


def window_start(now):
    midnight = now.astimezone(MOSCOW).replace(hour=0, minute=0, second=0, microsecond=0)
    return midnight - timedelta(days=LOOKBACK_DAYS - 1)


def search_today(token, since=None):
    account = apify_json(token, "/users/me")["data"]
    plan = account.get("plan") or {}
    if plan.get("monthlyBasePriceUsd") != 0:
        raise ValueError("Поиск запускается только при подтверждённом бесплатном плане")
    credits = plan.get("monthlyUsageCreditsUsd")
    monthly = apify_json(token, "/users/me/usage/monthly")["data"]
    used = monthly.get("totalUsageCreditsUsdAfterVolumeDiscount")
    if not all(type(value) in (int, float) and math.isfinite(value) and value >= 0
               for value in (credits, used)) or credits - used < MAX_CREDIT:
        raise ValueError("Недостаточно доступных бесплатных кредитов для поиска Instagram")

    since = since or window_start(datetime.now(timezone.utc))

    def search_hashtags():
        return run_actor(token, HASHTAG_ACTOR, {
            "hashtags": HASHTAGS,
            "resultsType": "recent",
            "maxPostsPerHashtag": 20,
            "postedAfter": utc_stamp(since),
        }, seconds=HASHTAG_TIMEOUT_SECONDS, credit=HASHTAG_CREDIT, fields=HASHTAG_FIELDS)

    def safe_result(get_result):
        try:
            return get_result()
        except (KeyError, OSError, ValueError) as error:
            return [], "ERROR", str(error)

    with ThreadPoolExecutor(max_workers=2) as pool:
        by_keyword = pool.submit(run_actor, token, ACTOR, {
            "keywords": KEYWORDS,
            "maxPostsPerKeyword": 8,
            "newerThan": since.date().isoformat(),
            "includeRelatedKeywords": False,
            "googleFallback": True,
        }, seconds=SEARCH_TIMEOUT_SECONDS, credit=round(MAX_CREDIT - HASHTAG_CREDIT, 2),
            fields=f"{SUMMARY_FIELDS},{POST_FIELDS}")
        by_tag = pool.submit(search_hashtags)
        return safe_result(by_keyword.result), safe_result(by_tag.result)


def fetch_post_caption(url, handle):
    request = urllib.request.Request(url + "embed/captioned/", headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(request, timeout=7) as reply:
            soup = BeautifulSoup(reply.read(1_000_000), "html.parser")
    except (OSError, ValueError, HTTPException):
        return ""
    caption = soup.select_one(".Caption")
    owner = caption.select_one(".CaptionUsername") if caption else None
    if owner is None or owner.get_text(strip=True).casefold() != handle.casefold():
        return ""
    owner.decompose()
    return caption.get_text("\n", strip=True)


def hashtag_rows(rows, now, since):
    def prepare(row):
        if not isinstance(row, dict) or row.get("error"):
            return None
        article = {
            "shortCode": row.get("shortCode"),
            "url": row.get("postUrl"),
            "timestamp": row.get("takenAt"),
            "timestampIsExact": True,
            "ownerUsername": row.get("ownerUsername"),
            "ownerId": row.get("ownerId"),
            "likesCount": row.get("likeCount"),
            "commentsCount": row.get("commentCount"),
            "videoPlayCount": row.get("playCount"),
        }
        # Check the owner, post URL and local date before requesting its public preview.
        if not (parsed := parse_result({**article, "caption": "…"}, now, since)):
            return None
        caption = row.get("caption")
        if not isinstance(caption, str) or len(caption.strip()) <= 3:
            caption = fetch_post_caption(parsed[-1]["url"], parsed[0])
        tags = {tag.casefold() for tag in re.findall(r"#([\w]+)", caption)}
        if tags.intersection(HASHTAGS) or news.INSTAGRAM_LUZHNIKI_WORD.search(news.instagram_search_text(caption)):
            return {**article, "caption": caption}
        return None

    with ThreadPoolExecutor(max_workers=4) as pool:
        return [post for post in pool.map(prepare, rows) if post is not None]


def utc_stamp(value):
    return value.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def parse_result(row, now, since):
    if row.get("_type") or row.get("timestampIsExact") is not True:
        return None
    try:
        published = datetime.fromisoformat(row["timestamp"].replace("Z", "+00:00"))
    except (AttributeError, KeyError, ValueError):
        return None
    if published.utcoffset() is None or not since <= published <= now:
        return None

    handle = row.get("ownerUsername")
    profile_id = str(row.get("ownerId", ""))
    address = news.instagram_post_address(row.get("url"))
    raw_caption = row.get("caption")
    if (not isinstance(handle, str) or not HANDLE.fullmatch(handle.lower()) or
            not profile_id.isascii() or not profile_id.isdigit() or not address or
            row.get("shortCode") != address[0] or not isinstance(raw_caption, str) or not raw_caption.strip()):
        return None
    caption = raw_caption.strip()
    display_text = " ".join(caption.split())
    # Read a caption's CamelCase hashtags like ordinary words when checking the topic.
    match_text = VARIANT_PATTERN.sub(lambda term: QUERY_VARIANTS.get(term[0].casefold(), term[0]), display_text)
    match_text = re.sub(r"#[\w]+", lambda tag: re.sub(r"(?<=[а-яёa-z])(?=[А-ЯЁA-Z])", " ", tag[0]), match_text)
    return handle.lower(), profile_id, address[0], {
        "id": hashlib.sha256(address[1].encode()).hexdigest()[:20],
        "title": display_text[:220] + ("…" if len(display_text) > 220 else ""),
        "url": address[1],
        "sourceUrl": f"{news.INSTAGRAM_BASE}/{handle.lower()}/",
        "publishedAt": utc_stamp(published),
        "via": "Instagram",
        "description": caption,
        "matchText": match_text,
        "engagement": {
            key: row[field] for key, field in (
                ("views", "videoPlayCount"), ("reactions", "likesCount"), ("comments", "commentsCount")
            ) if type(row.get(field)) is int and row[field] >= 0
        },
    }


def permalink_row(page, url):
    address = news.instagram_post_address(url)
    if not address:
        raise ValueError("Нужна прямая ссылка на публикацию Instagram.")
    code, canonical = address
    for match in re.finditer(r'"xig_polaris_media"\s*:\s*', page):
        try:
            root, _ = json.JSONDecoder().raw_decode(page, match.end())
        except ValueError:
            continue
        if not isinstance(root, dict) or root.get("code") != code:
            continue
        media = root.get("if_not_gated_logged_out")
        if not isinstance(media, dict) or media.get("code") != code or type(media.get("taken_at")) is not int:
            continue
        owner = media.get("user") or {}
        caption = media.get("caption") or {}
        return {
            "shortCode": code,
            "url": canonical,
            "timestamp": utc_stamp(datetime.fromtimestamp(media["taken_at"], timezone.utc)),
            "timestampIsExact": True,
            "ownerUsername": owner.get("username"),
            "ownerId": owner.get("pk"),
            "caption": caption.get("text"),
            "likesCount": media.get("like_count"),
            "commentsCount": media.get("comment_count"),
        }
    raise ValueError("Instagram не показал публичное описание и дату этой публикации.")


def add_permalink(url):
    address = news.instagram_post_address(url)
    if not address:
        raise ValueError("Нужна прямая ссылка на публикацию Instagram.")
    code, canonical = address
    request = urllib.request.Request(canonical, headers={"User-Agent": "Mozilla/5.0", "Accept": "text/html"})
    with urllib.request.urlopen(request, timeout=12) as response:
        resolved = news.instagram_post_address(response.geturl())
        if not resolved or resolved[0] != code:
            raise ValueError("Instagram открыл другую страницу вместо публикации.")
        row = permalink_row(response.read(3_000_000).decode("utf-8", "replace"), canonical)

    now = datetime.now(timezone.utc)
    since = now - timedelta(days=120)
    parsed = parse_result(row, now, since)
    if not parsed or not (news.is_instagram_mention(parsed[-1]) or news.official_instagram_topic(parsed[-1]["sourceUrl"])):
        raise ValueError("Не удалось подтвердить, что публикация относится к Лужникам и входит в период архива.")
    snapshot = news.load_snapshot(news.DATABASE, news.OUTPUT)
    _, added, _ = save_results([row], snapshot, now, since, verify_sources=False)
    archived = [article for article in snapshot["feeds"].get("luzhniki", ())
                if article.get("via") == "Instagram"
                and news.canonical_url(article["url"]) == news.canonical_url(canonical)]
    if not archived:
        raise ValueError(f"Публикация {code} не прошла проверку архива.")
    print(json.dumps({"added": added, "url": archived[0]["url"], "publishedAt": archived[0]["publishedAt"]}))


def identity(value):
    return "".join(char for char in value.casefold() if char.isalnum())


def publisher_index():
    sites = defaultdict(dict)
    publishers = [(name, site) for name, site, _ in (*news.PUBLISHER_FEEDS, *news.OFFICIAL_SITEMAPS)]
    publishers.extend(
        (name, site) for name, site, _, kind in news.ADDITIONAL_PUBLISHERS
        if kind in {"rss", "sitemap", "google"}
    )
    for name, site in publishers:
        host = (urllib.parse.urlsplit(site).hostname or "").removeprefix("www.")
        if host and urllib.parse.urlsplit(site).scheme == "https":
            for key in {identity(name), identity(host.split(".")[0])} - {""}:
                sites[key].setdefault(site, name)
    return sites


@lru_cache(maxsize=256)
def instagram_links(site):
    try:
        request = urllib.request.Request(site, headers={"User-Agent": "Mozilla/5.0", "Accept": "text/html"})
        with urllib.request.urlopen(request, timeout=6) as response:
            page = BeautifulSoup(response.read(1_000_000), "html.parser")
        links = set()
        for link in page.find_all("a", href=True):
            try:
                parsed = urllib.parse.urlsplit(link["href"])
            except ValueError:
                continue
            handle = parsed.path.strip("/").lower()
            if parsed.netloc.lower() in news.INSTAGRAM_HOSTS and HANDLE.fullmatch(handle):
                links.add(handle)
        return links
    except (OSError, ValueError):
        return set()


def verify_publisher(handle, profile_id, sites, checked):
    try:
        page = news.fetch_instagram_embed(handle)
        context = news.instagram_context(page, handle)
        label = context.get("full_name")
        candidates = dict(sites.get(identity(handle), {}))
        if isinstance(label, str):
            candidates.update(sites.get(identity(label), {}))
        if not candidates or str(context.get("owner_id")) != profile_id:
            return None
        posts, profile = news.instagram_posts(page, handle, handle)
    except (OSError, ValueError):
        return None
    if not posts:
        return None
    for site, name in list(candidates.items())[:4]:
        if handle in instagram_links(site):
            return (
                {"handle": handle, "name": name, "listedAt": site, "evidence": "officialWebsite",
                 "profileId": profile_id, "verifiedAt": checked, "country": "RU"},
                {"url": f"{news.INSTAGRAM_BASE}/{handle}/", "name": name, "type": "Instagram",
                 "checkedAt": checked, "ok": True, "count": len(posts),
                 "lastPublishedAt": max(post["publishedAt"] for post in posts),
                 "audience": news.audience_metrics(profile, posts, checked)},
            )
    return None


def add_results(rows, snapshot, catalog, now, since, *, verify_sources=True):
    checked = utc_stamp(now)
    catalog_by_handle = {row["handle"].casefold(): row for row in catalog}
    known_ids = {row["profileId"] for row in catalog}
    archive = defaultdict(dict)
    for topic, articles in snapshot["feeds"].items():
        for article in articles:
            if article["via"] == "Instagram" and (address := news.instagram_post_address(article["url"])):
                archive[address[0]][topic] = article

    candidates = {}
    for row in rows:
        if not isinstance(row, dict) or not (parsed := parse_result(row, now, since)):
            continue
        handle, profile_id, code, article = parsed
        source = catalog_by_handle.get(handle)
        if source and (source.get("country") != "RU" or source["profileId"] != profile_id):
            continue
        if code in candidates:
            continue
        topics = {name: [] for name in news.FEED_NAMES}
        news.append_article(topics, article)
        memberships = [name for name, articles in topics.items() if articles and name not in archive.get(code, {})]
        if memberships:
            candidates[code] = (handle, profile_id, article, memberships)

    pending = dict.fromkeys(
        (handle, profile_id) for handle, profile_id, _, _ in candidates.values()
        if handle not in catalog_by_handle and profile_id not in known_ids
    )
    added_sources = []
    if verify_sources and pending:
        sites = publisher_index()
        with ThreadPoolExecutor(max_workers=4) as pool:
            checks = pool.map(lambda key: verify_publisher(*key, sites, checked), pending)
            for verified in checks:
                if verified is None:
                    continue
                entry, status = verified
                if entry["profileId"] in known_ids or entry["handle"] in catalog_by_handle:
                    continue
                known_ids.add(entry["profileId"])
                catalog_by_handle[entry["handle"]] = entry
                added_sources.append(status)

    added = 0
    for code, (handle, profile_id, article, topics) in candidates.items():
        source = catalog_by_handle.get(handle)
        verified = source and source.get("country") == "RU" and source["profileId"] == profile_id
        if not verified and not news.is_instagram_mention(article):
            continue
        if code in archive:
            existing = next(iter(archive[code].values()))
            if news.is_instagram_mention(article) and not news.is_instagram_mention(existing):
                for archived in archive[code].values():
                    archived.update(title=article["title"], description=article["description"], sentiment=article["sentiment"])
            article = existing
        else:
            article["source"] = source["name"] if verified else f"@{handle}"
        for topic in topics:
            snapshot["feeds"].setdefault(topic, []).append(article)
        added += 1
    for articles in snapshot["feeds"].values():
        articles.sort(key=lambda article: (article["publishedAt"], article["id"]), reverse=True)

    if added_sources:
        by_url = {source["url"]: source for source in snapshot["sources"]}
        by_url.update((source["url"], source) for source in added_sources)
        snapshot["sources"] = list(by_url.values())
    return list(catalog_by_handle.values()), added, len(added_sources), len(candidates)


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def should_search(day, receipt):
    return not receipt or receipt.get("date") != day or receipt.get("searchVersion") != SEARCH_VERSION


def save_results(rows, snapshot, now, since, *, verify_sources=True):
    catalog, added, new_sources, candidates = add_results(
        rows, snapshot, news.INSTAGRAM_CATALOG, now, since, verify_sources=verify_sources
    )
    if added or new_sources:
        snapshot.setdefault("fullUpdatedAt", snapshot["updatedAt"])
        snapshot["updatedAt"] = utc_stamp(now)
        news.save_snapshot(news.DATABASE, news.OUTPUT, snapshot, utc_stamp(datetime.now(timezone.utc)))
        if new_sources:
            write_json(CATALOG, catalog)
    return candidates, added, new_sources


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", help="Add one publicly available Instagram publication by permalink")
    args = parser.parse_args()
    if args.url:
        try:
            add_permalink(args.url)
        except (OSError, ValueError) as error:
            raise SystemExit(str(error)) from None
        return

    now = datetime.now(timezone.utc)
    day = now.astimezone(MOSCOW).date().isoformat()
    previous = json.loads(RECEIPT.read_text(encoding="utf-8")) if RECEIPT.exists() else {}
    if not should_search(day, previous):
        print(f"Поиск Instagram за {day} уже выполнен")
        return
    token = os.environ.get("APIFY_TOKEN")
    if not token:
        raise SystemExit("Для поиска Instagram требуется APIFY_TOKEN")
    since = window_start(now)
    try:
        (rows, keyword_status, keyword_error), (tag_rows, tag_status, tag_error) = search_today(token, since)
    except (KeyError, OSError, ValueError) as error:
        raise SystemExit(f"Поиск Instagram остановлен. {error}") from None
    now = datetime.now(timezone.utc)
    snapshot = news.load_snapshot(news.DATABASE, news.OUTPUT)
    tagged = hashtag_rows(tag_rows, now, since)
    candidates, added, new_sources = save_results([*tagged, *rows], snapshot, now, since)
    summary = next((row for row in rows if isinstance(row, dict) and row.get("_type") == "summary"), {})
    keyword_receipt = {
        "keywords": len(KEYWORDS),
        "keywordSet": list(KEYWORDS),
        "providerTimeoutSeconds": SEARCH_TIMEOUT_SECONDS,
        "keywordRunStatus": keyword_status,
        "keywordError": keyword_error,
        "keywordsWithSearchPages": summary.get("keywords_with_own_page"),
        "keywordsViaGoogle": summary.get("keywords_via_google"),
        "keywordsWithoutResults": summary.get("keywords_no_results"),
        "postsSeen": summary.get("posts_seen"),
        "postsReturned": sum(isinstance(row, dict) and not row.get("_type") for row in rows),
        "filteredByProviderDate": summary.get("filtered_by_date"),
        "searchStoppedEarly": summary.get("stopped_early"),
        "providerShortfall": summary.get("shortfall_reason"),
    }
    receipt = {
        **keyword_receipt,
        "searchVersion": SEARCH_VERSION,
        "from": since.date().isoformat(),
        "date": day,
        "checkedAt": utc_stamp(now),
        "hashtagActor": HASHTAG_ACTOR,
        "hashtags": list(HASHTAGS),
        "hashtagRunStatus": tag_status,
        "hashtagError": tag_error,
        "hashtagPostsReturned": sum(isinstance(row, dict) and bool(row.get("postUrl")) for row in tag_rows),
        "hashtagPostsInWindow": len(tagged),
        "hashtagErrors": sorted({row["error"] for row in tag_rows
                                  if isinstance(row, dict) and isinstance(row.get("error"), str)}),
        "matchedNewPosts": candidates,
        "addedPosts": added,
        "addedSources": new_sources,
    }
    write_json(RECEIPT, receipt)
    if keyword_error or tag_error:
        print("::warning::Один или несколько способов поиска Instagram завершились ошибкой. Причины указаны в отчёте.")
    print(json.dumps(receipt, ensure_ascii=False))


if __name__ == "__main__":
    main()
