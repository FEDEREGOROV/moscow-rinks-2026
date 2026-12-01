"""Publish offers found on named official operator pages.

This is a source snapshot, not an assertion that an undated offer is still valid.
Only pages in promotion-sources.json and same-host detail links are fetched.
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import time
import urllib.error
import urllib.parse
import urllib.request

from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / "promotion-sources.json"
OUTPUT = ROOT / "promotions-live.json"
PROMO = re.compile(r"акци|скидк|бесплат|льгот|промокод|спецпредлож|выгод|абонемент|тариф", re.I)
BENEFIT = re.compile(r"\d[\d\s]*(?:%|₽|руб)|бесплат|льгот|скидк", re.I)
MONTHS = {name: index for index, name in enumerate(
    ("января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"), 1
)}
SKIP_TITLES = re.compile(r"ваканс|контакт|публичная оферта|настро|персональн|^акции и события$", re.I)


def clean(value: str, limit: int = 480) -> str:
    return re.sub(r"\s+", " ", value.replace("\xa0", " ")).strip()[:limit]


def same_host(url: str, root_url: str) -> bool:
    host = urllib.parse.urlparse(url).hostname or ""
    root_host = urllib.parse.urlparse(root_url).hostname or ""
    return host.removeprefix("www.") == root_host.removeprefix("www.")


def canonical(url: str) -> str:
    parts = urllib.parse.urlsplit(url)
    return urllib.parse.urlunsplit((parts.scheme, parts.netloc, parts.path, "", ""))


def fetch(url: str) -> BeautifulSoup:
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; MarketOfferMonitor/1.0)"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=18) as response:
                if not same_host(response.url, url):
                    raise ValueError("Redirect outside official host")
                if "text/html" not in response.headers.get("Content-Type", ""):
                    raise ValueError("Not an HTML page")
                body = response.read(5_000_001)
                if len(body) > 5_000_000:
                    raise ValueError("Page too large")
            break
        except urllib.error.HTTPError as error:
            if attempt == 2 or error.code not in {500, 502, 503, 504}:
                raise
            time.sleep(attempt + 1)
    soup = BeautifulSoup(body, "html.parser")
    if not soup.find(["main", "article", "h1", "h2"]):
        raise ValueError("No readable page content")
    return soup


def readable(soup: BeautifulSoup) -> BeautifulSoup:
    content = BeautifulSoup(str(soup), "html.parser")
    for tag in content.select("script, style, nav, footer, form, noscript, svg, header"):
        tag.decompose()
    return content


def article_area(content: BeautifulSoup):
    return (content.select_one(".article__body, .detail.sale .content, .entry-content, .single-content, .page-content .column-with-space__right")
            or content.find("main") or content.find("article") or content)


def publication_year(soup: BeautifulSoup) -> int | None:
    for node in soup.select('meta[property="article:published_time"], time[datetime], .article__date, .topic__date, .news-date'):
        value = node.get('content') or node.get('datetime') or node.get_text(' ', strip=True)
        match = re.search(r'20\d{2}', value)
        if match:
            return int(match[0])
    return None


def date_end(text: str, reference_year: int | None = None) -> str | None:
    match = re.search(r"(?:до|по|заканчивается)\s+(\d{1,2})\.(\d{1,2})\.(20\d{2})", text, re.I)
    if match:
        day, month, year = map(int, match.groups())
    else:
        match = re.search(r"(?:до|по|заканчивается)\s+(\d{1,2})\s+([а-яё]+)(?:\s+(20\d{2}))?", text, re.I)
        if not match or match[2].lower() not in MONTHS:
            if not reference_year:
                return None
            dates = []
            for candidate in re.finditer(r"(?:\bс\b|\bв\b|\bи\b|,)\s+(\d{1,2})\s+([а-яё]+)", text[:1000], re.I):
                if candidate[2].lower() not in MONTHS:
                    continue
                try:
                    dates.append(datetime(reference_year, MONTHS[candidate[2].lower()], int(candidate[1])).date())
                except ValueError:
                    pass
            return max(dates).isoformat() if dates else None
        else:
            day, month, year = int(match[1]), MONTHS[match[2].lower()], int(match[3] or reference_year or 0)
            if not year:
                return None
    try:
        return datetime(year, month, day).date().isoformat()
    except ValueError:
        return None


def item(section: str, venue: str, source: str, origin: str, title: str, details: str, now: str, key: str = "") -> dict:
    identity = f"{section}|{venue}|{source}|{key}"
    offer_id = hashlib.sha256(identity.encode()).hexdigest()[:20]
    end = date_end(title + " " + details)
    return {
        "id": offer_id, "section": section, "venue": venue, "title": clean(title, 145),
        "details": clean(details, 420), "source": source, "origin": origin,
        "expiresOn": end, "state": "expired" if end and end < now[:10] else "on-page",
        "firstSeen": now, "lastSeen": now, "missingChecks": 0,
    }


def subject_ok(section: str, text: str) -> bool:
    if section == "tennis":
        return bool(re.search(r"теннис|сквош|падел|корт", text, re.I))
    if section == "aquaparks":
        return bool(re.search(r"аква|терм|водн|именин|семь|реб[её]н|малыш", text, re.I))
    if section == "rinks":
        return bool(re.search(r"каток|катани|коньк|л[её]д|сеанс|билет", text, re.I))
    return bool(re.search(r"стадион|арен|экскурс|матч|билет|абонемент", text, re.I))


def paragraphs(soup: BeautifulSoup, section: str) -> list[str]:
    content = readable(soup)
    container = article_area(content)
    lines = []
    for node in container.select("p, li, h2, h3, h4, div"):
        if node.name == "div" and node.find(["p", "li", "h2", "h3", "h4", "div"]):
            continue
        line = clean(node.get_text(" ", strip=True), 350)
        if (28 <= len(line) <= 350 and PROMO.search(line) and BENEFIT.search(line)
                and subject_ok(section, line) and not line.endswith("?")
                and not re.search(r"велопарков|актуальная информация по поводу|подробные условия.*(можно|уточн)", line, re.I)
                and (section != "bsa" or re.search(r"скидк|бесплат|льготн|кешб", line, re.I))
                and (section != "rinks" or re.search(r"\d\s*%|\d[\d\s]*₽|бесплатн|льготный тариф предусмотрен", line, re.I))):
            if line not in lines:
                lines.append(line)
    return lines[:12]


def discover(soup: BeautifulSoup, source: dict) -> list[str]:
    url = source["url"]
    mode = source["mode"]
    area = soup.find(id="active_actions") if "kva-kva.ru/actions/" in url else None
    area = area or soup.find("main") or soup
    urls = []
    for anchor in area.select("a[href]"):
        href = canonical(urllib.parse.urljoin(url, anchor["href"]))
        if not same_host(href, url) or href == canonical(url) or not href.startswith("https://"):
            continue
        path = urllib.parse.urlparse(href).path
        label = clean(anchor.get_text(" ", strip=True), 160)
        if mode == "hub":
            if not path.startswith(urllib.parse.urlparse(url).path) or SKIP_TITLES.search(label + " " + path):
                continue
        elif not (re.search(r"prom|akci|skid|action|sale|kupon", path, re.I) or (PROMO.search(label) and BENEFIT.search(label))):
            continue
        if href not in urls:
            urls.append(href)
    return urls[:24]


def article_offer(soup: BeautifulSoup, source: dict, url: str, now: str) -> dict | None:
    content = readable(soup)
    main = article_area(content)
    title_node = content.find("h1")
    title = clean(title_node.get_text(" ", strip=True) if title_node else "", 145)
    if not title or SKIP_TITLES.search(title):
        return None
    if source["section"] == "tennis" and not re.search(r"теннис|сквош|падел|корт", title, re.I):
        return None
    body = clean(main.get_text(" ", strip=True), 8000)
    if not subject_ok(source["section"], title + " " + body) or not (PROMO.search(title) or (PROMO.search(body) and BENEFIT.search(body))):
        return None
    lines = paragraphs(soup, source["section"])
    details = " ".join(lines[:3]) or clean(body.replace(title, "", 1), 420)
    if not details:
        return None
    offer = item(source["section"], source["venue"], url, source["url"], title, details, now)
    end = date_end(body, publication_year(soup))
    if end:
        offer["expiresOn"] = end
        offer["state"] = "expired" if end < now[:10] else "on-page"
    return offer


def inline_offers(soup: BeautifulSoup, source: dict, now: str) -> list[dict]:
    if source["mode"] == "moreon":
        found = []
        for slide in soup.select(".promotions-slide"):
            name = slide.select_one(".popUp-promotions_name")
            body = slide.select_one(".popUp-promotions_text")
            title = clean(name.get_text(" ", strip=True) if name else "", 145)
            full_details = body.get_text(" ", strip=True) if body else ""
            details = clean(full_details, 420)
            if (title and details and BENEFIT.search(title + " " + details)
                    and not re.search(r"фитнес|парков|банкет|детск.*центр|клубной карт|ресторан", title, re.I)
                    and re.search(r"аква|терм|водн", title + " " + details[:120], re.I)):
                key = hashlib.sha256(title.casefold().encode()).hexdigest()[:12]
                offer = item(source["section"], source["venue"], source["url"], source["url"], title, details, now, key)
                end = date_end(full_details)
                if end:
                    offer["expiresOn"] = end
                    offer["state"] = "expired" if end < now[:10] else "on-page"
                found.append(offer)
        return found
    if source["mode"] == "hub":
        return []
    found = []
    for line in paragraphs(soup, source["section"]):
        key = hashlib.sha256(line[:70].casefold().encode()).hexdigest()[:12]
        found.append(item(source["section"], source["venue"], source["url"], source["url"], clean(line, 105), line, now, key))
    return found


def update(previous: dict, found: list[dict], successful: set[str], failed_details: set[str], now: str) -> dict:
    old = {entry["id"]: entry for entry in previous.get("items", [])}
    result = {}
    for current in found:
        prior = old.get(current["id"])
        if prior:
            current["firstSeen"] = prior["firstSeen"]
        result[current["id"]] = current
    for offer_id, prior in old.items():
        if offer_id in result:
            continue
        keep = dict(prior)
        if prior.get("expiresOn") and prior["expiresOn"] < now[:10]:
            keep["state"] = "expired"
        elif prior["origin"] in successful and prior["source"] not in failed_details:
            keep["missingChecks"] = prior.get("missingChecks", 0) + 1
            keep["state"] = "removed" if keep["missingChecks"] >= 2 else "unconfirmed"
        else:
            keep["state"] = "unavailable"
        result[offer_id] = keep
    return {"checkedAt": now, "items": sorted(result.values(), key=lambda x: (x["section"], x["venue"], x["title"], x["id"]))}


def main() -> None:
    sources = json.loads(CONFIG.read_text())
    previous = json.loads(OUTPUT.read_text()) if OUTPUT.exists() else {"items": []}
    now = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    successful: set[str] = set()
    failed_details: set[str] = set()
    found: list[dict] = []
    detail_jobs = []
    with ThreadPoolExecutor(max_workers=8) as pool:
        roots = {pool.submit(fetch, source["url"]): source for source in sources}
        for future in as_completed(roots):
            source = roots[future]
            try:
                soup = future.result()
                successful.add(source["url"])
                found.extend(inline_offers(soup, source, now))
                for url in discover(soup, source):
                    detail_jobs.append((source, url))
            except Exception as error:
                print(f"Unavailable: {source['url']}: {error}")
        details = {pool.submit(fetch, url): (source, url) for source, url in detail_jobs}
        for future in as_completed(details):
            source, url = details[future]
            try:
                offer = article_offer(future.result(), source, url, now)
                if offer:
                    found.append(offer)
            except Exception as error:
                failed_details.add(url)
                print(f"Unavailable detail: {url}: {error}")
    if not successful:
        raise RuntimeError("No official promotion source could be checked")
    snapshot = update(previous, found, successful, failed_details, now)
    snapshot["sources"] = [{
        "section": source["section"], "venue": source["venue"], "url": source["url"],
        "status": "checked" if source["url"] in successful else "unavailable"
    } for source in sources]
    OUTPUT.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n")
    print(f"Checked {len(successful)}/{len(sources)} sources; {len(found)} offers on official pages; {len(snapshot['items'])} total records")


if __name__ == "__main__":
    main()
