import json
import unittest
from datetime import datetime, timezone
from unittest.mock import patch
from urllib.error import HTTPError

from scripts import max_news, update_news


def channel_payload(channel_id=991235):
    return json.dumps({"nodes": [None, {"type": "data", "data": [
        {"linkInfo": 1, "isBot": 12, "canonical": 13},
        {"channel": 2, "posts": 6},
        {"title": 3, "participantsCount": 4, "channelId": 5},
        "Городская афиша",
        3201,
        channel_id,
        [7, 11],
        {"link": 8, "text": 9, "createdAt": 10},
        "https://max.ru/public_channel/post_17?tracking=abc",
        ("Расписание уже опубликовано. " * 10) + "Каток откроется в субботу.",
        "2026-12-11T13:05:00+03:00",
        {"link": 14, "text": 9, "createdAt": 10},
        True,
        "https://max.ru/public_channel",
        "https://max.ru/another_channel/post_18",
    ]}]}).encode()


class MaxNewsTests(unittest.TestCase):
    def test_reads_full_post_and_keeps_only_direct_links_from_the_channel(self):
        posts, profile = max_news.channel_posts(channel_payload(), "public_channel")
        self.assertEqual(len(posts), 1)
        self.assertEqual(posts[0]["publishedAt"], "2026-12-11T10:05:00Z")
        self.assertEqual(posts[0]["url"], "https://max.ru/public_channel/post_17")
        self.assertIn("Каток", posts[0]["matchText"])
        self.assertEqual(profile["subscribers"], 3201)
        self.assertEqual(profile["profileId"], "991235")

    def test_embedded_rate_limit_is_not_a_missing_channel(self):
        raw = b'{"nodes":[null,{"type":"error","status":429}]}'
        with self.assertRaises(HTTPError) as error:
            max_news.channel_posts(raw, "public_channel")
        self.assertEqual(error.exception.code, 429)

    def test_catalogue_entry_waits_for_a_direct_check(self):
        entry = {"handle": "public_channel", "name": "Афиша", "catalogueDate": "2026-12-11"}
        status = max_news.initial_status(entry)
        self.assertFalse(status["ok"])
        self.assertTrue(status["deferred"])
        self.assertNotIn("audience", status)

    def test_deferral_keeps_the_last_confirmed_check(self):
        now = datetime(2026, 12, 12, 12, tzinfo=timezone.utc)
        checked = {
            "name": "Афиша", "type": "MAX", "url": "https://max.ru/public_channel/",
            "checkedAt": "2026-12-11T10:05:00Z", "lastAttemptedAt": "2026-12-11T10:05:00Z",
            "ok": False, "count": 0, "error": "MAX не подтвердил публичный канал",
        }
        with (
            patch.multiple(update_news, MAX_CHANNELS=(("Афиша", "public_channel"), ("Другой", "unknown")),
                           COLLECTION_WINDOW_SECONDS=0),
            patch.object(max_news, "fetch_channel") as fetch,
        ):
            _, statuses = update_news.collect(now, {"sources": [checked]}, platform="max")
        fetch.assert_not_called()
        by_url = {status["url"]: status for status in statuses}
        self.assertEqual(by_url[checked["url"]], checked)
        self.assertTrue(by_url["https://max.ru/unknown/"]["deferred"])

    def test_recovery_requires_matching_attempt_and_deferral(self):
        url = "https://max.ru/public_channel/"
        at = "2026-12-11T10:05:00Z"
        result = {"type": "MAX", "url": url, "lastAttemptedAt": at, "ok": True}
        deferred = {**result, "ok": False, "deferred": True}
        self.assertEqual(max_news.recover_statuses({url: deferred}, [result]), {url: result})
        self.assertEqual(max_news.recover_statuses({url: result}, [result]), {})
        self.assertEqual(max_news.recover_statuses({url: {**deferred, "lastAttemptedAt": "later"}}, [result]), {})

    def test_collect_classifies_max_by_full_post_and_preserves_channel_identity(self):
        now = datetime(2026, 12, 11, 12, tzinfo=timezone.utc)
        with (
            patch.multiple(update_news, MAX_CHANNELS=(("Афиша", "public_channel"),),
                           MAX_CHANNEL_IDS={"public_channel": "991235"}),
            patch.object(max_news, "fetch_channel", side_effect=[channel_payload(), channel_payload(3)]),
        ):
            feeds, [source] = update_news.collect(now, {}, platform="max")
            self.assertTrue(source["ok"])
            self.assertEqual(source["type"], "MAX")
            self.assertEqual(source["audience"]["subscribers"], 3201)
            self.assertEqual(len(feeds["rinks"]), 1)
            rejected, [source] = update_news.collect(now, {}, platform="max")
            self.assertFalse(any(rejected.values()))
            self.assertFalse(source["ok"])
