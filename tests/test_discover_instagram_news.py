import unittest
from datetime import datetime, timezone
from unittest.mock import patch

from scripts import discover_instagram_news as discovery


NOW = datetime(2026, 12, 11, 17, tzinfo=timezone.utc)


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
        article = discovery.parse_result(result(), NOW)[-1]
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
                self.assertIsNone(discovery.parse_result(result(**fields), NOW))

    def test_search_submits_all_configured_terms_with_free_credit_cap(self):
        with (
            patch.object(discovery, "apify_json", side_effect=[
                {"data": {"plan": {"monthlyBasePriceUsd": 0, "monthlyUsageCreditsUsd": 5}}},
                {"data": {"totalUsageCreditsUsdAfterVolumeDiscount": 2}},
            ]),
            patch.object(discovery, "run_actor", return_value=([], "SUCCEEDED", None)) as run,
        ):
            discovery.search_today("test")
        calls = {call.args[1]: call for call in run.call_args_list}
        self.assertEqual(len(calls), 2)
        self.assertAlmostEqual(sum(call.kwargs["credit"] for call in calls.values()), 0.1)
        keyword_call = calls[discovery.ACTOR]
        self.assertEqual(keyword_call.kwargs["seconds"], 720)
        self.assertFalse(keyword_call.args[2]["includeRelatedKeywords"])
        hashtag_input = calls[discovery.HASHTAG_ACTOR].args[2]
        self.assertIn("лужники", hashtag_input["hashtags"])
        self.assertEqual(hashtag_input["resultsType"], "recent")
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
            ], NOW)
            caption.assert_called_once_with("https://www.instagram.com/reel/preview/", "known")
        self.assertEqual([row["shortCode"] for row in rows], ["good", "preview"])
        self.assertIsNotNone(discovery.parse_result(rows[0], NOW))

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
                article = discovery.parse_result(result(caption=caption), NOW)[-1]
                feeds = {topic: [] for topic in discovery.news.FEED_NAMES}
                discovery.news.append_article(feeds, article)
                self.assertEqual({name for name, posts in feeds.items() if posts}, expected)
                self.assertEqual(article["description"], caption)

    def test_zero_result_can_be_retried_once_with_changed_keywords(self):
        previous = {"date": "2026-12-11", "keywords": 15, "matchedNewPosts": 0}
        self.assertTrue(discovery.should_search("2026-12-11", previous))
        self.assertFalse(discovery.should_search("2026-12-11", {
            **previous, "keywordSet": list(discovery.KEYWORDS),
        }))
        self.assertFalse(discovery.should_search("2026-12-11", {**previous, "retriedWithNewKeywords": True}))
        self.assertFalse(discovery.should_search("2026-12-11", {**previous, "matchedNewPosts": 1}))
        self.assertTrue(discovery.should_search("2026-12-12", previous))
        timed_out = {**previous, "keywordSet": list(discovery.KEYWORDS), "searchStoppedEarly": "time"}
        self.assertTrue(discovery.should_search("2026-12-11", timed_out))
        self.assertFalse(discovery.should_search("2026-12-11", {**timed_out, "retriedAfterTimeout": True}))
        self.assertFalse(discovery.should_search("2026-12-11", {
            **timed_out, "providerTimeoutSeconds": discovery.SEARCH_TIMEOUT_SECONDS,
        }))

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
            catalog, added, added_sources, candidates = discovery.add_results(rows, snapshot, [known], NOW)
        self.assertEqual(verify.call_count, 2)
        self.assertEqual((added, added_sources, candidates), (3, 1, 5))
        self.assertEqual(catalog, [known, new])
        self.assertEqual(snapshot["sources"], [source])
        self.assertEqual(set(snapshot["feeds"]), {"rinks", "tennis"})
        self.assertEqual(snapshot["feeds"]["rinks"][-1], archived)
        self.assertEqual(len(snapshot["feeds"]["tennis"]), 2)
        self.assertTrue(all(article["source"] == "Редакция" for article in snapshot["feeds"]["tennis"]))
