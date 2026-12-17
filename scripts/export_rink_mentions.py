"""Publish the last 30 Moscow calendar days of media and Instagram per featured rink."""

import json
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from zoneinfo import ZoneInfo

if __package__:
    from .export_instagram_mentions import publication
else:
    from export_instagram_mentions import publication


MOSCOW = ZoneInfo("Europe/Moscow")
ICE = r"(?:кат(?:ок|к\w*)|коньк\w*|льд\w*|ледов\w*|skating|rink)"
NAMES = {
    "luzhniki": r"(?:лужник\w*|luzhnik\w*)",
    "gorky": r"(?:парк\w*\s*(?:имени\s+|им\.?\s+)?горьк\w*|gorky\s*park|gorkypark)",
    "vdnh": r"(?:вднх|vdnh|вэдээнха)",
    "gum": r"(?:гум(?:а|е|ом|кат\w*)?|gum(?:katok|rink)?|красн\w+\s+площад\w*)",
}
SOCIAL = {"Telegram", "VK", "MAX", "Instagram"}
TERM_LIMIT = 70


def terms(expression):
    # Keep compact hashtags such as #катокВДНХ searchable without matching unrelated word fragments.
    return re.compile(rf"(?<![а-яa-z])(?:{expression})(?![а-яa-z])", re.I)


ICE_TERM = terms(ICE)
NAME_TERMS = {key: terms(expression) for key, expression in NAMES.items()}
OTHER_VDNH = re.compile(r"\b(?:рязанск|тамбовск|уфимск|региональн)\w*\s+вднх\b")
COMPACT = {
    "luzhniki": ("катоклужники", "лужникикаток", "luzhnikirink"),
    "gorky": ("катокпаркгорького", "паркгорькогокаток", "gorkyparkicerink"),
    "vdnh": ("катоквднх", "вднхкаток", "vdnhrink"),
    "gum": ("гумкаток", "катокгум", "gumkatok", "gumrink"),
}
NEAR = re.compile(r"[.!?⛸\n]|[📍📌]")


def rink_mentions(title, description, *, instagram=False):
    found = set()
    for raw in dict.fromkeys((title, description)):
        text = OTHER_VDNH.sub("", raw.casefold().replace("ё", "е"))
        for key, variants in COMPACT.items():
            if any(variant in text for variant in variants):
                found.add(key)
        if instagram and re.search(r"#(?:лужник\w*|luzhnik\w*)\b", text) and re.search(r"#(?:каток|каткимосквы|коньки)\b", text):
            found.add("luzhniki")
        for clause in NEAR.split(text):
            ice = list(ICE_TERM.finditer(clause))
            if not ice:
                continue
            for key, pattern in NAME_TERMS.items():
                if key in found:
                    continue
                if any(max(name.start() - cue.end(), cue.start() - name.end()) <= TERM_LIMIT
                       for name in pattern.finditer(clause) for cue in ice):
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


def media_url(url):
    try:
        parts = urlsplit(url)
    except ValueError:
        return None
    if parts.scheme not in {"https", "http"} or not parts.hostname or parts.username or parts.password:
        return None
    tracking = {"from", "fbclid", "gclid", "ysclid", "yclid"}
    params = [(key, value) for key, value in parse_qsl(parts.query, keep_blank_values=True)
              if key.lower() not in tracking and not key.lower().startswith("utm_")]
    return urlunsplit((parts.scheme, parts.netloc.lower(), parts.path, urlencode(params), ""))


def unique_news(rows):
    by_story = {}
    for row in rows:
        source = re.sub(r"^официальный сайт\s+", "", row["source"].casefold())
        key = (source, row["date"][:10], re.sub(r"\W+", "", row["title"].casefold().replace("ё", "е")))
        previous = by_story.get(key)
        if not previous or (urlsplit(previous["url"]).hostname == "news.google.com"
                            and urlsplit(row["url"]).hostname != "news.google.com"):
            by_story[key] = row
    return by_story.values()


def export(snapshot):
    updated = date_at(snapshot["updatedAt"])
    cutoff = updated.date() - timedelta(days=29)
    rinks = {key: {"news": {}, "instagram": {}} for key in NAMES}
    for feed in ("rinks", "luzhniki"):
        for article in snapshot["feeds"].get(feed, ()):
            when = date_at(article.get("publishedAt"))
            if not when or not cutoff <= when.date() <= updated.date():
                continue
            title = article.get("title") or ""
            description = article.get("description") or ""
            source = article.get("source") or ""
            sentiment = article.get("sentiment") or "neutral"
            if article.get("via") in SOCIAL:
                post = publication(article)
                if not post:
                    continue
                kind, code = post.groups()
                url = f"https://www.instagram.com/{'reel' if kind == 'reels' else kind}/{code}/"
                for key in rink_mentions(title, description, instagram=True):
                    bucket = rinks[key]["instagram"]
                    caption = description or title
                    saved = bucket.get(code)
                    if not saved or len(caption) > len(saved["description"]):
                        permalink = saved["url"] if saved and "/reel/" in saved["url"] else url
                        bucket[code] = {"url": permalink, "date": when.isoformat(), "source": source,
                                        "description": caption, "sentiment": sentiment}
                    elif kind in {"reel", "reels"}:
                        saved["url"] = url
                continue
            url = media_url(article.get("url") or "")
            if not title or not url:
                continue
            for key in rink_mentions(title, description):
                rinks[key]["news"].setdefault(url, {"url": url, "date": when.isoformat(), "source": source,
                                                    "title": title, "sentiment": sentiment})
    return {
        "updatedAt": snapshot["updatedAt"],
        "rinks": {
            key: {
                "news": sorted(unique_news(sections["news"].values()), key=lambda row: (row["date"], row["url"]), reverse=True),
                "instagram": sorted(sections["instagram"].values(), key=lambda row: (row["date"], row["url"]), reverse=True),
            }
            for key, sections in rinks.items()
        },
    }


if __name__ == "__main__":
    snapshot = json.loads(Path("news-data.json").read_text(encoding="utf-8"))
    Path("rink-mentions.json").write_text(json.dumps(export(snapshot), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
