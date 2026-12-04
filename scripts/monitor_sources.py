"""Check official catalog sources and publish confirmed before/after changes.

The first successful read establishes a baseline. A changed snapshot must be seen
twice before it is published; failed requests never replace the baseline.
"""
from __future__ import annotations

import concurrent.futures
import datetime as dt
import difflib
from functools import lru_cache
import hashlib
import html
from html.parser import HTMLParser
import io
import json
from pathlib import Path
import re
import ssl
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import unicodedata
from typing import NamedTuple

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "updates-data.json"
MAX_BYTES = 5_000_000
MAX_FACTS = 1000
USER_AGENT = "Mozilla/5.0"
GLOBAL_SIGN_INTERMEDIATE = "https://secure.globalsign.com/cacert/gsgccr46ovtlsca2025.crt"
GLOBAL_SIGN_SHA256 = "d160e2de4e56cb10b66c1cb0adcb79cf93c78dcd9db30c2018220262c04063f9"
MONEY = re.compile(r"(?:\d[\d\s\u00a0]*\s*(?:₽|руб\.?|р\./|р\b))", re.I)
TIME = re.compile(r"\b(?:[01]?\d|2[0-3])[:.]\d\d\b")
CLOCK = re.compile(r"(?<!\d)(?<!\d\.)(?:[01]?\d|2[0-3])[:.][0-5]\d(?!\d|\.\d)")
PROMO = re.compile(r"\b(?:акци\w*|скидк\w*|промокод\w*|бесплатн\w*)\b|\d+\s*%", re.I)
CONDITIONS = re.compile(r"\b(?:возврат\w*|возвраща\w*)\b", re.I)
SCHEDULE = re.compile(r"\b(?:расписани\w*|режим\w*|сеанс\w*|время\s+работы|часы\s+работы|ежедневно|понедельник|вторник|среда|четверг|пятница|суббота|воскресенье|будни|выходные)\b", re.I)
STATUS = re.compile(r"\b(?:открыти\w*|закрыт\w*|не\s+работа\w*|временно\s+не\s+работа\w*)\b", re.I)
OBJECT = re.compile(r"\b(?:каток|катка|катке|катки|л[её]д|арена|арены|арене|стадион|корт|кортов|теннис|аквапарк|аквакомплекс|бассейн|прокат|посещение|билет)\b", re.I)
NOISE = re.compile(r"captcha|access denied|cloudflare|enable javascript|проверка браузера|доступ ограничен", re.I)
BLOCKS = {"address", "article", "blockquote", "br", "dd", "div", "dl", "dt", "h1", "h2", "h3", "h4", "h5", "h6", "li", "main", "p", "section", "td", "th", "tr"}
HEADINGS = {f"h{rank}": rank for rank in range(1, 7)}
SKIP = {"script", "style", "svg", "nav", "footer", "header", "form", "noscript"}


class Reading(NamedTuple):
    status: str
    facts: list[str]
    error: str
    locations: dict[str, str] | None = None


def now() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def clean(value: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(value).replace("\u200b", " ")).strip(" ·|—-\n\t")[:300]


class VisibleLines(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.lines: list[str] = []
        self.paths: list[str] = []
        self.headings: list[tuple[int, str]] = []
        self.heading_level: int | None = None
        self.skipped: list[str] = []

    def flush(self) -> None:
        line = clean(" ".join(self.parts))
        if line:
            if self.heading_level is not None:
                self.headings = [(level, value) for level, value in self.headings if level < self.heading_level]
                self.headings.append((self.heading_level, line[:120]))
            path = " › ".join(value for _, value in self.headings[-2:])
            if not self.lines or line != self.lines[-1] or path != self.paths[-1]:
                self.lines.append(line)
                self.paths.append(path)
        self.parts = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in SKIP:
            self.skipped.append(tag)
        if not self.skipped and tag in BLOCKS:
            self.flush()
            if tag in HEADINGS:
                self.heading_level = HEADINGS[tag]

    def handle_endtag(self, tag: str) -> None:
        if self.skipped:
            if tag == self.skipped[-1]:
                self.skipped.pop()
            return
        if tag in BLOCKS:
            self.flush()
            if tag in HEADINGS:
                self.heading_level = None

    def handle_data(self, data: str) -> None:
        if not self.skipped:
            self.parts.append(data)


def remember_location(locations: dict[str, str], fact: str, path: str) -> None:
    if locations.setdefault(fact, path) != path:
        locations[fact] = ""


def extract_html(body: str, locations: dict[str, str] | None = None) -> list[str]:
    parser = VisibleLines()
    parser.feed(body)
    parser.flush()
    facts = select_facts(parser.lines, parser.paths, locations)
    if facts:
        return facts
    content = select_content(parser.lines)
    if locations is not None:
        relevant = set(content)
        for line, path in zip(parser.lines, parser.paths):
            if line in relevant:
                remember_location(locations, line, path)
    return content


def select_content(lines: list[str]) -> list[str]:
    """Fallback for object pages with useful text but no explicit tariff lines."""
    found = {clean(line) for line in lines if 35 <= len(clean(line)) <= 260 and OBJECT.search(line) and re.search(r"[.,!?;:—–]", line) and not NOISE.search(line)}
    return sorted(found, key=lambda value: (value.casefold(), value))[:80]


def select_facts(lines: list[str], paths: list[str] | None = None, locations: dict[str, str] | None = None) -> list[str]:
    facts: set[str] = set()
    heading = ""
    prior = ""
    for index, raw in enumerate(lines):
        line = clean(raw)
        if not line or len(line) > 260 or NOISE.search(line):
            continue
        if (SCHEDULE.search(line) or re.search(r"(?:стоимость|тариф|прайс|цены|акции|скидки|прокат)", line, re.I)) and len(line) < 90:
            heading = line
        has_money = bool(MONEY.search(line))
        has_time = bool(TIME.search(line) and (SCHEDULE.search(line) or SCHEDULE.search(heading)))
        has_promo = bool(PROMO.search(line) and ("%" in line or "промокод" in line.lower() or "бесплатн" in line.lower()))
        has_status = bool(STATUS.search(line) and ("2026" in line or "2027" in line or len(line) < 90))
        if has_money or has_time or has_promo or has_status:
            if len(line) < 22 and prior and len(prior) < 100 and not MONEY.search(prior) and not TIME.search(prior):
                line = f"{prior}: {line}"
            elif has_time and not SCHEDULE.search(line) and heading:
                line = f"{heading}: {line}"
            facts.add(line)
            if paths is not None and locations is not None:
                remember_location(locations, line, paths[index])
        prior = clean(raw)
    return sorted(facts, key=lambda value: (value.casefold(), value))[:MAX_FACTS]


def extract_gum(data: dict) -> list[str]:
    facts = []
    for item in data.get("items", []):
        title = clean(str(item.get("title", "")))
        prices = item.get("prices")
        if not title or prices in (-1, None):
            continue
        if isinstance(prices, list):
            price = " / ".join("бесплатно" if p is None else f"{p} ₽" for p in prices)
        else:
            price = clean(str(prices))
        facts.append(f"{title} · категория {item.get('type', 'общая')}: {price}")
    return sorted(set(facts), key=lambda value: (value.casefold(), value))


def ocr_pdf(raw: bytes) -> list[tuple[str, str]]:
    """Read image-only official price lists when the runner has OCR installed."""
    with tempfile.TemporaryDirectory() as directory:
        document = Path(directory) / "source.pdf"
        document.write_bytes(raw)
        prefix = Path(directory) / "page"
        subprocess.run(["pdftoppm", "-f", "1", "-l", "5", "-r", "160", "-png", str(document), str(prefix)], check=True, capture_output=True, timeout=90)
        lines = []
        for image in sorted(Path(directory).glob("page-*.png")):
            result = subprocess.run(["tesseract", str(image), "stdout", "-l", "rus+eng"], check=True, capture_output=True, timeout=45)
            page = int(image.stem.rsplit("-", 1)[1])
            lines.extend((line, f"Страница {page} PDF") for line in result.stdout.decode("utf-8", errors="replace").splitlines())
        return lines


@lru_cache(maxsize=1)
def luzhniki_tls_context() -> ssl.SSLContext:
    # The operator currently serves only the leaf certificate. Supply its
    # published intermediate while retaining normal hostname/TLS verification.
    der = urllib.request.urlopen(GLOBAL_SIGN_INTERMEDIATE, timeout=12).read()
    if hashlib.sha256(der).hexdigest() != GLOBAL_SIGN_SHA256:
        raise ValueError("Изменился сертификат GlobalSign; нужна проверка цепочки")
    context = ssl.create_default_context()
    context.load_verify_locations(cadata=ssl.DER_cert_to_PEM_cert(der))
    return context


def open_verified(request: urllib.request.Request, url: str) -> tuple[str, bytes]:
    hostname = urllib.parse.urlparse(url).hostname or ""
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=18) as response:
                return response.headers.get("Content-Type", "").lower(), response.read(MAX_BYTES + 1)
        except urllib.error.URLError as error:
            if isinstance(error.reason, ssl.SSLCertVerificationError) and (hostname == "luzhniki.ru" or hostname.endswith(".luzhniki.ru")):
                context = luzhniki_tls_context()
                with urllib.request.urlopen(request, timeout=18, context=context) as response:
                    return response.headers.get("Content-Type", "").lower(), response.read(MAX_BYTES + 1)
            if isinstance(error, urllib.error.HTTPError) and error.code not in (408, 429, 500, 502, 503, 504):
                raise
            if attempt == 2:
                raise
            time.sleep(attempt + 1)
    raise RuntimeError("Не удалось загрузить источник")


def read_source(source: dict) -> Reading:
    url = source["url"]
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/pdf,application/json;q=0.9,*/*;q=0.7", "Accept-Language": "ru-RU,ru;q=0.9"})
    locations: dict[str, str] = {}
    try:
        content_type, raw = open_verified(request, url)
        if len(raw) > MAX_BYTES:
            return Reading("error", [], "Документ больше 5 МБ")
        if url.lower().split("?")[0].endswith(".pdf") or "application/pdf" in content_type:
            try:
                from pypdf import PdfReader
            except ImportError:
                return Reading("error", [], "Не установлен модуль чтения PDF")
            reader = PdfReader(io.BytesIO(raw))
            lines = []
            for index, page in enumerate(reader.pages[:30], start=1):
                lines.extend((line, f"Страница {index} PDF") for line in (page.extract_text() or "").splitlines())
            if not any(clean(line) for line, _ in lines):
                try:
                    lines = ocr_pdf(raw)
                except (OSError, subprocess.SubprocessError):
                    pass
            facts = select_facts([line for line, _ in lines], [path for _, path in lines], locations)
        elif "api/?date=" in url and "gum-katok.ru" in url:
            facts = extract_gum(json.loads(raw.decode("utf-8-sig")))
        else:
            charset = re.search(r"charset=([\w-]+)", content_type)
            page = raw.decode(charset.group(1) if charset else "utf-8", errors="replace")
            if NOISE.search(page[:10000]) and len(page) < 25000:
                return Reading("error", [], "Сайт ограничил доступ к странице")
            facts = extract_html(page, locations)
        if not facts:
            return Reading("no_data", [], "Не удалось извлечь цены, расписание или условия")
        return Reading("ok", facts, "", {fact: locations[fact] for fact in facts if locations.get(fact)})
    except Exception as error:
        return Reading("error", [], str(error)[:180])


def category(line: str) -> str:
    if CONDITIONS.search(line):
        return "Условия"
    if MONEY.search(line) or "₽" in line:
        return "Цена"
    if PROMO.search(line):
        return "Акция"
    if CLOCK.search(line) or SCHEDULE.search(line):
        return "Расписание"
    if STATUS.search(line):
        return "Статус"
    return "Содержимое"


def comparable(line: str) -> str:
    kind = category(line)
    if kind == "Цена":
        line = MONEY.sub("# ₽", line)
    elif kind == "Расписание":
        line = CLOCK.sub("##:##", line)
    elif kind == "Акция":
        line = re.sub(r"\d+\s*%", "#%", line)
    return clean(line).casefold()


def typography_key(value: str) -> str:
    value = unicodedata.normalize("NFKC", value).casefold()
    value = re.sub(r"[‑–—−]", "-", value)
    value = re.sub(r"\s*([:;,!?«»-])\s*", r"\1", value)
    return re.sub(r"\s+", " ", value).strip()


def make_diff(before: list[str], after: list[str], before_locations: dict | None = None, after_locations: dict | None = None) -> list[dict]:
    before_locations = before_locations or {}
    after_locations = after_locations or {}
    old_by_text = {typography_key(value): value for value in sorted(before)}
    new_by_text = {typography_key(value): value for value in sorted(after)}
    removed = sorted(value for key, value in old_by_text.items() if key not in new_by_text)
    added = sorted(value for key, value in new_by_text.items() if key not in old_by_text)
    changes = []

    def same_location(old: str, new: str) -> bool:
        first, second = before_locations.get(old), after_locations.get(new)
        return not first or not second or typography_key(first) == typography_key(second)

    def change(old: str | None, new: str | None) -> dict:
        result = {"type": category(old or new), "before": old, "after": new}
        if old in before_locations:
            result["beforeLocation"] = before_locations[old]
        if new in after_locations:
            result["afterLocation"] = after_locations[new]
        return result

    for old in removed:
        # Pair only an unambiguous tariff/session label. A generic "from 300 ₽"
        # must never be paired with a different session merely by similarity.
        same = [new for new in added if category(old) == category(new) and comparable(old) == comparable(new) and same_location(old, new)]
        old_same = [other for other in removed if comparable(other) == comparable(old)]
        match = same[0] if len(same) == len(old_same) == 1 else None
        if not match and category(old) == "Содержимое":
            similar = [(difflib.SequenceMatcher(None, old, new).ratio(), new) for new in added if category(new) == "Содержимое" and same_location(old, new)]
            similar.sort(reverse=True)
            if similar and similar[0][0] >= 0.86 and (len(similar) == 1 or similar[0][0] - similar[1][0] >= 0.08):
                match = similar[0][1]
        if match:
            added.remove(match)
        changes.append(change(old, match))
    changes.extend(change(None, new) for new in added)
    return changes


def update_state(previous: dict, sources: list[dict], results: dict, checked_at: str) -> dict:
    prior_sources = previous.get("sources", {})
    history = list(previous.get("changes", []))
    current = {}
    for source in sources:
        url = source["url"]
        key = hashlib.sha256(url.encode()).hexdigest()[:16]
        old = prior_sources.get(key, {})
        status, facts, error, *details = results[url]
        locations = (details[0] or {}) if details else {}
        record = {**source, "status": status, "checkedAt": checked_at, "lastSuccessAt": old.get("lastSuccessAt"), "error": error, "facts": old.get("facts", []), "locations": old.get("locations", {}), "candidate": old.get("candidate")}
        if status == "ok":
            record["lastSuccessAt"] = checked_at
            if not old.get("facts") or set(facts) == set(old["facts"]):
                record["facts"] = facts
                record["locations"] = locations
                record["candidate"] = None
            elif set((old.get("candidate") or {}).get("facts", [])) == set(facts):
                differences = make_diff(old["facts"], facts, record["locations"], locations)
                if differences:
                    history.insert(0, {"id": hashlib.sha256((url + checked_at).encode()).hexdigest()[:16], "detectedAt": checked_at, "firstSeenAt": old["candidate"]["firstSeenAt"], "url": url, "sections": source["sections"], "venues": source["venues"], "roles": source["roles"], "differences": differences})
                record["facts"] = facts
                record["locations"] = locations
                record["candidate"] = None
            else:
                record["candidate"] = {"facts": facts, "firstSeenAt": checked_at}
        current[key] = record
    return {"version": 1, "generatedAt": checked_at, "firstRunAt": previous.get("firstRunAt", checked_at), "venues": previous.get("venues", []), "sources": current, "changes": history}


def write_feed(data: dict) -> None:
    from xml.etree.ElementTree import Element, SubElement, ElementTree
    channel = Element("rss", version="2.0")
    feed = SubElement(channel, "channel")
    for key, value in [("title", "Изменения официальных сайтов — обзор Лужников"), ("link", "https://federegorov.github.io/moscow-rinks-2026/updates.html"), ("description", "Подтверждённые изменения цен, расписания и условий на официальных сайтах объектов"), ("language", "ru")]:
        SubElement(feed, key).text = value
    for change in data["changes"][:100]:
        item = SubElement(feed, "item")
        SubElement(item, "title").text = f"{', '.join(change['venues'][:2])}: изменение на официальной странице"
        SubElement(item, "link").text = change["url"]
        SubElement(item, "guid", isPermaLink="false").text = change["id"]
        date = dt.datetime.fromisoformat(change["detectedAt"].replace("Z", "+00:00"))
        SubElement(item, "pubDate").text = date.strftime("%a, %d %b %Y %H:%M:%S +0000")
        SubElement(item, "description").text = "\n".join(f"{d['type']}: {d['before'] or '—'} → {d['after'] or '—'}" for d in change["differences"])
    ElementTree(channel).write(ROOT / "updates.xml", encoding="utf-8", xml_declaration=True)


def main() -> None:
    catalog = json.loads(subprocess.check_output(["node", str(ROOT / "scripts/export_monitor_sources.js")], cwd=ROOT))
    previous = json.loads(OUTPUT.read_text()) if OUTPUT.exists() else {}
    checked_at = now()
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        values = list(pool.map(read_source, catalog["sources"]))
    results = {source["url"]: value for source, value in zip(catalog["sources"], values)}
    data = update_state(previous, catalog["sources"], results, checked_at)
    data["venues"] = catalog["venues"]
    OUTPUT.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    write_feed(data)
    counts = {status: sum(value["status"] == status for value in data["sources"].values()) for status in ("ok", "no_data", "error")}
    print(f"Checked {len(catalog['sources'])} official URLs, {len(catalog['venues'])} venues: {counts}; confirmed changes: {len(data['changes'])}")


if __name__ == "__main__":
    main()
