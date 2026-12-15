"""Refresh review archives for Luzhniki venues."""

import csv
import io
import json
import os
import re
import sys
import tempfile
from dataclasses import dataclass
from datetime import datetime, timezone
from http.cookiejar import CookieJar
from pathlib import Path
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import HTTPCookieProcessor, Request, build_opener, urlopen
from zoneinfo import ZoneInfo

if __package__:
    from .update_yandex_ratings import read_rating
else:
    from update_yandex_ratings import read_rating


ROOT = Path(__file__).resolve().parents[1]
SOURCES = {"yandex": "YANDEX_REVIEWS_FEED", "2gis": "2GIS_REVIEWS_FEED"}
HOSTS = {"yandex": {"yandex.ru", "www.yandex.ru"}, "2gis": {"2gis.ru", "www.2gis.ru"}}
MAX_FEED_BYTES = 20 * 1024 * 1024
YANDEX_RINK_ID = "213700526687"
TWO_GIS_RINK_ID = "70000001109847197"
TWO_GIS_MANUAL_ID_PREFIX = "manual-2gis-"
YANDEX_RINK_REVIEWS = f"https://yandex.ru/maps/org/katok_luzhniki/{YANDEX_RINK_ID}/reviews/"
YANDEX_PAGE_SIZE = 50
YANDEX_MAX_PAGES = 12


@dataclass(frozen=True)
class ReviewListing:
    name: str
    yandex_id: str
    yandex_url: str
    two_gis_id: str
    file: str
    feed_prefix: str


RINK = ReviewListing("Каток «Лужники»", YANDEX_RINK_ID, YANDEX_RINK_REVIEWS, TWO_GIS_RINK_ID, "reviews-data.json", "RINK")
AQUA = ReviewListing("Аквакомплекс «Лужники»", "184720394032",
                     "https://yandex.ru/maps/org/akvakompleks_luzhniki/184720394032/reviews/",
                     "70000001040359567", "aqua-reviews-data.json", "AQUA")
BSA = ReviewListing("Большая спортивная арена «Лужники»", "1008544971",
                    "https://yandex.ru/maps/org/bolshaya_sportivnaya_arena_luzhniki/1008544971/reviews/",
                    "4504127914207921", "bsa-reviews-data.json", "BSA")
TENNIS = ReviewListing("Дворец тенниса «Лужники»", "2495166648",
                       "https://yandex.ru/maps/org/dvorets_tennisa_luzhniki/2495166648/reviews/",
                       "70000001084321326", "tennis-reviews-data.json", "TENNIS")
EXCURSIONS = ReviewListing("Экскурсионный центр «Лужники»", "90883026749",
                           "https://yandex.ru/maps/org/ekskursionny_tsentr_luzhniki/90883026749/reviews/",
                           "70000001035328832", "excursions-reviews-data.json", "EXCURSIONS")
LISTINGS = {listing.feed_prefix.lower(): listing for listing in (RINK, AQUA, BSA, TENNIS, EXCURSIONS)}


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
    if not isinstance(value, str):
        raise ValueError("Invalid review date")
    parsed = datetime.fromisoformat(value[:-1] + "+00:00" if value.endswith("Z") else value)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def validated_reviews(payload, provider, listing=RINK):
    rows = payload["reviews"]
    if not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
        raise ValueError("Expected a list of review records")
    seen = set()
    result = []
    for row in rows:
        if row.get("provider", provider) != provider:
            raise ValueError("Provider mismatch")
        if provider == "yandex" and str(row.get("place_id", listing.yandex_id)) != listing.yandex_id:
            raise ValueError("Yandex listing mismatch")
        if provider == "2gis" and str(row.get("place_id") or listing.two_gis_id).strip() != listing.two_gis_id:
            raise ValueError("2GIS listing mismatch")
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
        unconfirmed = provider == "2gis" and row.get("unconfirmed") is True
        date = None if unconfirmed and row.get("date") is None else iso_date(row["date"]).isoformat()
        clean = {"provider": provider, "review_id": review_id, "rating": rating, "date": date}
        if unconfirmed:
            clean["unconfirmed"] = True
        for field in ("author", "text"):
            if not isinstance(row[field], str) or not row[field].strip():
                raise ValueError("Missing review content")
            clean[field] = row[field].strip()
        if row.get("url"):
            url = urlsplit(row["url"])
            if url.scheme != "https" or url.netloc not in HOSTS[provider]:
                raise ValueError("Unexpected review link")
            if provider == "2gis":
                firm = re.search(r"/firm/(\d+)(?:/|$)", url.path)
                if firm and firm[1] != listing.two_gis_id:
                    raise ValueError("2GIS listing mismatch")
            clean["url"] = row["url"]
        if isinstance(row.get("business_reply"), str) and row["business_reply"].strip():
            clean["business_reply"] = row["business_reply"].strip()
        if provider == "2gis" and review_id.startswith(TWO_GIS_MANUAL_ID_PREFIX) and row.get("display_date_edited") is True:
            clean["display_date_edited"] = True
        result.append(clean)
    return result


def yandex_review_ids(snapshot):
    return {
        str(row.get("review_id") or row["id"]) for row in snapshot["reviews"]
        if row.get("provider", "yandex") == "yandex" and (row.get("review_id") or row.get("id"))
    }


def read_yandex_reviews(known_ids, *, use_default_order=False, listing=RINK):
    session = build_opener(HTTPCookieProcessor(CookieJar()))
    with session.open(listing.yandex_url, timeout=15) as response:
        page = response.read().decode()
    state = re.search(r'<script[^>]+class="state-view"[^>]*>(.*?)</script>', page, re.S)
    if not state:
        raise ValueError("Yandex review listing unavailable")
    page_state = json.loads(state[1])
    config = page_state["config"]
    ranking = page_state["reviews"]["ranking"] if use_default_order else "by_time"
    params = {
        "ajax": "1", "businessId": listing.yandex_id, "csrfToken": config["csrfToken"],
        "locale": config["locale"], "pageSize": YANDEX_PAGE_SIZE, "ranking": ranking,
        "sessionId": config["counters"]["analytics"]["sessionId"],
    }
    headers = {"Accept": "application/json", "Referer": listing.yandex_url, "X-Retpath-Y": listing.yandex_url}
    collected = {}
    for number in range(1, YANDEX_MAX_PAGES + 1):
        params["page"] = number
        for _ in range(2):
            query = urlencode(sorted(params.items(), key=lambda item: item[0].lower()), quote_via=quote)
            checksum = 5381
            for char in query:
                checksum = ((33 * checksum) ^ ord(char)) & 0xFFFFFFFF
            request = Request(f"https://yandex.ru/maps/api/business/fetchReviews?{query}&s={checksum}", headers=headers)
            with session.open(request, timeout=15) as response:
                payload = json.load(response)
            if not payload.get("csrfToken"):
                break
            params["csrfToken"] = payload["csrfToken"]
        batch = payload["data"]
        rows = batch["reviews"]
        page_info = batch["params"]
        if page_info["page"] != number or not isinstance(rows, list) or len(rows) > YANDEX_PAGE_SIZE:
            raise ValueError("Unexpected Yandex review page")
        for row in rows:
            if str(row["businessId"]) != listing.yandex_id:
                raise ValueError("Unexpected Yandex listing")
            review_id = row["reviewId"]
            if review_id in known_ids or not (row.get("text") or "").strip():
                continue
            collected[review_id] = {
                "review_id": review_id, "place_id": row["businessId"],
                "author": (row.get("author") or {}).get("name") or "Без имени",
                "date": row["updatedTime"], "rating": row["rating"] or None,
                "text": row["text"], "url": listing.yandex_url,
            }
        # A known page ends a chronological scan. Default ordering can interleave older records.
        overlap = not use_default_order and all(row["reviewId"] in known_ids for row in rows)
        if not rows or overlap or number >= page_info["totalPages"]:
            break
    return {"reviews": list(collected.values())}


def same_2gis_review(manual, official):
    for field in ("author", "text"):
        if " ".join(manual[field].split()) != " ".join(official[field].split()):
            return False
    if manual.get("display_date_edited") or (manual.get("unconfirmed") and not manual.get("date")):
        return True
    if not official.get("date"):
        return False
    moscow = ZoneInfo("Europe/Moscow")
    return iso_date(manual["date"]).astimezone(moscow).date() == iso_date(official["date"]).astimezone(moscow).date()


def review_time(row):
    return iso_date(row["date"]) if row.get("date") else datetime.min.replace(tzinfo=timezone.utc)


def merge(snapshot, provider, incoming, checked_at):
    reviews = {}
    for index, row in enumerate(snapshot["reviews"]):
        saved_id = row.get("review_id") or row.get("id")
        key = str(saved_id) if saved_id else ("legacy", index)
        reviews[(row.get("provider", "yandex"), key)] = row
    for row in incoming:
        key = (provider, row["review_id"])
        if provider == "2gis":
            if row["review_id"].startswith(TWO_GIS_MANUAL_ID_PREFIX):
                if any(source == provider and isinstance(review_id, str) and not review_id.startswith(TWO_GIS_MANUAL_ID_PREFIX)
                       and same_2gis_review(row, saved) for (source, review_id), saved in reviews.items()):
                    continue
            else:
                matches = [saved_key for saved_key, saved in reviews.items() if saved_key[0] == provider
                           and isinstance(saved_key[1], str) and saved_key[1].startswith(TWO_GIS_MANUAL_ID_PREFIX)
                           and same_2gis_review(saved, row)]
                if len(matches) == 1:
                    del reviews[matches[0]]
        previous = reviews.get(key)
        if previous is None or review_time(previous) <= review_time(row):
            reviews[key] = row
    return {
        **snapshot,
        "reviews": sorted(reviews.values(), key=review_time, reverse=True),
        "sources": {**snapshot.get("sources", {}), provider: {"checkedAt": checked_at}},
    }


def update_yandex_counter(snapshot, checked_at, listing=RINK):
    _, rating = read_rating((listing.name, listing.yandex_id))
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


def import_2gis_archive(archive, path=ROOT / "reviews-data.json", listing=RINK):
    with archive.open("rb") as source:
        data = source.read(MAX_FEED_BYTES + 1)
    if len(data) > MAX_FEED_BYTES:
        raise ValueError("Archive exceeds size limit")
    content = data.decode("utf-8-sig")
    if archive.suffix.lower() == ".csv":
        header = content.partition("\n")[0]
        delimiter = ";" if header.count(";") > header.count(",") else ","
        rows = list(csv.DictReader(io.StringIO(content), delimiter=delimiter))
    else:
        document = json.loads(content)
        rows = document.get("reviews") if isinstance(document, dict) else document
    if not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
        raise ValueError("Expected a list of review records")

    records = []
    for row in rows:
        if row.get("_type") == "info":
            continue
        rating = row.get("rating")
        if isinstance(rating, str):
            rating = int(rating) if rating.strip() else None
        records.append({**row, "author": row.get("author") or row.get("author_name") or "Без имени",
                        "rating": rating, "url": row.get("url") or row.get("place_url")})
    if not records:
        raise ValueError("The 2GIS archive contains no reviews")

    reviews = validated_reviews({"reviews": records}, "2gis", listing)
    snapshot = json.loads(path.read_text(encoding="utf-8"))
    checked_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    save(path, merge(snapshot, "2gis", reviews, checked_at))
    return len(reviews)


def main(path=ROOT / "reviews-data.json", *, with_yandex_counter=False, with_yandex_reviews=False,
         listing=RINK):
    snapshot = json.loads(path.read_text(encoding="utf-8"))
    changed = False
    failed = False
    yandex_count = None
    sources = {provider: f"{listing.feed_prefix}_{variable}" for provider, variable in SOURCES.items()}
    yandex_options = {} if listing == RINK else {"listing": listing}
    for provider, variable in sources.items():
        url = os.environ.get(variable)
        from_yandex = provider == "yandex" and with_yandex_reviews and not url
        if not url and not from_yandex:
            print(f"{provider}: feed not connected")
            continue
        try:
            if from_yandex:
                data = read_yandex_reviews(yandex_review_ids(snapshot), **yandex_options)
            else:
                data = read_feed(url)
            rows = validated_reviews(data, provider, listing)
            snapshot = merge(snapshot, provider, rows, datetime.now(timezone.utc).isoformat(timespec="seconds"))
        except (OSError, ValueError, TypeError, KeyError) as error:
            print(f"{provider}: update failed ({type(error).__name__})", file=sys.stderr)
            failed = True
            continue
        changed = True
        print(f"{provider}: received {len(rows)} reviews")
    if with_yandex_counter:
        try:
            yandex_count = update_yandex_counter(snapshot, datetime.now(timezone.utc).isoformat(timespec="seconds"), listing)
            changed = True
            print(f"yandex widget: {yandex_count} reviews")
        except (OSError, ValueError, TypeError, KeyError) as error:
            print(f"yandex widget: check failed ({type(error).__name__})", file=sys.stderr)
            failed = True
    if with_yandex_reviews and yandex_count is not None and not os.environ.get(sources["yandex"]):
        known_ids = yandex_review_ids(snapshot)
        if len(known_ids) < yandex_count:
            try:
                data = read_yandex_reviews(known_ids, use_default_order=True, **yandex_options)
                rows = validated_reviews(data, "yandex", listing)
                if rows:
                    snapshot = merge(snapshot, "yandex", rows, datetime.now(timezone.utc).isoformat(timespec="seconds"))
                    changed = True
                print(f"yandex default order: {len(rows)} additional reviews")
            except (OSError, ValueError, TypeError, KeyError) as error:
                print(f"yandex default order: check failed ({type(error).__name__})", file=sys.stderr)
                failed = True
    if changed:
        save(path, snapshot)
    return int(failed)


if __name__ == "__main__":
    from argparse import ArgumentParser

    parser = ArgumentParser()
    parser.add_argument("--with-yandex-counter", action="store_true")
    parser.add_argument("--with-yandex-reviews", action="store_true")
    parser.add_argument("--import-2gis", type=Path, metavar="ARCHIVE", help="Import a JSON or UTF-8 CSV archive of 2GIS reviews")
    parser.add_argument("--venue", choices=LISTINGS, default="rink")
    args = parser.parse_args()
    listing = LISTINGS[args.venue]
    snapshot_path = ROOT / listing.file
    if args.import_2gis is not None:
        if args.with_yandex_counter or args.with_yandex_reviews:
            parser.error("--import-2gis is a standalone local import")
        try:
            count = import_2gis_archive(args.import_2gis, snapshot_path, listing)
        except (OSError, ValueError, TypeError, KeyError) as error:
            parser.exit(1, f"2gis: import failed ({type(error).__name__})\n")
        print(f"2gis: imported {count} reviews")
        sys.exit(0)
    sys.exit(main(snapshot_path, with_yandex_counter=args.with_yandex_counter, with_yandex_reviews=args.with_yandex_reviews,
                  listing=listing))
