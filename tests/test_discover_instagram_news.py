import json
import unittest
from datetime import datetime, timezone
from unittest.mock import patch

from scripts import discover_instagram_news as discovery


NOW = datetime(2026, 12, 11, 17, tzinfo=timezone.utc)
MIDNIGHT = datetime(2026, 12, 10, 21, tzinfo=timezone.utc)


def result(code="post123", caption="Открылись катки Москвы", **kwargs):
    return {
        "shortCode": code,
        "url": f"https://instagram.com/reel/{code}/?igsh=tracking",
        "caption": caption,
        "timestamp": "2026-12-10T21:00:00Z",
        "timestampIsExact": True,
        "ownerUsername": "known",
        "ownerId": "123",
        "likesCount": 2,
        **kwargs,
    }


class InstagramDiscoveryTests(unittest.TestCase):
    def test_exact_moscow_date_and_direct_link(self):
        article = discovery.parse_result(result(), NOW, MIDNIGHT)[-1]
        self.assertEqual(article["description"], "Открылись катки Москвы")
        self.assertEqual(article["url"], "https://www.instagram.com/reel/post123/")
        for fields in (
            {"timestamp": "2026-12-10T20:59:59Z"},
            {"timestamp": "2026-12-11T21:00:00Z"},
            {"timestamp": "2026-12-11T16:00:00"},
            {"timestamp": "2026-12-11T17:01:00Z"},
            {"timestampIsExact": False},
            {"url": "https://instagram.com/known/"},
            {"url": "https://example.com/reel/post123/"},
        ):
            with self.subTest(fields=fields):
                self.assertIsNone(discovery.parse_result(result(**fields), NOW, MIDNIGHT))

    def test_search_submits_all_configured_terms_with_free_credit_cap(self):
        with (
            patch.object(discovery, "apify_json", side_effect=[
                {"data": {"plan": {"monthlyBasePriceUsd": 0, "monthlyUsageCreditsUsd": 5}}},
                {"data": {"totalUsageCreditsUsdAfterVolumeDiscount": 2}},
            ]),
            patch.object(discovery, "run_actor", return_value=([], "SUCCEEDED", None)) as run,
        ):
            discovery.search_today("test", discovery.window_start(NOW))
        calls = run.call_args_list
        self.assertEqual(len(calls), 3)
        self.assertAlmostEqual(sum(call.kwargs["credit"] for call in calls), 0.1)
        keyword_call = next(call for call in calls if call.args[1] == discovery.ACTOR)
        self.assertEqual(keyword_call.kwargs["seconds"], 720)
        self.assertFalse(keyword_call.args[2]["includeRelatedKeywords"])
        self.assertEqual(keyword_call.args[2]["newerThan"], "2026-12-05")
        self.assertEqual(keyword_call.args[2]["maxPostsPerKeyword"], 12)
        self.assertAlmostEqual(keyword_call.kwargs["credit"], 0.05)
        hashtag_input = next(call.args[2] for call in calls if call.args[2].get("resultsType") == "recent")
        reels_input = next(call.args[2] for call in calls if call.args[2].get("resultsType") == "reels")
        self.assertIn("лужники", reels_input["hashtags"])
        self.assertEqual(reels_input["postedAfter"], "2026-12-04T21:00:00Z")
        self.assertIn("лужники", hashtag_input["hashtags"])
        self.assertEqual(hashtag_input["resultsType"], "recent")
        self.assertEqual(hashtag_input["postedAfter"], "2026-12-04T21:00:00Z")
        keywords = keyword_call.args[2]["keywords"]
        self.assertEqual(len(keywords), len(set(keywords)))
        self.assertTrue({
            phrase.removesuffix(" when:30d") for phrase, _ in discovery.news.GOOGLE_QUERIES
        }.issubset(keywords))
        self.assertTrue({"luzhniki", "катоклужники", "аквалужники", "бсалужники",
                         "теннислужники", "экскурсиивлужниках"}.issubset(keywords))

    def test_async_actor_reads_items_even_after_timeout(self):
        returned = [result()]
        with patch.object(discovery, "apify_json", side_effect=[
            {"data": {"id": "test-run", "status": "RUNNING"}},
            {"data": {"id": "test-run", "status": "TIMED-OUT", "defaultDatasetId": "test-items"}},
            returned,
        ]) as api:
            rows, status, error = discovery.run_actor("test", discovery.ACTOR, {"keywords": ["Лужники"]},
                                                      seconds=720, credit=0.07, fields="caption,timestamp")
        self.assertEqual((rows, status, error), (returned, "TIMED-OUT", None))
        self.assertIn("/runs?timeout=720&maxTotalChargeUsd=0.07", api.call_args_list[0].args[1])
        self.assertIn("/actor-runs/test-run?waitForFinish=15", api.call_args_list[1].args[1])
        self.assertTrue(api.call_args_list[2].args[1].startswith("/datasets/test-items/items?"))

    def test_exact_hashtag_accepts_documented_post_timestamp_and_disregards_older_posts(self):
        def hashtag_result(code, caption, timestamp):
            return {"shortCode": code, "postUrl": f"https://www.instagram.com/reel/{code}/",
                    "caption": caption, "takenAt": timestamp, "ownerUsername": "known", "ownerId": "123"}

        with patch.object(discovery, "fetch_post_caption", return_value="Прогулка #Лужники") as caption:
            rows = discovery.hashtag_rows([
                hashtag_result("good", "Прогулка #Лужники", "2026-12-11T12:00:00Z"),
                hashtag_result("old", "Гуляли #лужники", "2026-12-10T12:00:00Z"),
                hashtag_result("unrelated", "Это #лужники_магазин", "2026-12-11T12:00:00Z"),
                hashtag_result("preview", "Про", "2026-12-11T12:00:00Z"),
            ], NOW, MIDNIGHT)
            caption.assert_called_once_with("https://www.instagram.com/reel/preview/", "known")
        self.assertEqual([row["shortCode"] for row in rows], ["good", "preview"])
        self.assertIsNotNone(discovery.parse_result(rows[0], NOW, MIDNIGHT))

    def test_compact_hashtags_and_transliteration_keep_original_caption(self):
        for caption, expected in (
            ("Сегодня открылись #катоклужники", {"luzhniki", "rinks"}),
            ("Семейный отдых #AquaLuzhniki", {"luzhniki", "aquaparks"}),
            ("Новый сезон на #БСАЛужники", {"luzhniki", "bsa"}),
            ("Турнир #TennisLuzhniki", {"luzhniki", "tennis"}),
            ("Регистрация на #экскурсиивлужниках", {"luzhniki", "excursions"}),
            ("Ремонт по адресу myluzhniki", set()),
        ):
            with self.subTest(caption=caption):
                article = discovery.parse_result(result(caption=caption), NOW, MIDNIGHT)[-1]
                feeds = {topic: [] for topic in discovery.news.FEED_NAMES}
                discovery.news.append_article(feeds, article)
                self.assertEqual({name for name, posts in feeds.items() if posts}, expected)
                self.assertEqual(article["description"], caption)

    def test_search_restarts_once_when_version_changes(self):
        day = "2026-12-11"
        receipt = {"date": day, "matchedNewPosts": 3, "searchVersion": discovery.SEARCH_VERSION - 1}
        self.assertTrue(discovery.should_search(day, receipt))
        receipt["searchVersion"] = discovery.SEARCH_VERSION
        self.assertFalse(discovery.should_search(day, receipt))
        self.assertTrue(discovery.should_search("2026-12-12", receipt))

    def test_accepts_previous_days_within_search_window(self):
        since = discovery.window_start(NOW)
        self.assertIsNotNone(discovery.parse_result(result(timestamp="2026-12-04T21:00:00Z"), NOW, since))
        self.assertIsNone(discovery.parse_result(result(timestamp="2026-12-04T20:59:59Z"), NOW, since))

    def test_does_not_run_on_paid_plan_or_insufficient_credit(self):
        for price, used, calls in ((30, 0, 1), (0, 4.99, 2)):
            with self.subTest(price=price, used=used), patch.object(discovery, "apify_json", side_effect=[
                {"data": {"plan": {"monthlyBasePriceUsd": price, "monthlyUsageCreditsUsd": 5}}},
                {"data": {"totalUsageCreditsUsdAfterVolumeDiscount": used}},
            ]) as api:
                with self.assertRaises(ValueError):
                    discovery.search_today("test")
                self.assertEqual(api.call_count, calls)

    def test_publisher_requires_public_posts_and_exact_official_website_link(self):
        site = "https://publisher.ru/"
        sites = {"publisher": {site: "Московское издание"}}
        with (
            patch.object(discovery.news, "fetch_instagram_embed", return_value=b"profile"),
            patch.object(discovery.news, "instagram_context", return_value={"owner_id": "123"}),
            patch.object(discovery.news, "instagram_posts", return_value=(
                [{"publishedAt": "2026-12-11T10:00:00Z"}], {"profileId": "123"}
            )),
            patch.object(discovery, "instagram_links", side_effect=[{"private"}, {"publisher"}]),
        ):
            self.assertIsNone(discovery.verify_publisher("publisher", "123", sites, "now"))
            entry, status = discovery.verify_publisher("publisher", "123", sites, "now")
        self.assertEqual(entry["listedAt"], site)
        self.assertEqual(entry["country"], "RU")
        self.assertTrue(status["ok"])

    def test_adds_verified_publishers_and_uses_caption_topics_without_duplicates(self):
        known = {"handle": "known", "profileId": "123", "country": "RU", "name": "Афиша"}
        new = {"handle": "new", "profileId": "456", "country": "RU", "name": "Редакция"}
        source = {"url": "https://www.instagram.com/new/", "ok": True}
        archived = {"id": "existing", "via": "Instagram", "publishedAt": "2026-12-10T12:00:00Z",
                    "url": "https://www.instagram.com/p/archived/"}
        snapshot = {"feeds": {"rinks": [archived]}, "sources": []}
        rows = [
            result(), result(url="https://instagram.com/p/post123/"), result("archived"),
            result("tennis", "Дворец тенниса", ownerUsername="new", ownerId="456"),
            result("tennis2", "#ТеннисныеКорты", ownerUsername="new", ownerId="456"),
            result("private", "Каток открыт", ownerUsername="person", ownerId="789"),
            result("wrong-id", "Каток открыт", ownerId="999"),
            result("off-topic", "Ремонт автомобиля"),
        ]
        with patch.object(discovery, "verify_publisher", side_effect=lambda handle, *_:
                          (new, source) if handle == "new" else None) as verify:
            catalog, added, added_sources, candidates = discovery.add_results(rows, snapshot, [known], NOW, MIDNIGHT)
        self.assertEqual(verify.call_count, 2)
        self.assertEqual((added, added_sources, candidates), (3, 1, 4))
        self.assertEqual(catalog, [known, new])
        self.assertEqual(snapshot["sources"], [source])
        self.assertEqual(set(snapshot["feeds"]), {"rinks", "tennis"})
        self.assertEqual(snapshot["feeds"]["rinks"][-1], archived)
        self.assertEqual(len(snapshot["feeds"]["tennis"]), 2)
        self.assertTrue(all(article["source"] == "Редакция" for article in snapshot["feeds"]["tennis"]))

    def test_saves_personal_public_mentions_without_adding_the_profile_to_catalog(self):
        archived = {
            "id": "existing", "via": "Instagram", "publishedAt": "2026-12-10T12:00:00Z",
            "url": "https://www.instagram.com/p/archived/", "sourceUrl": "https://www.instagram.com/person/",
            "description": "На катке", "title": "На катке",
        }
        snapshot = {"feeds": {"rinks": [archived]}, "sources": []}
        rows = [
            result("personal", "Прогулка #КатокВЛужниках", ownerUsername="person"),
            result("archived", "На катке в Лужниках", ownerUsername="person"),
            result("generic", "Новый каток в Москве", ownerUsername="person"),
        ]
        with patch.object(discovery, "verify_publisher", return_value=None):
            catalog, added, added_sources, _ = discovery.add_results(rows, snapshot, [], NOW, MIDNIGHT)
        self.assertEqual((added, added_sources, catalog), (2, 0, []))
        self.assertEqual(snapshot["sources"], [])
        self.assertEqual(len(snapshot["feeds"]["rinks"]), 2)
        filtered = discovery.news.filter_snapshot_sources(snapshot)["feeds"]
        self.assertEqual({row["url"].rstrip("/").rsplit("/", 1)[-1] for row in filtered["luzhniki"]},
                         {"personal", "archived"})
        self.assertEqual(discovery.news.canonical_url("https://instagram.com/reel/archived/"),
                         discovery.news.canonical_url(archived["url"]))

    def test_competitor_posts_found_by_search_survive_the_next_news_update(self):
        rows = [
            result("gorky", "Каток в Парке Горького", ownerUsername="visitor"),
            result("vdnh", "#катокВДНХ", ownerUsername="visitor"),
            result("gum", "#ГУМкаток", ownerUsername="visitor"),
            result("generic", "Новый каток в Москве", ownerUsername="visitor"),
        ]
        snapshot = {"feeds": {}, "sources": []}
        _, added, sources, _ = discovery.add_results(rows, snapshot, [], NOW, MIDNIGHT, verify_sources=False)
        self.assertEqual((added, sources), (3, 0))
        retained = discovery.news.filter_snapshot_sources(snapshot)["feeds"]
        reloaded = discovery.news.merge_feeds(retained, {}, "2026-12-01")
        for topic, code in (("rink-gorky", "gorky"), ("rink-vdnh", "vdnh"), ("rink-gum", "gum")):
            self.assertEqual([article["url"] for article in reloaded[topic]], [f"https://www.instagram.com/reel/{code}/"])

    def test_official_account_supplies_the_object_even_without_a_brand_mention(self):
        article = discovery.parse_result(result(
            caption="Новый бассейн в нашем комплексе", ownerUsername="aqua.luzhniki"
        ), NOW, MIDNIGHT)[-1]
        feeds = {topic: [] for topic in discovery.news.FEED_NAMES}
        discovery.news.append_article(feeds, article)
        self.assertEqual({key for key, items in feeds.items() if items}, {"luzhniki", "aquaparks"})

    def test_public_permalink_recovers_exact_date_and_keeps_adjacent_hashtags(self):
        code = "DhExample01"
        url = f"https://www.instagram.com/reel/{code}/?gwp=tracking"
        published = datetime(2026, 12, 11, 14, tzinfo=timezone.utc)
        caption = "Будни москвички\n\n#каткимосквы#лужники#коньки"
        media = {
            "code": code, "user": {"username": "person", "pk": "123"},
            "taken_at": int(published.timestamp()), "caption": {"text": caption},
            "like_count": 119, "comment_count": 11,
        }
        page = '<script>' + json.dumps({
            "xig_polaris_media": {"code": code, "if_not_gated_logged_out": media},
        }) + '</script>'
        row = discovery.permalink_row(page, url)
        article = discovery.parse_result(row, NOW, MIDNIGHT)[-1]
        self.assertEqual(article["description"], caption)
        self.assertEqual(article["url"], f"https://www.instagram.com/reel/{code}/")
        self.assertEqual(article["publishedAt"], "2026-12-11T14:00:00Z")
        feeds = {topic: [] for topic in discovery.news.FEED_NAMES}
        discovery.news.append_article(feeds, article)
        self.assertEqual({name for name, posts in feeds.items() if posts}, {"luzhniki", "rinks"})
        with self.assertRaises(ValueError):
            discovery.permalink_row(page, "https://www.instagram.com/reel/OtherPost/")
        with self.assertRaises(ValueError):
            discovery.permalink_row(page.replace('"taken_at"', '"timestamp_unavailable"'), url)

    def test_caption_without_hashtags_can_match_luzhniki_and_a_competitor(self):
        caption = "Проверяю катки Москвы. Лужники приятно удивили. Моим фаворитом остаётся ВДНХ."
        row = result(caption=caption)
        snapshot = {"feeds": {}, "sources": []}
        _, added, _, _ = discovery.add_results([row], snapshot, [], NOW, MIDNIGHT, verify_sources=False)
        self.assertEqual(added, 1)
        self.assertEqual(set(snapshot["feeds"]), {"luzhniki", "rinks", "rink-vdnh"})

    def test_profile_scan_recovers_new_public_post_from_previously_seen_author(self):
        snapshot = {"feeds": {"luzhniki": [{
            "via": "Instagram", "url": "https://www.instagram.com/reel/Seen/",
            "description": "На катке в Лужниках", "publishedAt": "2026-12-05T12:00:00Z",
            "sourceUrl": "https://www.instagram.com/person/",
        }]}}
        found = {
            "via": "Instagram", "url": "https://www.instagram.com/p/Missed/",
            "description": "Будни москвички #каткимосквы#лужники", "publishedAt": "2026-12-11T12:00:00Z",
            "engagement": {},
        }
        with (
            patch.object(discovery.news, "fetch_instagram_embed", return_value=b"profile") as fetch,
            patch.object(discovery.news, "instagram_posts", return_value=(
                [found, {**found, "url": "https://www.instagram.com/p/Generic/", "description": "Обычный пост"}],
                {"profileId": "123"},
            )),
        ):
            rows, selected, checked = discovery.rescan_profiles(snapshot, NOW, MIDNIGHT)
        fetch.assert_called_once_with("person")
        self.assertEqual((selected, checked), (1, 1))
        self.assertEqual(discovery.candidate_codes(rows, "url"), ["Missed"])
        self.assertEqual(discovery.parse_result(rows[0], NOW, MIDNIGHT)[0], "person")
