import unittest

from scripts.export_dashboard_news import export as export_dashboard
from scripts.export_rink_mentions import export


class RinkArchiveTest(unittest.TestCase):
    def test_news_includes_older_publications_while_instagram_keeps_its_recent_window(self):
        old = {
            "id": "old",
            "url": "https://www.instagram.com/reel/Older/",
            "title": "Каток на ВДНХ",
            "source": "Подборка",
            "publishedAt": "2026-10-25T13:00:00Z",
            "via": "Instagram",
            "description": "Сходили на #катокВДНХ",
        }
        future = {**old, "id": "future", "url": "https://www.instagram.com/reel/Future/",
                  "publishedAt": "2026-12-22T13:00:00Z"}
        snapshot = {"updatedAt": "2026-12-21T06:36:48Z", "feeds": {"rink-vdnh": [old, future]}}

        venue = export(snapshot)["rinks"]["vdnh"]

        self.assertEqual([row["id"] for row in venue["news"]], ["old"])
        self.assertEqual(venue["instagram"], [])

    def test_archive_survives_snapshot_rotation_and_new_metrics_replace_old_values(self):
        post = {
            "id": "first",
            "url": "https://t.me/ice/1",
            "title": "Сезон на ГУМ-катке",
            "source": "Канал",
            "sourceUrl": "https://t.me/ice",
            "publishedAt": "2026-11-22T13:00:00Z",
            "via": "Telegram",
            "engagement": {"views": 22, "comments": 1},
        }
        initial = export({"updatedAt": "2026-11-22T14:00:00Z", "feeds": {"rink-gum": [post]}})
        update = {**post, "url": "https://t.me/ice/11", "engagement": {"views": 40}}
        new_post = {**post, "id": "second", "url": "https://t.me/ice/2", "publishedAt": "2026-12-21T05:00:00Z"}
        with_update = export({"updatedAt": "2026-12-21T06:00:00Z", "feeds": {"rink-gum": [update, new_post]}},
                             initial)
        rolled = export({"updatedAt": "2027-04-21T06:00:00Z", "feeds": {"rink-gum": []}}, with_update)

        rows = rolled["rinks"]["gum"]["news"]
        self.assertEqual([row["id"] for row in rows], ["second", "first"])
        self.assertEqual(rows[1]["url"], update["url"])
        self.assertEqual(rows[1]["engagement"], {"views": 40, "comments": 1})
        self.assertEqual(rows[1]["sourceUrl"], post["sourceUrl"])

    def test_dashboard_ranking_excludes_official_accounts_but_keeps_all_news_in_totals(self):
        def post(url, source_url, platform):
            return {
                "url": url, "sourceUrl": source_url, "source": "Лужники",
                "via": platform, "title": "Каток в Лужниках",
                "date": "2026-12-20T13:00:00Z", "sentiment": "positive",
                "engagement": {"views": 10},
            }

        articles = [
            post("https://t.me/luzhniki_life/33", "https://t.me/s/luzhniki_life", "Telegram"),
            post("https://vk.ru/wall-123_10", "https://vk.ru/club123", "VK"),
            post("https://www.instagram.com/reel/Owned/", "https://instagram.com/luzhniki_official/", "Instagram"),
            post("https://max.ru/luzhniki_life/9", "https://max.ru/luzhniki_life", "MAX"),
            post("https://luzhniki.ru/news/ice", "https://news.google.com/", "Google News"),
            post("https://aqua.luzhniki.ru/news/ice", "https://aqua.luzhniki.ru/", "Официальный сайт"),
            post("https://t.me/ice_news/2", "https://t.me/ice_news", "Telegram"),
            post("https://luzhniki.ru.example.org/ice", "https://luzhniki.ru.example.org/", "СМИ / RSS"),
        ]
        snapshot = {
            "updatedAt": "2026-12-21T06:00:00Z",
            "feeds": {"luzhniki": articles},
            "sources": [
                {"type": "VK", "url": "https://vk.ru/luzhniki", "audience": {"profileId": 123}},
                {"type": "VK", "url": "https://vk.ru/club123", "audience": {"profileId": 123}},
            ],
        }
        scopes = export_dashboard(snapshot, {"rinks": {"luzhniki": {"news": articles}}})["scopes"]
        day = scopes["luzhniki"]["days"]["2026-12-20"]

        self.assertEqual((day["total"], day["views"], day["positive"]), (8, 80, 8))
        self.assertEqual(day["platforms"]["Telegram"], 2)
        self.assertEqual(set(day["publishers"]), {"Telegram:ice_news", "СМИ и сайты:luzhniki.ru.example.org"})
        self.assertNotIn("publishers", scopes["all"]["days"]["2026-12-20"])

    def test_dashboard_groups_sport_district_crossposts_in_the_ranking(self):
        title = "10:00 — Зимний бег в ОК «Лужники» (16+) 11:15 — Катание на коньках (10+) на центральной площадке"
        telegram = {
            "url": "https://t.me/moysportrayon/110",
            "sourceUrl": "https://t.me/moysportrayon",
            "source": "Мой спортивный район",
            "title": "🤩 " + title,
            "date": "2026-12-20T09:00:31+03:00",
            "via": "Telegram",
            "sentiment": "neutral",
            "engagement": {"views": 120},
        }
        vk = {
            **telegram, "url": "https://vk.ru/wall-211658089_110",
            "sourceUrl": "https://vk.ru/moysportrayon", "via": "VK", "title": "➡ " + title,
            "date": "2026-12-20T09:00:00+03:00", "sentiment": "negative",
            "engagement": {"views": 55},
        }
        update = {
            **telegram, "url": "https://t.me/moysportrayon/111",
            "date": "2026-12-20T15:00:00+03:00", "engagement": {},
        }
        articles = [telegram, vk, update]
        snapshot = {"updatedAt": "2026-12-21T06:00:00Z", "feeds": {"luzhniki": articles}}
        scope = export_dashboard(snapshot, {"rinks": {"luzhniki": {"news": articles}}})["scopes"]["luzhniki"]
        day = scope["days"]["2026-12-20"]

        self.assertEqual(day["total"], 3)
        self.assertEqual(day["platforms"], {"Telegram": 2, "VK": 1})
        self.assertEqual(set(day["publishers"]), {"moysportrayon"})
        publisher = day["publishers"]["moysportrayon"]
        self.assertEqual(publisher["platform"], "Telegram / VK")
        self.assertEqual((publisher["total"], publisher["negative"], publisher["neutral"]), (2, 1, 1))
        self.assertEqual((publisher["views"], publisher["withViews"]), (120, 1))
