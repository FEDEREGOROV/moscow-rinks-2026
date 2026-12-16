import unittest

from scripts.export_instagram_mentions import export


def post(url, description="Подпись", platform="Instagram"):
    return {
        "url": url,
        "description": description,
        "publishedAt": "2026-12-16T08:30:00Z",
        "source": "Источник",
        "via": platform,
    }


class InstagramMentionsTest(unittest.TestCase):
    def test_only_unique_luzhniki_publications_preserve_caption_and_topics(self):
        article = post("https://instagram.com/p/ABC_123?igsh=something", "Коротко")
        reel = post("https://www.instagram.com/reel/ABC_123/", "Полное описание\nкатка в Лужниках")
        reel["sentiment"] = "positive"
        unrelated = post("https://www.instagram.com/reel/other/")
        snapshot = {
            "updatedAt": "2026-12-16T09:00:00Z",
            "feeds": {
                "luzhniki": [
                    article, reel, post("https://www.instagram.com/profile/"),
                    post("https://www.instagram.com.evil.example/reel/fake/"),
                    post("https://www.instagram.com/reel/non-instagram/", platform="VK"),
                ],
                "rinks": [article, reel, unrelated],
                "tennis": [reel],
            },
        }
        self.assertEqual(export(snapshot), {
            "updatedAt": snapshot["updatedAt"],
            "posts": [{
                "url": "https://www.instagram.com/reel/ABC_123/",
                "source": "Источник",
                "date": "2026-12-16T08:30:00Z",
                "description": "Полное описание\nкатка в Лужниках",
                "sentiment": "positive",
                "topics": ["rinks", "tennis"],
            }],
        })


if __name__ == "__main__":
    unittest.main()
