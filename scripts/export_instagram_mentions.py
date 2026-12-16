"""Publish the Instagram subset of the news archive for the reviews page."""
import json
import re
from pathlib import Path
from urllib.parse import urlsplit


TOPICS = ("rinks", "aquaparks", "bsa", "tennis", "excursions")
PUBLICATION_PATH = re.compile(r"/(p|reels?|tv)/([A-Za-z0-9_-]+)/?")


def publication(article):
    if article.get("via") != "Instagram":
        return None
    url = urlsplit(article.get("url") or "")
    if url.scheme != "https" or url.netloc not in {"instagram.com", "www.instagram.com"}:
        return None
    return PUBLICATION_PATH.fullmatch(url.path)


def export(snapshot):
    feeds = snapshot["feeds"]
    by_code = {}
    for article in feeds["luzhniki"]:
        match = publication(article)
        if not match:
            continue
        kind, code = match.groups()
        if kind == "reels":
            kind = "reel"
        description = article.get("description") or article.get("title") or ""
        post = by_code.setdefault(code, {
            "url": f"https://www.instagram.com/{kind}/{code}/",
            "source": article.get("source") or "Instagram",
            "date": article.get("publishedAt"),
            "description": description,
            "sentiment": article.get("sentiment") or "neutral",
            "topics": [],
        })
        if kind == "reel":
            post["url"] = f"https://www.instagram.com/reel/{code}/"
        if len(description) > len(post["description"]):
            post["description"] = description
            post["sentiment"] = article.get("sentiment") or "neutral"

    for topic in TOPICS:
        codes = set()
        for article in feeds.get(topic, ()):
            match = publication(article)
            if match:
                codes.add(match[2])
        for code in codes & by_code.keys():
            by_code[code]["topics"].append(topic)

    return {
        "updatedAt": snapshot["updatedAt"],
        "posts": sorted(by_code.values(), key=lambda post: (post["date"] or "", post["url"]), reverse=True),
    }


if __name__ == "__main__":
    snapshot = json.loads(Path("news-data.json").read_text(encoding="utf-8"))
    Path("instagram-mentions.json").write_text(
        json.dumps(export(snapshot), ensure_ascii=False, indent=2) + "\n", encoding="utf-8",
    )
