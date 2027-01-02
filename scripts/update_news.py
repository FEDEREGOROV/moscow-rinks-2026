#!/usr/bin/env python3
"""Собирает новости с сайтов «Лужников» и из открытых RSS-лент."""

from __future__ import annotations

import argparse
import base64
import gzip
import hashlib
import html
import json
import re
import socket
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from http.client import HTTPException
from html.parser import HTMLParser
from itertools import chain, islice
from pathlib import Path
from statistics import median
from functools import lru_cache
from threading import Event, Lock
from bs4 import BeautifulSoup

if __package__:
    from . import max_news
    from .export_rink_mentions import COMPETITOR_TOPICS, rink_mentions
    from .news_sentiment import classify_sentiment
    from .news_store import load_snapshot, save_snapshot
    from .sport_district_news import luzhniki_sentiment_text, platform_for as sport_district_platform
else:
    import max_news
    from export_rink_mentions import COMPETITOR_TOPICS, rink_mentions
    from news_sentiment import classify_sentiment
    from news_store import load_snapshot, save_snapshot
    from sport_district_news import luzhniki_sentiment_text, platform_for as sport_district_platform


OUTPUT = Path(__file__).resolve().parents[1] / "news-data.json"
DATABASE = OUTPUT.parent / ".news-store" / "news.sqlite3.gz"
GOOGLE_RSS = "https://news.google.com/rss/search"
RINK_WORD = re.compile(
    r"\b(?:кат(?:ок|ка|ку|ке|ки|ков|кам|ками|ках|ком)|"
    r"л[её]дов\w+\s+площадк\w*|(?:массов\w+|л[её]дов\w+)\s+катани\w*|"
    r"(?:поката(?:ться|емся)|ката(?:ться|ни\w*))\s+на\s+коньк\w*|"
    r"катани\w*\s+на\s+льду|залив\w*\s+(?:искусственн\w*\s+)?л[её]д)\b",
    re.I,
)
LUZHNIKI_WORD = re.compile(r"(?<!\w)лужник\w*", re.I)
OBJECT_WORDS = {
    "aquaparks": re.compile(
        r"\b(?:аква[\s-]?(?:парк|комплекс)\w*|водн\w+\s+парк\w*|"
        r"парк\w*\s+водных\s+развлечени\w*|мореон\w*|кариби[яиюе]|ква[\s‑–—-]+ква|"
        r"аква[\s‑–—-]+лужник\w*|бассейн\w*(?:\s+\w+){0,3}\s+(?:в\s+)?лужник\w*)\b",
        re.I,
    ),
    "bsa": re.compile(
        r"\b(?:(?:спортивн\w+|футбольн\w+|ледов\w+)\s+арен\w*|бса[\s«\"]+лужник\w*|"
        r"стадион\w*|(?:лукойл|вэб|ржд|втб|открытие)[\s‑–—-]+арен\w*|арен\w+\s+цска)\b",
        re.I,
    ),
    "tennis": re.compile(
        r"\b(?:теннис\w*|(?:открыт\w*|крыт\w*|грунтов\w*)\s+корт\w*|"
        r"спортвсегда[\s«\"]+янтар[ьяею]|нтц[^.!?\n]{0,30}самаранч\w*)\b", re.I,
    ),
    "excursions": re.compile(
        r"\b(?:экскурс(?:и\w*|овод\w*)|(?:прогулк\w*|тур\w*)\s+с\s+гид\w*|"
        r"(?:тур\w*|прогулк\w*)\s+по\s+(?:стадион\w*|арен\w*|закулись\w*))\b", re.I,
    ),
}
TABLE_TENNIS = re.compile(r"\bнастольн\w+\s+теннис\w*\b", re.I)
FEED_NAMES = {
    "luzhniki": "Лужники", "rinks": "катки", "aquaparks": "аквапарки",
    "bsa": "арены и стадионы", "tennis": "теннис", "excursions": "экскурсии",
    "rink-gorky": "каток Парка Горького", "rink-vdnh": "каток на ВДНХ", "rink-gum": "ГУМ-каток",
}
PUBLISHER_FEEDS = (
    ("Москва 24", "https://www.m24.ru/", "https://www.m24.ru/rss.xml"),
    ("РИА Новости", "https://ria.ru/", "https://ria.ru/export/rss2/index.xml"),
    ("Российская газета", "https://rg.ru/", "https://rg.ru/xml/index.xml"),
    ("Агентство «Москва»", "https://www.mskagency.ru/", "https://www.mskagency.ru/rss/index.rss"),
    ("Агентство «Москва»: общество", "https://www.mskagency.ru/", "https://www.mskagency.ru/rss/society.rss"),
    ("Агентство «Москва»: культура", "https://www.mskagency.ru/", "https://www.mskagency.ru/rss/culture.rss"),
    ("Ведомости", "https://www.vedomosti.ru/", "https://www.vedomosti.ru/rss/news"),
    ("Коммерсантъ", "https://www.kommersant.ru/", "https://www.kommersant.ru/rss/news.xml"),
    ("РБК", "https://www.rbc.ru/", "https://rssexport.rbc.ru/rbcnews/news/30/full.rss"),
    ("Вечерняя Москва", "https://vm.ru/", "https://vm.ru/rss"),
    ("РИАМО", "https://riamo.ru/", "https://riamo.ru/rss/"),
    ("Московский комсомолец", "https://www.mk.ru/", "https://www.mk.ru/rss/index.xml"),
    ("360.ru", "https://360.ru/", "https://360.ru/rss/"),
    ("Известия", "https://iz.ru/", "https://iz.ru/xml/rss/all.xml"),
    ("ТАСС", "https://tass.ru/", "https://tass.ru/rss/v2.xml"),
    ("Интерфакс", "https://www.interfax.ru/", "https://www.interfax.ru/rss.asp"),
    ("Лента.ру", "https://lenta.ru/", "https://lenta.ru/rss"),
    ("Москвич Mag", "https://moskvichmag.ru/", "https://moskvichmag.ru/feed/"),
    ("Московская правда", "https://mospravda.ru/", "https://mospravda.ru/feed/"),
    ("Московские новости", "https://msknovosti.ru/", "https://msknovosti.ru/feed/"),
    ("Мой район", "https://mr.moscow/", "https://mr.moscow/feed/"),
    ("Типичная Москва", "https://typical-moscow.ru/", "https://typical-moscow.ru/feed/"),
)
ADDITIONAL_PUBLISHERS = tuple(
    (row["name"], row["site"], row["url"], row["kind"])
    for row in json.loads((OUTPUT.parent / "news-publisher-sources.json").read_text())
)
NEWS_SITEMAP_NS = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9", "n": "http://www.google.com/schemas/sitemap-news/0.9"}
ATOM_NS = "{http://www.w3.org/2005/Atom}"
DZEN_PUBLICATION_PATH = re.compile(r"/(?:a|b|shorts|video/watch)/[a-zA-Z0-9_-]+/?\Z")
GOOGLE_QUERIES = (
    ("Лужники when:30d", "luzhniki"),
    ("каток when:30d", "rinks"),
    ("катки when:30d", "rinks"),
    ("каток Москва when:30d", "rinks"),
    ("катки Москва when:30d", "rinks"),
    ("ледовая площадка Москва when:30d", "rinks"),
    ("каток Лужники when:30d", "rinks"),
    ("каток Парк Горького when:30d", "rinks"),
    ("каток ВДНХ when:30d", "rinks"),
    ("ГУМ-каток when:30d", "rinks"),
    ("аквапарк when:30d", "aquaparks"),
    ("аквакомплекс when:30d", "aquaparks"),
    ("стадион when:30d", "bsa"),
    ("спортивная арена when:30d", "bsa"),
    ("теннис when:30d", "tennis"),
    ("теннисные корты when:30d", "tennis"),
    ("экскурсии Москва when:30d", "excursions"),
    ("экскурсии Лужники when:30d", "excursions"),
)
NON_NEWS_HOSTS = {"kudamoscow.ru"}
COLLECTION_WINDOW_SECONDS = 150 * 60
FULL_COLLECTION_WINDOW_SECONDS = 300 * 60
INCREMENTAL_WINDOW_SECONDS = 35 * 60
TELEGRAM_OVERLAP = timedelta(hours=6)
OFFICIAL_SITEMAPS = (
    ("Лужники", "https://www.luzhniki.ru/", "https://www.luzhniki.ru/sitemap.xml"),
    ("Аквакомплекс «Лужники»", "https://aqua.luzhniki.ru/", "https://aqua.luzhniki.ru/sitemap.xml"),
)
TELEGRAM_CATALOG = json.loads((OUTPUT.parent / "news-telegram-sources.json").read_text())
TELEGRAM_CHANNELS = tuple(
    (f'{row["name"]} · Telegram @{row["handle"]}', row["handle"])
    for row in TELEGRAM_CATALOG
)
TELEGRAM_CHANNEL_IDS = {row["handle"].casefold(): row["channelId"] for row in TELEGRAM_CATALOG if "channelId" in row}
VK_CATALOG = json.loads((OUTPUT.parent / "news-vk-sources.json").read_text())
VK_COMMUNITIES = tuple(
    (f'{row["name"]} · VK @{row["handle"]}', row["handle"])
    for row in VK_CATALOG
)
VK_GROUP_IDS = {row["handle"].casefold(): row["groupId"] for row in VK_CATALOG if "groupId" in row}
INSTAGRAM_CATALOG = json.loads((OUTPUT.parent / "news-instagram-sources.json").read_text())
INSTAGRAM_PROFILES = tuple(
    (row["name"], row["handle"])
    for row in INSTAGRAM_CATALOG
)
INSTAGRAM_PAGE_IDS = {row["handle"].casefold(): row["profileId"] for row in INSTAGRAM_CATALOG if "profileId" in row}
MAX_CATALOG_PATH = OUTPUT.parent / "max-channel-catalogue.json"
MAX_CATALOG = json.loads(MAX_CATALOG_PATH.read_text()) if MAX_CATALOG_PATH.exists() else []
MAX_CHANNELS = tuple((row["name"], row["handle"]) for row in MAX_CATALOG)
MAX_CHANNEL_IDS = {row["handle"].casefold(): row["channelId"] for row in MAX_CATALOG if "channelId" in row}
INSTAGRAM_BASE = "https://www.instagram.com"
INSTAGRAM_CONTEXT = re.compile(r'"contextJSON"\s*:\s*')
INSTAGRAM_SHORTCODE = re.compile(r"[A-Za-z0-9_-]+\Z")
INSTAGRAM_HOSTS = {"instagram.com", "www.instagram.com"}
INSTAGRAM_POST_PATH = re.compile(r"/(p|reels?|tv)/([A-Za-z0-9_-]+)/?")
INSTAGRAM_LUZHNIKI_WORD = re.compile(r"(?<!\w)лужник(?:и|ах|ам|ами|ов)(?!\w)", re.I)
INSTAGRAM_LUZHNIKI_ALIASES = {
    "luzhniki": "Лужники",
    "luzhnikiarena": "спортивная арена Лужники",
    "лужникиарена": "спортивная арена Лужники",
    "бсалужники": "БСА Лужники",
    "стадионлужники": "стадион Лужники",
    "олимпийскийкомплекслужники": "Лужники",
    "катоклужники": "каток Лужники",
    "каток_лужники": "каток Лужники",
    "лужники_каток": "Лужники каток",
    "лужники_москва": "Лужники",
    "лужникимосква": "Лужники",
    "катоквлужниках": "каток в Лужниках",
    "лужникикаток": "Лужники каток",
    "luzhnikiskatingrink": "каток Лужники",
    "аквалужники": "аквакомплекс Лужники",
    "aqualuzhniki": "аквакомплекс Лужники",
    "теннислужники": "теннис Лужники",
    "tennisluzhniki": "теннис Лужники",
    "экскурсиивлужниках": "экскурсии в Лужниках",
}
INSTAGRAM_LUZHNIKI_ALIASES_PATTERN = re.compile(
    r"(?<!\w)(?:" + "|".join(map(re.escape, INSTAGRAM_LUZHNIKI_ALIASES)) + r")(?!\w)", re.I
)
GLOBAL_SIGN_INTERMEDIATE = "https://secure.globalsign.com/cacert/gsgccr46ovtlsca2025.crt"
GLOBAL_SIGN_SHA256 = "d160e2de4e56cb10b66c1cb0adcb79cf93c78dcd9db30c2018220262c04063f9"


@lru_cache(maxsize=1)
def luzhniki_tls_context() -> ssl.SSLContext:
    # Supply the operator's published intermediate; keep certificate validation enabled.
    der = urllib.request.urlopen(GLOBAL_SIGN_INTERMEDIATE, timeout=12).read()
    if hashlib.sha256(der).hexdigest() != GLOBAL_SIGN_SHA256:
        raise ValueError("Изменился сертификат GlobalSign; нужна проверка цепочки")
    context = ssl.create_default_context()
    context.load_verify_locations(cadata=ssl.DER_cert_to_PEM_cert(der))
    return context


def clean_text(value: str | None) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]*>", "", value or ""))).strip()


def article_text(title: str, summary: str) -> str:
    if not summary:
        return title
    if summary.casefold().startswith(title.casefold()):
        return summary
    return f"{title}. {summary}"


def https_url(value: str | None) -> str | None:
    if not value:
        return None
    parsed = urllib.parse.urlparse(value.strip())
    return value.strip() if parsed.scheme == "https" and parsed.netloc else None


def fetch(url: str, *, validators=None, response_validators=None, timeout=20, attempts=3) -> bytes:
    hostname = urllib.parse.urlparse(url).hostname or ""
    headers = {"User-Agent": "Mozilla/5.0", "Accept": "application/rss+xml, application/xml, text/xml, */*"}
    social_host = hostname in {"t.me", "vk.ru", "dzen.ru"}
    if social_host:
        headers["Accept-Encoding"] = "gzip"
    if validators:
        headers.update({"If-" + ("None-Match" if name == "ETag" else "Modified-Since"): value
                        for name, value in validators.items() if name in {"ETag", "Last-Modified"}})
    request = urllib.request.Request(url, headers=headers)
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                if response_validators is not None:
                    response_validators.clear()
                    response_validators.update(
                        (name, value) for name in ("ETag", "Last-Modified")
                        if (value := response.headers.get(name)) and len(value) <= 256 and "\r" not in value and "\n" not in value
                    )
                if social_host and response.headers.get("Content-Encoding") == "gzip":
                    with gzip.GzipFile(fileobj=response) as body:
                        return body.read(4_000_000 if hostname == "dzen.ru" else 2_000_000)
                return response.read(4_000_000 if hostname == "dzen.ru" else 2_000_000)
        except urllib.error.HTTPError as error:
            transient = error.code in (408, 429, 500, 502, 503, 504)
            if not transient or attempt == attempts - 1 or (social_host and error.code == 429):
                raise
        except urllib.error.URLError as error:
            if isinstance(error.reason, ssl.SSLCertVerificationError) and (hostname == "luzhniki.ru" or hostname.endswith(".luzhniki.ru")):
                with urllib.request.urlopen(request, timeout=timeout, context=luzhniki_tls_context()) as response:
                    return response.read(2_000_000)
            if attempt == attempts - 1:
                raise
        except (socket.timeout, TimeoutError):
            if attempt == attempts - 1:
                raise
        time.sleep(2 * (attempt + 1))
    raise RuntimeError("RSS-запрос не выполнен")


def parse_atom_feed(root: ET.Element, label: str, site: str, via: str) -> list[dict]:
    articles = []
    for entry in root.findall(f"{ATOM_NS}entry"):
        title = clean_text(entry.findtext(f"{ATOM_NS}title"))
        link = next((node.get("href") for node in entry.findall(f"{ATOM_NS}link")
                     if node.get("rel", "alternate") == "alternate" and node.get("href")), None)
        url = https_url(urllib.parse.urljoin(site, link)) if link else None
        date = entry.findtext(f"{ATOM_NS}published") or entry.findtext(f"{ATOM_NS}updated") or ""
        try:
            published = datetime.fromisoformat(date.replace("Z", "+00:00"))
        except ValueError:
            continue
        if not title or not url or published.tzinfo is None:
            continue
        summary = clean_text(entry.findtext(f"{ATOM_NS}summary") or entry.findtext(f"{ATOM_NS}content"))
        articles.append({
            "id": hashlib.sha256(url.encode()).hexdigest()[:20],
            "title": title, "url": url, "source": label, "sourceUrl": site,
            "publishedAt": published.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
            "via": via,
            "matchText": article_text(title, summary),
        })
    return articles


def parse_feed(xml_data: bytes, label: str | None = None, site: str | None = None, via: str = "RSS") -> list[dict]:
    root = ET.fromstring(xml_data)
    if root.tag == f"{ATOM_NS}feed" and label and site:
        return parse_atom_feed(root, label, site, via)
    result = []
    for node in root.findall(".//item"):
        title = clean_text(node.findtext("title"))
        address = (node.findtext("link") or "").strip()
        if site and address:
            address = urllib.parse.urljoin(site, address)
            if address.startswith("http://") and publication_source_key(address)[0] == publication_source_key(site)[0]:
                address = "https://" + address.removeprefix("http://")
        link = https_url(address)
        source = node.find("source")
        source_name = label or (clean_text(source.text) if source is not None else None)
        source_url = site or (https_url(source.get("url")) if source is not None else None)
        if not title or not link or not source_name:
            continue
        if source_name.startswith("https://"):
            source_name = urllib.parse.urlparse(source_name).netloc
        suffix = " - " + source_name
        if title.casefold().endswith(suffix.casefold()):
            title = title[: -len(suffix)].strip()
        try:
            published = parsedate_to_datetime(node.findtext("pubDate") or "")
            if published.tzinfo is None:
                published = published.replace(tzinfo=timezone.utc)
            published_at = published.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
        except (TypeError, ValueError):
            continue
        publisher = urllib.parse.urlparse(source_url or link).netloc.removeprefix("www.")
        if publisher in NON_NEWS_HOSTS:
            continue
        identity = publisher + "\n" + title.casefold()
        summary = clean_text(node.findtext("description")) if via != "Google News RSS" else ""
        result.append({
            "id": hashlib.sha256(identity.encode()).hexdigest()[:20],
            "title": title,
            "url": link,
            "source": source_name,
            "sourceUrl": source_url or f"https://{publisher}/",
            "publishedAt": published_at,
            "via": via,
            "matchText": article_text(title, summary),
        })
    return result


def parse_publisher_sitemap(
    xml_data: bytes, label: str, site: str, sitemap_url: str = ""
) -> list[dict]:
    root = ET.fromstring(xml_data)
    publisher = urllib.parse.urlparse(site).netloc.removeprefix("www.")
    sitemap_host = urllib.parse.urlparse(sitemap_url).netloc.removeprefix("www.")
    article_hosts = {publisher, sitemap_host} if sitemap_host else {publisher}
    result = []
    for row in root.findall("s:url", NEWS_SITEMAP_NS):
        title = clean_text(row.findtext("n:news/n:title", namespaces=NEWS_SITEMAP_NS))
        location = (row.findtext("s:loc", namespaces=NEWS_SITEMAP_NS) or "").strip()
        if location.startswith("http://"):
            location = "https://" + location.removeprefix("http://")
        url = https_url(location)
        if not title or not url or urllib.parse.urlparse(url).netloc.removeprefix("www.") not in article_hosts:
            continue
        date = row.findtext("n:news/n:publication_date", namespaces=NEWS_SITEMAP_NS) or ""
        try:
            if len(date) == 10:
                published = datetime.fromisoformat(date).date().isoformat()
            else:
                timestamp = datetime.fromisoformat(date.replace("Z", "+00:00"))
                if timestamp.tzinfo is None:
                    continue
                published = timestamp.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
        except ValueError:
            continue
        identity = publisher + "\n" + title.casefold()
        result.append({
            "id": hashlib.sha256(identity.encode()).hexdigest()[:20],
            "title": title,
            "url": url,
            "source": label,
            "sourceUrl": site,
            "publishedAt": published,
            "via": "Карта новостей",
        })
    return result


def parse_indexed_publisher(xml_data: bytes, label: str, site: str) -> list[dict]:
    publisher = urllib.parse.urlparse(site).netloc.removeprefix("www.")
    articles = parse_feed(xml_data, via="Google News RSS")
    return [
        {**article, "source": label}
        for article in articles
        if urllib.parse.urlparse(article["sourceUrl"]).netloc.removeprefix("www.") == publisher
    ]


def parse_dzen_feed(payload: dict, site: str) -> tuple[str, list[dict]]:
    # The public channel response includes the author ID on publication cards.
    if not isinstance(payload, dict):
        raise ValueError("Неизвестный формат ленты Дзена")
    channel_id = urllib.parse.urlsplit(site).path.rstrip("/").rsplit("/", 1)[-1]
    channel = payload.get("channel")
    source = channel.get("source") if isinstance(channel, dict) else None
    title = source.get("title") if isinstance(source, dict) else None
    label = clean_text(title) if isinstance(title, str) else ""
    if not label or source.get("publisher_id") != channel_id or source.get("is_self_delete"):
        raise ValueError("Дзен не подтвердил канал")
    raw_items = payload.get("items")
    items = [item for item in raw_items if isinstance(item, dict)] if isinstance(raw_items, list) else []
    children = (item["items"] for item in items if isinstance(item.get("items"), list))
    cards = chain(items, chain.from_iterable(children))
    articles = {}
    latest = datetime.now(timezone.utc) + timedelta(days=1)
    for card in cards:
        if not isinstance(card, dict) or card.get("publisher_id") != channel_id:
            continue
        raw_title = card.get("title")
        raw_link = card.get("share_link") or card.get("link")
        title = clean_text(raw_title) if isinstance(raw_title, str) else ""
        link = https_url(raw_link) if isinstance(raw_link, str) else None
        if not title or not link:
            continue
        path = urllib.parse.urlsplit(link)
        if path.hostname != "dzen.ru" or not DZEN_PUBLICATION_PATH.fullmatch(path.path):
            continue
        try:
            published = datetime.fromtimestamp(int(card.get("publication_date")), timezone.utc)
        except (TypeError, ValueError, OSError, OverflowError):
            continue
        if published.year < 2015 or published > latest:
            continue
        url = f"https://dzen.ru{path.path.rstrip('/')}"
        articles[url] = {
            "id": hashlib.sha256(url.encode()).hexdigest()[:20],
            "title": title, "url": url, "source": label, "sourceUrl": site,
            "publishedAt": published.isoformat(timespec="seconds").replace("+00:00", "Z"),
            "via": "Дзен", "matchText": title + " " + clean_text(card.get("text") if isinstance(card.get("text"), str) else ""),
        }
    return label, list(articles.values())


def discover_publisher_feed(page: bytes, site: str) -> str:
    host = urllib.parse.urlsplit(site).hostname.removeprefix("www.")
    html_page = BeautifulSoup(page, "html.parser")
    links = html_page.select('link[rel~=alternate][type="application/rss+xml"][href], '
                             'link[rel~=alternate][type="application/atom+xml"][href]')
    links.extend(a for a in html_page.select("a[href]") if a.get_text(" ", strip=True).casefold() in {"rss", "rss-лента", "atom"})
    for link in links:
        try:
            url = urllib.parse.urlsplit(urllib.parse.urljoin(site, link["href"]))
        except ValueError:
            continue
        if (url.scheme in {"http", "https"} and url.hostname and url.hostname.removeprefix("www.") == host
                and url.netloc.lower() in {url.hostname, f"{url.hostname}:443"}):
            return url._replace(scheme="https", fragment="").geturl()
    raise ValueError("На сайте не найдена открытая RSS- или Atom-лента")


def read_publisher_site(row, previous=None):
    label, site, _, _ = row
    if previous and previous.get("feedUrl"):
        feed_url = previous["feedUrl"]
    else:
        page = fetch(site, timeout=8, attempts=1)
        feed_url = discover_publisher_feed(page, site)
    validators = previous.get("feedValidators", {}) if previous else {}
    response_validators = {}
    try:
        payload = fetch(feed_url, validators=validators, response_validators=response_validators, timeout=8, attempts=1)
    except urllib.error.HTTPError as error:
        if error.code != 304 or not validators:
            raise
        return [], {key: previous[key] for key in ("count", "lastPublishedAt", "feedUrl", "feedValidators")}
    articles = parse_feed(payload, label=label, site=site, via=label + " RSS")
    host = urllib.parse.urlsplit(site).hostname.removeprefix("www.")
    articles = [a for a in articles if publication_source_key(a["url"])[0] == host]
    if not articles:
        raise ValueError("В открытой ленте сайта нет записей с заголовком, ссылкой и датой")
    status = {"count": len(articles), "lastPublishedAt": max(a["publishedAt"] for a in articles), "feedUrl": feed_url}
    if response_validators:
        status["feedValidators"] = response_validators
    return articles, status


def pending_publisher(row):
    name, site, url, kind = row
    return {"name": name, "site": site, "url": url, "type": "СМИ / RSS", "format": kind,
            "ok": False, "deferred": True, "count": 0, "checkedAt": "", "error": "Ожидает первой проверки"}


def read_publisher(
    row: tuple[str, str, str, str], *, previous: dict | None = None,
) -> tuple[list[dict], dict]:
    label, site, url, kind = row
    source = {"name": label, "url": url, "type": "СМИ / RSS", "format": kind}
    if kind in {"dzen", "site", "forum", "blog"}:
        source["site"] = site
    conditional = kind in {"rss", "sitemap", "forum", "blog"}
    validators = previous.get("feedValidators", {}) if previous and previous.get("ok") and conditional else {}
    response_validators = {}
    try:
        if kind == "site":
            articles, status = read_publisher_site(row, previous)
            source.update(ok=True, **status)
        else:
            payload = fetch(url, validators=validators, response_validators=response_validators) if conditional else fetch(url)
            if kind == "dzen":
                source["name"], articles = parse_dzen_feed(json.loads(payload), site)
            elif kind == "sitemap":
                articles = parse_publisher_sitemap(payload, label, site, url)
            elif kind == "google":
                articles = parse_indexed_publisher(payload, label, site)
            else:
                via = {"forum": "Форум", "blog": "Блог"}.get(kind, label + " RSS")
                articles = parse_feed(payload, label=label, site=site, via=via)
            if not articles:
                raise ValueError("Нет записей с заголовком, ссылкой и датой")
            source.update(ok=True, count=len(articles), lastPublishedAt=max(a["publishedAt"] for a in articles))
            if response_validators:
                source["feedValidators"] = response_validators
    except urllib.error.HTTPError as error:
        articles = []
        if error.code == 304 and validators:
            source.update(previous)
        else:
            source.update(ok=False, count=0, error=str(error))
            if kind in {"dzen", "google", "site"} and error.code == 429:
                source.update(deferred=True, error="Проверка отложена: источник ограничил запросы")
            else:
                print(f"Не удалось получить ленту {label}: {error}", file=sys.stderr)
    except (OSError, EOFError, HTTPException, ET.ParseError, ValueError) as error:
        print(f"Не удалось получить ленту {label}: {error}", file=sys.stderr)
        source.update(ok=False, count=0, error=str(error))
        articles = []
    source["checkedAt"] = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    return articles, source


def google_url(query: str) -> str:
    return GOOGLE_RSS + "?" + urllib.parse.urlencode({"q": query, "hl": "ru", "gl": "RU", "ceid": "RU:ru"})


def compact_count(value: str) -> int | None:
    match = re.fullmatch(r"\s*([\d.,\s]+)\s*([KMB])?\s*", value.strip(), re.I)
    if not match:
        return None
    number = match.group(1).replace(" ", "").replace(",", ".")
    try:
        return round(float(number) * {"": 1, "K": 1_000, "M": 1_000_000, "B": 1_000_000_000}[match.group(2).upper() if match.group(2) else ""])
    except ValueError:
        return None


def parse_telegram_page(html_data: bytes, label: str, channel: str) -> list[dict]:
    return telegram_posts(BeautifulSoup(html_data, "html.parser"), label, channel)


def telegram_audience(soup: BeautifulSoup) -> dict:
    for counter in soup.select(".tgme_channel_info_counter"):
        counter_type = counter.select_one(".counter_type")
        value = counter.select_one(".counter_value")
        if not counter_type or not value:
            continue
        if not re.fullmatch(r"subscribers?|подписчик(?:а|ов|и)?", counter_type.get_text(strip=True), re.I):
            continue
        raw = value.get_text(strip=True)
        amount = compact_count(raw)
        if amount is not None:
            return {"subscribers": amount, "approximate": bool(re.search(r"[KMB]$", raw, re.I))}
    return {}


def telegram_channel_id(post_key: str) -> int | None:
    # Telegram's public post metadata includes the numeric channel ID.
    try:
        content = base64.urlsafe_b64decode(post_key + "=" * (-len(post_key) % 4))
        value = json.loads(content)
    except ValueError:
        return None
    channel_id = value.get("c") if isinstance(value, dict) else None
    return -channel_id if type(channel_id) is int and channel_id < 0 else None


def telegram_posts(soup: BeautifulSoup, label: str, channel: str) -> list[dict]:
    result = []
    for post in soup.select(".tgme_widget_message[data-post]"):
        post_id = post.get("data-post", "")
        if not re.fullmatch(re.escape(channel) + r"/\d+", post_id, re.I):
            continue
        body = post.select_one(".tgme_widget_message_text")
        time_tag = post.select_one(".tgme_widget_message_date time[datetime]")
        if not body or not time_tag:
            continue
        content = clean_text(body.get_text(" ", strip=True))
        if not content:
            continue
        try:
            published = datetime.fromisoformat(time_tag["datetime"].replace("Z", "+00:00")).astimezone(timezone.utc)
        except (KeyError, ValueError):
            continue
        views_tag = post.select_one(".tgme_widget_message_views")
        reactions = 0
        for reaction in post.select(".tgme_widget_message_reactions .tgme_reaction"):
            count = re.search(r"([\d.,]+\s*[KMB]?)\s*$", reaction.get_text(" ", strip=True), re.I)
            reactions += compact_count(count.group(1)) if count and compact_count(count.group(1)) is not None else 0
        engagement = {"views": compact_count(views_tag.get_text(strip=True)) if views_tag else None, "reactions": reactions}
        forwards_tag = post.select_one(".tgme_widget_message_forwards")
        if forwards_tag:
            engagement["forwards"] = compact_count(forwards_tag.get_text(strip=True))
        url = f"https://t.me/{post_id}"
        result.append({
            "id": hashlib.sha256(url.encode()).hexdigest()[:20],
            "title": content[:220] + ("…" if len(content) > 220 else ""),
            "url": url,
            "source": label,
            "sourceUrl": f"https://t.me/{channel}",
            "publishedAt": published.isoformat(timespec="seconds").replace("+00:00", "Z"),
            "via": "Telegram",
            "engagement": engagement,
            "matchText": content,
        })
    return result


def collect_telegram_channel(label: str, channel: str, recent_cutoff: datetime) -> tuple[list[dict], dict]:
    articles: dict[str, dict] = {}
    profile = {}
    before: int | None = None
    for _ in range(4):
        url = f"https://t.me/s/{channel}" + (f"?before={before}" if before else "")
        try:
            soup = BeautifulSoup(fetch(url), "html.parser")
        except (OSError, EOFError, HTTPException):
            if not articles:
                raise
            break
        if before is None:
            profile = telegram_audience(soup)
            for post in soup.select(".tgme_widget_message[data-post][data-view]"):
                if post["data-post"].split("/")[0].casefold() == channel.casefold():
                    channel_id = telegram_channel_id(post["data-view"])
                    if channel_id is not None:
                        profile["profileId"] = channel_id
                        break
        page = telegram_posts(soup, label, channel)
        if not page:
            break
        for article in page:
            articles[article["url"]] = article
        earliest = min(int(article["url"].rsplit("/", 1)[-1]) for article in page)
        if (before is not None and earliest >= before) or min(datetime.fromisoformat(article["publishedAt"].replace("Z", "+00:00")) for article in page) < recent_cutoff:
            break
        before = earliest
    return list(articles.values()), profile


def vk_prefetch(html_data: bytes) -> list[dict]:
    page = html_data.decode("utf-8", "replace")
    marker = "window.cur.apiPrefetchCache = "
    start = page.find(marker)
    if start < 0:
        raise ValueError("Лента VK не найдена в открытой странице")
    cache, _ = json.JSONDecoder().raw_decode(page[start + len(marker):])
    if not isinstance(cache, list):
        raise ValueError("Лента VK имеет неизвестный формат")
    return [entry for entry in cache if isinstance(entry, dict)]


def vk_audience(cache: list[dict], community: str) -> dict:
    resolved = next((
        entry["response"] for entry in cache
        if entry.get("method") == "utils.resolveScreenName" and isinstance(entry.get("response"), dict)
    ), {})
    group_id = resolved.get("object_id") if resolved.get("type") == "group" else None
    numeric_alias = re.fullmatch(r"(?:club|public|event)([0-9]+)", community, re.I)
    if group_id is None and numeric_alias:
        group_id = int(numeric_alias.group(1))
    for entry in cache:
        response = entry.get("response")
        if entry.get("method") != "groups.getById" or not isinstance(response, dict):
            continue
        groups = response.get("groups")
        if not isinstance(groups, list):
            continue
        for group in groups:
            if not isinstance(group, dict):
                continue
            if group_id is not None:
                if group.get("id") != group_id:
                    continue
            elif str(group.get("screen_name", "")).casefold() != community.casefold():
                continue
            count = group.get("members_count")
            if type(count) is int and count >= 0:
                return {"subscribers": count, "profileId": group.get("id"), "approximate": False}
    return {"profileId": group_id} if group_id is not None else {}


def audience_metrics(profile: dict, articles: list[dict], measured_at: str) -> dict:
    recent = sorted(articles, key=lambda article: article["publishedAt"], reverse=True)[:10]
    views = [article.get("engagement", {}).get("views") for article in recent]
    values = [value for value in views if type(value) is int and value >= 0]
    metrics = dict(profile)
    if values:
        metrics.update(medianViews=round(median(values)), viewsSample=len(values))
    if metrics:
        metrics["measuredAt"] = measured_at
    return metrics


def parse_vk_page(html_data: bytes, label: str, community: str) -> list[dict]:
    return vk_posts(vk_prefetch(html_data), label, community)


def vk_posts(cache: list[dict], label: str, community: str, group_id: int | None = None) -> list[dict]:
    wall = next((entry.get("response") for entry in cache if entry.get("method") == "wall.get"), None)
    if not isinstance(wall, dict) or not isinstance(wall.get("items"), list):
        raise ValueError("VK не отдал записи сообщества")
    result = []
    for post in wall["items"]:
        content = clean_text(post.get("text"))
        owner = post.get("owner_id")
        if not content or type(owner) is not int or owner >= 0 or not isinstance(post.get("id"), int):
            continue
        if group_id is not None and owner != -group_id:
            continue
        try:
            published = datetime.fromtimestamp(post["date"], timezone.utc)
        except (KeyError, ValueError, TypeError, OverflowError):
            continue
        url = f'https://vk.ru/wall{owner}_{post["id"]}'
        engagement = {
            "views": post.get("views", {}).get("count"),
            "reactions": post.get("reactions", {}).get("count", post.get("likes", {}).get("count")),
            "forwards": post.get("reposts", {}).get("count"),
            "comments": post.get("comments", {}).get("count"),
        }
        result.append({
            "id": hashlib.sha256(url.encode()).hexdigest()[:20],
            "title": content[:220] + ("…" if len(content) > 220 else ""),
            "url": url,
            "source": label,
            "sourceUrl": f"https://vk.ru/{community}",
            "publishedAt": published.isoformat(timespec="seconds").replace("+00:00", "Z"),
            "via": "VK",
            "engagement": engagement,
            "matchText": content,
        })
    return result


def instagram_post_address(url: str) -> tuple[str, str] | None:
    if not isinstance(url, str):
        return None
    try:
        parsed = urllib.parse.urlsplit(url)
    except ValueError:
        return None
    path = INSTAGRAM_POST_PATH.fullmatch(parsed.path)
    if parsed.scheme != "https" or parsed.netloc.casefold() not in INSTAGRAM_HOSTS or not path:
        return None
    kind, code = path.groups()
    return code, f"{INSTAGRAM_BASE}/{'reel' if kind == 'reels' else kind}/{code}/"


def instagram_search_text(text: str) -> str:
    return INSTAGRAM_LUZHNIKI_ALIASES_PATTERN.sub(
        lambda term: INSTAGRAM_LUZHNIKI_ALIASES[term[0].casefold()], text
    )


def official_instagram_topic(source: str) -> str | None:
    parsed = urllib.parse.urlsplit(source or "")
    if parsed.netloc.casefold() not in INSTAGRAM_HOSTS:
        return None
    return {
        "luzhniki_official": "luzhniki", "aqua.luzhniki": "aquaparks", "tennis_luzhniki": "tennis"
    }.get(parsed.path.strip("/").casefold())


def is_instagram_mention(article: dict) -> bool:
    return (
        article.get("via") == "Instagram"
        and instagram_post_address(article.get("url")) is not None
        and bool(INSTAGRAM_LUZHNIKI_WORD.search(instagram_search_text(article.get("description") or "")))
    )


def is_tracked_instagram_post(article: dict) -> bool:
    if article.get("via") != "Instagram" or not instagram_post_address(article.get("url")):
        return False
    caption = article.get("description") or ""
    return is_instagram_mention(article) or bool(rink_mentions("", caption, instagram=True))


def instagram_context(page: bytes, handle: str) -> dict:
    html_text = page.decode("utf-8", "replace")
    for match in INSTAGRAM_CONTEXT.finditer(html_text):
        try:
            serialized, _ = json.JSONDecoder().raw_decode(html_text, match.end())
            payload = json.loads(serialized) if isinstance(serialized, str) else serialized
        except ValueError:
            continue
        candidate = payload.get("context") if isinstance(payload, dict) else None
        if isinstance(candidate, dict) and str(candidate.get("username", "")).casefold() == handle.casefold():
            return candidate
    raise ValueError("Instagram не отдал публичный профиль")


def instagram_posts(page: bytes, label: str, handle: str) -> tuple[list[dict], dict]:
    context = instagram_context(page, handle)
    if not isinstance(context.get("graphql_media"), list):
        raise ValueError("Instagram не отдал список публикаций")

    profile = {}
    if type(context.get("followers_count")) is int and context["followers_count"] >= 0:
        profile["subscribers"] = context["followers_count"]
    if str(context.get("owner_id", "")).isdigit():
        profile["profileId"] = str(context["owner_id"])
    result = []
    for entry in context["graphql_media"]:
        post = entry.get("shortcode_media") if isinstance(entry, dict) else None
        if not isinstance(post, dict):
            continue
        shortcode = post.get("shortcode")
        timestamp = post.get("taken_at_timestamp")
        if not isinstance(shortcode, str) or not INSTAGRAM_SHORTCODE.fullmatch(shortcode) or type(timestamp) is not int:
            continue
        try:
            published = datetime.fromtimestamp(timestamp, timezone.utc)
        except (ValueError, OverflowError, OSError):
            continue
        caption = post.get("edge_media_to_caption")
        edges = caption.get("edges", []) if isinstance(caption, dict) else []
        if not isinstance(edges, list):
            continue
        texts = []
        for edge in edges:
            node = edge.get("node") if isinstance(edge, dict) else None
            if isinstance(node, dict) and isinstance(node.get("text"), str):
                texts.append(node["text"])
        content = re.sub(r"\s+", " ", " ".join(texts)).strip()
        if not content:
            continue
        engagement = {}
        for output, field in (("reactions", "edge_liked_by"), ("comments", "edge_media_to_comment")):
            counts = post.get(field)
            if isinstance(counts, dict) and type(counts.get("count")) is int and counts["count"] >= 0:
                engagement[output] = counts["count"]
        views = post.get("video_view_count")
        if type(views) is int and views >= 0:
            engagement["views"] = views
        url = f"{INSTAGRAM_BASE}/p/{shortcode}/"
        result.append({
            "id": hashlib.sha256(url.encode()).hexdigest()[:20],
            "title": content[:220] + ("…" if len(content) > 220 else ""),
            "url": url,
            "source": label,
            "sourceUrl": f"{INSTAGRAM_BASE}/{handle}/",
            "publishedAt": published.isoformat(timespec="seconds").replace("+00:00", "Z"),
            "via": "Instagram",
            "engagement": engagement,
            "description": "\n".join(text.strip() for text in texts).strip(),
            "matchText": content,
        })
    return result, profile


def fetch_instagram_embed(handle: str) -> bytes:
    if not re.fullmatch(r"[a-z0-9._]{1,30}", handle):
        raise ValueError("Некорректное имя Instagram")
    request = urllib.request.Request(
        f"{INSTAGRAM_BASE}/{handle}/embed/",
        headers={"User-Agent": "Mozilla/5.0", "Accept": "text/html", "Accept-Encoding": "gzip"},
    )
    with urllib.request.urlopen(request, timeout=9) as response:
        if response.headers.get("Content-Encoding") == "gzip":
            with gzip.GzipFile(fileobj=response) as body:
                return body.read(2_000_000)
        return response.read(2_000_000)


def parse_sitemap(xml_data: bytes, site: str, cutoff_date: str) -> list[tuple[str, str]]:
    root = ET.fromstring(xml_data)
    host = urllib.parse.urlparse(site).netloc
    rows = []
    for node in root.findall(".//{*}url"):
        url = https_url(node.findtext("{*}loc"))
        modified = (node.findtext("{*}lastmod") or "")[:10]
        if not url or urllib.parse.urlparse(url).netloc != host or modified < cutoff_date:
            continue
        path = urllib.parse.urlparse(url).path.rstrip("/")
        if not path.startswith("/news/") or path in {"/news/news", "/news/promo", "/news/press-centr"}:
            continue
        rows.append((url, modified))
    return rows


class OfficialArticleParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.title_parts: list[str] = []
        self.fallback_parts: list[str] = []
        self.in_heading = False
        self.in_title = False
        self.summary = ""
        self.published: str | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attributes = dict(attrs)
        if tag == "h1" and "article__title" in (attributes.get("class") or ""):
            self.in_heading = True
        elif tag == "title":
            self.in_title = True
        elif tag == "meta" and (
            attributes.get("property") == "og:description" or attributes.get("name") == "description"
        ) and not self.summary:
            self.summary = attributes.get("content") or ""
        elif tag == "time" and not self.published:
            candidate = (attributes.get("datetime") or "")[:10]
            try:
                datetime.fromisoformat(candidate)
                self.published = candidate
            except ValueError:
                pass

    def handle_endtag(self, tag: str) -> None:
        if tag == "h1":
            self.in_heading = False
        elif tag == "title":
            self.in_title = False

    def handle_data(self, data: str) -> None:
        if self.in_heading:
            self.title_parts.append(data)
        if self.in_title:
            self.fallback_parts.append(data)


def parse_official_article(html_data: bytes, url: str, label: str, site: str, modified: str) -> dict | None:
    parser = OfficialArticleParser()
    parser.feed(html_data.decode("utf-8", "replace"))
    title = clean_text("".join(parser.title_parts) or "".join(parser.fallback_parts).split(" | ")[0])
    if not title or not parser.published:
        return None
    publisher = urllib.parse.urlparse(site).netloc.removeprefix("www.")
    identity = publisher + "\n" + title.casefold()
    return {
        "id": hashlib.sha256(identity.encode()).hexdigest()[:20],
        "title": title,
        "url": url,
        "source": label,
        "sourceUrl": site,
        "publishedAt": parser.published,
        "sourceModifiedAt": modified,
        "via": label + " sitemap",
        "matchText": article_text(title, clean_text(parser.summary)),
    }


def collect_official(existing: dict, cutoff_date: str, sitemaps, deadline: float | None = None) -> tuple[list[dict], list[dict]]:
    cached = {
        item.get("url"): item
        for item in existing.get("feeds", {}).get("luzhniki", [])
        if isinstance(item, dict) and str(item.get("via", "")).endswith(" sitemap")
    }
    articles = []
    sources = []
    for label, site, sitemap in sitemaps:
        if deadline is not None and time.monotonic() >= deadline:
            sources.append({"name": label, "url": sitemap, "ok": False, "count": 0, "deferred": True,
                            "checkedAt": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
                            "error": "Проверка отложена: истекло время сбора"})
            continue
        try:
            rows = parse_sitemap(fetch(sitemap), site, cutoff_date)
            sources.append({"name": label, "url": sitemap, "ok": True, "count": len(rows), "checkedAt": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")})
        except (OSError, ET.ParseError, ValueError) as error:
            sources.append({"name": label, "url": sitemap, "ok": False, "count": 0, "error": str(error), "checkedAt": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")})
            print(f"Не удалось получить sitemap {site}: {error}", file=sys.stderr)
            continue
        to_fetch = []
        for url, modified in rows:
            previous = cached.get(url)
            if previous and previous.get("sourceModifiedAt") == modified:
                articles.append(previous)
            else:
                to_fetch.append((url, modified))

        def read_article(row: tuple[str, str]) -> dict | None:
            url, modified = row
            if deadline is not None and time.monotonic() >= deadline:
                return None
            try:
                return parse_official_article(fetch(url), url, label, site, modified)
            except (OSError, ValueError) as error:
                print(f"Не удалось прочитать {url}: {error}", file=sys.stderr)
                return None

        with ThreadPoolExecutor(max_workers=3) as pool:
            articles.extend(article for article in pool.map(read_article, to_fetch) if article)
        print(f"{label}: {len(rows)} страниц в sitemap, новых или изменённых: {len(to_fetch)}", file=sys.stderr)
    return [article for article in articles if article["publishedAt"][:10] >= cutoff_date], sources


def matching_objects(article: dict, text: str):
    aqua_site = urllib.parse.urlparse(article.get("sourceUrl") or "").hostname == "aqua.luzhniki.ru"
    arena_context = re.search(r"\bБСА\b", text) and re.search(r"лужник|стадион|арен", text, re.I)
    for name, pattern in OBJECT_WORDS.items():
        topic_text = TABLE_TENNIS.sub("", text) if name == "tennis" else text
        if pattern.search(topic_text) or (name == "aquaparks" and aqua_site) or (name == "bsa" and arena_context):
            yield name


def append_object_articles(feeds: dict[str, list[dict]], article: dict, text: str) -> None:
    for name in matching_objects(article, text):
        feeds[name].append(article)


def backfill_object_feeds(feeds: dict[str, list[dict]]) -> dict[str, list[dict]]:
    # Older snapshots also kept an unfiltered Instagram video archive.
    feeds = {name: articles for name, articles in feeds.items() if name in FEED_NAMES}
    if OBJECT_WORDS.keys() <= feeds.keys():
        return feeds
    archive = {name: [] for name in OBJECT_WORDS}
    for article in chain.from_iterable(feeds.values()):
        append_object_articles(archive, article, article.get("description") or article["title"])
    return {**feeds, **{name: articles for name, articles in archive.items() if name not in feeds}}


def append_article(feeds: dict[str, list[dict]], article: dict, *, official: bool = False) -> None:
    content = article.pop("matchText", article.get("description") or article["title"])
    is_instagram = article.get("via") == "Instagram"
    featured_rinks = rink_mentions(article["title"], content, instagram=is_instagram)
    competitor_topics = [topic for rink, topic in COMPETITOR_TOPICS.items() if rink in featured_rinks]
    instagram_topic = None
    brand_word = LUZHNIKI_WORD
    if is_instagram:
        brand_word = INSTAGRAM_LUZHNIKI_WORD
        content = instagram_search_text(content)
        instagram_topic = official_instagram_topic(article.get("sourceUrl"))
    topics = list(matching_objects(article, content))
    if instagram_topic and instagram_topic != "luzhniki":
        topics.append(instagram_topic)
    if official or instagram_topic or brand_word.search(content):
        topics.append("luzhniki")
    if competitor_topics or RINK_WORD.search(content):
        topics.append("rinks")
    topics.extend(competitor_topics)
    if topics and "sentiment" not in article:
        sentiment_text = luzhniki_sentiment_text(content) if "luzhniki" in topics and sport_district_platform(article) else content
        article["sentiment"] = classify_sentiment(sentiment_text)
    for name in dict.fromkeys(topics):
        feeds[name].append(article)


def reclassify_archive(feeds: dict[str, list[dict]]) -> dict[str, list[dict]]:
    # Keep memberships identified from full texts that are no longer in the archive.
    archive = backfill_object_feeds(feeds)
    classified = {}
    additional = {name: [] for name in FEED_NAMES}
    for article in chain.from_iterable(archive.values()):
        if article["url"] in classified:
            continue
        content = article.get("description") or article["title"]
        updated = {**article, "sentiment": classify_sentiment(content)}
        classified[article["url"]] = updated
        append_article(additional, updated)
    result = {}
    for name in FEED_NAMES:
        rows = {article["url"]: classified[article["url"]] for article in archive.get(name, [])}
        rows.update((article["url"], article) for article in additional[name])
        result[name] = sorted(rows.values(), key=lambda article: article["publishedAt"], reverse=True)
    return result


def configured_catalogs() -> dict:
    publishers = tuple((label, site, url, "rss") for label, site, url in PUBLISHER_FEEDS) + ADDITIONAL_PUBLISHERS
    return {
        "official": (OFFICIAL_SITEMAPS, lambda row: row[2]),
        "google": (GOOGLE_QUERIES, lambda row: google_url(row[0])),
        "media": (publishers, lambda row: row[2]),
        "telegram": (TELEGRAM_CHANNELS, lambda row: f"https://t.me/s/{row[1]}"),
        "vk": (VK_COMMUNITIES, lambda row: f"https://vk.ru/{row[1]}"),
        "instagram": (INSTAGRAM_PROFILES, lambda row: f"{INSTAGRAM_BASE}/{row[1]}/"),
        "max": (MAX_CHANNELS, lambda row: f"{max_news.BASE}/{row[1]}/"),
    }


def pending_social_sources(existing: dict) -> list[dict]:
    sources = []
    for entries, platform, base in (
        (TELEGRAM_CATALOG, "Telegram", "https://t.me/s/"),
        (VK_CATALOG, "VK", "https://vk.ru/"),
    ):
        for entry in entries:
            url = base + entry["handle"]
            if url in existing or "verifiedAt" in entry:
                continue
            sources.append({
                "name": f'{entry["name"]} · {platform} @{entry["handle"]}',
                "url": url,
                "type": platform,
                "checkedAt": entry["catalogueDate"] + "T00:00:00Z",
                "ok": False,
                "count": 0,
                "deferred": True,
                "error": f"Ожидает первой проверки в {platform}",
            })
    return sources


def select_sources(platform: str, source_url: str) -> dict[str, tuple]:
    catalogs = configured_catalogs()
    if (platform and platform not in catalogs) or (source_url and not platform):
        raise ValueError("Неизвестная площадка")
    selected = dict.fromkeys(catalogs, ())
    for name in (platform,) if platform else catalogs:
        rows, address = catalogs[name]
        selected[name] = tuple(row for row in rows if address(row) == source_url) if source_url else tuple(rows)
    if platform and not selected[platform]:
        raise ValueError("Источник отсутствует в каталоге выбранной площадки")
    return selected


def publication_source_key(url: str) -> tuple[str, str]:
    parsed = urllib.parse.urlsplit(url)
    host = (parsed.hostname or "").removeprefix("www.")
    path = parsed.path.rstrip("/")
    if host in {"t.me", "telegram.me"}:
        return "t.me", path.removeprefix("/s/").strip("/").casefold()
    if host in {"vk.ru", "vk.com"}:
        return "vk.ru", path.casefold()
    if host == "instagram.com":
        path = path.casefold()
    return host, path


def catalog_publication_keys(catalogs) -> set[tuple[str, str]]:
    sites = {
        publication_source_key(row[1])
        for platform in ("media", "official") for row in catalogs[platform][0]
    }
    return sites | {
        publication_source_key(address(row))
        for platform, (rows, address) in catalogs.items()
        if platform in {"telegram", "vk", "instagram", "max"}
        for row in rows
    }


def filter_snapshot_sources(snapshot: dict) -> dict:
    catalogs = configured_catalogs()
    source_urls = {address(row) for rows, address in catalogs.values() for row in rows}
    publication_keys = catalog_publication_keys(catalogs)
    rss_sites = {
        (label + " RSS", publication_source_key(site)[0]): site
        for label, site, _, kind in catalogs["media"][0] if kind == "rss"
    }

    def published_articles(articles: list[dict]) -> list[dict]:
        allowed = []
        for article in articles:
            identity = publication_source_key(article.get("sourceUrl") or "")
            if identity in publication_keys or is_tracked_instagram_post(article):
                allowed.append(article)
            elif site := rss_sites.get((article.get("via"), identity[0])):
                # Older feed entries could use a same-site RSS or article URL as their source.
                allowed.append({**article, "sourceUrl": site})
        return allowed

    return {
        **snapshot,
        "sources": [source for source in snapshot.get("sources", []) if source["url"] in source_urls],
        "feeds": {topic: published_articles(articles) for topic, articles in snapshot.get("feeds", {}).items()},
    }


def collection_windows(platform: str, incremental: bool) -> tuple[int, int]:
    if incremental:
        return INCREMENTAL_WINDOW_SECONDS, 30 * 60
    if platform:
        return COLLECTION_WINDOW_SECONDS, COLLECTION_WINDOW_SECONDS
    return FULL_COLLECTION_WINDOW_SECONDS, FULL_COLLECTION_WINDOW_SECONDS


def schedule_social_checks(rows, address, previous_sources: dict, incremental: bool) -> list:
    waiting, regular = [], []
    ordered = sorted(rows, key=lambda row: previous_sources.get(address(row), {}).get("checkedAt", ""))
    for row in ordered:
        previous = previous_sources.get(address(row))
        if not previous or previous.get("deferred"):
            waiting.append(row)
        else:
            regular.append(row)
    if not incremental or not waiting or not regular:
        return waiting + regular

    # Quick scans advance the queue while still revisiting previously checked sources.
    backlog = iter(waiting)
    scheduled = []
    for row in regular:
        scheduled.extend(islice(backlog, 3))
        scheduled.append(row)
    scheduled.extend(backlog)
    return scheduled


def collect(
    now: datetime, existing: dict, platform: str = "", source_url: str = "",
    *, incremental: bool = False, on_batch=None,
) -> tuple[dict[str, list[dict]], list[dict]]:
    selected = select_sources(platform, source_url)
    started = time.monotonic()
    window, max_window = collection_windows(platform, incremental)
    deadline = started + window
    max_deadline = min(deadline, started + max_window)
    cutoff = (now - timedelta(days=120)).isoformat(timespec="seconds").replace("+00:00", "Z")
    feeds: dict[str, list[dict]] = {name: [] for name in FEED_NAMES}
    known_urls = {
        canonical_url(article["url"]): article.get("sourceModifiedAt")
        for articles in existing.get("feeds", {}).values() for article in articles
    } if incremental else {}

    def add_article(batch, article, *, official=False):
        if article["publishedAt"][:10] < cutoff[:10]:
            return
        if incremental:
            url = canonical_url(article["url"])
            if url in known_urls and (not official or known_urls[url] == article.get("sourceModifiedAt")):
                return
        append_article(batch, article, official=official)

    official, sources = collect_official(existing, cutoff[:10], selected["official"], deadline) if selected["official"] else ([], [])
    for article in official:
        add_article(feeds, article, official=True)
    media_sites = catalog_publication_keys(configured_catalogs()) if selected["google"] else set()
    for query, _ in selected["google"]:
        url = google_url(query)
        if time.monotonic() >= deadline:
            sources.append({"name": f"Google News: {query}", "url": url, "ok": False, "count": 0, "deferred": True,
                            "checkedAt": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
                            "error": "Проверка отложена: истекло время сбора Google News"})
            continue
        try:
            found = [
                article for article in parse_feed(fetch(url), via="Google News RSS")
                if publication_source_key(article.get("sourceUrl") or "") in media_sites
            ]
            for article in found:
                add_article(feeds, article)
            sources.append({"name": f"Google News: {query}", "url": url, "ok": True, "count": len(found), "checkedAt": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")})
            print(f"Google News RSS {query}: {len(found)}", file=sys.stderr)
        except (OSError, ET.ParseError, ValueError) as error:
            sources.append({"name": f"Google News: {query}", "url": url, "ok": False, "count": 0, "error": str(error), "checkedAt": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")})
            print(f"Не удалось получить Google News RSS {query}: {error}", file=sys.stderr)
        time.sleep(1)
    if on_batch and sources:
        for source in sources:
            source["type"] = "Google News" if source["url"].startswith(GOOGLE_RSS) else "Официальный сайт"
        on_batch("Официальные сайты и Google News", feeds, sources)
    publishers = selected["media"]
    direct = [row for row in publishers if row[3] not in {"google", "dzen", "site"}]
    discovered_sites = [row for row in publishers if row[3] == "site"]
    indexed = [row for row in publishers if row[3] == "google"]
    dzen = [row for row in publishers if row[3] == "dzen"]
    previous_sources = {source.get("url"): source for source in existing.get("sources", []) if isinstance(source, dict)}
    telegram_limited = Event()
    vk_limited = Event()
    dzen_limited = Event()
    google_limited = Event()
    instagram_limited = Event()
    max_limited = Event()
    max_request_lock = Lock()
    max_next_request = 0.0

    def social_result(
        label: str, url: str, found: list[dict], profile: dict, error: str = "", *,
        available: bool | None = None, deferred: bool = False,
    ) -> tuple[list[dict], dict]:
        checked = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
        ok = bool(found) if available is None else available
        source = {"name": label, "url": url, "ok": ok, "count": len(found), "checkedAt": checked}
        if deferred:
            source["deferred"] = True
        previous = previous_sources.get(url, {})
        if found:
            source["lastPublishedAt"] = max(article["publishedAt"] for article in found)
        else:
            if not ok:
                source["error"] = error
            if previous.get("lastPublishedAt"):
                source["lastPublishedAt"] = previous["lastPublishedAt"]
        audience = audience_metrics(profile, found, checked)
        if (incremental and previous.get("audience")) or (not found and not profile):
            audience = previous.get("audience", {})
        if audience:
            source["audience"] = audience
        return found, source

    def read_telegram(row: tuple[str, str]) -> tuple[list[dict], dict]:
        label, channel = row
        url = f"https://t.me/s/{channel}"
        if telegram_limited.is_set():
            return social_result(label, url, [], {}, "Проверка отложена: Telegram ограничил запросы", deferred=True)
        if time.monotonic() >= deadline:
            return social_result(label, url, [], {}, "Проверка отложена: истекло время сбора Telegram", deferred=True)
        try:
            recent_cutoff = now - timedelta(days=2)
            if incremental:
                last_published = previous_sources.get(url, {}).get("lastPublishedAt")
                if last_published:
                    try:
                        last_seen = datetime.fromisoformat(last_published.replace("Z", "+00:00"))
                        if last_seen.utcoffset() is not None and last_seen <= now:
                            recent_cutoff = max(now - timedelta(days=120), last_seen - TELEGRAM_OVERLAP)
                    except ValueError:
                        pass
            found, profile = collect_telegram_channel(label, channel, recent_cutoff)
            previous_audience = previous_sources.get(url, {}).get("audience", {})
            expected_id = TELEGRAM_CHANNEL_IDS.get(channel.casefold()) or previous_audience.get("profileId")
            observed_id = profile.get("profileId")
            if expected_id and observed_id and observed_id != expected_id:
                return social_result(label, url, [], {}, "Адрес Telegram теперь принадлежит другому каналу")
            return social_result(label, url, found, profile, "В открытой ленте нет доступных постов",
                                 available=bool(found or observed_id))
        except urllib.error.HTTPError as error:
            if error.code == 429:
                telegram_limited.set()
                return social_result(label, url, [], {}, "Проверка отложена: Telegram ограничил запросы", deferred=True)
            print(f"Не удалось получить Telegram {channel}: {error}", file=sys.stderr)
            return social_result(label, url, [], {}, str(error))
        except (OSError, EOFError, HTTPException, ValueError) as error:
            print(f"Не удалось получить Telegram {channel}: {error}", file=sys.stderr)
            return social_result(label, url, [], {}, str(error))

    def read_vk(row: tuple[str, str]) -> tuple[list[dict], dict]:
        label, community = row
        url = f"https://vk.ru/{community}"
        if vk_limited.is_set():
            return social_result(label, url, [], {}, "Проверка отложена: VK ограничил запросы", deferred=True)
        if time.monotonic() >= deadline:
            return social_result(label, url, [], {}, "Проверка отложена: истекло время сбора VK", deferred=True)
        profile = {}
        try:
            cache = vk_prefetch(fetch(url))
            profile = vk_audience(cache, community)
            previous_audience = previous_sources.get(url, {}).get("audience", {})
            expected_id = VK_GROUP_IDS.get(community.casefold()) or previous_audience.get("profileId")
            observed_id = profile.get("profileId")
            if expected_id and observed_id and observed_id != expected_id:
                return social_result(label, url, [], {}, "Адрес VK теперь принадлежит другому сообществу")
            if type(observed_id) is int and observed_id > 0 and not any(
                entry.get("method") == "wall.get" for entry in cache
            ):
                if vk_limited.is_set():
                    return social_result(label, url, [], profile, "Проверка отложена: VK ограничил запросы", deferred=True)
                if time.monotonic() >= deadline:
                    return social_result(label, url, [], profile, "Проверка отложена: истекло время сбора VK", deferred=True)
                cache = vk_prefetch(fetch(f"https://vk.ru/wall-{observed_id}"))
            found = vk_posts(cache, label, community, expected_id or observed_id)
            if found and expected_id:
                profile["profileId"] = expected_id
            return social_result(label, url, found, profile, "В открытой ленте нет текстовых постов")
        except urllib.error.HTTPError as error:
            if error.code == 429:
                vk_limited.set()
                return social_result(label, url, [], {}, "Проверка отложена: VK ограничил запросы", deferred=True)
            print(f"Не удалось получить VK {community}: {error}", file=sys.stderr)
            return social_result(label, url, [], profile, str(error))
        except (OSError, EOFError, HTTPException, ValueError) as error:
            print(f"Не удалось получить VK {community}: {error}", file=sys.stderr)
            return social_result(label, url, [], profile, str(error))

    def read_instagram(row: tuple[str, str]) -> tuple[list[dict], dict]:
        label, handle = row
        url = f"{INSTAGRAM_BASE}/{handle}/"
        if instagram_limited.is_set():
            return social_result(label, url, [], {}, "Проверка отложена: Instagram ограничил запросы", deferred=True)
        if time.monotonic() >= deadline:
            return social_result(label, url, [], {}, "Проверка отложена: истекло время сбора Instagram", deferred=True)
        try:
            found, profile = instagram_posts(fetch_instagram_embed(handle), label, handle)
            expected_id = INSTAGRAM_PAGE_IDS.get(handle.casefold())
            if expected_id and profile.get("profileId") != expected_id:
                return social_result(label, url, [], {}, "Instagram не подтвердил ID страницы")
            return social_result(label, url, found, profile, available=True)
        except urllib.error.HTTPError as error:
            if error.code == 429:
                instagram_limited.set()
                return social_result(label, url, [], {}, "Проверка отложена: Instagram ограничил запросы", deferred=True)
            return social_result(label, url, [], {}, f"Instagram: HTTP {error.code}")
        except (OSError, EOFError, HTTPException, ValueError) as error:
            return social_result(label, url, [], {}, str(error))

    def read_max(row: tuple[str, str]) -> tuple[list[dict], dict]:
        nonlocal max_next_request
        label, handle = row
        url = f"{max_news.BASE}/{handle}/"
        with max_request_lock:
            scheduled = max(time.monotonic(), max_next_request)
            if scheduled < max_deadline and not max_limited.is_set():
                max_next_request = scheduled + 2.5
        if scheduled < max_deadline and not max_limited.is_set():
            time.sleep(max(0, scheduled - time.monotonic()))
        if max_limited.is_set():
            return social_result(label, url, [], {}, "Проверка отложена: MAX ограничил запросы", deferred=True)
        if scheduled >= max_deadline or time.monotonic() >= max_deadline:
            return social_result(label, url, [], {}, "Проверка отложена: истекло время сбора MAX", deferred=True)
        try:
            found, profile = max_news.channel_posts(max_news.fetch_channel(handle), handle)
            expected_id = MAX_CHANNEL_IDS.get(handle.casefold()) or previous_sources.get(url, {}).get("audience", {}).get("profileId")
            if expected_id and profile["profileId"] != expected_id:
                return social_result(label, url, [], {}, "MAX не подтвердил ID канала")
            profile.pop("name")
            return social_result(label, url, found, profile, available=True)
        except urllib.error.HTTPError as error:
            if error.code == 429:
                max_limited.set()
                return social_result(label, url, [], {}, "Проверка отложена: MAX ограничил запросы", deferred=True)
            return social_result(label, url, [], {}, f"MAX: HTTP {error.code}")
        except (OSError, EOFError, HTTPException, ValueError) as error:
            return social_result(label, url, [], {}, str(error))

    def read_shared_feed(
        row: tuple[str, str, str, str], limited: Event | None = None, provider: str = "",
    ) -> tuple[list[dict], dict]:
        rate_limited = limited is not None and limited.is_set()
        if rate_limited or time.monotonic() >= deadline:
            status = pending_publisher(row)
            status["error"] = (f"Проверка отложена: {provider} ограничил запросы" if rate_limited
                               else "Проверка отложена: истекло время сбора")
            return [], status
        previous = previous_sources.get(row[2]) if incremental or row[3] == "site" else None
        articles, status = read_publisher(row, previous=previous)
        if limited is not None and status.get("deferred"):
            limited.set()
        return articles, status

    def social_priority(url: str) -> tuple[bool, str]:
        previous = previous_sources.get(url, {})
        retry_first = not incremental and not previous.get("deferred", False)
        return retry_first, previous.get("checkedAt", "")

    telegram_channels = schedule_social_checks(
        selected["telegram"], lambda row: f"https://t.me/s/{row[1]}", previous_sources, incremental,
    )
    vk_communities = schedule_social_checks(
        selected["vk"], lambda row: f"https://vk.ru/{row[1]}", previous_sources, incremental,
    )
    instagram_pages = sorted(selected["instagram"], key=lambda row: social_priority(f"{INSTAGRAM_BASE}/{row[1]}/"))
    max_channels = sorted(
        selected["max"],
        key=lambda row: (row[1] not in {"luzhniki_life", "aqualuzhniki_live"},
                         previous_sources.get(f"{max_news.BASE}/{row[1]}/", {}).get("lastAttemptedAt", "")),
    )
    direct_publishers = sorted(direct, key=lambda row: social_priority(row[2]))
    site_publishers = sorted(discovered_sites, key=lambda row: previous_sources.get(row[2], {}).get("checkedAt", ""))
    dzen_channels = sorted(dzen, key=lambda row: previous_sources.get(row[2], {}).get("checkedAt", ""))
    indexed_publishers = sorted(indexed, key=lambda row: social_priority(row[2]))
    def finish_vk(results):
        results = list(results)
        retry_indices = [i for i, (_, source) in enumerate(results) if not source["ok"] and not source.get("deferred")]
        if not retry_indices or incremental or vk_limited.is_set() or time.monotonic() >= deadline:
            return results
        with ThreadPoolExecutor(max_workers=2) as pool:
            retries = pool.map(read_vk, (vk_communities[i] for i in retry_indices))
            for i, result in zip(retry_indices, retries):
                if not result[1].get("deferred"):
                    results[i] = result
        return results

    with (
        ThreadPoolExecutor(max_workers=10) as direct_pool,
        ThreadPoolExecutor(max_workers=8) as site_pool,
        ThreadPoolExecutor(max_workers=4) as indexed_pool,
        ThreadPoolExecutor(max_workers=4) as dzen_pool,
        ThreadPoolExecutor(max_workers=6) as telegram_pool,
        ThreadPoolExecutor(max_workers=5) as vk_pool,
        ThreadPoolExecutor(max_workers=5) as instagram_pool,
        ThreadPoolExecutor(max_workers=4) as max_pool,
        ThreadPoolExecutor(max_workers=6) as batches,
    ):
        direct_results = direct_pool.map(read_shared_feed, direct_publishers)
        indexed_results = indexed_pool.map(lambda row: read_shared_feed(row, google_limited, "Google News"), indexed_publishers)
        dzen_results = dzen_pool.map(lambda row: read_shared_feed(row, dzen_limited, "Дзен"), dzen_channels)
        telegram_results = telegram_pool.map(read_telegram, telegram_channels)
        instagram_results = instagram_pool.map(read_instagram, instagram_pages)
        vk_results = vk_pool.map(read_vk, vk_communities)
        pending = {
            batches.submit(list, chain(direct_results, indexed_results, dzen_results)): "СМИ / RSS",
            batches.submit(list, telegram_results): "Telegram",
            batches.submit(list, instagram_results): "Instagram",
            batches.submit(finish_vk, vk_results): "VK",
            batches.submit(list, max_pool.map(read_max, max_channels)): "MAX",
        }
        if site_publishers:
            pending[batches.submit(list, site_pool.map(read_shared_feed, site_publishers))] = "СМИ / RSS"
        for future in as_completed(pending):
            batch_feeds = {name: [] for name in FEED_NAMES}
            batch_sources = []
            for articles, source in future.result():
                source.setdefault("type", pending[future])
                previous = previous_sources.get(source["url"], {})
                if source.get("deferred") and previous:
                    if incremental:
                        continue
                    if source["type"] in {"MAX", "СМИ / RSS"} and not previous.get("deferred"):
                        batch_sources.append(previous)
                        continue
                if source["type"] == "MAX":
                    if not source.get("deferred"):
                        source["lastAttemptedAt"] = source["checkedAt"]
                    elif previous.get("lastAttemptedAt"):
                        source["lastAttemptedAt"] = previous["lastAttemptedAt"]
                last_published = previous.get("lastPublishedAt")
                if last_published and last_published > source.get("lastPublishedAt", ""):
                    source["lastPublishedAt"] = last_published
                batch_sources.append(source)
                for article in articles:
                    add_article(batch_feeds, article)
            for topic, articles in batch_feeds.items():
                feeds[topic].extend(articles)
            sources.extend(batch_sources)
            if on_batch and batch_sources:
                on_batch(pending[future], batch_feeds, batch_sources)
    return feeds, sources


def canonical_url(value: str) -> str:
    if instagram := instagram_post_address(value):
        return f"{INSTAGRAM_BASE}/p/{instagram[0]}/"
    parsed = urllib.parse.urlsplit(value)
    host = parsed.netloc.casefold()
    path = parsed.path
    if host in {"t.me", "telegram.me"}:
        host = "t.me"
        path = (path.removeprefix("/s") if path.startswith("/s/") else path).casefold()
    if host in {"vk.com", "www.vk.com", "vk.ru", "www.vk.ru"}:
        host = "vk.ru"
    if host == "news.google.com":
        path = path.removeprefix("/rss") if path.startswith("/rss/articles/") else path
    query = [(key, value) for key, value in urllib.parse.parse_qsl(parsed.query, keep_blank_values=True)
             if not key.casefold().startswith("utm_") and key.casefold() not in {"fbclid", "gclid", "ysclid", "yclid"}
             and not (host == "news.google.com" and key == "oc")]
    return urllib.parse.urlunsplit(("https", host, path, urllib.parse.urlencode(query), ""))


def publisher_story(article: dict) -> tuple[str, str, str] | None:
    publisher = (urllib.parse.urlsplit(article.get("sourceUrl") or "").hostname or "").removeprefix("www.")
    if not publisher or publisher == "news.google.com" or article.get("via") in {"Telegram", "VK", "Instagram", "MAX", "Дзен", "Форум", "Блог"}:
        return None
    title = re.sub(r"\W+", " ", article["title"].casefold()).strip()
    return (publisher, title, article["publishedAt"][:10]) if title else None


def publication_priority(article: dict) -> int:
    via = article.get("via", "")
    if via.endswith(" sitemap"):
        return 2
    return int(via != "Google News RSS")


@dataclass
class Publication:
    article: dict
    topics: set[str]
    rank: tuple[int, bool, str]
    previous_id: str | None


def merge_feeds(old: dict, new: dict, cutoff: str, keep_from: str | None = None) -> dict:
    by_url: dict[str, Publication] = {}
    for feeds, fresh in ((old, False), (new, True)):
        for topic, articles in feeds.items():
            for article in articles:
                if not isinstance(article, dict) or not https_url(article.get("url")):
                    continue
                title, published = article.get("title"), article.get("publishedAt", "")
                if not isinstance(title, str) or not title.strip() or not isinstance(published, str) or published[:10] < cutoff[:10]:
                    continue
                publisher = (urllib.parse.urlsplit(article.get("sourceUrl") or "").hostname or "").removeprefix("www.")
                if publisher in NON_NEWS_HOSTS:
                    continue
                key = canonical_url(article["url"])
                rank = (publication_priority(article), fresh, published)
                entry = by_url.setdefault(key, Publication(article, set(), rank, None))
                entry.topics.add(topic)
                if not fresh and entry.previous_id is None:
                    entry.previous_id = article.get("id")
                if rank >= entry.rank:
                    entry.article, entry.rank = article, rank

    direct: dict[tuple[str, str, str], list[Publication]] = {}
    for entry in by_url.values():
        story = publisher_story(entry.article)
        if story and entry.article.get("via") != "Google News RSS":
            direct.setdefault(story, []).append(entry)
    for key, entry in tuple(by_url.items()):
        if entry.article.get("via") != "Google News RSS":
            continue
        matches = direct.get(publisher_story(entry.article), [])
        if len(matches) == 1:
            target = matches[0]
            target.topics.update(entry.topics)
            target.previous_id = target.previous_id or entry.previous_id
            del by_url[key]

    result: dict[str, list[dict]] = {name: [] for name in dict.fromkeys(chain(old, new))}
    used_ids: set[str] = set()
    for key, entry in sorted(by_url.items(), key=lambda pair: pair[1].article["publishedAt"], reverse=True):
        article = entry.article.copy()
        article_id = entry.previous_id or article.get("id")
        if not article_id or article_id in used_ids:
            article_id = hashlib.sha256(key.encode()).hexdigest()
        used_ids.add(article_id)
        article["id"] = article_id
        article["sentiment"] = article.get("sentiment") or classify_sentiment(article["title"])
        for topic in entry.topics:
            result[topic].append(article)
    for topic, articles in result.items():
        # Keep every collected post in the visible 30-day statistics window.
        recent_count = sum(article["publishedAt"][:10] >= keep_from for article in articles) if keep_from else 0
        result[topic] = articles[:max(1500, recent_count)]
    return result


def merge(old: list[dict], new: list[dict], cutoff: str, keep_from: str | None = None) -> list[dict]:
    return merge_feeds({"feed": old}, {"feed": new}, cutoff, keep_from)["feed"]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--migrate-existing", action="store_true")
    parser.add_argument("--platform", default="")
    parser.add_argument("--source", default="")
    parser.add_argument("--request-id", default="")
    parser.add_argument("--incremental", action="store_true")
    parser.add_argument("--publish-with", type=Path)
    args = parser.parse_args()
    if args.request_id and (not args.platform or not re.fullmatch(r"[a-f0-9-]{36}", args.request_id)):
        parser.error("Неверный идентификатор выборочного сбора")
    if args.incremental and (args.platform or args.migrate_existing):
        parser.error("Быстрый сбор запускается отдельно от проверки одной площадки и миграции")
    now = datetime.now(timezone.utc)
    existing = filter_snapshot_sources(load_snapshot(DATABASE, OUTPUT))
    if args.migrate_existing:
        if args.platform or args.source:
            parser.error("Миграция выполняется отдельно от сбора")
        updated = existing["updatedAt"]
        existing["feeds"] = reclassify_archive(existing["feeds"])
        save_snapshot(DATABASE, OUTPUT, existing, updated, split_sources=True)
        print("Темы и тональность архива обновлены без изменения времени сбора")
        return
    cutoff = (now - timedelta(days=120)).isoformat(timespec="seconds").replace("+00:00", "Z")
    keep_from = (now - timedelta(days=31)).date().isoformat()
    previous_feeds = backfill_object_feeds(existing.get("feeds", {}))
    combined = {source["url"]: source for source in existing.get("sources", [])}
    previous_full = existing.get("fullUpdatedAt", existing.get("updatedAt"))
    last_written = datetime.fromisoformat(existing["updatedAt"].replace("Z", "+00:00")) if existing.get("updatedAt") else None
    checkpoints = {name: [] for name in FEED_NAMES}

    def publish(batches, catalog, label, *, full=False, receipt=None, staged_files=()):
        nonlocal last_written
        finished = datetime.now(timezone.utc).replace(microsecond=0)
        if last_written is not None:
            finished = max(finished, last_written + timedelta(seconds=1))
        updated = finished.isoformat(timespec="seconds").replace("+00:00", "Z")
        feeds = merge_feeds(previous_feeds, batches, cutoff, keep_from)
        receipts = existing.get("sourceRefreshes", [])
        if receipt:
            receipts = [receipt, *[row for row in receipts if row["id"] != receipt["id"]][:39]]
        save_snapshot(DATABASE, OUTPUT, {
            "schemaVersion": 1,
            "updatedAt": updated,
            "fullUpdatedAt": updated if full else previous_full,
            "sources": catalog,
            "feeds": feeds,
            "sourceRefreshes": receipts,
        }, updated, split_sources=True)
        last_written = finished
        if args.publish_with:
            subprocess.run(["bash", str(args.publish_with), label, *map(str, staged_files)], check=True)
        return feeds

    def publish_batch(label, feeds, sources):
        for topic, articles in feeds.items():
            checkpoints[topic].extend(articles)
        combined.update((source["url"], source) for source in sources)
        if any(feeds.values()):
            publish(checkpoints, list(combined.values()), f"News: {label}")

    if not args.platform and args.publish_with:
        new_sources = pending_social_sources(combined)
        new_sources.extend(source for entry in MAX_CATALOG if (source := max_news.initial_status(entry))["url"] not in combined)
        new_sources.extend(pending_publisher(row) for row in configured_catalogs()["media"][0] if row[2] not in combined)
        recovery_file = DATABASE.with_name("max-status-recovery.json")
        pending_files = ()
        if recovery_file.exists():
            records = json.loads(recovery_file.read_text(encoding="utf-8"))
            recovered = max_news.recover_statuses(combined, records)
            combined.update(recovered)
            recovery_file.unlink()
            pending_files = (recovery_file,)
        combined.update((source["url"], source) for source in new_sources)
        if new_sources or pending_files:
            label = "Register news sources" if new_sources else "Restore last MAX checks"
            publish(checkpoints, list(combined.values()), label, staged_files=pending_files)
            existing["sources"] = list(combined.values())

    try:
        new, sources = collect(
            now, existing, args.platform, args.source, incremental=args.incremental,
            on_batch=publish_batch if args.publish_with and not args.platform else None,
        )
    except ValueError as error:
        parser.error(str(error))
    success = sum(source["ok"] for source in sources)
    if success == 0 and not args.platform:
        raise SystemExit("Все источники недоступны; текущий снимок сохранён")
    full = not (args.platform or args.incremental)
    combined.update((source["url"], source) for source in sources)
    catalog = [combined[source["url"]] for source in sources] if full else list(combined.values())
    receipt = None
    if args.request_id:
        receipt = {"id": args.request_id, "total": len(sources), "available": success,
                   "deferred": sum(bool(source.get("deferred")) for source in sources)}
    label = "Full news scan" if full else "News source refresh" if args.platform else "Incremental news scan"
    feeds = publish(new, catalog, label, full=full, receipt=receipt)
    counts = "; ".join(f"{FEED_NAMES[name]}: {len(articles)}" for name, articles in feeds.items())
    print(f"{counts}; доступных источников: {success}")


if __name__ == "__main__":
    main()
