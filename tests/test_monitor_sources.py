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

    def test_title_location_is_retained_and_ambiguous_titles_are_omitted(self):
        locations = {}
        extract_html('<main><h1>Прайс</h1><h2>Прокат</h2><p>Прокат коньков — 700 рублей</p><p>Детский входной билет — 300 рублей</p><h2>Вход</h2><p>Детский входной билет — 300 рублей</p></main>', locations)
        self.assertEqual(locations['Прокат коньков — 700 рублей'], 'Прайс › Прокат')
        self.assertFalse(locations.get('Детский входной билет — 300 рублей'))

    def test_changed_price_has_page_location_and_does_not_pair_different_sections(self):
        old, new = 'Входной взрослый билет — 500 ₽', 'Входной взрослый билет — 700 ₽'
        same = make_diff([old], [new], {old: 'Будни'}, {new: 'Будни'})
        self.assertEqual(same, [{'type': 'Цена', 'before': old, 'after': new, 'beforeLocation': 'Будни', 'afterLocation': 'Будни'}])
        different = make_diff([old], [new], {old: 'Будни'}, {new: 'Выходные'})
        self.assertEqual(len(different), 2)
        self.assertFalse(any(row['before'] and row['after'] for row in different))

    def test_typography_is_not_a_change_and_refund_is_a_condition(self):
        old = 'Дети до 110 см – бесплатно'
        self.assertEqual(make_diff([old, 'Дети до 110 см — бесплатно'], ['Дети до 110 см — бесплатно']), [])
        self.assertEqual(make_diff([], ['Возврат 100% стоимости билета'])[0]['type'], 'Условия')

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

    def test_confirmed_change_carries_heading_on_both_sides(self):
        url = self.source['url']
        old, new = 'Прокат коньков — 500 ₽', 'Прокат коньков — 700 ₽'
        baseline = update_state({}, [self.source], {url: ('ok', [old], '', {old: 'Цены › Прокат'})}, '2026-11-29T08:00:00Z')
        current = ('ok', [new], '', {new: 'Цены › Прокат'})
        pending = update_state(baseline, [self.source], {url: current}, '2026-11-29T11:00:00Z')
        confirmed = update_state(pending, [self.source], {url: current}, '2026-11-29T14:00:00Z')
        diff = confirmed['changes'][0]['differences'][0]
        self.assertEqual(diff['beforeLocation'], 'Цены › Прокат')
        self.assertEqual(diff['afterLocation'], 'Цены › Прокат')


if __name__ == "__main__":
    unittest.main()
