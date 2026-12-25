"""Publish comparable weekly Moscow demand from Yandex Wordstat."""
import json
import os
import sys
from datetime import date, datetime, timedelta, timezone
from urllib.error import URLError
from zoneinfo import ZoneInfo

from update_rink_search_ranks import JSONSEO_REGIONS, QUERIES, SNAPSHOT, jsonseo_get, jsonseo_pages_left


DEMAND_SNAPSHOT = SNAPSHOT.with_name("rink-seo-demand.json")
THEMES = {
    "Билеты": "билеты на каток",
    "Цены": "каток цена",
    "Расписание": "расписание катков",
    "Катки рядом": "каток рядом",
}
WEEK = timedelta(days=7)
YEAR = WEEK * 52


def impressions(api_key, query):
    payload = jsonseo_get(api_key, "wordstat/dynamics", {
        "text": query,
        "region": JSONSEO_REGIONS["yandex"],
        "graph_type": "week",
    })
    weeks = {}
    for row in payload["results"]["dynamics"]:
        count = row["absolute"]
        if type(count) is int and count >= 0:
            day = date.fromisoformat(row["date"])
            weeks[day - timedelta(days=day.weekday())] = count
    if not weeks:
        raise ValueError("Вордстат не вернул недельных данных.")
    return weeks


def main():
    api_key = os.environ.get("RINK_JSONSEO_KEY")
    if not api_key:
        print("Для обновления спроса нужен ключ JSON SEO.")
        return 0

    today = datetime.now(ZoneInfo("Europe/Moscow")).date()
    last_complete = today - timedelta(days=today.weekday()) - WEEK
    previous = json.loads(DEMAND_SNAPSHOT.read_text(encoding="utf-8")) if DEMAND_SNAPSHOT.exists() else {}
    queries = (*THEMES.values(), *QUERIES)
    if previous.get("weekStart") == last_complete.isoformat() and all(
        previous.get("queries", {}).get(query, {}).get("current") is not None for query in queries
    ):
        print("Последняя полная неделя уже опубликована.")
        return 0

    try:
        if jsonseo_pages_left(api_key) < len(queries):
            print("На балансе JSON SEO недостаточно средств для обновления спроса.")
            return 0
    except (URLError, TimeoutError, ValueError, AttributeError) as error:
        print(f"Не удалось проверить баланс ({type(error).__name__}).", file=sys.stderr)
        return 1

    series = {}
    for query in queries:
        try:
            series[query] = impressions(api_key, query)
        except (URLError, TimeoutError, ValueError, TypeError, KeyError) as error:
            print(f"Вордстат, «{query}»: нет обновления ({type(error).__name__}).", file=sys.stderr)
    complete_dates = {day for weeks in series.values() for day in weeks if day <= last_complete}
    if not complete_dates:
        return 1

    # Keep one date across the table and prefer the most recent date with full coverage.
    week_start = max(complete_dates, key=lambda day: (sum(day in weeks for weeks in series.values()), day))
    if previous.get("weekStart", "") > week_start.isoformat():
        return 0
    values = {}
    for query in queries:
        weeks = series.get(query, {})
        current = weeks.get(week_start)
        if current is None and previous.get("weekStart") == week_start.isoformat() and query in previous.get("queries", {}):
            values[query] = previous["queries"][query]
        else:
            values[query] = {
                "current": current,
                "previous": weeks.get(week_start - WEEK) if current is not None else None,
                "yearAgo": weeks.get(week_start - YEAR) if current is not None else None,
            }

    snapshot = {
        "weekStart": week_start.isoformat(),
        "weekEnd": (week_start + WEEK - timedelta(days=1)).isoformat(),
        "checkedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "themes": THEMES,
        "queries": values,
    }
    pending = DEMAND_SNAPSHOT.with_suffix(".tmp")
    pending.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    pending.replace(DEMAND_SNAPSHOT)
    print(f"Опубликованы показы за неделю с {week_start} ({len(series)} из {len(queries)} фраз).")
    return int(len(series) < len(queries))


if __name__ == "__main__":
    sys.exit(main())
