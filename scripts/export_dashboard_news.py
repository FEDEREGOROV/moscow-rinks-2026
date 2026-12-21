"""Publish the compact news series used by the executive dashboard."""

import json
import re
from collections import Counter
from datetime import timedelta
from pathlib import Path
from urllib.parse import urlsplit

if __package__:
    from .export_rink_mentions import date_at, news_url
else:
    from export_rink_mentions import date_at, news_url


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


def series(articles, updated):
    rows = {}
    seen = set()
    cutoff = updated.date() - timedelta(days=64)
    first = None
    for article in sorted(articles, key=lambda row: row.get("publishedAt") or row.get("date") or "", reverse=True):
        when = date_at(article.get("publishedAt") or article.get("date"))
        url = news_url(article)
        if not when or not url or not article.get("title"):
            continue
        day = when.date()
        first = day if first is None else min(day, first)
        key = publication_key(url)
        if day < cutoff or key in seen:
            continue
        seen.add(key)
        row = rows.setdefault(day.isoformat(), {key: 0 for key in
            ("total", "negative", "neutral", "positive", "views", "withViews")})
        row.setdefault("topics", Counter())
        row["total"] += 1
        tone = article.get("sentiment")
        row[tone if tone in {"negative", "positive"} else "neutral"] += 1
        views = (article.get("engagement") or {}).get("views")
        if type(views) in (int, float) and views >= 0:
            row["views"] += views
            row["withViews"] += 1
        text = f'{article["title"]} {article.get("description") or ""}'
        topic = next((name for name, pattern in PATTERNS if pattern.search(text)), None)
        if topic:
            row["topics"][topic] += 1
    return {"from": max(cutoff, first).isoformat() if first else None, "days": rows}


def export(snapshot, archives):
    updated = date_at(snapshot["updatedAt"])
    feeds = {"all": snapshot["feeds"]["luzhniki"]}
    feeds.update({key: value["news"] for key, value in archives["rinks"].items()})
    return {"updatedAt": snapshot["updatedAt"], "fullUpdatedAt": snapshot.get("fullUpdatedAt"),
            "scopes": {key: series(rows, updated) for key, rows in feeds.items()}}


if __name__ == "__main__":
    snapshot = json.loads(Path("news-data.json").read_text(encoding="utf-8"))
    archives = json.loads(Path("rink-mentions.json").read_text(encoding="utf-8"))
    content = json.dumps(export(snapshot, archives), ensure_ascii=False, separators=(",", ":"))
    Path("dashboard-news.json").write_text(content + "\n", encoding="utf-8")
