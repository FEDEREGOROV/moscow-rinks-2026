"""Save organic rankings for the four official rink websites in Moscow."""
import json
import os
import sys
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from urllib.error import URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen


SNAPSHOT = Path(__file__).resolve().parents[1] / "rink-search-ranks.json"
QUERIES = ("катков", "каток", "каток катков", "катков парк", "каток москва")
ENGINES = ("yandex", "google")
PAGES = 3
JSONSEO_PAGE_COST = Decimal("0.01")
JSONSEO_REGIONS = {"yandex": 213, "google": 1011969}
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


def jsonseo_get(api_key, endpoint, parameters=None, *, timeout=35):
    query_string = "?" + urlencode(parameters) if parameters else ""
    request = Request("https://jsonseo.ru/api/" + endpoint + query_string)
    request.add_unredirected_header("Authorization", "Bearer " + api_key)
    with urlopen(request, timeout=timeout) as response:
        payload = json.load(response, parse_float=Decimal)
    if not isinstance(payload, dict) or payload.get("error"):
        raise ValueError("JSON SEO вернул ошибку.")
    return payload


def jsonseo_balance(api_key):
    payload = jsonseo_get(api_key, "balance")
    balance = payload.get("balance")
    if payload.get("currency") != "RUB" or type(balance) not in (int, Decimal):
        raise ValueError("Не удалось прочитать баланс JSON SEO.")
    balance = Decimal(balance)
    if not balance.is_finite() or balance < 0:
        raise ValueError("Не удалось прочитать баланс JSON SEO.")
    return balance


def jsonseo_pages_left(api_key):
    return int(jsonseo_balance(api_key) // JSONSEO_PAGE_COST)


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
    return organic_results(payload.get("organic_results"), "link", "snippet")


def organic_results(results, url_field, snippet_field):
    if not isinstance(results, list) or not results:
        raise ValueError("В ответе нет обычных ссылок для замера.")
    entries = []
    for result in results:
        url = result.get(url_field)
        if isinstance(url, str):
            address = urlsplit(url)
            if address.scheme in ("https", "http") and address.hostname:
                entries.append({
                    "url": url,
                    "title": str(result.get("title") or "")[:250],
                    "snippet": str(result.get(snippet_field) or "")[:400],
                })
    if not entries:
        raise ValueError("В выдаче нет адресов результатов.")
    return entries


def scan(api_key, query, engine):
    entries = [entry for page in range(PAGES) for entry in search_page(api_key, query, engine, page)]
    return record_positions(entries, query)


def scan_jsonseo(api_key, query, engine):
    parameters = dict(text=query, region=JSONSEO_REGIONS[engine], pages=PAGES, device="desktop")
    if engine == "google":
        parameters.update(hl="ru", gl="ru", nfpr=1)
    else:
        parameters.update(noreask=1)
    payload = jsonseo_get(api_key, engine, parameters)
    displayed_query = payload.get("query")
    if not isinstance(displayed_query, str) or displayed_query.strip().casefold() != query.casefold():
        raise ValueError("Поисковик подменил текст запроса.")
    pages = payload.get("pages")
    if (type(pages) is not int or not 1 <= pages <= PAGES
            or payload.get("exhausted_reason") == "next_unresolvable"
            or (pages < PAGES and payload.get("exhausted") is not True)):
        raise ValueError("JSON SEO не вернул все доступные страницы.")
    return record_positions(organic_results(payload.get("results"), "url", "passage"), query)


def record_positions(entries, query):
    positions = {}
    for position, entry in enumerate(entries, start=1):
        url = entry["url"]
        rink = rink_for_url(url, query)
        if rink and rink not in positions:
            positions[rink] = {"position": position, "url": url}
    return {
        "checkedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "checkedResults": len(entries),
        "method": "automatic",
        "positions": positions,
        "topResults": entries[:10],
    }


def main():
    jsonseo_key = os.environ.get("RINK_JSONSEO_KEY")
    serpapi_key = os.environ.get("RINK_SERPAPI_KEY")
    if jsonseo_key:
        provider, key = "JSON SEO", jsonseo_key
        get_remaining, measure = jsonseo_pages_left, scan_jsonseo
    elif serpapi_key:
        provider, key = "SerpApi", serpapi_key
        get_remaining, measure = searches_left, scan
    else:
        print("Для автоматического замера подключите RINK_JSONSEO_KEY или RINK_SERPAPI_KEY.", file=sys.stderr)
        return 2
    try:
        remaining = get_remaining(key)
    except (URLError, TimeoutError, ValueError, AttributeError) as error:
        print(f"Не удалось проверить лимит {provider} ({type(error).__name__}).", file=sys.stderr)
        return 2
    required = len(QUERIES) * len(ENGINES) * PAGES
    if remaining < required:
        print(f"Замер пропущен. В {provider} осталось {remaining} из {required} нужных страниц.")
        return 0

    snapshot = json.loads(SNAPSHOT.read_text(encoding="utf-8"))
    queries = snapshot.setdefault("queryResults", {})
    failures = 0
    for query in QUERIES:
        for engine in ENGINES:
            try:
                result = measure(key, query, engine)
                measurements = queries.setdefault(query, {})
                previous = measurements.get(engine)
                if previous:
                    result["previous"] = {
                        field: value for field, value in previous.items()
                        if field not in ("previous", "topResults")
                    }
                measurements[engine] = result
            except (URLError, TimeoutError, ValueError, AttributeError) as error:
                # Provider errors may include a URL containing the credential.
                print(f"{engine}, «{query}»: замер не выполнен ({type(error).__name__}).", file=sys.stderr)
                failures += 1
    if failures < len(QUERIES) * len(ENGINES):
        pending = SNAPSHOT.with_suffix(".tmp")
        pending.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        pending.replace(SNAPSHOT)
    return int(bool(failures))


if __name__ == "__main__":
    sys.exit(main())
