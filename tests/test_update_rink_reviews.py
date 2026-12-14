import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts.update_rink_reviews import main, merge, validated_reviews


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


if __name__ == "__main__":
    unittest.main()
