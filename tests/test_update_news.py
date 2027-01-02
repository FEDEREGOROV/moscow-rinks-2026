import base64
import json
import sqlite3
import sys
import unittest
from datetime import date, datetime, timedelta, timezone
from http.client import IncompleteRead
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
from unittest.mock import patch
from urllib.error import HTTPError

from scripts import export_rink_mentions
from scripts import news_store
from scripts import recover_collections
from scripts import update_news as news


class NewsFeedTest(unittest.TestCase):
    def test_rink_news_uses_archive_memberships_and_full_text_of_new_posts(self):
        luzhniki = {"id": "luz", "url": "https://t.me/example/1", "title": "Семейный выходной",
                    "source": "Пример", "publishedAt": "2026-12-17T09:00:00Z", "via": "Telegram",
                    "sentiment": "positive", "engagement": {"views": 120, "comments": 0}}
        fresh = {**luzhniki, "id": "gorky", "url": "https://vk.ru/wall-42_1", "via": "VK",
                 "matchText": "Семейный выходной. Театральный каток в Парке Горького открыл вечерний сеанс."}
        gum = {**luzhniki, "id": "gum", "url": "https://example.ru/post", "via": "Афиша RSS",
               "title": "Стартовали продажи билетов на ГУМ-каток"}
        instagram = {**luzhniki, "id": "vdnh", "url": "https://www.instagram.com/reels/Vdnh/",
                     "via": "Instagram", "description": "Сходили на #катокВДНХ"}
        previous = {"luzhniki": [luzhniki], "rinks": [luzhniki], "excursions": [luzhniki, gum, instagram]}
        batch = {name: [] for name in news.FEED_NAMES}
        news.append_article(batch, fresh)
        saved = news.merge_feeds(previous, batch, "2026-11-18")
        rinks = export_rink_mentions.export({"updatedAt": "2026-12-17T10:29:12Z", "feeds": saved})["rinks"]
        self.assertEqual(len(rinks["luzhniki"]["news"]), 1)
        self.assertEqual(rinks["luzhniki"]["news"][0]["engagement"], {"views": 120, "comments": 0})
        self.assertEqual(rinks["gorky"]["news"][0]["platform"], "VK")
        self.assertEqual(rinks["gum"]["news"][0]["platform"], "sites")
        self.assertEqual(rinks["vdnh"]["news"][0]["url"], "https://www.instagram.com/reel/Vdnh/")
        self.assertEqual(rinks["vdnh"]["instagram"][0]["description"], instagram["description"])

    def test_quick_scan_reuses_old_post_and_keeps_a_telegram_overlap(self):
        now = datetime(2026, 12, 11, 12, tzinfo=timezone.utc)
        previous = {"url": "https://t.me/s/channel", "lastPublishedAt": "2026-12-11T09:00:00Z",
                    "audience": {"medianViews": 25}}
        known = {"url": "https://t.me/channel/7", "publishedAt": "2026-12-11T09:00:00Z",
                 "title": "Каток открыт", "engagement": {"views": 10}}
        live = [{**known, "engagement": {"views": 99}}, {**known, "url": "https://t.me/channel/8"}]
        with (
            patch.object(news, "TELEGRAM_CHANNELS", (("Канал", "channel"),)),
            patch.object(news, "collect_telegram_channel", return_value=(live, {})) as telegram,
        ):
            feeds, statuses = news.collect(now, {"sources": [previous], "feeds": {"rinks": [known]}},
                                          "telegram", incremental=True)
        telegram.assert_called_once_with("Канал", "channel", now.replace(hour=3))
        self.assertEqual([article["url"] for article in feeds["rinks"]], ["https://t.me/channel/8"])
        self.assertEqual(statuses[0]["audience"], previous["audience"])

    def test_rss_not_modified_keeps_source_available_and_skips_parsing(self):
        row = ("Газета", "https://example.ru/", "https://example.ru/feed", "rss")
        previous = {"ok": True, "count": 12, "lastPublishedAt": "2026-12-11T09:00:00Z",
                    "feedValidators": {"ETag": '"unchanged"'}}
        unchanged = HTTPError(row[2], 304, "Not Modified", {}, None)
        with (
            patch.object(news.urllib.request, "urlopen", side_effect=unchanged) as fetch,
            patch.object(news, "parse_feed") as parse,
        ):
            articles, source = news.read_publisher(row, previous=previous)
        self.assertEqual(fetch.call_args.args[0].get_header("If-none-match"), '"unchanged"')
        self.assertEqual(articles, [])
        self.assertTrue(source["ok"])
        self.assertEqual(source["lastPublishedAt"], previous["lastPublishedAt"])
        self.assertEqual(source["count"], 12)
        parse.assert_not_called()

    def test_ready_telegram_batch_is_delivered_before_blocked_vk(self):
        released = Event()
        observed = []
        article = {"id": "test", "title": "Каток открыт", "url": "https://t.me/channel/1",
                   "publishedAt": "2026-12-11T09:00:00Z"}

        def checkpoint(label, feeds, sources):
            observed.append(label)
            if label == "Telegram":
                self.assertEqual(feeds["rinks"], [article])
                self.assertEqual(sources[0]["type"], "Telegram")
                released.set()

        def read_vk(_):
            self.assertTrue(released.wait(timeout=3), "Telegram должен опубликоваться до завершения VK")
            return b""

        with (
            patch.multiple(news, PUBLISHER_FEEDS=(), ADDITIONAL_PUBLISHERS=(), GOOGLE_QUERIES=(),
                           OFFICIAL_SITEMAPS=(), INSTAGRAM_PROFILES=(), MAX_CHANNELS=(),
                           TELEGRAM_CHANNELS=(("Канал", "channel"),), VK_COMMUNITIES=(("VK", "test"),)),
            patch.object(news, "collect_telegram_channel", return_value=([article], {})),
            patch.object(news, "fetch", side_effect=read_vk),
            patch.object(news, "vk_prefetch", return_value=[]),
        ):
            _, statuses = news.collect(datetime(2026, 12, 11, 12, tzinfo=timezone.utc), {},
                                       incremental=True, on_batch=checkpoint)
        self.assertEqual(observed, ["Telegram", "VK"])
        self.assertEqual(len(statuses), 2)

    def test_catalogue_site_discovers_public_rss_and_reuses_it(self):
        site = "https://example.ru/"
        row = ("Новости города", site, site, "site")
        home = b'<link rel="alternate" type="application/rss+xml" href="/rss.xml">'
        xml = """<rss><channel>
          <item><title>Каток открыт</title><link>http://www.example.ru/local</link>
            <pubDate>Sat, 12 Dec 2026 10:00:00 GMT</pubDate></item>
          <item><title>Другой сайт</title><link>https://unrelated.ru/elsewhere</link>
            <pubDate>Sat, 12 Dec 2026 10:00:00 GMT</pubDate></item>
        </channel></rss>""".encode()
        with patch.object(news, "fetch", side_effect=[home, xml]) as fetch:
            articles, status = news.read_publisher(row)
        self.assertTrue(status["ok"])
        self.assertEqual(fetch.call_args_list[1].args[0], site + "rss.xml")
        self.assertEqual(status["url"], site)
        self.assertEqual(status["feedUrl"], site + "rss.xml")
        self.assertEqual([article["url"] for article in articles], ["https://www.example.ru/local"])
        with patch.object(news, "fetch", return_value=xml) as fetch:
            _, refreshed = news.read_publisher(row, previous=status)
        self.assertTrue(refreshed["ok"])
        self.assertEqual(fetch.call_count, 1)
        self.assertEqual(fetch.call_args.args[0], site + "rss.xml")

    def test_checkpoint_publishes_to_sqlite_before_full_scan_is_marked_complete(self):
        previous = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat(timespec="seconds").replace("+00:00", "Z")
        article = {"id": "telegram", "title": "Каток открыт", "url": "https://t.me/first/1",
                   "source": "Канал", "sourceUrl": "https://t.me/first", "publishedAt": previous,
                   "via": "Telegram", "sentiment": "neutral"}
        telegram = {"name": "Канал", "url": "https://t.me/s/first", "type": "Telegram",
                    "checkedAt": previous, "ok": True, "count": 1}
        vk = {**telegram, "type": "VK", "url": "https://vk.ru/other"}
        batch = {"rinks": [article]}
        with TemporaryDirectory() as work:
            db, export = Path(work) / "news.sqlite3", Path(work) / "news-data.json"
            news_store.save_snapshot(db, export, {"updatedAt": previous, "sources": [telegram, vk],
                                                   "feeds": {"rinks": []}}, previous)

            def collect(now, existing, platform, source, *, incremental, on_batch):
                on_batch("Telegram", batch, [telegram])
                checkpoint = news_store.load_snapshot(db, export)
                self.assertEqual(checkpoint["fullUpdatedAt"], previous)
                self.assertEqual(checkpoint["feeds"]["rinks"], [article])
                self.assertIn(vk, checkpoint["sources"])
                return batch, [telegram, vk]

            with (
                patch.multiple(news, DATABASE=db, OUTPUT=export, MAX_CATALOG=[], TELEGRAM_CATALOG=[], VK_CATALOG=[], PUBLISHER_FEEDS=(),
                               ADDITIONAL_PUBLISHERS=(), TELEGRAM_CHANNELS=(("Канал", "first"),),
                               VK_COMMUNITIES=(("VK", "other"),)),
                patch.object(news, "collect", side_effect=collect),
                patch.object(news.subprocess, "run") as publish,
                patch.object(sys, "argv", ["update_news.py", "--publish-with", "publish.sh"]),
            ):
                news.main()
            self.assertEqual(publish.call_count, 2)
            snapshot = news_store.load_snapshot(db, export)
            self.assertGreater(snapshot["fullUpdatedAt"], previous)
            self.assertEqual(snapshot["feeds"]["rinks"], [article])

    def test_recovery_reserves_slots_and_distinguishes_full_and_quick_scans(self):
        def local(hour, minute):
            return datetime(2026, 12, 11, hour, minute, tzinfo=recover_collections.MOSCOW)

        with TemporaryDirectory() as work:
            snapshot = Path(work) / "news-data.json"
            snapshot.write_text(json.dumps({"updatedAt": local(10, 0).isoformat(),
                                            "fullUpdatedAt": local(7, 0).isoformat()}))
            mode = recover_collections.news_recovery_mode
            self.assertIsNone(mode(local(5, 23), snapshot))
            self.assertIsNone(mode(local(10, 23), snapshot))
            self.assertEqual(mode(local(11, 23), snapshot), "incremental")
            self.assertIsNone(mode(local(18, 23), snapshot))
            self.assertEqual(mode(local(19, 23), snapshot), "full")

    def test_vk_posts_belong_to_verified_community(self):
        publication = {"text": "Каток открыт", "id": 8, "date": 1796851200}
        cache = [{"method": "wall.get", "response": {"items": [
            {**publication, "owner_id": -12345},
            {**publication, "owner_id": 12345},
            {**publication, "owner_id": -67890},
        ]}}]
        articles = news.vk_posts(cache, "Сообщество", "testcommunity", group_id=12345)
        self.assertEqual([article["url"] for article in articles], ["https://vk.ru/wall-12345_8"])

    def test_vk_collect_reads_public_wall_when_missing_from_profile(self):
        community = "testcommunity"
        group_id = 12345
        now = datetime.now(timezone.utc)
        profile = [{"method": "utils.resolveScreenName", "response": {"type": "group", "object_id": group_id}}]
        wall = [{"method": "wall.get", "response": {"items": [
            {"text": "Каток в Лужниках открыт", "id": 8, "owner_id": -group_id, "date": int(now.timestamp())},
        ]}}]

        def page(cache):
            return ("window.cur.apiPrefetchCache = " + json.dumps(cache)).encode()

        with (
            patch.object(news, "VK_COMMUNITIES", (("Сообщество", community),)),
            patch.object(news, "VK_GROUP_IDS", {community: group_id}),
            patch.object(news, "fetch", side_effect=[page(profile), page(wall)]) as fetch,
        ):
            feeds, statuses = news.collect(now, {}, "vk")

        self.assertEqual(fetch.call_args_list[-1].args, ("https://vk.ru/wall-12345",))
        self.assertTrue(statuses[0]["ok"])
        self.assertEqual(statuses[0]["audience"]["profileId"], group_id)
        self.assertEqual([article["url"] for article in feeds["luzhniki"]], ["https://vk.ru/wall-12345_8"])

    def test_vk_rate_limit_defers_unchecked_communities(self):
        communities = (("Первое", "firstvk"), ("Второе", "secondvk"))
        limited = HTTPError("https://vk.ru/firstvk", 429, "Too Many Requests", {}, None)
        with (
            patch.object(news, "VK_COMMUNITIES", communities),
            patch.object(news, "fetch", side_effect=limited) as fetch,
        ):
            _, statuses = news.collect(datetime.now(timezone.utc), {}, "vk")
        self.assertGreaterEqual(fetch.call_count, 1)
        self.assertTrue(all(source["deferred"] and not source["ok"] for source in statuses))

    def test_full_scans_have_the_extended_window(self):
        self.assertEqual(news.collection_windows("", False), (300 * 60, 300 * 60))
        self.assertEqual(news.collection_windows("max", False), (150 * 60, 150 * 60))
        self.assertEqual(news.collection_windows("", True), (35 * 60, 30 * 60))

    def test_quick_social_scans_prioritize_waiting_sources_without_starving_regular_checks(self):
        prior = {
            "regular-first": {"checkedAt": "2027-01-02T03:01:00Z"},
            "regular-second": {"checkedAt": "2027-01-02T03:02:00Z"},
            "waiting-first": {"checkedAt": "2027-01-02T05:30:01Z", "deferred": True},
            "waiting-second": {"checkedAt": "2027-01-02T05:30:02Z", "deferred": True},
            "waiting-third": {"checkedAt": "2027-01-02T05:30:03Z", "deferred": True},
            "waiting-fourth": {"checkedAt": "2027-01-02T05:30:04Z", "deferred": True},
        }
        sources = list(reversed(prior)) + ["new"]
        scheduled = news.schedule_social_checks(sources, lambda name: name, prior, incremental=True)
        self.assertEqual(scheduled, ["new", "waiting-first", "waiting-second", "regular-first",
                                     "waiting-third", "waiting-fourth", "regular-second"])

    def test_collection_deadline_defers_sources_across_platforms(self):
        portal = ("Портал", "https://example.ru/", "https://example.ru/sitemap.xml")
        feed = ("СМИ", "https://news.example.ru/", "https://news.example.ru/feed", "rss")
        with (
            patch.multiple(news, FULL_COLLECTION_WINDOW_SECONDS=0, OFFICIAL_SITEMAPS=(portal,),
                           GOOGLE_QUERIES=(("каток", "rinks"),), PUBLISHER_FEEDS=(),
                           ADDITIONAL_PUBLISHERS=(feed,), TELEGRAM_CHANNELS=(("Канал", "channel"),),
                           VK_COMMUNITIES=(("Паблик", "community"),), INSTAGRAM_PROFILES=(("Страница", "profile"),),
                           MAX_CHANNELS=()),
            patch.object(news, "fetch") as fetch,
            patch.object(news, "fetch_instagram_embed") as fetch_instagram,
        ):
            feeds, statuses = news.collect(datetime(2026, 12, 10, 9, tzinfo=timezone.utc), {})

        self.assertEqual(len(statuses), 6)
        self.assertTrue(all(source["deferred"] and not source["ok"] for source in statuses))
        self.assertFalse(any(feeds.values()))
        fetch.assert_not_called()
        fetch_instagram.assert_not_called()

    def test_public_telegram_channel_identifier(self):
        key = base64.urlsafe_b64encode(b'{"c":-12345,"p":"123"}').decode().rstrip("=")
        self.assertEqual(news.telegram_channel_id(key), 12345)
        self.assertIsNone(news.telegram_channel_id("invalid"))
        self.assertIsNone(news.telegram_channel_id("bnVsbA"))

    def test_telegram_rate_limit_defers_unchecked_channels(self):
        now = datetime.now(timezone.utc)
        first = {"name": "Первый", "url": "https://t.me/s/first", "checkedAt": "2026-12-01T10:00:00Z"}
        second = {"name": "Второй", "url": "https://t.me/s/second", "checkedAt": "2026-12-01T11:00:00Z", "deferred": True}
        channels = (("Первый", "first"), ("Второй", "second"))
        limited = HTTPError(second["url"], 429, "Too Many Requests", {}, None)
        with (
            patch.object(news, "TELEGRAM_CHANNELS", channels),
            patch.object(news, "collect_telegram_channel", side_effect=limited) as telegram,
        ):
            _, statuses = news.collect(now, {"sources": [first, second]}, "telegram")
        self.assertEqual([source["name"] for source in statuses], ["Второй", "Первый"])
        self.assertGreaterEqual(telegram.call_count, 1)
        self.assertTrue(all(source["deferred"] and not source["ok"] for source in statuses))

    def test_telegram_reused_address_does_not_import_another_channel(self):
        source = {"type": "Telegram", "name": "Канал", "url": "https://t.me/s/channel",
                  "audience": {"profileId": 12345}}
        with (
            patch.object(news, "TELEGRAM_CHANNELS", (("Канал", "channel"),)),
            patch.object(news, "collect_telegram_channel", return_value=([{"url": "https://t.me/channel/42"}],
                                                                       {"profileId": 6789})),
        ):
            feeds, statuses = news.collect(datetime.now(timezone.utc), {"sources": [source]}, "telegram")
        self.assertFalse(any(feeds.values()))
        self.assertFalse(statuses[0]["ok"])
        self.assertEqual(statuses[0]["audience"]["profileId"], 12345)

    def test_selective_collection_only_calls_the_requested_catalog_entries(self):
        now = datetime.now(timezone.utc)
        channels = (("Первый", "first"), ("Второй", "second"))
        with (
            patch.object(news, "TELEGRAM_CHANNELS", channels),
            patch.object(news, "collect_telegram_channel", return_value=([], {})) as telegram,
            patch.object(news, "fetch") as fetch,
        ):
            _, statuses = news.collect(now, {}, "telegram", "https://t.me/s/second")
            self.assertEqual([source["name"] for source in statuses], ["Второй"])
            telegram.assert_called_once()
            telegram.reset_mock()
            _, statuses = news.collect(now, {}, "telegram")
            self.assertEqual([source["name"] for source in statuses], ["Первый", "Второй"])
            self.assertEqual(telegram.call_count, 2)
            telegram.reset_mock()
            with self.assertRaisesRegex(ValueError, "отсутствует в каталоге"):
                news.collect(now, {}, "telegram", "https://example.com/")
            telegram.assert_not_called()
            fetch.assert_not_called()

    def test_selective_failure_is_published_without_losing_other_sources_or_full_timestamp(self):
        now = datetime.now(timezone.utc)
        full = (now - timedelta(days=1)).isoformat(timespec="seconds").replace("+00:00", "Z")
        requested = {"url": "https://t.me/s/first", "name": "Первый", "type": "Telegram",
                     "ok": True, "count": 1, "checkedAt": full}
        other = {**requested, "url": "https://vk.ru/other", "name": "Другой", "type": "VK", "ok": False}
        removed = {**requested, "url": "https://www.instagram.com/former/", "name": "Архив", "type": "Instagram"}
        request_id = "12345678-0000-0000-0000-123456789abc"
        article = {"id": "keep", "title": "Каток в Лужниках", "source": "Другой", "sourceUrl": other["url"],
                   "url": "https://vk.ru/wall-123_43", "publishedAt": now.isoformat(), "via": "VK", "sentiment": "neutral"}
        instagram_post = {**article, "id": "removed", "source": "Архив", "sourceUrl": removed["url"],
                          "url": "https://www.instagram.com/p/Archive/", "via": "Instagram"}
        with TemporaryDirectory() as work:
            db, export = Path(work) / "news.sqlite3", Path(work) / "news-data.json"
            news_store.save_snapshot(db, export, {"updatedAt": full, "sources": [requested, other, removed],
                                                   "feeds": {"luzhniki": [article, instagram_post]}}, full)
            with (
                patch.multiple(news, DATABASE=db, OUTPUT=export, TELEGRAM_CHANNELS=(("Первый", "first"),),
                               VK_COMMUNITIES=(("Другой", "other"),)),
                patch.object(news, "collect_telegram_channel", return_value=([], {})),
                patch.object(sys, "argv", ["update_news.py", "--platform", "telegram", "--source", requested["url"],
                                            "--request-id", request_id]),
            ):
                news.main()
            snapshot = news_store.load_snapshot(db, export)
            self.assertFalse(snapshot["sources"][0]["ok"])
            self.assertEqual(snapshot["sources"][1:], [other])
            self.assertEqual(snapshot["feeds"]["luzhniki"], [article])
            self.assertGreater(snapshot["updatedAt"], full)
            self.assertEqual(snapshot["fullUpdatedAt"], full)
            self.assertEqual(snapshot["sourceRefreshes"], [{"id": request_id, "available": 0, "total": 1, "deferred": 0}])
            with news_store.open_readonly(db) as connection:
                self.assertEqual(connection.execute("SELECT COUNT(*) FROM collection_run").fetchone()[0], 1)

    def test_curated_source_lists_have_unique_addresses(self):
        catalogs = (news.TELEGRAM_CHANNELS, news.VK_COMMUNITIES)
        for channels in catalogs:
            self.assertTrue(channels)
            self.assertEqual(len({handle.casefold() for _, handle in channels}), len(channels))
        telegram = [row for row in news.TELEGRAM_CATALOG if "verifiedAt" in row]
        vk = [row for row in news.VK_CATALOG if "verifiedAt" in row]
        self.assertEqual(len({row["channelId"] for row in telegram}), len(telegram))
        self.assertTrue(all(row["channelId"] > 0 and row["verifiedAt"] for row in telegram))
        self.assertEqual(len(set(news.VK_GROUP_IDS.values())), len(news.VK_GROUP_IDS))
        self.assertTrue(all(row["groupId"] > 0 and row["verifiedAt"] for row in vk))
        instagram = news.INSTAGRAM_CATALOG
        self.assertTrue(instagram)
        self.assertEqual(len(news.INSTAGRAM_PAGE_IDS), len(instagram))
        self.assertEqual(len(set(news.INSTAGRAM_PAGE_IDS.values())), len(instagram))
        self.assertTrue(all(
            row["profileId"].isdigit() and row["verifiedAt"] and row["listedAt"].startswith("https://")
            and row["evidence"] in {"officialWebsite", "organizationRecord", "organizationPage", "editorialTitle"}
            for row in instagram
        ))
        self.assertTrue(all(row["country"] == "RU" for row in [*telegram, *vk, *instagram]))
        for catalog in (telegram, vk):
            audiences = [row["subscribers"] for row in catalog]
            self.assertTrue(all(type(count) is int and count >= 1000 for count in audiences))
            self.assertEqual(audiences, sorted(audiences, reverse=True))
            self.assertTrue(all(row["countryEvidence"] for row in catalog))
        for catalog in (news.TELEGRAM_CATALOG, news.VK_CATALOG):
            self.assertTrue(all(
                row["listedAt"].startswith("https://") and date.fromisoformat(row["catalogueDate"])
                for row in catalog if "verifiedAt" not in row
            ))

    def test_listed_social_source_is_pending_until_checked(self):
        listed = {"name": "Афиша", "handle": "cityguide", "catalogueDate": "2026-12-27"}
        with patch.multiple(news, TELEGRAM_CATALOG=[listed], VK_CATALOG=[listed]):
            telegram_url = "https://t.me/s/cityguide"
            pending = news.pending_social_sources({telegram_url: {"ok": True}})
            self.assertEqual([(source["type"], source["url"]) for source in pending],
                             [("VK", "https://vk.ru/cityguide")])
            self.assertTrue(pending[0]["deferred"])
            self.assertFalse(pending[0]["ok"])

    def test_new_publisher_feeds_use_distinct_domains(self):
        from urllib.parse import urlparse
        def hostname(site):
            return urlparse(site).hostname.removeprefix("www.").encode("idna")

        builtin = news.PUBLISHER_FEEDS + news.OFFICIAL_SITEMAPS
        existing = {hostname(site) for _, site, _ in builtin}
        sites = [row for row in news.ADDITIONAL_PUBLISHERS if row[3] in {"rss", "sitemap", "google"}]
        hosts = {hostname(site) for _, site, _, _ in sites}
        self.assertEqual(len(hosts), len(sites))
        self.assertFalse(hosts & existing)
        directory = [url for _, _, url in news.PUBLISHER_FEEDS]
        directory.extend(url for _, _, url, _ in news.ADDITIONAL_PUBLISHERS)
        self.assertTrue(directory)
        self.assertEqual(len(set(directory)), len(directory))
        self.assertTrue({"dzen", "forum"} <= {row[3] for row in news.ADDITIONAL_PUBLISHERS})

    def test_split_export_keeps_source_status_and_posts_available(self):
        at = "2026-12-27T09:00:00Z"
        article = {"id": "1", "title": "Каток открыт. " * 80, "url": "https://t.me/feed/1",
                   "source": "Новости", "sourceUrl": None, "publishedAt": at, "via": "Telegram", "sentiment": "neutral"}
        source = {"url": "https://t.me/s/feed", "name": "Новости", "type": "Telegram",
                  "checkedAt": at, "ok": True, "count": 1}
        snapshot = {"schemaVersion": 1, "updatedAt": at, "feeds": {"rinks": [article]}, "sources": [source]}
        with TemporaryDirectory() as directory:
            db = Path(directory) / "news.sqlite3"
            export = Path(directory) / "news-data.json"
            news_store.save_snapshot(db, export, snapshot, at, split_sources=True)
            self.assertEqual(news_store.load_snapshot(db, export), snapshot)
            self.assertEqual(news_store.load_snapshot(db.with_name("missing.sqlite"), export), snapshot)
            with news_store.open_readonly(db) as connection:
                self.assertEqual(connection.execute("SELECT typeof(title) FROM publication").fetchone()[0], "blob")

    def test_compressed_snapshot_migrates_existing_database(self):
        first = "2026-12-27T09:00:00Z"
        second = "2026-12-28T09:00:00Z"
        source = {"url": "https://t.me/s/feed", "name": "Новости", "type": "Telegram",
                  "checkedAt": first, "ok": True, "count": 1}
        snapshot = {"schemaVersion": 1, "updatedAt": first, "feeds": {"rinks": []}, "sources": [source]}
        with TemporaryDirectory() as directory:
            legacy = Path(directory) / "news.sqlite3"
            compressed = legacy.with_suffix(".sqlite3.gz")
            export = Path(directory) / "news-data.json"
            news_store.save_snapshot(legacy, export, snapshot, first, split_sources=True)
            self.assertEqual(news_store.load_snapshot(compressed, export), snapshot)

            updated = {**snapshot, "updatedAt": second}
            news_store.save_snapshot(compressed, export, updated, second, split_sources=True)
            self.assertEqual(news_store.load_snapshot(compressed, export), updated)
            with news_store.snapshot_database(compressed) as readable, news_store.open_readonly(readable) as connection:
                self.assertEqual(connection.execute("SELECT COUNT(*) FROM collection_run").fetchone(), (2,))

    def test_removed_publishers_do_not_return_from_archive_or_search(self):
        accepted = {"sourceUrl": "https://www.example.ru/", "title": "Каток открыт"}
        removed = {"sourceUrl": "https://removed.example/", "title": "Каток открыт"}
        approved = ("Издание", "https://example.ru/", "https://example.ru/rss")
        query = ("каток when:30d", "rinks")
        with patch.multiple(news, PUBLISHER_FEEDS=(approved,), ADDITIONAL_PUBLISHERS=(), GOOGLE_QUERIES=(query,)):
            filtered = news.filter_snapshot_sources({"feeds": {"rinks": [accepted, removed]}})
            now = datetime.now(timezone.utc)
            articles = [{**item, "publishedAt": now.isoformat()} for item in (accepted, removed)]
            with patch.object(news, "parse_feed", return_value=articles), patch.object(news, "fetch"), patch.object(news.time, "sleep"):
                feeds, [source] = news.collect(now, {}, platform="google")
        self.assertEqual(filtered["feeds"]["rinks"], [accepted])
        self.assertEqual(feeds["rinks"], articles[:1])
        self.assertEqual(source["count"], 1)

    def test_removed_dzen_channels_are_filtered_even_with_a_shared_domain(self):
        chosen = ("Парк", "https://dzen.ru/id/park", "https://dzen.ru/feed/park", "dzen")
        allowed = {"sourceUrl": "https://dzen.ru/id/park/", "via": "Дзен"}
        removed = {"sourceUrl": "https://dzen.ru/id/other/", "via": "Дзен"}
        with patch.object(news, "ADDITIONAL_PUBLISHERS", (chosen,)):
            filtered = news.filter_snapshot_sources({"feeds": {"rinks": [allowed, removed]}})
        self.assertEqual(filtered["feeds"]["rinks"], [allowed])

    def test_atom_forum_preserves_publication_date(self):
        atom = b"""<feed xmlns="http://www.w3.org/2005/Atom"><entry>
          <title>New topic</title><link rel="alternate" href="/topic/10"/>
          <published>2025-11-06T09:00:00+03:00</published>
          <updated>2025-11-07T09:00:00+03:00</updated></entry></feed>"""
        [article] = news.parse_feed(atom, "Форум", "https://example.org/", via="Форум")
        self.assertEqual(article["url"], "https://example.org/topic/10")
        self.assertEqual(article["publishedAt"], "2025-11-06T06:00:00Z")
        self.assertEqual(article["via"], "Форум")

    def test_dzen_keeps_only_dated_publications_from_the_requested_author(self):
        channel = "0" * 24
        site = f"https://dzen.ru/id/{channel}"
        post = {"publisher_id": channel, "title": "Расписание", "text": "Каток в Лужниках",
                "publication_date": 1762412400, "share_link": "https://dzen.ru/a/story?utm_source=feed"}
        payload = {"channel": {"source": {"publisher_id": channel, "title": "Автор"}}, "items": [
            {"items": [post]}, post,
            {**post, "publisher_id": "1" * 24, "share_link": "https://dzen.ru/a/another"},
            {**post, "publication_date": None, "share_link": "https://dzen.ru/a/no-date"},
            {**post, "share_link": "https://dzen.ru/?q=story"},
        ]}
        label, [article] = news.parse_dzen_feed(payload, site)
        self.assertEqual(label, "Автор")
        self.assertEqual(article["url"], "https://dzen.ru/a/story")
        self.assertEqual(article["sourceUrl"], site)
        self.assertIn("Каток в Лужниках", article["matchText"])

    def test_incomplete_publisher_response_is_logged_as_unavailable(self):
        source = ("Издание", "https://example.com/", "https://example.com/rss", "rss")
        with patch.object(news, "fetch", side_effect=IncompleteRead(b"partial")):
            articles, status = news.read_publisher(source)
        self.assertEqual(articles, [])
        self.assertFalse(status["ok"])
        self.assertEqual(status["url"], source[2])

    def test_instagram_timeout_marks_unattempted_sources_as_deferred(self):
        now = datetime(2026, 12, 10, 3, tzinfo=timezone.utc)
        with (
            patch.multiple(news, PUBLISHER_FEEDS=(), ADDITIONAL_PUBLISHERS=(), GOOGLE_QUERIES=(),
                           TELEGRAM_CHANNELS=(), VK_COMMUNITIES=(), INSTAGRAM_PROFILES=(("Аккаунт", "account"),),
                           MAX_CHANNELS=()),
            patch.object(news, "collect_official", return_value=([], [])),
            patch.object(news, "time") as clock,
            patch.object(news, "fetch_instagram_embed") as fetch,
        ):
            clock.monotonic.side_effect = [0, news.FULL_COLLECTION_WINDOW_SECONDS + 1]
            _, statuses = news.collect(now, {})
        fetch.assert_not_called()
        self.assertEqual(len(statuses), 1)
        self.assertFalse(statuses[0]["ok"])
        self.assertTrue(statuses[0]["deferred"])
        self.assertEqual(statuses[0]["type"], "Instagram")

    def test_instagram_embed_preserves_post_identity_and_available_counters(self):
        text = "Новый каток в Лужниках. " + "Подробности в публикации. " * 12
        post = {
            "shortcode": "AbC_123",
            "is_video": True,
            "taken_at_timestamp": 1796760000,
            "edge_media_to_caption": {"edges": [{"node": {"text": text}}]},
            "edge_liked_by": {"count": 20},
            "edge_media_to_comment": {"count": 0},
        }
        context = {
            "username": "rink_news",
            "owner_id": "12345",
            "followers_count": 900,
            "graphql_media": [
                {"shortcode_media": post},
                {"shortcode_media": {**post, "shortcode": "Photo", "is_video": False}},
                {"shortcode_media": {"shortcode": "NoDate"}},
            ],
        }
        page = json.dumps({"contextJSON": json.dumps({"context": context})}).encode()
        articles, audience = news.instagram_posts(page, "Катки", "rink_news")
        self.assertEqual(audience, {"subscribers": 900, "profileId": "12345"})
        self.assertEqual(len(articles), 2)
        article = articles[0]
        self.assertEqual(article["via"], "Instagram")
        self.assertEqual(article["sourceUrl"], "https://www.instagram.com/rink_news/")
        self.assertEqual(article["url"], "https://www.instagram.com/p/AbC_123/")
        self.assertTrue(article["title"].endswith("…"))
        self.assertEqual(article["matchText"], text.strip())
        self.assertEqual(article["description"], text.strip())
        self.assertEqual(articles[1]["description"], text.strip())
        self.assertEqual(articles[1]["url"], "https://www.instagram.com/p/Photo/")
        self.assertEqual(article["engagement"], {"reactions": 20, "comments": 0})

    def test_instagram_saves_only_topic_matches_and_migrates_existing_captions(self):
        source = {"url": "https://www.instagram.com/rink_news/", "name": "Катки", "type": "Instagram",
                  "checkedAt": "2026-12-09T08:00:00Z", "ok": True, "count": 2}
        description = "Подробности. " * 22 + "\nНовый каток в Лужниках."
        post = {"id": "matched", "url": "https://www.instagram.com/p/CaptionMatch/",
                "title": "Подробности", "source": "Паблик", "sourceUrl": source["url"],
                "publishedAt": "2026-12-09T07:57:00Z", "via": "Instagram",
                "description": description, "matchText": description}
        unrelated = {**post, "id": "unrelated", "url": "https://www.instagram.com/p/NoMatch/",
                     "source": "Новости Лужников",
                     "description": "Праздничные огни.", "matchText": "Праздничные огни."}
        feeds = {name: [] for name in news.FEED_NAMES}
        news.append_article(feeds, post)
        news.append_article(feeds, unrelated)
        self.assertEqual({name for name, articles in feeds.items() if articles}, {"luzhniki", "rinks"})
        self.assertEqual(feeds["luzhniki"], [post])
        self.assertNotIn("instagramVideos", news.backfill_object_feeds({**feeds, "instagramVideos": [unrelated]}))
        snapshot = {"schemaVersion": 1, "updatedAt": source["checkedAt"], "sources": [source], "feeds": feeds}
        with TemporaryDirectory() as work:
            db, export = Path(work) / "news.sqlite3", Path(work) / "news-data.json"
            news_store.save_snapshot(db, export, snapshot, source["checkedAt"])
            connection = sqlite3.connect(db)
            with connection:
                connection.execute("ALTER TABLE instagram_caption RENAME TO instagram_video")
                connection.execute("PRAGMA user_version = 2")
            connection.close()
            self.assertEqual(news_store.load_snapshot(db, export), snapshot)
            news_store.save_snapshot(db, export, snapshot, source["checkedAt"])
            self.assertEqual(news_store.load_snapshot(db, export), snapshot)

    def test_instagram_embed_does_not_count_an_unrelated_profile_as_available(self):
        page = json.dumps({"contextJSON": json.dumps({"context": {"username": "other", "graphql_media": []}})}).encode()
        with self.assertRaisesRegex(ValueError, "не отдал публичный профиль"):
            news.instagram_posts(page, "Катки", "rink_news")

    def test_instagram_rejects_reassigned_page_address(self):
        context = {"username": "rink_news", "owner_id": "5678", "graphql_media": []}
        page = json.dumps({"contextJSON": json.dumps({"context": context})}).encode()
        with (
            patch.multiple(news, INSTAGRAM_PROFILES=(("Катки", "rink_news"),), INSTAGRAM_PAGE_IDS={"rink_news": "1234"}),
            patch.object(news, "fetch_instagram_embed", return_value=page),
        ):
            feeds, [status] = news.collect(datetime(2026, 12, 10, tzinfo=timezone.utc), {}, platform="instagram")
        self.assertFalse(any(feeds.values()))
        self.assertFalse(status["ok"])
        self.assertIn("не подтвердил ID", status["error"])

    def test_indexed_publisher_keeps_only_the_configured_domain(self):
        xml = """<rss><channel>
            <item><title>Каток в Москве - СМИ</title><link>https://news.google.com/one</link>
                <pubDate>Wed, 02 Dec 2026 08:00:00 GMT</pubDate><source url="https://www.example.org">СМИ</source>
            </item>
            <item><title>Парк открыл каток</title><link>https://news.google.com/two</link>
                <pubDate>Wed, 02 Dec 2026 08:00:00 GMT</pubDate><source url="https://other.example.org">Другой сайт</source>
            </item>
        </channel></rss>""".encode()
        entries = news.parse_indexed_publisher(xml, "Издание", "https://example.org/")
        self.assertEqual([(item["source"], item["title"]) for item in entries], [("Издание", "Каток в Москве")])

    def test_news_sitemap_reads_publication_date_and_keeps_source_domain(self):
        xml = """<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
            xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
            <url><loc>https://news.example.org/article</loc><news:news>
              <news:publication_date>2026-12-02T03:30+03:00</news:publication_date>
              <news:title>Каток в Москве</news:title>
            </news:news></url>
            <url><loc>https://elsewhere.example/article</loc><news:news>
              <news:publication_date>2026-12-01</news:publication_date>
              <news:title>Другой сайт</news:title>
            </news:news></url>
        </urlset>""".encode()
        entries = news.parse_publisher_sitemap(
            xml, "Издание", "https://example.org/", "https://news.example.org/news-sitemap.xml"
        )
        self.assertEqual(len(entries), 1)
        self.assertEqual(entries[0]["publishedAt"], "2026-12-02T00:30:00Z")
        self.assertEqual(entries[0]["title"], "Каток в Москве")

    def test_parses_source_and_removes_publisher_suffix(self):
        xml = b'''<rss><channel><item>
          <title>New rink in Luzhniki - Publisher</title>
          <link>https://example.com/one</link>
          <pubDate>Fri, 27 Nov 2026 08:00:00 GMT</pubDate>
          <source url="https://example.com">Publisher</source>
        </item></channel></rss>'''
        article = news.parse_feed(xml, via="Google News RSS")[0]
        self.assertEqual(article["title"], "New rink in Luzhniki")
        self.assertEqual(article["source"], "Publisher")
        self.assertEqual(article["publishedAt"], "2026-11-27T08:00:00Z")

    def test_direct_publisher_url_replaces_aggregator_link(self):
        old = {"id": "same", "title": "Каток открыт", "url": "https://news.google.com/one", "source": "Издание", "sourceUrl": "https://example.com", "publishedAt": "2026-11-27T08:00:00Z", "via": "Google News RSS"}
        direct = {**old, "url": "https://example.com/one", "via": "Издание RSS"}
        merged = news.merge([old], [direct], "2026-11-01T00:00:00Z")
        self.assertEqual(len(merged), 1)
        self.assertEqual(merged[0]["url"], direct["url"])

    def test_keyword_forms(self):
        self.assertIsNotNone(news.LUZHNIKI_WORD.search("В Лужниках откроется каток"))
        self.assertIsNotNone(news.RINK_WORD.search("Пять катков открылись"))
        self.assertIsNotNone(news.RINK_WORD.search("Кататься на коньках"))
        self.assertIsNotNone(news.RINK_WORD.search("Открылась ледовая площадка"))
        self.assertIsNone(news.RINK_WORD.search("Кататься на велосипеде"))

    def test_object_filters_match_venue_names_and_inflected_phrases(self):
        cases = (
            ("В аквакомплексе открыли детскую зону", {"aquaparks"}),
            ("В городе открылся парк водных развлечений", {"aquaparks"}),
            ("Обновили тарифы в Мореоне", {"aquaparks"}),
            ("Концерт на Большой спортивной арене", {"bsa"}),
            ("В области строят новый стадион", {"bsa"}),
            ("Матч на ВЭБ‑Арене", {"bsa"}),
            ("На БСА пройдет концерт в Лужниках", {"bsa"}),
            ("Опубликовано расписание теннисных кортов", {"tennis"}),
            ("В городе пройдёт открытый турнир по теннису", {"tennis"}),
            ("Открылись аквапарк и теннисный центр", {"aquaparks", "tennis"}),
            ("По стадиону проведут экскурсию", {"bsa", "excursions"}),
            ("Обновили экскурсионные маршруты по городу", {"excursions"}),
            ("Лучшие экскурсоводы столицы получили награды", {"excursions"}),
            ("В субботу состоится прогулка с гидом", {"excursions"}),
            ("Экскурс в историю российского спорта", set()),
            ("Турнир по настольному теннису", set()),
            ("БСА опубликовала финансовый прогноз", set()),
            ("Выступление на международной арене", set()),
        )
        for text, expected in cases:
            with self.subTest(text=text):
                feeds = {name: [] for name in news.OBJECT_WORDS}
                news.append_object_articles(feeds, {"title": text[:20]}, text)
                self.assertEqual({name for name, posts in feeds.items() if posts}, expected)

    def test_aquacomplex_official_posts_can_omit_venue_name(self):
        feeds = {name: [] for name in news.OBJECT_WORDS}
        article = {"title": "Льготы в декабре", "sourceUrl": "https://aqua.luzhniki.ru/"}
        news.append_object_articles(feeds, article, article["title"])
        self.assertEqual(feeds["aquaparks"], [article])

    def test_missing_excursions_feed_gets_past_articles_from_other_topics(self):
        tour = {"id": "tour", "title": "Экскурсия по стадиону", "url": "https://example.com/tour", "publishedAt": "2026-12-01"}
        match = {**tour, "id": "match", "title": "На стадионе пройдёт матч", "url": "https://example.com/match"}
        existing = {"luzhniki": [tour], "bsa": [tour, match], "aquaparks": [], "tennis": []}
        migrated = news.merge_feeds(news.backfill_object_feeds(existing), {}, "2026-11-01")
        self.assertNotIn("excursions", existing)
        self.assertEqual([article["id"] for article in migrated["excursions"]], ["tour"])
        self.assertEqual({article["id"] for article in migrated["bsa"]}, {"tour", "match"})

    def test_official_sitemap_and_article_date(self):
        sitemap = b'''<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
          <url><loc>https://www.luzhniki.ru/news/new-rink/</loc><lastmod>2026-11-27</lastmod></url>
          <url><loc>https://www.luzhniki.ru/news/old/</loc><lastmod>2025-11-27</lastmod></url>
          <url><loc>https://www.luzhniki.ru/news/</loc><lastmod>2026-11-27</lastmod></url>
        </urlset>'''
        rows = news.parse_sitemap(sitemap, "https://www.luzhniki.ru/", "2026-08-01")
        self.assertEqual(rows, [("https://www.luzhniki.ru/news/new-rink/", "2026-11-27")])
        page = b'''<html><head><title>Fallback</title></head><body>
          <h1 class="article__title">New <em>rink</em> in Luzhniki</h1>
          <time datetime="2026-11-25">25 November</time>
        </body></html>'''
        article = news.parse_official_article(page, rows[0][0], "Лужники", "https://www.luzhniki.ru/", rows[0][1])
        self.assertEqual(article["title"], "New rink in Luzhniki")
        self.assertEqual(article["publishedAt"], "2026-11-25")
        self.assertEqual(article["sourceModifiedAt"], "2026-11-27")

    def test_official_page_replaces_same_google_result(self):
        google = {"id": "old", "title": "Новый каток — в Лужниках", "url": "https://news.google.com/one", "source": "Лужники", "sourceUrl": "https://www.luzhniki.ru/", "publishedAt": "2026-11-27T08:00:00Z", "via": "Google News RSS"}
        official = {**google, "id": "new", "title": "Новый каток – в Лужниках", "url": "https://www.luzhniki.ru/news/new-rink/", "publishedAt": "2026-11-27", "via": "Лужники sitemap"}
        merged = news.merge([google], [official], "2026-11-01T00:00:00Z")
        self.assertEqual(len(merged), 1)
        self.assertEqual(merged[0]["url"], official["url"])
        self.assertEqual(merged[0]["id"], "old")

    def test_public_telegram_post_and_engagement(self):
        page = b'''<div class="tgme_widget_message" data-post="luzhniki_life/42">
          <div class="tgme_widget_message_text">Luzhniki rink <b>opens</b></div>
          <div class="tgme_widget_message_reactions"><span class="tgme_reaction">&#10084;20</span><span class="tgme_reaction">&#128293;3</span></div>
          <span class="tgme_widget_message_views">5.2K</span>
          <a class="tgme_widget_message_date"><time datetime="2026-12-01T10:00:00+03:00">10:00</time></a>
        </div>'''
        article = news.parse_telegram_page(page, "Лужники · Telegram", "luzhniki_life")[0]
        self.assertEqual(article["url"], "https://t.me/luzhniki_life/42")
        self.assertEqual(article["publishedAt"], "2026-12-01T07:00:00Z")
        self.assertEqual(article["engagement"], {"views": 5200, "reactions": 23})
        self.assertNotIn("forwards", article["engagement"])

    def test_new_telegram_snapshot_updates_metrics(self):
        old = {"id": "42", "title": "Каток открыт", "url": "https://t.me/luzhniki_life/42", "source": "Лужники · Telegram", "sourceUrl": "https://t.me/luzhniki_life", "publishedAt": "2026-12-01T07:00:00Z", "via": "Telegram", "engagement": {"views": 100}}
        new = {**old, "engagement": {"views": 200}}
        merged = news.merge([old], [new], "2026-11-01T00:00:00Z")
        self.assertEqual(merged[0]["engagement"]["views"], 200)

    def test_one_publication_keeps_consistent_metrics_across_topics(self):
        initial = {"id": "first", "title": "Стадион и каток", "source": "Канал",
                   "url": "https://t.me/News/42?utm_source=newsletter", "sourceUrl": "https://t.me/News",
                   "publishedAt": "2026-12-01T07:00:00Z", "via": "Telegram", "engagement": {"views": 100}}
        latest = {**initial, "id": "second", "url": "https://t.me/s/news/42#post", "engagement": {"views": 200}}
        merged = news.merge_feeds({"rinks": [initial]}, {"bsa": [latest]}, "2026-11-01")
        self.assertEqual(merged["rinks"], merged["bsa"])
        self.assertEqual(merged["rinks"][0]["id"], "first")
        self.assertEqual(merged["rinks"][0]["engagement"], {"views": 200})

    def test_recurring_same_headline_from_one_publisher_is_not_collapsed(self):
        monday = {"title": "Расписание катка", "source": "Газета", "sourceUrl": "https://example.com/",
                  "url": "https://example.com/monday", "publishedAt": "2026-12-01", "via": "RSS"}
        friday = {**monday, "url": "https://example.com/friday", "publishedAt": "2026-12-04"}
        self.assertEqual(len(news.merge([], [monday, friday], "2026-11-01")), 2)

    def test_sqlite_projects_one_publication_to_both_topics_and_keeps_last_good_export(self):
        article = {"id": "a", "title": "Аквапарк у стадиона", "url": "https://example.com/a", "source": "Газета",
                   "sourceUrl": "https://example.com/", "publishedAt": "2026-12-01", "via": "RSS", "sentiment": "neutral"}
        source = {"url": "https://example.com/rss", "name": "Газета", "type": "СМИ / RSS", "checkedAt": "2026-12-01T11:00:00Z",
                  "ok": True, "count": 1}
        snapshot = {"schemaVersion": 1, "updatedAt": "2026-12-01T11:00:00Z", "sources": [source],
                    "feeds": {"aquaparks": [article], "bsa": [article]}}
        with TemporaryDirectory() as work:
            db, export = Path(work) / "news.sqlite3", Path(work) / "news-data.json"
            export.write_text(json.dumps(snapshot), encoding="utf-8")
            self.assertEqual(news_store.load_snapshot(db, export), snapshot)
            news_store.save_snapshot(db, export, snapshot, snapshot["updatedAt"])
            self.assertEqual(news_store.load_snapshot(db, export), snapshot)
            with news_store.open_readonly(db) as db_connection:
                self.assertEqual(db_connection.execute("SELECT COUNT(*) FROM publication").fetchone()[0], 1)
                self.assertEqual(db_connection.execute("SELECT COUNT(*) FROM publication_topic").fetchone()[0], 2)
            failed = {**snapshot, "updatedAt": "2026-12-01T12:00:00Z", "sources": [{**source, "ok": False}]}
            with self.assertRaises(sqlite3.IntegrityError):
                news_store.save_snapshot(db, export, failed, failed["updatedAt"])
            self.assertEqual(news_store.load_snapshot(db, export), snapshot)
            self.assertEqual(json.loads(export.read_text(encoding="utf-8")), snapshot)

    def test_retains_recent_statistics_when_feed_exceeds_archive_limit(self):
        posts = [
            {
                "title": f"Публикация {index}",
                "url": f"https://example.com/news/{index}",
                "sourceUrl": "https://example.com/",
                "publishedAt": "2026-11-15" if index < 1502 else "2026-10-15",
            }
            for index in range(1503)
        ]
        merged = news.merge([], posts, "2026-10-01", "2026-11-05")
        self.assertEqual(len(merged), 1502)
        self.assertEqual(merged[-1]["publishedAt"], "2026-11-15")

    def test_sentiment_keeps_ambiguous_news_neutral(self):
        self.assertEqual(news.classify_sentiment("Каток закрыт из-за аварии"), "negative")
        self.assertEqual(news.classify_sentiment("На катке открыли бесплатные сеансы"), "positive")
        self.assertEqual(news.classify_sentiment("Открыли новый каток"), "neutral")
        self.assertEqual(news.classify_sentiment("Опубликовано расписание катка"), "neutral")
        self.assertEqual(news.classify_sentiment("Открыли каток, но его закрыли"), "negative")

    def test_sentiment_handles_negation_named_venues_and_mixed_reports(self):
        examples = (
            ("В парке Победы прошла очередная экскурсия", "neutral"),
            ("На катке всё прошло без травм. Все правила соблюдены.", "neutral"),
            ("Пожар на катке не подтвердился", "neutral"),
            ("«Пожар на стадионе» оказался фейком", "neutral"),
            ("Для тренировок открыли закрытый корт", "neutral"),
            ("Выходные на катке: расписание фестиваля", "neutral"),
            ("Площадка закрыта из-за оттепели. Остальные катки бесплатные.", "negative"),
            ("Такая красивая афиша, но на катке посетитель получил травму", "negative"),
            ("Лёд плохой, посетителям катание не понравилось", "negative"),
            ("Сняли ограничения и возобновили катание", "positive"),
            ("Посетителям очень понравилось катание на коньках", "positive"),
        )
        for content, expected in examples:
            with self.subTest(content=content):
                self.assertEqual(news.classify_sentiment(content), expected)

    def test_sport_district_schedule_checks_where_sessions_were_cancelled(self):
        schedule = "10:00 — Зимний бег в ОК «Лужники». 15:00 — Катание на коньках. "
        for location, expected in (("Зеленоград, корп. 165Б", "neutral"), ("ул. Лужники, д. 24", "negative")):
            with self.subTest(location=location):
                article = {
                    "sourceUrl": "https://t.me/moysportrayon",
                    "title": schedule.strip(),
                    "matchText": schedule + "Отмены тренировок по катанию на коньках. Каток закрыт: " + location,
                    "via": "Telegram",
                }
                feeds = {name: [] for name in news.FEED_NAMES}
                news.append_article(feeds, article)
                self.assertEqual(feeds["luzhniki"][0]["sentiment"], expected)

    def test_archive_reclassifies_tone_and_expands_membership_without_losing_old_topics(self):
        article = {"id": "article", "title": "В парке Победы пройдут массовые катания", "sentiment": "positive",
                   "url": "https://example.org/article", "publishedAt": "2026-12-01"}
        migrated = news.reclassify_archive({"luzhniki": [article]})
        self.assertEqual(migrated["luzhniki"], migrated["rinks"])
        self.assertEqual(migrated["rinks"][0]["id"], "article")
        self.assertEqual(migrated["rinks"][0]["sentiment"], "neutral")

    def test_rss_summary_can_supply_topic_and_sentiment(self):
        xml = """<rss><channel><item><title>Новость дня</title>
            <link>https://example.org/article</link><pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate>
            <source url="https://example.org/rss">Название из ленты</source>
            <description>Крытый каток не работает из-за неисправности.</description>
            </item></channel></rss>""".encode()
        [article] = news.parse_feed(xml, "Издание", "https://example.org/")
        feeds = {name: [] for name in news.FEED_NAMES}
        news.append_article(feeds, article)
        self.assertEqual(feeds["rinks"], [article])
        self.assertEqual(article["sourceUrl"], "https://example.org/")
        self.assertEqual(article["sentiment"], "negative")
        self.assertNotIn("matchText", article)
        legacy = {**article, "sourceUrl": "https://example.org/article", "via": "Издание RSS"}
        publisher = ("Издание", "https://example.org/", "https://example.org/rss")
        with patch.multiple(news, PUBLISHER_FEEDS=(publisher,), ADDITIONAL_PUBLISHERS=()):
            [retained] = news.filter_snapshot_sources({"feeds": {"rinks": [legacy]}})["feeds"]["rinks"]
        self.assertEqual(retained["sourceUrl"], "https://example.org/")

    def test_audience_counts_keep_the_correct_platform_profile(self):
        telegram = news.BeautifulSoup("""
          <div class="tgme_channel_info_counter">
            <span class="counter_value">10.5K</span><span class="counter_type">subscribers</span>
          </div>
          <div class="tgme_channel_info_counter">
            <span class="counter_value">42</span><span class="counter_type">photos</span>
          </div>
        """, "html.parser")
        self.assertEqual(news.telegram_audience(telegram), {"subscribers": 10500, "approximate": True})
        cache = [
            {"method": "utils.resolveScreenName", "response": {"type": "group", "object_id": 12}},
            {"method": "groups.getById", "response": {"groups": [
                {"id": 99, "members_count": 1},
                {"id": 12, "screen_name": "canonical", "members_count": 870134},
            ]}},
        ]
        self.assertEqual(news.vk_audience(cache, "public12"), {
            "subscribers": 870134, "profileId": 12, "approximate": False,
        })

    def test_audience_median_uses_at_most_the_ten_latest_posts(self):
        posts = [
            {"publishedAt": f"2026-11-{day:02d}", "engagement": {"views": views}}
            for day, views in zip(range(1, 13), [1000, 1000, None, 1000, 10, 20, 30, 40, 50, 60, 70, 80])
        ]
        self.assertEqual(news.audience_metrics({}, posts, "2026-12-02"), {
            "medianViews": 50, "viewsSample": 9, "measuredAt": "2026-12-02",
        })

    def test_vk_public_post_metrics(self):
        import json
        wall = [{"method": "wall.get", "response": {"items": [{
            "owner_id": -12, "id": 34, "date": 1796122800,
            "text": "Каток открыт", "views": {"count": 100},
            "reactions": {"count": 7}, "reposts": {"count": 2},
            "comments": {"count": 3},
        }]}}]
        page = ("<script>window.cur.apiPrefetchCache = " + json.dumps(wall) + ";</script>").encode()
        post = news.parse_vk_page(page, "ВДНХ · VK", "vdnh")[0]
        self.assertEqual(post["url"], "https://vk.ru/wall-12_34")
        self.assertEqual(post["engagement"], {"views": 100, "reactions": 7, "forwards": 2, "comments": 3})
        self.assertEqual(post["via"], "VK")


if __name__ == "__main__":
    unittest.main()
