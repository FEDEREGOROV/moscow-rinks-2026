"""Refresh selected JSON SEO reports without exceeding the prepaid balance."""
import json
import os
import re
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from urllib.error import URLError
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

from update_rink_search_ranks import JSONSEO_PAGE_COST, JSONSEO_REGIONS, SNAPSHOT, jsonseo_balance, jsonseo_get, rink_for_url
from update_rink_seo_demand import THEMES, impressions


EXTRAS_SNAPSHOT = SNAPSHOT.with_name("rink-seo-extras.json")
MAX_COST = Decimal("0.32")
SERP_COST = Decimal("0.022")
MOSCOW = JSONSEO_REGIONS["yandex"]
GENERAL = "каток москва"
QUESTION = "где покататься на коньках в москве"
BRAND = "каток лужники"
ENGINES = ("yandex", "google", "bing")
RINK_NAMES = {
    "luzhniki": r"лужник",
    "gorky": r"(?:парк\w*\s+(?:имени\s+|им\.\s*)?горького|горьковск\w*\s+парк)",
    "vdnh": r"\bвднх\b",
    "gum": r"\bгум[\s\-–—]+каток\b|\bкаток\s+(?:у\s+|в\s+)?гума?\b",
}


def short_text(value, length=250):
    return value.strip()[:length] if isinstance(value, str) else ""


def http_url(value):
    if not isinstance(value, str):
        return ""
    try:
        address = urlsplit(value)
        if address.scheme in ("https", "http") and address.hostname and not address.username:
            return value
    except ValueError:
        pass
    return ""


def engine_parameters(engine):
    if engine == "bing":
        return {"mkt": "ru-RU", "ll": "55.7558,37.6176"}
    return {"region": JSONSEO_REGIONS[engine]}


def search_result(row, query):
    url = http_url(row.get("url"))
    result = {
        "url": url,
        "title": short_text(row.get("title")),
        "domain": short_text(row.get("domain")) or urlsplit(url).hostname or "",
        "snippet": short_text(row.get("passage"), 350),
        "rink": rink_for_url(url, query) if url else None,
    }
    for field in ("price", "rating", "facts", "verified", "breadcrumbs", "citations"):
        if field in row:
            result[field] = row[field]
    return result


def web_report(payload, query):
    cards = payload["results"]
    organic = [search_result(card, query) for card in cards if card.get("type") == "organic"]
    layout = [
        {"type": card.get("type"), "name": short_text(card.get("name") or card.get("subtype") or card.get("label"))}
        for card in cards
    ]
    ads = [{
        **search_result(ad, query),
        "label": short_text(ad.get("label") or ad.get("name") or ad.get("placement")),
        "snippet": short_text(ad.get("text") or ad.get("description") or ad.get("passage"), 350),
    } for ad in payload.get("ads", [])]
    answer = payload.get("aiAnswer")
    ai = None
    if isinstance(answer, dict):
        text = re.sub(r"!?\[([^\]]+)\]\([^\n)]*\)", r"\1", answer.get("markdown") or "")
        text = re.sub(r"`+\d+`+|\*{1,3}|^#{1,6}\s+", "", text, flags=re.MULTILINE).strip()
        sources = [search_result(row, query) for row in answer.get("sources", [])]
        ai = {
            "excerpt": short_text(text, 1200),
            "truncated": len(text) > 1200,
            "mentions": [rink for rink, pattern in RINK_NAMES.items() if re.search(pattern, text, re.IGNORECASE)],
            "sources": sources,
            "followUps": answer.get("followUps", [])[:8],
        }
    return {"organic": organic[:10], "layout": layout, "ads": ads[:12], "ai": ai,
            "displayedQuery": payload.get("query"), "region": payload.get("region") or payload.get("lr")}


def media_report(payload, query, kind):
    entries = []
    for raw in payload["results"][:12]:
        row = dict(raw)
        if kind == "images":
            row["url"] = raw.get("sourceUrl")
        entry = search_result(row, query)
        entry["published"] = short_text(raw.get("publishedText"), 80)
        entry["duration"] = short_text(raw.get("durationText"), 32)
        if raw.get("width") and raw.get("height"):
            entry["size"] = f'{raw["width"]} × {raw["height"]}'
        entries.append(entry)
    return entries


def collect(api_key, group, engine, query, today):
    if group == "web":
        payload = jsonseo_get(api_key, engine, {
            "text": query, "pages": 1, "device": "desktop",
            "all": 1, "ai": 1, "ads": 1, **engine_parameters(engine),
            **({"noreask": 1} if engine == "yandex" else {"nfpr": 1} if engine == "google" else {}),
        }, timeout=300)
        return web_report(payload, query)
    if group in ("suggest", "images", "video"):
        parameters = engine_parameters(engine)
        if group == "suggest" and engine == "bing":
            parameters.pop("ll", None)
        params = {"text": query, **parameters}
        if group != "suggest":
            params["pages"] = 1
        payload = jsonseo_get(api_key, f"{engine}/{group}", params)
        if group == "suggest":
            return [short_text(term) for term in payload["results"][:12] if isinstance(term, str)]
        return media_report(payload, query, group)
    if group == "trend":
        weeks = impressions(api_key, query)
        this_week = today - timedelta(days=today.weekday())
        return [{"week": day.isoformat(), "impressions": count}
                for day, count in sorted(weeks.items()) if day < this_week][-60:]
    if group == "related":
        data = jsonseo_get(api_key, "wordstat", {"text": query, "region": MOSCOW})["results"]
        return {key: data[key][:12] for key in ("popular", "associations")}
    if group == "regions":
        rows = jsonseo_get(api_key, "wordstat/map", {"text": query, "map_type": "regions"})["results"]["rows"]
        return sorted(rows, key=lambda row: row.get("absolute", 0), reverse=True)[:12]
    if group == "frequency":
        return jsonseo_get(api_key, "wordstat/frequency", {
            "text": query, "region": MOSCOW, "device": engine, "kind": "exact",
        })["results"]["totalValue"]
    if group == "direct":
        return jsonseo_get(api_key, "direct", {
            "phrases": ",".join((GENERAL, BRAND, *THEMES.values())),
            "region": MOSCOW, "period": "month",
        })["results"]
    raise ValueError(f"Unknown report group: {group}")


def reports():
    yield from (("web", engine, query) for query in (GENERAL, QUESTION) for engine in ENGINES)
    yield "trend", "yandex", GENERAL
    yield "related", "yandex", GENERAL
    yield "regions", "yandex", BRAND
    yield "direct", "yandex", ""
    yield from (("suggest", engine, GENERAL) for engine in ENGINES)
    yield from (("frequency", device, GENERAL) for device in ("phone", "desktop", "tablet"))
    yield "related", "yandex", BRAND
    yield from ((kind, engine, BRAND) for kind in ("images", "video") for engine in ENGINES)


def main():
    api_key = os.environ.get("RINK_JSONSEO_KEY")
    if not api_key:
        print("Для расширенного SEO нужен ключ JSON SEO.")
        return 0
    snapshot = json.loads(EXTRAS_SNAPSHOT.read_text(encoding="utf-8")) if EXTRAS_SNAPSHOT.exists() else {}
    entries = {(row["group"], row["engine"], row["query"]): row for row in snapshot.get("reports", [])}
    today = datetime.now(ZoneInfo("Europe/Moscow")).date()
    week_start = (today - timedelta(days=today.weekday())).isoformat()
    manual = os.environ.get("RINK_SEO_MANUAL") == "1"
    tasks = [task for task in reports() if manual or entries.get(task, {}).get("collectedFor") != week_start]
    if not tasks:
        print("Расширенные SEO-данные за эту неделю уже опубликованы.")
        return 0
    try:
        available = min(MAX_COST, jsonseo_balance(api_key))
    except (URLError, TimeoutError, ValueError, AttributeError) as error:
        print(f"Не удалось проверить баланс ({type(error).__name__}).", file=sys.stderr)
        return 1

    planned = []
    # Fill missing reports first if the account cannot cover an entire refresh.
    for task in sorted(tasks, key=lambda task: task in entries):
        cost = SERP_COST if task[0] == "web" else JSONSEO_PAGE_COST
        if cost <= available:
            planned.append(task)
            available -= cost
    if not planned:
        print("Расширенный замер пропущен из-за остатка на балансе.")
        return 0
    print(f"Запланировано {len(planned)} из {len(tasks)} расширенных замеров.")
    success = 0
    with ThreadPoolExecutor(max_workers=4) as pool:
        pending = {pool.submit(collect, api_key, *task, today): task for task in planned}
        for job in as_completed(pending):
            group, engine, query = pending[job]
            try:
                data = job.result()
            except (URLError, TimeoutError, ValueError, TypeError, KeyError, AttributeError) as error:
                code = f" HTTP {error.code}" if hasattr(error, "code") else ""
                print(f"{group}/{engine} «{query}»: нет обновления ({type(error).__name__}{code}).", file=sys.stderr)
                continue
            entries[group, engine, query] = {
                "group": group,
                "engine": engine,
                "query": query,
                "checkedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                "collectedFor": week_start,
                "data": data,
            }
            success += 1
    if success:
        output = {"reports": [entries[task] for task in reports() if task in entries]}
        pending = EXTRAS_SNAPSHOT.with_suffix(".tmp")
        pending.write_text(json.dumps(output, ensure_ascii=False, indent=2, default=float) + "\n", encoding="utf-8")
        pending.replace(EXTRAS_SNAPSHOT)
    print(f"Успешно обновлено {success} из {len(planned)} расширенных замеров.")
    return int(not success)


if __name__ == "__main__":
    sys.exit(main())
