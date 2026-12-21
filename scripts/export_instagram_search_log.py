"""Publish a compact history of completed Instagram search attempts."""

import json
from datetime import date, datetime
from pathlib import Path


RECEIPT = Path(".news-store/instagram-discovery.json")
OUTPUT = Path("instagram-search-log.json")
HISTORY_LIMIT = 14
STATUSES = {"SUCCEEDED", "FAILED", "ERROR", "TIMED-OUT", "ABORTED", "CANCELLED"}


def public_entry(receipt):
    checked = datetime.fromisoformat(receipt["checkedAt"].replace("Z", "+00:00"))
    start = date.fromisoformat(receipt["from"])
    end = date.fromisoformat(receipt["date"])
    if checked.tzinfo is None or start > end:
        raise ValueError("Invalid Instagram search window")
    row = {"checkedAt": checked.isoformat(), "from": start.isoformat(), "date": end.isoformat()}
    for key in ("keywords", "profilesChecked", "profilesSelected", "matchedNewPosts", "addedPosts"):
        value = receipt.get(key)
        if type(value) is int and value >= 0:
            row[key] = value
    for key in ("hashtagRunStatus", "keywordRunStatus", "reelsRunStatus"):
        value = receipt.get(key)
        if value in STATUSES:
            row[key] = value
    row["limitedCoverage"] = bool(receipt.get("providerShortfall") or receipt.get("searchStoppedEarly"))
    return row


def append_receipt(receipt, previous):
    entry = public_entry(receipt)
    rows = {row["checkedAt"]: row for row in previous}
    rows[entry["checkedAt"]] = entry
    return sorted(rows.values(), key=lambda row: row["checkedAt"], reverse=True)[:HISTORY_LIMIT]


if __name__ == "__main__":
    previous = json.loads(OUTPUT.read_text(encoding="utf-8"))["searches"] if OUTPUT.exists() else []
    searches = append_receipt(json.loads(RECEIPT.read_text(encoding="utf-8")), previous)
    OUTPUT.write_text(json.dumps({"searches": searches}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
