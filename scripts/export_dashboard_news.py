"""Publish the compact news series used by the executive dashboard."""

import json
import re
from datetime import timedelta
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit

if __package__:
    from .export_rink_mentions import SOCIAL, date_at, news_url
    from .official_social_accounts import ACCOUNTS
else:
    from export_rink_mentions import SOCIAL, date_at, news_url
    from official_social_accounts import ACCOUNTS


TOPICS = {
    "Концерт MACAN": r"\b(?:macan|макан[ауе]?)\b",
    "Концерт Тимати и Егора Крида": r"тимати.{0,65}крид|крид.{0,65}тимати",
    "Открытие катка": r"(?:открыти[еяю]|открыл[ис]|открываетс).{0,55}кат(?:ок|к)|кат(?:ок|к).{0,55}(?:открыти[еяю]|открыл[ис]|открываетс)",
    "Концерты и шоу": r"\b(?:концерт|фестивал|шоу|выступлени)\w*",
    "Катание на коньках": r"\b(?:каток|катк[ауеио]|коньк|катани[ея] на льду)\w*",
    "Аквакомплекс и бассейны": r"\b(?:аквапарк|аквакомплекс|бассейн)\w*",
    "Теннис и падел": r"\b(?:теннис|падел)\w*",
    "Соревнования и тренировки": r"\b(?:матч|турнир|тренировк|марафон|забег|соревнован)\w*",
    "Экскурсии": r"\b(?:экскурси|экскурсовод)\w*",
}
PATTERNS = [(name, re.compile(pattern, re.I)) for name, pattern in TOPICS.items()]


def publication_key(url):
    parts = urlsplit(url)
    host = (parts.hostname or "").removeprefix("www.")
    path = parts.path.rstrip("/")
    if host in {"vk.com", "vk.ru"}:
        host = "vk"
        if parts.query.startswith("w=wall"):
            path = "/" + parts.query.split("&", 1)[0][2:]
    elif host == "t.me":
        path = "/" + path.removeprefix("/").removeprefix("s/")
    elif host == "instagram.com":
        path = path.replace("/reels/", "/reel/", 1)
    return host, path, parts.query if host not in {"vk", "t.me", "instagram.com"} else ""


MOSCOW_NEWS_HOST = "msk-news.net"
MOSCOW_NEWS_MIRRORS = {MOSCOW_NEWS_HOST, "moskva-news.ru", "msknews77.ru"}
SPECIAL_PLATFORMS = {"Дзен": "Дзен", "Форум": "Форумы", "Блог": "Блоги"}
COUNTS = {"total": 0, "negative": 0, "neutral": 0, "positive": 0, "views": 0, "withViews": 0}


def source_host(article):
    return (urlsplit(article.get("sourceUrl") or "").hostname or "").removeprefix("www.")


def merge_moscow_mirrors(articles):
    retained = []
    stories = {}
    for article in articles:
        domain = source_host(article)
        when = date_at(article.get("publishedAt") or article.get("date"))
        if domain not in MOSCOW_NEWS_MIRRORS or not when:
            retained.append(article)
            continue
        key = " ".join((article.get("title") or "").casefold().replace("ё", "е").split())
        matches = stories.setdefault(key, [])
        match = next(((index, domains) for index, timestamp, domains in matches
                      if domain not in domains and abs(when - timestamp) <= timedelta(minutes=15)), None)
        if match is None:
            matches.append((len(retained), when, {domain}))
            retained.append(article)
            continue
        index, domains = match
        domains.add(domain)
        previous = publication_key(retained[index]["url"])[0]
        current = publication_key(article["url"])[0]
        if current == MOSCOW_NEWS_HOST or (current in MOSCOW_NEWS_MIRRORS and previous not in MOSCOW_NEWS_MIRRORS):
            retained[index] = article
    return retained


def source_details(article, profiles):
    via = article.get("via") or article.get("platform")
    address = article.get("sourceUrl") or ""
    host = source_host(article)
    name = article.get("source") or host or "Источник не указан"
    if via in SOCIAL:
        key = social_address(address)
        profile = profiles.get((via, key)) if key else None
        name = re.sub(r"\s+·\s+(?:Telegram|VK|Instagram|MAX)(?:\s+@[^\s]+)?$", "", name)
        return via, f"{via}:{profile or key or name}", name
    platform = SPECIAL_PLATFORMS.get(via, "СМИ и сайты")
    if host in MOSCOW_NEWS_MIRRORS:
        host = MOSCOW_NEWS_HOST
    key = address.rstrip("/") if via in SPECIAL_PLATFORMS else host
    return platform, f"{platform}:{key or name}", name


def social_address(value):
    path = urlsplit(value).path.strip("/").removeprefix("s/").split("/")[0].lower()
    return path


def official_publishers(profiles):
    handles = {(platform, handle) for _, platform, handle in ACCOUNTS}
    handles.add(("VK", "luznikiofficial"))
    return {f"{platform}:{key}" for platform, handle in handles
            for key in (handle, profiles.get((platform, handle))) if key}


def is_official_site(host):
    return host == "luzhniki.ru" or host.endswith(".luzhniki.ru")


def record(row, article):
    row["total"] += 1
    tone = article.get("sentiment")
    row[tone if tone in {"negative", "positive"} else "neutral"] += 1
    views = (article.get("engagement") or {}).get("views")
    if type(views) in (int, float) and views >= 0:
        row["views"] += views
        row["withViews"] += 1


def series(articles, updated, profiles, *, excluded_publishers=None):
    rows = {}
    seen = set()
    first = None
    ordered = sorted(articles, key=lambda row: row.get("publishedAt") or row.get("date") or "", reverse=True)
    for article in merge_moscow_mirrors(ordered):
        when = date_at(article.get("publishedAt") or article.get("date"))
        url = news_url(article)
        if not when or not url or not article.get("title"):
            continue
        day = when.date()
        key = publication_key(url)
        if day > updated.date() or key in seen:
            continue
        first = day if first is None else min(day, first)
        seen.add(key)
        row = rows.setdefault(day.isoformat(), {**COUNTS, "topics": Counter(), "platforms": Counter()})
        record(row, article)
        platform, publisher_id, publisher_name = source_details(article, profiles)
        row["platforms"][platform] += 1
        if (excluded_publishers is not None and publisher_id not in excluded_publishers
                and not is_official_site(source_host(article)) and not is_official_site(key[0])):
            publishers = row.setdefault("publishers", {})
            publisher = publishers.setdefault(publisher_id, {"name": publisher_name, "platform": platform, **COUNTS})
            record(publisher, article)
        text = f'{article["title"]} {article.get("description") or ""}'
        topic = next((name for name, pattern in PATTERNS if pattern.search(text)), None)
        if topic:
            row["topics"][topic] += 1
    return {"from": first.isoformat() if first else None, "days": rows}


def export(snapshot, archives):
    updated = date_at(snapshot["updatedAt"])
    feeds = {"all": snapshot["feeds"]["luzhniki"]}
    feeds.update({key: value["news"] for key, value in archives["rinks"].items()})
    profiles = {
        (source["type"], social_address(source["url"])): profile
        for source in snapshot.get("sources", ())
        if source.get("type") in SOCIAL and (profile := (source.get("audience") or {}).get("profileId"))
    }
    exclusions = official_publishers(profiles)
    return {
        "updatedAt": snapshot["updatedAt"],
        "fullUpdatedAt": snapshot.get("fullUpdatedAt"),
        "scopes": {
            key: series(rows, updated, profiles, excluded_publishers=exclusions if key == "luzhniki" else None)
            for key, rows in feeds.items()
        },
    }


if __name__ == "__main__":
    snapshot = json.loads(Path("news-data.json").read_text(encoding="utf-8"))
    archives = json.loads(Path("rink-mentions.json").read_text(encoding="utf-8"))
    content = json.dumps(export(snapshot, archives), ensure_ascii=False, separators=(",", ":"))
    Path("dashboard-news.json").write_text(content + "\n", encoding="utf-8")
