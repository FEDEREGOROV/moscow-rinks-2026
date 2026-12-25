"""Save organic rankings for the four official rink websites in Moscow."""
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import urlopen


SNAPSHOT = Path(__file__).resolve().parents[1] / "rink-search-ranks.json"
QUERIES = ("катков", "каток", "каток катков", "катков парк", "каток москва")
ENGINES = ("yandex", "google")
PAGES = 3
RINK_PAGES = {
    "luzhniki": (
        ("katok.luzhniki.ru", "/"),
        ("luzhniki.ru", "/objects/multimedijnyj-katok-v-luzhnikah"),
    ),
    "gorky": (("parkgorkogo.ru", "/rinks"),),
    "vdnh": (("vdnh.ru", "/katok"), ("katok.vdnh.ru", "/")),
    "gum": (("gum-katok.ru", "/"),),
}


def rink_for_url(url, query):
    address = urlsplit(url)
    domain = (address.hostname or "").removeprefix("www.")
    path = address.path or "/"
    if query == "каток москва" and domain == "parkgorkogo.ru" and path == "/":
        return "gorky"
    for rink, pages in RINK_PAGES.items():
        for official_domain, prefix in pages:
            if domain == official_domain and (
                prefix == "/" or path == prefix or path.startswith(prefix + "/")
            ):
                return rink
    return None


def searches_left(api_key):
    address = "https://serpapi.com/account.json?" + urlencode({"api_key": api_key})
    with urlopen(address, timeout=18) as response:
        remaining = json.load(response).get("total_searches_left")
    if type(remaining) is not int or remaining < 0:
        raise ValueError("Не удалось прочитать остаток запросов.")
    return remaining


def search_page(api_key, query, engine, page):
    if engine == "yandex":
        parameters = dict(text=query, lang="ru", yandex_domain="yandex.ru", lr=213, p=page)
    else:
        parameters = dict(q=query, hl="ru", gl="ru", location="Moscow,Moscow,Russia", nfpr=1, start=10 * page)
    parameters.update(engine=engine, device="desktop", api_key=api_key)
    address = "https://serpapi.com/search.json?" + urlencode(parameters)
    with urlopen(address, timeout=18) as response:
        payload = json.load(response)
    if payload.get("search_metadata", {}).get("status") != "Success":
        raise ValueError("Поисковик не вернул готовую выдачу.")
    displayed_query = payload.get("search_information", {}).get("query_displayed")
    if displayed_query and displayed_query.strip().casefold() != query.casefold():
        raise ValueError("Поисковик подменил текст запроса.")
    results = payload.get("organic_results")
    if not results or not isinstance(results, list):
        raise ValueError("В ответе нет обычных ссылок для замера.")
    links = []
    for result in results:
        link = result.get("link")
        if not isinstance(link, str):
            continue
        address = urlsplit(link)
        if address.scheme in ("https", "http") and address.hostname:
            links.append(link)
    if not links:
        raise ValueError("В выдаче нет адресов результатов.")
    return links


def scan(api_key, query, engine):
    positions = {}
    checked = 0
    for page in range(PAGES):
        for url in search_page(api_key, query, engine, page):
            checked += 1
            rink = rink_for_url(url, query)
            if rink and rink not in positions:
                positions[rink] = {"position": checked, "url": url}
    return {
        "checkedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "checkedResults": checked,
        "method": "automatic",
        "positions": positions,
    }


def main():
    key = os.environ.get("RINK_SERPAPI_KEY")
    if not key:
        print("Для автоматического замера подключите ключ SerpApi в RINK_SERPAPI_KEY.", file=sys.stderr)
        return 2
    try:
        remaining = searches_left(key)
    except (URLError, TimeoutError, ValueError, AttributeError) as error:
        print(f"Не удалось проверить лимит SerpApi ({type(error).__name__}).", file=sys.stderr)
        return 2
    required = len(QUERIES) * len(ENGINES) * PAGES
    if remaining < required:
        print(f"Замер пропущен. В SerpApi осталось {remaining} из {required} нужных запросов.")
        return 0

    snapshot = json.loads(SNAPSHOT.read_text(encoding="utf-8"))
    queries = snapshot.setdefault("queryResults", {})
    failures = 0
    for query in QUERIES:
        for engine in ENGINES:
            try:
                result = scan(key, query, engine)
                measurements = queries.setdefault(query, {})
                previous = measurements.get(engine)
                if previous:
                    result["previous"] = {field: value for field, value in previous.items() if field != "previous"}
                measurements[engine] = result
            except (URLError, TimeoutError, ValueError, AttributeError) as error:
                # The request URL contains the credential. Never log the exception message.
                print(f"{engine}, «{query}»: замер не выполнен ({type(error).__name__}).", file=sys.stderr)
                failures += 1
    if failures < len(QUERIES) * len(ENGINES):
        pending = SNAPSHOT.with_suffix(".tmp")
        pending.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        pending.replace(SNAPSHOT)
    return int(bool(failures))


if __name__ == "__main__":
    sys.exit(main())
