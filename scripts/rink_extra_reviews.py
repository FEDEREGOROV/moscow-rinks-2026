"""Collect dates, ratings and links from public review listings."""

import json
import re
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from hashlib import sha256
from time import sleep
from urllib.error import HTTPError
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo


HOSTS = {"afisha": {"afisha.yandex.ru"}, "otzovik": {"otzovik.com", "www.otzovik.com"}}
AFISHA_LISTINGS = {
    "rink": ("rinks/katok-v-luzhnikakh", "5e0a0cc14868080061533cbd"),
    "gorky": ("rinks/katok-park-gorkogo", "5fb7735670c6840079f35c12"),
    "vdnh": ("rinks/katok-na-vdnkh", "56544c41685ae06166106da0"),
    "gum": ("kids/gum-katok", "5666ed99ca15c745f863905c"),
}
OTZOVIK_LISTINGS = {
    "rink": "katok_luzhniki_russia_moscow",
    "gorky": "katok_v_centralnom_parke_kulturi_i_otdiha_imeni_gorkogo_russia_moscow",
    "vdnh": "katok_na_vdnh_russia_moscow",
    "gum": "katok_na_krasnoy_ploschadi_russia_moscow",
}
UPDATE_INTERVAL_DAYS = {"afisha": 1, "otzovik": 7}
MOSCOW = ZoneInfo("Europe/Moscow")
MAX_PAGE_BYTES = 5 * 1024 * 1024
MAX_PAGES = 30
retry_after = {}


def read_page(url, provider):
    from bs4 import BeautifulSoup

    request = Request(url, headers={
        "User-Agent": "Mozilla/5.0",
        "Accept": "text/html",
        "Accept-Language": "ru-RU,ru;q=0.9",
    })
    try:
        with urlopen(request, timeout=15) as response:
            original, final = urlsplit(url), urlsplit(response.geturl())
            if final.scheme != "https" or final.netloc not in HOSTS[provider] or final.path != original.path:
                raise ValueError("Unexpected review listing")
            data = response.read(MAX_PAGE_BYTES + 1)
    except HTTPError as error:
        value = error.headers.get("Retry-After")
        if value or error.code == 429:
            now = datetime.now(timezone.utc)
            try:
                if value and value.isdigit():
                    resume = now + timedelta(seconds=int(value))
                else:
                    resume = parsedate_to_datetime(value)
                    if resume.tzinfo is None:
                        resume = resume.replace(tzinfo=timezone.utc)
            except (TypeError, ValueError, OverflowError):
                resume = now + timedelta(minutes=5)
            retry_after[provider] = resume
        raise
    if len(data) > MAX_PAGE_BYTES:
        raise ValueError("Review page exceeds size limit")
    return BeautifulSoup(data, "html.parser")


def afisha_page(page, event_id, page_number, url):
    marker = "window['__APOLLO_STATE__']"
    script = next((node.string for node in page.find_all("script")
                   if (node.string or "").startswith(marker)), None)
    if not script:
        raise ValueError("Afisha reviews are unavailable")
    state, _ = json.JSONDecoder().raw_decode(script.split("=", 1)[1].lstrip())
    for key, block in state["ROOT_QUERY"].items():
        if key.startswith("eventComments:"):
            query = json.loads(key.partition(":")[2])
            if query["id"] == event_id and query["page"] == page_number:
                break
    else:
        raise ValueError("Afisha listing or page mismatch")

    paging = block["paging"]
    if paging["page"] != page_number or not 0 <= paging["pageCount"] <= MAX_PAGES:
        raise ValueError("Unexpected Afisha pagination")
    rows = []
    for review in block["items"]:
        if review["status"] != "approved":
            continue
        published = datetime.fromisoformat(review["published"])
        if published.tzinfo is None:
            published = published.replace(tzinfo=MOSCOW)
        author = (review.get("author") or {}).get("name") or "Без имени"
        review_id = sha256(f"{event_id}\n{review['published']}\n{author}".encode()).hexdigest()[:24]
        rows.append({"review_id": review_id, "author": author, "rating": review["rating"],
                     "date": published.isoformat(), "text": "", "url": url})
    return rows, paging["total"], [f"{url.split('?')[0]}?page={i}" for i in range(2, paging["pageCount"] + 1)]


def otzovik_page(page, listing_url):
    expected = page.select_one('[itemprop="reviewCount"][content]')
    if expected is None:
        raise ValueError("Otzovik reviews are unavailable")
    rows = []
    for review in page.select('.item[itemprop="review"]'):
        link = review.select_one('link[itemprop="url"][href]')["href"]
        parsed = urlsplit(link)
        match = re.fullmatch(r"/review_(\d+)\.html", parsed.path)
        if parsed.scheme != "https" or parsed.netloc not in HOSTS["otzovik"] or not match:
            raise ValueError("Unexpected Otzovik review link")
        author = review.select_one('[itemprop="author"] [itemprop="name"]')
        rows.append({"review_id": match[1], "author": (author.get_text(strip=True) if author else "") or "Без имени",
                     "rating": int(review.select_one('[itemprop="ratingValue"]')["content"]),
                     "date": review.select_one('[itemprop="datePublished"]')["content"],
                     "text": "", "url": link})
    path = urlsplit(listing_url).path
    pages = []
    for anchor in page.select("a[href]"):
        match = re.fullmatch(re.escape(path) + r"(\d+)/", anchor["href"])
        if match and 2 <= int(match[1]) <= MAX_PAGES:
            pages.append(urljoin(listing_url, anchor["href"]))
    return rows, int(expected["content"]), pages


def collect_reviews(venue, provider):
    if provider == "afisha":
        path, event_id = AFISHA_LISTINGS[venue]
        first_url = f"https://afisha.yandex.ru/moscow/{path}/reviews"
    else:
        first_url = f"https://otzovik.com/reviews/{OTZOVIK_LISTINGS[venue]}/"

    def read(url):
        page = read_page(url, provider)
        if provider == "afisha":
            page_number = int(urlsplit(url).query.removeprefix("page=") or "1")
            return afisha_page(page, event_id, page_number, url)
        return otzovik_page(page, first_url)

    first_rows, expected, pages = read(first_url)
    rows = {row["review_id"]: row for row in first_rows}
    pending = list(dict.fromkeys(pages))
    visited = {first_url, *pending}
    while pending:
        url = pending.pop(0)
        sleep(2)
        try:
            page_rows, _, more = read(url)
        except (OSError, ValueError, TypeError, KeyError) as error:
            print(f"{provider}: {url} ({error})")
            if provider in retry_after:
                break
            continue
        rows.update((row["review_id"], row) for row in page_rows)
        for link in more:
            if link not in visited:
                visited.add(link)
                pending.append(link)
    return list(rows.values()), expected
