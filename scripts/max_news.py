"""Read public channel previews from MAX."""

import gzip
import hashlib
import json
import re
import urllib.error
import urllib.request
from datetime import datetime, timezone
from urllib.parse import urlsplit


BASE = "https://max.ru"
HANDLE = re.compile(r"[A-Za-z0-9_.-]{1,100}")
POST = re.compile(r"[A-Za-z0-9_-]+")


def fetch_channel(handle):
    if not HANDLE.fullmatch(handle):
        raise ValueError("Некорректный адрес канала MAX")
    request = urllib.request.Request(
        f"{BASE}/{handle}/__data.json",
        headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json", "Accept-Encoding": "gzip"},
    )
    with urllib.request.urlopen(request, timeout=9) as response:
        if response.headers.get("Content-Encoding") == "gzip":
            with gzip.GzipFile(fileobj=response) as body:
                return body.read(1_000_000)
        return response.read(1_000_000)


def initial_status(entry):
    verified = entry.get("verifiedAt")
    status = {
        "name": entry["name"], "url": f"{BASE}/{entry['handle']}/", "type": "MAX",
        "ok": bool(verified), "count": entry.get("readPosts", 0),
        "checkedAt": verified or entry["catalogueDate"] + "T00:00:00Z",
    }
    if verified:
        status.update(lastAttemptedAt=verified, lastPublishedAt=entry["lastPublishedAt"], audience={
            "profileId": entry["channelId"], "subscribers": entry["subscribers"], "measuredAt": verified,
        })
    else:
        status.update(deferred=True, error="Ожидает первой проверки в MAX")
    return status


def recover_statuses(current, records):
    recovered = {}
    for record in records:
        previous = current.get(record["url"], {})
        if (previous.get("type") == record.get("type") == "MAX" and previous.get("deferred")
                and not record.get("deferred") and record.get("lastAttemptedAt")
                and record["lastAttemptedAt"] == previous.get("lastAttemptedAt")):
            recovered[record["url"]] = record
    return recovered


def channel_posts(raw, handle):
    payload = json.loads(raw)
    if not isinstance(payload, dict) or not isinstance(payload.get("nodes"), list):
        raise ValueError("MAX не вернул данные канала")
    for node in payload["nodes"]:
        if isinstance(node, dict) and node.get("status") == 429:
            raise urllib.error.HTTPError(f"{BASE}/{handle}/", 429, "Too Many Requests", {}, None)
        data = node.get("data") if isinstance(node, dict) and node.get("type") == "data" else None
        if isinstance(data, list) and data and isinstance(data[0], dict) and "linkInfo" in data[0]:
            break
    else:
        raise ValueError("MAX не подтвердил публичный канал")

    # MAX uses indexed JSON. Resolve just the scalar fields and lists used here.
    def resolve(index):
        return data[index] if type(index) is int and 0 <= index < len(data) else None

    def field(entry, key):
        return resolve(entry.get(key)) if isinstance(entry, dict) else None

    info = field(data[0], "linkInfo")
    channel = field(info, "channel")
    title = field(channel, "title")
    channel_id = field(channel, "channelId")
    size = field(channel, "participantsCount")
    if (not isinstance(title, str) or not title.strip()
            or type(channel_id) is not int or channel_id <= 0 or type(size) is not int or size < 0):
        raise ValueError("MAX не подтвердил публичный канал")

    links = field(info, "posts")
    if not isinstance(links, list):
        raise ValueError("MAX не вернул публичную ленту канала")
    canonical = field(data[0], "canonical")
    canonical_handle = urlsplit(canonical).path.strip("/") if isinstance(canonical, str) else handle
    if not HANDLE.fullmatch(canonical_handle):
        canonical_handle = handle
    source_url = f"{BASE}/{handle}/"
    articles = []
    for index in links:
        item = resolve(index)
        url = field(item, "link")
        text = field(item, "text")
        date = field(item, "createdAt")
        if not (isinstance(url, str) and isinstance(text, str) and text.strip() and isinstance(date, str)):
            continue
        try:
            address = urlsplit(url)
            parts = address.path.strip("/").split("/")
            published = datetime.fromisoformat(date.replace("Z", "+00:00"))
        except ValueError:
            continue
        if (address.scheme != "https" or address.netloc.lower() != "max.ru" or len(parts) != 2
                or parts[0].casefold() not in {handle.casefold(), canonical_handle.casefold()}
                or not POST.fullmatch(parts[1]) or published.utcoffset() is None):
            continue
        url = f"{BASE}/{parts[0]}/{parts[1]}"
        body = " ".join(text.split())
        articles.append({
            "id": hashlib.sha256(f"max:{channel_id}:{parts[1]}".encode()).hexdigest()[:20],
            "title": body[:220] + ("…" if len(body) > 220 else ""),
            "url": url,
            "source": title,
            "sourceUrl": source_url,
            "publishedAt": published.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
            "via": "MAX",
            "matchText": body,
        })
    return articles, {"profileId": str(channel_id), "subscribers": size, "name": title.strip()}
