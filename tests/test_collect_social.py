import io
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

import collect_social


class ApifyInstagramTests(unittest.TestCase):
    handles = ["luzhniki_official", "aqua.luzhniki", "tennis_luzhniki"]

    @patch.object(collect_social, "urlopen")
    def test_batch_reads_only_valid_requested_profiles(self, urlopen):
        urlopen.return_value = io.BytesIO(json.dumps([
            {"username": "LUZHNIKI_OFFICIAL", "followersCount": 25731, "postsCount": 2847},
            {"username": "aqua.luzhniki", "followersCount": 3550},
            {"username": "tennis_luzhniki", "followersCount": "3.7K"},
            {"username": "different", "followersCount": 12},
            {"username": "tennis_luzhniki", "error": "unavailable"},
        ]).encode())
        with patch("builtins.print"):
            profiles = collect_social.collect_apify_instagram(self.handles, "test-key")
        request = urlopen.call_args.args[0]
        self.assertEqual(request.get_method(), "POST")
        self.assertEqual(request.get_header("Authorization"), "Bearer test-key")
        self.assertEqual(set(parse_qs(urlparse(request.full_url).query)), {
            "timeout", "maxTotalChargeUsd", "restartOnError", "fields",
        })
        self.assertEqual(json.loads(request.data), {"usernames": self.handles, "includeAboutSection": False})
        self.assertEqual(profiles, {
            "luzhniki_official": {"value": 25731, "approximate": False, "source": "apify", "totalPosts": 2847},
            "aqua.luzhniki": {"value": 3550, "approximate": False, "source": "apify"},
        })

    @patch.object(collect_social, "urlopen", side_effect=HTTPError("https://api.apify.com/", 401, "", {}, None))
    def test_rejected_token_leaves_no_new_measurements(self, urlopen):
        with patch("builtins.print"):
            self.assertEqual(collect_social.collect_apify_instagram(self.handles, "test-key"), {})
        self.assertEqual(urlopen.call_count, 1)

    @patch.object(collect_social, "collect_instagram")
    def test_missing_result_preserves_exact_history_without_using_rounded_public_number(self, web):
        first = {"at": "2026-12-07T06:37:00Z", "value": 25731, "approximate": False, "source": "apify"}
        state = {"platform": "Instagram", "handle": self.handles[0], "history": [first]}
        result, posts = collect_social.collect(state, {})
        collect_social.update(state, result, posts, "2026-12-08T06:37:00Z", "2026-10-01T00:00:00Z")
        self.assertEqual(state["history"], [first])
        self.assertEqual(state["status"], "unavailable")
        self.assertEqual(collect_social.collect(state, None), ({}, []))
        web.assert_not_called()

    def test_exact_value_replaces_rounded_measurement_on_same_moscow_day(self):
        state = {"history": [{"at": "2026-12-06T22:00:00Z", "value": 26000, "approximate": True}]}
        collect_social.save_profile(state, collect_social.profile(25731, source="apify"), "2026-12-07T06:37:00Z")
        self.assertEqual(len(state["history"]), 1)
        self.assertEqual(state["history"][0]["value"], 25731)
        self.assertEqual(state["history"][0]["source"], "apify")


if __name__ == "__main__":
    unittest.main()
