"""Publish the accumulated news archive and 30 days of Instagram mentions per featured rink."""

import json
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

if __package__:
    from .export_instagram_mentions import publication
else:
    from export_instagram_mentions import publication


MOSCOW = ZoneInfo("Europe/Moscow")
ICE = r"(?:кат(?:ок|ка|ку|ке|ки|ков|кам|ками|ках|ком)|коньк\w*|льд\w*|ледов\w*|skating|rink)"
NAMES = {
    "luzhniki": r"(?:лужник\w*|luzhnik\w*)",
    "gorky": r"(?:парк\w*\s*(?:имени\s+|им\.?\s+)?[«„\"]?горьк\w*|gorky\s*park)",
    "vdnh": r"(?:вднх|vdnh|вэдээнха)",
    "gum": r"(?:гум(?:а|е|ом|кат\w*)?|gum(?:katok|rink)?|красн\w+\s+площад\w*)",
}
SOCIAL = {"Telegram", "VK", "MAX", "Instagram"}
COMPETITOR_TOPICS = {"gorky": "rink-gorky", "vdnh": "rink-vdnh", "gum": "rink-gum"}
TERM_LIMIT = 70


def terms(expression):
    # Keep compact hashtags such as #катокВДНХ searchable without matching unrelated word fragments.
    return re.compile(rf"(?<![а-яa-z])(?:{expression})(?![а-яa-z])", re.I)


ICE_TERM = terms(ICE)
NAME_TERMS = {key: terms(expression) for key, expression in NAMES.items()}
OTHER_VDNH = re.compile(r"\b(?:рязанск|тамбовск|уфимск|региональн)\w*\s+вднх\b")
COMPACT = {
    "luzhniki": ("катоклужники", "катоквлужниках", "лужникикаток", "luzhnikirink"),
    "gorky": ("катокпаркгорького", "паркгорькогокаток", "gorkyparkicerink"),
    "vdnh": ("катоквднх", "вднхкаток", "vdnhrink"),
    "gum": ("гумкаток", "катокгум", "gumkatok", "gumrink"),
}
COMPARISON = re.compile(r"\b(?:фаворит[а-я]*|предпочита[а-я]*|любим(?:ый|ым))\b")
NEAR = re.compile(r"[.!?⛸\n📍📌]|\b\d{1,2}:\d{2}\b")
CENTRAL_LUZHNIKI = terms(
    r'(?:кат(?:ок|ка|ку|ке|ки|ков|кам|ками|ках|ком)[\s«»"—–-]+(?:в\s+)?лужник\w*'
    r'|каток(?:в)?лужник\w*|лужникикаток|luzhnikirink)'
)


def rink_mentions(title, description, *, instagram=False):
    found = set()
    for raw in dict.fromkeys((title, description)):
        text = OTHER_VDNH.sub("", raw.casefold().replace("ё", "е"))
        for key, variants in COMPACT.items():
            if any(variant in text for variant in variants):
                found.add(key)
        if instagram and re.search(r"#(?:лужник\w*|luzhnik\w*)\b", text) and re.search(r"#(?:каток|каткимосквы|коньки)\b", text):
            found.add("luzhniki")
        names = {key: pattern for key, pattern in NAME_TERMS.items() if key not in found and pattern.search(text)}
        if not names:
            continue
        skating_context = instagram and ICE_TERM.search(text)
        for clause in NEAR.split(text):
            cues = list(ICE_TERM.finditer(clause))
            if skating_context:
                cues.extend(COMPARISON.finditer(clause))
            if not cues:
                continue
            for key, pattern in names.items():
                if key in found:
                    continue
                if any(max(name.start() - cue.end(), cue.start() - name.end()) <= TERM_LIMIT
                       for name in pattern.finditer(clause) for cue in cues):
                    found.add(key)
    return found


def date_at(value):
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed.astimezone(MOSCOW)
    except (AttributeError, ValueError):
        return None


def archive_key(article):
    return article.get("id") or article["url"]


def news_url(article):
    if article.get("via") == "Instagram":
        match = publication(article)
        if not match:
            return None
        kind, code = match.groups()
        return f"https://www.instagram.com/{'reel' if kind == 'reels' else kind}/{code}/"
    url = article.get("url") or ""
    parts = urlsplit(url)
    return url if parts.scheme == "https" and parts.hostname and not parts.username and not parts.password else None


def export(snapshot, previous=None):
    updated = date_at(snapshot["updatedAt"])
    instagram_cutoff = updated.date() - timedelta(days=29)
    feeds = snapshot["feeds"]
    articles = {archive_key(article): article for posts in feeds.values() for article in posts}
    luzhniki_news = {archive_key(article) for article in feeds.get("luzhniki", ())}
    luzhniki_news.intersection_update(archive_key(article) for article in feeds.get("rinks", ()))
    competitors = {
        key: {archive_key(article) for article in feeds.get(topic, ())}
        for key, topic in COMPETITOR_TOPICS.items()
    }
    saved = previous.get("rinks", {}) if previous else {}
    rinks = {}
    saved_urls = {}
    for key in NAMES:
        # The collector can replace an aggregator URL with a direct URL for the same publication.
        by_id = {row.get("id") or row["url"]: row for row in reversed(saved.get(key, {}).get("news", ()))}
        rinks[key] = {"news": {row["url"]: row for row in by_id.values()}, "instagram": {}}
        saved_urls[key] = {identity: row["url"] for identity, row in by_id.items()}
    for identity, article in articles.items():
        when = date_at(article.get("publishedAt"))
        if not when or when.date() > updated.date():
            continue
        title = article.get("title") or ""
        url = news_url(article)
        if not title or not url:
            continue
        source = article.get("source") or ""
        sentiment = article.get("sentiment") or "neutral"
        description = article.get("description") or ""
        via = article.get("via")
        platform = via if via in SOCIAL else "sites"
        targets = rink_mentions(title, description, instagram=platform == "Instagram")
        targets.update(key for key, saved in competitors.items() if identity in saved)
        # Match the main Luzhniki rink view and accept explicit mentions from other feeds.
        if identity in luzhniki_news or any(CENTRAL_LUZHNIKI.search(field) for field in (title, description)):
            targets.add("luzhniki")
        else:
            targets.discard("luzhniki")
        if not targets:
            continue
        row = {"url": url, "date": when.isoformat(), "source": source, "sentiment": sentiment}
        news = {**row, "id": identity, "title": title, "platform": platform}
        if via:
            news["via"] = via
        if article.get("sourceUrl"):
            news["sourceUrl"] = article["sourceUrl"]
        if article.get("engagement"):
            news["engagement"] = article["engagement"]
        if platform == "Instagram" and description:
            news["description"] = description
        for key in targets:
            archive = rinks[key]["news"]
            previous_url = saved_urls[key].get(identity, url)
            previous_engagement = archive.pop(previous_url, {}).get("engagement", {})
            saved_urls[key][identity] = url
            latest_engagement = news.get("engagement", {})
            if previous_engagement or latest_engagement:
                archive[url] = {**news, "engagement": {**previous_engagement, **latest_engagement}}
            else:
                archive[url] = news
            if platform == "Instagram" and when.date() >= instagram_cutoff:
                rinks[key]["instagram"][url] = {**row, "description": description or title}
    return {
        "updatedAt": snapshot["updatedAt"],
        "rinks": {
            key: {
                section: sorted(rows.values(), key=lambda row: (row["date"], row["url"]), reverse=True)
                for section, rows in sections.items()
            }
            for key, sections in rinks.items()
        },
    }


if __name__ == "__main__":
    snapshot = json.loads(Path("news-data.json").read_text(encoding="utf-8"))
    path = Path("rink-mentions.json")
    previous = json.loads(path.read_text(encoding="utf-8")) if path.exists() else None
    path.write_text(json.dumps(export(snapshot, previous), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
