import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from monitor_sources import extract_html, make_diff, update_state


class MonitorSourcesTest(unittest.TestCase):
    def setUp(self):
        self.source = {"url": "https://example.org/official", "sections": ["Катки"], "venues": ["Каток"], "roles": ["Тарифы"]}

    def test_visible_relevant_content_only(self):
        page = '<html><header>Билет 999 ₽</header><main><h2>Режим работы</h2><p>Ежедневно 10:00–22:00</p><p>Взрослый билет — 500 ₽</p><script>Цена 1000 ₽</script></main></html>'
        facts = extract_html(page)
        self.assertTrue(any("500 ₽" in fact for fact in facts))
        self.assertTrue(any("10:00" in fact for fact in facts))
        self.assertFalse(any("999 ₽" in fact or "1000 ₽" in fact for fact in facts))

    def test_price_pairing(self):
        changes = make_diff(["Взрослый билет — 500 ₽"], ["Взрослый билет — 700 ₽"])
        self.assertEqual(changes, [{"type": "Цена", "before": "Взрослый билет — 500 ₽", "after": "Взрослый билет — 700 ₽"}])

    def test_object_text_fallback(self):
        page = '<main><p>Большая спортивная арена принимает футбольные матчи и концерты.</p></main>'
        self.assertEqual(extract_html(page), ["Большая спортивная арена принимает футбольные матчи и концерты."])

    def test_content_paragraph_before_after(self):
        old = 'Большая спортивная арена принимает футбольные матчи и концерты.'
        new = 'Большая спортивная арена принимает футбольные матчи, концерты и выставки.'
        changes = make_diff([old], [new])
        self.assertEqual(changes, [{"type": "Содержимое", "before": old, "after": new}])

    def test_different_sessions_are_not_mispaired(self):
        changes = make_diff(["09:00–11:00: от 300 ₽"], ["12:00–14:00: от 800 ₽"])
        self.assertEqual(changes, [
            {"type": "Цена", "before": "09:00–11:00: от 300 ₽", "after": None},
            {"type": "Цена", "before": None, "after": "12:00–14:00: от 800 ₽"},
        ])

    def test_baseline_candidate_confirmation_and_failed_read(self):
        url = self.source["url"]
        baseline = update_state({}, [self.source], {url: ("ok", ["Вход — 500 ₽"], "")}, "2026-11-29T08:00:00Z")
        self.assertEqual(baseline["changes"], [])
        candidate = update_state(baseline, [self.source], {url: ("ok", ["Вход — 700 ₽"], "")}, "2026-11-29T11:00:00Z")
        self.assertEqual(candidate["changes"], [])
        failure = update_state(candidate, [self.source], {url: ("error", [], "timeout")}, "2026-11-29T14:00:00Z")
        record = next(iter(failure["sources"].values()))
        self.assertEqual(record["facts"], ["Вход — 500 ₽"])
        confirmed = update_state(failure, [self.source], {url: ("ok", ["Вход — 700 ₽"], "")}, "2026-11-29T17:00:00Z")
        self.assertEqual(len(confirmed["changes"]), 1)
        self.assertEqual(confirmed["changes"][0]["differences"][0]["after"], "Вход — 700 ₽")
        unchanged = update_state(confirmed, [self.source], {url: ("ok", ["Вход — 700 ₽"], "")}, "2026-11-29T20:00:00Z")
        self.assertEqual(len(unchanged["changes"]), 1)

    def test_unreadable_page_does_not_erase_baseline(self):
        url = self.source["url"]
        baseline = update_state({}, [self.source], {url: ("ok", ["Вход — 500 ₽"], "")}, "2026-11-29T08:00:00Z")
        result = update_state(baseline, [self.source], {url: ("no_data", [], "captcha")}, "2026-11-29T11:00:00Z")
        self.assertEqual(next(iter(result["sources"].values()))["facts"], ["Вход — 500 ₽"])
        self.assertEqual(result["changes"], [])


if __name__ == "__main__":
    unittest.main()
