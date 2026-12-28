import json
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import Mock, call, patch

from scripts import recover_collections, rink_extra_reviews
from scripts.update_rink_reviews import AQUA, GORKY, RINK, TWO_GIS_RINK_ID, import_2gis_archive, main, merge, update_yandex_counter, validated_reviews


def review(**overrides):
    return {
        "review_id": "42", "author": "Посетитель", "text": "Хороший лёд",
        "date": "2026-12-14T09:30:00+03:00", "rating": 5, **overrides,
    }


class UpdateReviewsTest(unittest.TestCase):
    def test_merge_preserves_two_providers_and_keeps_history(self):
        yandex = validated_reviews({"reviews": [review()]}, "yandex")
        two_gis = validated_reviews({"reviews": [review()]}, "2gis")
        initial = merge({"reviews": []}, "yandex", yandex, "first")
        separate = merge(initial, "2gis", two_gis, "second")
        self.assertEqual(len(separate["reviews"]), 2)
        older = validated_reviews({"reviews": [review(date="2026-12-13", rating=3)]}, "yandex")
        unchanged = merge(separate, "yandex", older, "third")
        self.assertEqual(unchanged["reviews"], separate["reviews"])
        later = validated_reviews({"reviews": [review(date="2026-12-15", rating=4)]}, "yandex")
        updated = merge(unchanged, "yandex", later, "fourth")
        self.assertEqual([(r["provider"], r["rating"]) for r in updated["reviews"]], [("yandex", 4), ("2gis", 5)])
        self.assertEqual(updated["sources"]["2gis"]["checkedAt"], "second")

    def test_wrong_provider_and_invalid_records_are_rejected(self):
        for invalid in (
            review(provider="2gis"), review(place_id="wrong"), review(rating=0),
            review(review_id=None), review(url="https://2gis.ru/moscow/firm/1"),
        ):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                validated_reviews({"reviews": [invalid]}, "yandex")
        with self.assertRaises(ValueError):
            validated_reviews({"reviews": [review(), review()]}, "yandex")
        with self.assertRaisesRegex(ValueError, "2GIS listing mismatch"):
            validated_reviews({"reviews": [review(url="https://2gis.ru/moscow/firm/1/reviews")]}, "2gis")

    def test_unrated_review_remains_unrated(self):
        reviews = validated_reviews({"reviews": [review(rating=None)]}, "yandex")
        self.assertIsNone(reviews[0]["rating"])

    def test_aquacomplex_saves_undated_2gis_rows_and_rejects_the_rink_listing(self):
        manual_feed = {"reviews": [review(
            review_id="manual-2gis-undated", place_id=AQUA.two_gis_id,
            date=None, rating=None, unconfirmed=True,
        )]}
        manual = validated_reviews(manual_feed, "2gis", AQUA)
        with self.assertRaisesRegex(ValueError, "2GIS listing mismatch"):
            validated_reviews(manual_feed, "2gis", RINK)
        with self.assertRaisesRegex(ValueError, "Invalid review date"):
            validated_reviews({"reviews": [review(date=None, unconfirmed=True)]}, "yandex", AQUA)
        self.assertIsNone(manual[0]["date"])
        self.assertIsNone(manual[0]["rating"])
        self.assertTrue(manual[0]["unconfirmed"])
        dated = validated_reviews({"reviews": [review(review_id="official", place_id=AQUA.two_gis_id)]}, "2gis", AQUA)
        initial = merge({"reviews": []}, "2gis", manual, "before")
        self.assertEqual(merge(initial, "2gis", dated, "after")["reviews"], dated)

    def test_aquacomplex_update_uses_its_own_listing_and_feed(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / AQUA.file
            path.write_text('{"reviews": []}', encoding="utf-8")
            aqua_review = review(place_id=AQUA.yandex_id)
            with patch.dict("os.environ", {"RINK_2GIS_REVIEWS_FEED": "https://rink.test", "AQUA_2GIS_REVIEWS_FEED": "https://aqua.test"}, clear=True):
                with patch("scripts.update_rink_reviews.read_yandex_reviews", return_value={"reviews": [aqua_review]}) as yandex:
                    with patch("scripts.update_rink_reviews.read_feed", return_value={"reviews": [review(place_id=AQUA.two_gis_id)]}) as two_gis:
                        self.assertEqual(main(path, with_yandex_reviews=True, listing=AQUA), 0)
                    yandex.assert_called_once_with(set(), listing=AQUA)
                    two_gis.assert_called_once_with("https://aqua.test")
            result = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual({row["provider"] for row in result["reviews"]}, {"yandex", "2gis"})

    def test_2gis_official_ids_replace_matching_manual_reviews(self):
        manual = validated_reviews({"reviews": [
            review(review_id="manual-2gis-one", date="2026-12-15"),
            review(review_id="manual-2gis-two", date="2026-12-20", author="Другой посетитель", display_date_edited=True),
        ]}, "2gis")
        official = validated_reviews({"reviews": [
            review(review_id="238", date="2026-12-14T22:00:00Z", text="Хороший  лёд"),
            review(review_id="239", date="2026-12-16", author="Другой посетитель"),
            review(review_id="240", date="2026-12-21"),
        ]}, "2gis")
        snapshot = merge({"reviews": []}, "2gis", manual, "first")
        synced = merge(snapshot, "2gis", official, "later")
        self.assertEqual({row["review_id"] for row in synced["reviews"]}, {"238", "239", "240"})
        self.assertEqual(merge(synced, "2gis", manual, "repeat")["reviews"], synced["reviews"])

    def test_import_2gis_archives_preserves_yandex_and_updates_without_duplicates(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "snapshot.json"
            initial = merge({"reviews": [], "yandexWidget": {"reviewCount": 1}}, "yandex",
                            validated_reviews({"reviews": [review()]}, "yandex"), "previous")
            path.write_text(json.dumps(initial), encoding="utf-8")
            archive = Path(directory) / "reviews.json"
            row = review(place_id=TWO_GIS_RINK_ID, author=None, author_name="Ник", photo_urls=["photo"],
                         place_url=f"https://2gis.ru/moscow/firm/{TWO_GIS_RINK_ID}")
            archive.write_text(json.dumps([row, {"_type": "info"}]), encoding="utf-8")
            self.assertEqual(import_2gis_archive(archive, path), 1)
            result = json.loads(path.read_text(encoding="utf-8"))
            yandex, two_gis = result["reviews"]
            self.assertEqual(yandex, initial["reviews"][0])
            self.assertEqual(result["yandexWidget"], initial["yandexWidget"])
            self.assertEqual(two_gis["author"], "Ник")
            self.assertEqual(two_gis["url"], row["place_url"])
            self.assertNotIn("photo_urls", two_gis)

            archive = Path(directory) / "reviews.csv"
            archive.write_text('review_id;author;text;date;rating;place_id\n'
                               f'42;Ник;"Строка; с разделителем";2026-12-15;3;{TWO_GIS_RINK_ID}\n',
                               encoding="utf-8-sig")
            self.assertEqual(import_2gis_archive(archive, path), 1)
            result = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual(len(result["reviews"]), 2)
            self.assertEqual(result["reviews"][0]["rating"], 3)
            self.assertEqual(result["reviews"][0]["text"], "Строка; с разделителем")

    def test_import_2gis_rejects_mixed_listings_before_writing(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "snapshot.json"
            initial = '{"reviews": []}'
            path.write_text(initial, encoding="utf-8")
            archive = Path(directory) / "reviews.json"
            archive.write_text(json.dumps({"reviews": [review(place_id=TWO_GIS_RINK_ID), review(place_id="2", review_id="43")]}),
                               encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "2GIS listing mismatch"):
                import_2gis_archive(archive, path)
            self.assertEqual(path.read_text(encoding="utf-8"), initial)

    def test_scheduled_yandex_sync_adds_new_reviews_without_removing_archive(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "snapshot.json"
            previous = merge({"reviews": []}, "yandex", validated_reviews({"reviews": [review()]}, "yandex"), "before")
            path.write_text(json.dumps(previous), encoding="utf-8")
            with patch.dict("os.environ", {}, clear=True):
                with patch("scripts.update_rink_reviews.read_yandex_reviews", return_value={"reviews": [review(review_id="43", date="2026-12-14T19:00:00Z")]}) as read:
                    self.assertEqual(main(path, with_yandex_reviews=True), 0)
                    read.assert_called_once_with({"42"})
            actual = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual([row["review_id"] for row in actual["reviews"]], ["43", "42"])

    def test_yandex_default_order_fills_gap_reported_by_counter(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "snapshot.json"
            previous = merge({"reviews": []}, "yandex", validated_reviews({"reviews": [review()]}, "yandex"), "before")
            path.write_text(json.dumps(previous), encoding="utf-8")
            newest = {"reviews": [review(review_id="43")]}
            backfill = {"reviews": [review(review_id="44")]}
            with patch.dict("os.environ", {}, clear=True):
                with patch("scripts.update_rink_reviews.read_yandex_reviews", side_effect=[newest, backfill]) as read:
                    with patch("scripts.update_rink_reviews.read_rating", return_value=("Каток", {"countsText": "3 отзыва • 8 оценок"})):
                        self.assertEqual(main(path, with_yandex_counter=True, with_yandex_reviews=True), 0)
                    self.assertEqual(read.call_args_list, [
                        call({"42"}), call({"42", "43"}, use_default_order=True),
                    ])
            actual = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual({row["review_id"] for row in actual["reviews"]}, {"42", "43", "44"})
            self.assertEqual(actual["yandexWidget"]["reviewCount"], len(actual["reviews"]))

    def test_competitor_saves_yandex_total_without_extending_review_window(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / GORKY.file
            path.write_text('{"reviews": []}', encoding="utf-8")
            newest = {"reviews": [review(date=datetime.now(timezone.utc).isoformat())]}
            with patch.dict("os.environ", {}, clear=True), \
                    patch("scripts.update_rink_reviews.read_yandex_reviews", return_value=newest) as read, \
                    patch("scripts.update_rink_reviews.read_rating", return_value=("Каток", {"countsText": "2 666 отзывов • 3 000 оценок"})):
                self.assertEqual(main(path, with_yandex_counter=True, with_yandex_reviews=True, listing=GORKY), 0)
                self.assertEqual(read.call_count, 1)
            actual = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual(actual["yandexWidget"]["reviewCount"], 2666)
            self.assertEqual([row["review_id"] for row in actual["reviews"]], ["42"])

    def test_linked_reviews_need_a_source_url_and_keep_their_history(self):
        older = review(text="", date="2022-12-15", url="https://otzovik.com/review_42.html")
        rows = validated_reviews({"reviews": [older]}, "otzovik", GORKY)
        with self.assertRaisesRegex(ValueError, "Missing review content"):
            validated_reviews({"reviews": [dict(older, url="")]}, "otzovik", GORKY)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / GORKY.file
            snapshot = merge({"reviews": []}, "otzovik", rows, datetime.now(timezone.utc).isoformat())
            path.write_text(json.dumps(snapshot), encoding="utf-8")
            with patch.dict("os.environ", {"REVIEW_UPDATE_TRIGGER": "schedule"}, clear=True):
                with patch.object(rink_extra_reviews, "collect_reviews", return_value=([], 0)) as collect:
                    with patch("scripts.update_rink_reviews.read_yandex_reviews", return_value={"reviews": []}):
                        self.assertEqual(main(path, with_yandex_reviews=True, with_extra_rink_reviews=True, listing=GORKY), 0)
                    collect.assert_called_once_with("gorky", "afisha")
            result = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual(result["reviews"], rows)

    def test_partial_linked_archive_saves_reviews_without_marking_it_complete(self):
        entry = review(text="", url="https://otzovik.com/review_42.html")
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / GORKY.file
            with patch.dict("os.environ", {}, clear=True):
                with patch.object(rink_extra_reviews, "collect_reviews", side_effect=[([], 0), ([entry], 2)]):
                    self.assertEqual(main(path, with_extra_rink_reviews=True, listing=GORKY), 1)
            result = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual(result["reviews"][0]["review_id"], "42")
            self.assertNotIn("checkedAt", result["sources"]["otzovik"])
            self.assertEqual(result["updateHistory"][0][-1]["status"], "partial")

    def test_bad_feed_keeps_previous_records_and_other_source_can_update(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "snapshot.json"
            previous = merge({"reviews": []}, "2gis", validated_reviews({"reviews": [review()]}, "2gis"), "before")
            path.write_text(json.dumps(previous), encoding="utf-8")
            with patch.dict("os.environ", {"RINK_YANDEX_REVIEWS_FEED": "https://one.test", "RINK_2GIS_REVIEWS_FEED": "https://two.test"}, clear=True):
                with patch("scripts.update_rink_reviews.read_feed", side_effect=[{"reviews": [review()]}, ValueError()]):
                    self.assertEqual(main(path), 1)
            actual = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual(len(actual["reviews"]), 2)
            self.assertEqual(actual["sources"]["2gis"], previous["sources"]["2gis"])
            recorded = {row["source"]:row for row in actual["updateHistory"][0]}
            self.assertEqual(recorded["yandex"]["status"], "ok")
            self.assertEqual(recorded["yandex"]["received"], 1)
            self.assertEqual(recorded["yandex"]["added"], 1)
            self.assertEqual(recorded["2gis"]["status"], "error")
            self.assertTrue(recorded["2gis"]["checkedAt"])


    def test_review_recovery_checks_all_four_rinks_and_waits_for_the_evening_slot(self):
        now = datetime.fromisoformat("2026-12-21T20:30:00+03:00")
        current = {"sources": {provider: {"checkedAt": "2026-12-21T19:05:00+03:00"}
                               for provider in ("yandex", "2gis")}}
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in recover_collections.RINK_REVIEW_ARCHIVES:
                (root / name).write_text(json.dumps(current), encoding="utf-8")
            self.assertFalse(recover_collections.rink_reviews_due(now, root))
            (root / "gum-rink-reviews.json").write_text(json.dumps({"sources": {"yandex": current["sources"]["yandex"]}}))
            self.assertFalse(recover_collections.rink_reviews_due(now.replace(hour=19), root))
            self.assertTrue(recover_collections.rink_reviews_due(now, root))
            endpoint = "/actions/workflows/update-rink-reviews.yml"
            with patch("builtins.print"):
                api = Mock(side_effect=[{"workflow_runs": []}, None])
                self.assertEqual(recover_collections.recover(api, root, now, [recover_collections.REVIEW_COLLECTION]), [])
                self.assertEqual(api.call_args_list, [
                    call(endpoint + "/runs?branch=main&per_page=10"),
                    call(endpoint + "/dispatches", {"ref": "main", "inputs": {"trigger": "recovery"}}),
                ])

    def test_widget_counter_only_compares_published_review_totals(self):
        snapshot = {"reviews": [], "yandexWidget": {"reviewCount": 1003}}
        with patch("scripts.update_rink_reviews.read_rating", return_value=("Каток", {"countsText": "1\u202f005 отзывов • 1\u202f228 оценок"})):
            self.assertEqual(update_yandex_counter(snapshot, "today"), 1005)
        self.assertEqual(snapshot["yandexWidget"], {"reviewCount": 1005, "checkedAt": "today", "change": 2})
        with patch("scripts.update_rink_reviews.read_rating", return_value=("Каток", {"countsText": "1228 оценок"})):
            with self.assertRaises(ValueError):
                update_yandex_counter(snapshot, "tomorrow")
        self.assertEqual(snapshot["yandexWidget"]["checkedAt"], "today")
        self.assertEqual(merge(snapshot, "yandex", [], "later")["yandexWidget"], snapshot["yandexWidget"])


if __name__ == "__main__":
    unittest.main()
