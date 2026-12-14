"""Merge licensed review feeds for the central Luzhniki rink."""

import json
import os
import re
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import urlopen

if __package__:
    from .update_yandex_ratings import read_rating
else:
    from update_yandex_ratings import read_rating


ROOT = Path(__file__).resolve().parents[1]
SOURCES = {"yandex": "RINK_YANDEX_REVIEWS_FEED", "2gis": "RINK_2GIS_REVIEWS_FEED"}
HOSTS = {"yandex": {"yandex.ru", "www.yandex.ru"}, "2gis": {"2gis.ru", "www.2gis.ru"}}
MAX_FEED_BYTES = 20 * 1024 * 1024


def read_feed(url):
    if urlsplit(url).scheme != "https":
        raise ValueError("Expected HTTPS feed")
    with urlopen(url, timeout=30) as response:
        if urlsplit(response.geturl()).scheme != "https":
            raise ValueError("Expected HTTPS response")
        payload = response.read(MAX_FEED_BYTES + 1)
    if len(payload) > MAX_FEED_BYTES:
        raise ValueError("Feed exceeds size limit")
    return json.loads(payload)


def iso_date(value):
    parsed = datetime.fromisoformat(value)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def validated_reviews(payload, provider):
    rows = payload["reviews"]
    if not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
        raise ValueError("Expected a list of review records")
    seen = set()
    result = []
    for row in rows:
        if row.get("provider", provider) != provider:
            raise ValueError("Provider mismatch")
        if provider == "yandex" and str(row.get("place_id", "213700526687")) != "213700526687":
            raise ValueError("Yandex listing mismatch")
        review_id = row["review_id"]
        if type(review_id) not in (str, int) or not str(review_id).strip():
            raise ValueError("Invalid review ID")
        review_id = str(review_id).strip()
        if review_id in seen:
            raise ValueError("Duplicate review ID in the feed")
        seen.add(review_id)
        rating = row.get("rating")
        if rating is not None and (type(rating) is not int or not 1 <= rating <= 5):
            raise ValueError("Invalid rating")
        clean = {"provider": provider, "review_id": review_id, "rating": rating, "date": iso_date(row["date"]).isoformat()}
        for field in ("author", "text"):
            if not isinstance(row[field], str) or not row[field].strip():
                raise ValueError("Missing review content")
            clean[field] = row[field].strip()
        if row.get("url"):
            url = urlsplit(row["url"])
            if url.scheme != "https" or url.netloc not in HOSTS[provider]:
                raise ValueError("Unexpected review link")
            clean["url"] = row["url"]
        if isinstance(row.get("business_reply"), str) and row["business_reply"].strip():
            clean["business_reply"] = row["business_reply"].strip()
        result.append(clean)
    return result


def merge(snapshot, provider, incoming, checked_at):
    reviews = {}
    for index, row in enumerate(snapshot["reviews"]):
        saved_id = row.get("review_id") or row.get("id")
        key = str(saved_id) if saved_id else ("legacy", index)
        reviews[(row.get("provider", "yandex"), key)] = row
    for row in incoming:
        key = (provider, row["review_id"])
        previous = reviews.get(key)
        if previous is None or iso_date(previous["date"]) <= iso_date(row["date"]):
            reviews[key] = row
    return {
        **snapshot,
        "reviews": sorted(reviews.values(), key=lambda row: iso_date(row["date"]), reverse=True),
        "sources": {**snapshot.get("sources", {}), provider: {"checkedAt": checked_at}},
    }


def update_yandex_counter(snapshot, checked_at):
    _, rating = read_rating(("Каток «Лужники»", "213700526687"))
    count_text = rating["countsText"] if rating else ""
    match = re.search(r"([0-9][0-9\s]*)\s+отзыв(?:ов|а)?\b", count_text)
    if not match:
        raise ValueError("Review counter unavailable")
    count = int("".join(match[1].split()))
    previous = snapshot.get("yandexWidget", {}).get("reviewCount")
    snapshot["yandexWidget"] = {
        "reviewCount": count,
        "checkedAt": checked_at,
        "change": count - previous if isinstance(previous, int) else None,
    }
    return count


def save(path, snapshot):
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as target:
        temporary_path = Path(target.name)
        try:
            json.dump(snapshot, target, ensure_ascii=False, indent=2)
            target.write("\n")
            target.close()
            temporary_path.replace(path)
        finally:
            temporary_path.unlink(missing_ok=True)


def main(path=ROOT / "reviews-data.json", *, with_yandex_counter=False):
    snapshot = json.loads(path.read_text(encoding="utf-8"))
    changed = False
    failed = False
    for provider, variable in SOURCES.items():
        url = os.environ.get(variable)
        if not url:
            print(f"{provider}: feed not connected")
            continue
        try:
            rows = validated_reviews(read_feed(url), provider)
            snapshot = merge(snapshot, provider, rows, datetime.now(timezone.utc).isoformat(timespec="seconds"))
        except (OSError, ValueError, TypeError, KeyError) as error:
            print(f"{provider}: update failed ({type(error).__name__})", file=sys.stderr)
            failed = True
            continue
        changed = True
        print(f"{provider}: received {len(rows)} reviews")
    if with_yandex_counter:
        try:
            count = update_yandex_counter(snapshot, datetime.now(timezone.utc).isoformat(timespec="seconds"))
            changed = True
            print(f"yandex widget: {count} reviews")
        except (OSError, ValueError, TypeError, KeyError) as error:
            print(f"yandex widget: check failed ({type(error).__name__})", file=sys.stderr)
            failed = True
    if changed:
        save(path, snapshot)
    return int(failed)


if __name__ == "__main__":
    from argparse import ArgumentParser

    parser = ArgumentParser()
    parser.add_argument("--with-yandex-counter", action="store_true")
    args = parser.parse_args()
    sys.exit(main(with_yandex_counter=args.with_yandex_counter))
