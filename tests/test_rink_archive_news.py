import unittest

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
