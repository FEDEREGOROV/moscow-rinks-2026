"""Transactional news storage and the JSON export used by GitHub Pages."""

from __future__ import annotations

import gzip
import json
import os
import sqlite3
import zlib
from contextlib import closing, contextmanager
from pathlib import Path
from shutil import copyfileobj
from tempfile import TemporaryDirectory


SCHEMA_VERSION = 5
SCHEMA = """
CREATE TABLE IF NOT EXISTS collection_run (
    started_at TEXT PRIMARY KEY,
    finished_at TEXT NOT NULL,
    source_count INTEGER NOT NULL CHECK (source_count > 0),
    available_sources INTEGER NOT NULL CHECK (available_sources BETWEEN 1 AND source_count),
    publication_count INTEGER NOT NULL CHECK (publication_count >= 0)
);
CREATE TABLE IF NOT EXISTS snapshot_metadata (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    updated_at TEXT NOT NULL,
    full_updated_at TEXT,
    source_refreshes TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS publication (
    id TEXT PRIMARY KEY,
    url TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL CHECK (length(title) > 0),
    publisher TEXT NOT NULL CHECK (length(publisher) > 0),
    publisher_url TEXT,
    published_at TEXT NOT NULL,
    via TEXT NOT NULL,
    sentiment TEXT NOT NULL CHECK (sentiment IN ('negative', 'neutral', 'positive')),
    engagement TEXT,
    source_modified_at TEXT
);
CREATE TABLE IF NOT EXISTS instagram_caption (
    publication_id TEXT PRIMARY KEY REFERENCES publication(id) ON DELETE CASCADE,
    description TEXT NOT NULL CHECK (length(description) > 0)
);
CREATE TABLE IF NOT EXISTS topic (
    name TEXT PRIMARY KEY,
    position INTEGER NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS publication_topic (
    topic TEXT NOT NULL REFERENCES topic(name),
    publication_id TEXT NOT NULL REFERENCES publication(id),
    PRIMARY KEY (topic, publication_id)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS source (
    url TEXT PRIMARY KEY,
    position INTEGER NOT NULL UNIQUE,
    name TEXT NOT NULL,
    platform TEXT NOT NULL,
    checked_at TEXT NOT NULL,
    available INTEGER NOT NULL CHECK (available IN (0, 1)),
    publication_count INTEGER NOT NULL CHECK (publication_count >= 0),
    details TEXT NOT NULL
);
"""
SOURCE_CORE = {"url", "name", "type", "checkedAt", "ok", "count"}


def pack_title(title: str) -> str | bytes:
    encoded = title.encode("utf-8")
    if len(encoded) < 256:
        return title
    compressed = zlib.compress(encoded)
    return compressed if len(compressed) < len(encoded) else title


def open_readonly(path: Path) -> sqlite3.Connection:
    connection = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)
    if connection.execute("PRAGMA user_version").fetchone()[0] not in (1, 2, 3, 4, SCHEMA_VERSION):
        connection.close()
        raise ValueError("Неизвестная версия базы новостей")
    return connection


@contextmanager
def snapshot_database(database: Path):
    if database.suffix != ".gz":
        yield database
    elif not database.exists():
        yield database.with_suffix("")
    else:
        with TemporaryDirectory() as directory:
            uncompressed = Path(directory) / database.stem
            with gzip.open(database, "rb") as source, uncompressed.open("wb") as target:
                copyfileobj(source, target)
            yield uncompressed


def read_snapshot(connection: sqlite3.Connection) -> dict:
    version = connection.execute("PRAGMA user_version").fetchone()[0]
    updated = connection.execute("SELECT MAX(started_at) FROM collection_run").fetchone()[0]
    metadata = connection.execute("SELECT updated_at, full_updated_at, source_refreshes FROM snapshot_metadata").fetchone() if version >= 4 else None
    if metadata:
        updated, full_updated, refreshes = metadata
    if not updated:
        raise ValueError("В базе нет завершённых сборов")
    feeds = {name: [] for (name,) in connection.execute("SELECT name FROM topic ORDER BY position")}
    publications = {}
    for row in connection.execute("SELECT * FROM publication ORDER BY published_at DESC, id"):
        article_id, url, title, publisher, publisher_url, published, via, tone, engagement, modified = row
        if isinstance(title, bytes):
            title = zlib.decompress(title).decode("utf-8")
        article = {"id": article_id, "title": title, "url": url, "source": publisher, "sourceUrl": publisher_url,
                   "publishedAt": published, "via": via, "sentiment": tone}
        if engagement is not None:
            article["engagement"] = json.loads(engagement)
        if modified is not None:
            article["sourceModifiedAt"] = modified
        publications[article_id] = article
    if version >= 2:
        table = "instagram_video" if version == 2 else "instagram_caption"
        for article_id, description in connection.execute(f"SELECT publication_id, description FROM {table}"):
            publications[article_id]["description"] = description
    for topic, article_id in connection.execute("""
        SELECT pt.topic, pt.publication_id FROM publication_topic pt
        JOIN publication p ON p.id = pt.publication_id
        ORDER BY p.published_at DESC, p.id
    """):
        feeds[topic].append(publications[article_id])
    sources = []
    for row in connection.execute("""
        SELECT url, name, platform, checked_at, available, publication_count, details
        FROM source ORDER BY position
    """):
        url, name, platform, checked, available, count, details = row
        sources.append({"url": url, "name": name, "type": platform, "checkedAt": checked,
                        "ok": bool(available), "count": count, **json.loads(details)})
    snapshot = {"schemaVersion": 1, "updatedAt": updated, "sources": sources, "feeds": feeds}
    if metadata:
        snapshot.update(fullUpdatedAt=full_updated, sourceRefreshes=json.loads(refreshes))
    return snapshot


def load_snapshot(database: Path, export: Path) -> dict:
    with snapshot_database(database) as readable:
        if readable.exists():
            with closing(open_readonly(readable)) as connection:
                return read_snapshot(connection)
    if export.exists():
        snapshot = json.loads(export.read_text(encoding="utf-8"))
        sources = export.with_name(export.stem + "-sources.json")
        if snapshot.get("sourcesFile") == sources.name:
            statuses = json.loads(sources.read_text(encoding="utf-8"))
            if statuses["updatedAt"] != snapshot["updatedAt"]:
                raise ValueError("Выгрузки новостей и источников относятся к разным сборам")
            snapshot["sources"] = statuses["sources"]
            snapshot.pop("sourcesFile")
        return snapshot
    return {"feeds": {}, "sources": []}


def replace_snapshot(connection: sqlite3.Connection, snapshot: dict, finished_at: str) -> None:
    feeds, sources = snapshot["feeds"], snapshot["sources"]
    publications = {}
    for articles in feeds.values():
        for article in articles:
            article_id = article["id"]
            if publications.setdefault(article_id, article) != article:
                raise ValueError(f"Несогласованные данные публикации {article_id}")
    started_at = snapshot["updatedAt"]
    full_updated = snapshot.get("fullUpdatedAt", started_at)
    previous_metadata = connection.execute("SELECT updated_at FROM snapshot_metadata").fetchone()
    previous = previous_metadata[0] if previous_metadata else connection.execute("SELECT MAX(started_at) FROM collection_run").fetchone()[0]
    if previous and started_at < previous:
        raise ValueError("Нельзя заменить данные более ранней выгрузкой")
    for table in ("publication_topic", "topic", "publication", "source"):
        connection.execute(f"DELETE FROM {table}")
    connection.executemany("INSERT INTO topic VALUES (?, ?)",
                           ((topic, index) for index, topic in enumerate(feeds)))
    connection.executemany("INSERT INTO publication VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", (
        (article["id"], article["url"], pack_title(article["title"]), article["source"], article.get("sourceUrl"),
         article["publishedAt"], article["via"], article["sentiment"],
         json.dumps(article["engagement"], ensure_ascii=False) if "engagement" in article else None,
         article.get("sourceModifiedAt"))
        for article in publications.values()
    ))
    connection.executemany("INSERT INTO publication_topic VALUES (?, ?)", (
        (topic, article["id"]) for topic, articles in feeds.items() for article in articles
    ))
    connection.executemany("INSERT INTO instagram_caption VALUES (?, ?)", (
        (article["id"], article["description"]) for article in publications.values()
        if article["via"] == "Instagram" and article.get("description")
    ))
    connection.executemany("INSERT INTO source VALUES (?, ?, ?, ?, ?, ?, ?, ?)", (
        (source["url"], index, source["name"], source["type"], source["checkedAt"], source["ok"], source["count"],
         json.dumps({key: value for key, value in source.items() if key not in SOURCE_CORE}, ensure_ascii=False))
        for index, source in enumerate(sources)
    ))
    if "fullUpdatedAt" in snapshot or "sourceRefreshes" in snapshot:
        connection.execute("""
            INSERT INTO snapshot_metadata VALUES (1, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at,
              full_updated_at = excluded.full_updated_at, source_refreshes = excluded.source_refreshes
        """, (started_at, full_updated, json.dumps(snapshot.get("sourceRefreshes", []))))
    elif previous_metadata:
        connection.execute("DELETE FROM snapshot_metadata WHERE id = 1")
    if full_updated != started_at:
        return
    connection.execute("""
        INSERT INTO collection_run VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(started_at) DO UPDATE SET source_count = excluded.source_count,
          available_sources = excluded.available_sources, publication_count = excluded.publication_count
    """, (
        started_at, finished_at, len(sources), sum(source["ok"] for source in sources), len(publications)
    ))


def save_snapshot(database: Path, export: Path, snapshot: dict, finished_at: str, *, split_sources: bool = False) -> None:
    database.parent.mkdir(parents=True, exist_ok=True)
    source_export = export.with_name(export.stem + "-sources.json")
    with TemporaryDirectory(dir=database.parent) as directory:
        staged_database = Path(directory) / (database.stem if database.suffix == ".gz" else database.name)
        staged_export = Path(directory) / export.name
        staged_sources = Path(directory) / source_export.name
        with closing(sqlite3.connect(staged_database)) as connection:
            connection.execute("PRAGMA foreign_keys = ON")
            with snapshot_database(database) as readable:
                if readable.exists():
                    with closing(open_readonly(readable)) as previous:
                        previous.backup(connection)
            if connection.execute("PRAGMA user_version").fetchone()[0] == 2:
                connection.execute("ALTER TABLE instagram_video RENAME TO instagram_caption")
            connection.executescript(SCHEMA)
            connection.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
            with connection:
                replace_snapshot(connection, snapshot, finished_at)
            if staged_database.stat().st_size >= 95 * 1024 * 1024:
                connection.execute("VACUUM")
            if connection.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
                raise ValueError("Проверка целостности SQLite не пройдена")
            if connection.execute("PRAGMA foreign_key_check").fetchone() is not None:
                raise ValueError("В базе есть разорванные связи")
            data = read_snapshot(connection)
            if split_sources:
                statuses = {"updatedAt": data["updatedAt"], "sources": data.pop("sources")}
                staged_sources.write_text(json.dumps(statuses, ensure_ascii=False, separators=(",", ":")) + "\n",
                                          encoding="utf-8")
                data["sourcesFile"] = source_export.name
            staged_export.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        if database.suffix == ".gz":
            compressed = staged_database.with_suffix(staged_database.suffix + ".gz")
            with staged_database.open("rb") as source, compressed.open("wb") as target:
                with gzip.GzipFile(filename="", fileobj=target, mode="wb", compresslevel=5, mtime=0) as archive:
                    copyfileobj(source, archive)
            staged_database = compressed
        os.replace(staged_database, database)
        if split_sources:
            os.replace(staged_sources, source_export)
        os.replace(staged_export, export)
