import sys
from pathlib import Path
import unittest

from bs4 import BeautifulSoup

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import update_promotions as promotions


class PromotionParserTests(unittest.TestCase):
    def test_discovers_only_current_same_host_hub_links(self):
        source = {"url": "https://example.ru/actions/", "mode": "hub"}
        page = BeautifulSoup('''
          <div id="active_actions">
            <a href="/actions/skidka-20/">Скидка 20%</a>
            <a href="https://other.ru/actions/skidka-30/">Чужая акция</a>
            <a href="/actions/vakansii/">Вакансии</a>
          </div>
          <div id="old_actions"><a href="/actions/old/">Старая акция</a></div>
        ''', 'html.parser')
        source["url"] = "https://kva-kva.ru/actions/"
        self.assertEqual(promotions.discover(page, source), ["https://kva-kva.ru/actions/skidka-20/"])

    def test_extracts_only_relevant_tennis_promotion(self):
        source = {"section": "tennis", "venue": "Дворец тенниса", "url": "https://tennis.luzhniki.ru/sales/"}
        sale = BeautifulSoup('''<h1>Скидка 20% на настольный теннис</h1>
          <div class="detail sale"><div class="content"><p>Играйте в настольный теннис со скидкой 20% до 31 декабря 2026 года.</p></div></div>''', 'html.parser')
        offer = promotions.article_offer(sale, source, "https://tennis.luzhniki.ru/sales/tennis/", "2026-12-01T00:00:00Z")
        self.assertEqual(offer["expiresOn"], "2026-12-31")
        self.assertIn("настольный теннис", offer["details"])
        pilates = BeautifulSoup('<h1>Акция для студии пилатеса</h1><p>Скидка 20%.</p>', 'html.parser')
        self.assertIsNone(promotions.article_offer(pilates, source, "https://tennis.luzhniki.ru/sales/pilates/", "2026-12-01T00:00:00Z"))

    def test_expired_promotion_uses_publication_year(self):
        source = {"section": "aquaparks", "venue": "Аквакомплекс", "url": "https://aqua.luzhniki.ru/news/promo/"}
        page = BeautifulSoup('''<div class="article__date">20 ноября 2026</div>
          <h1>Чёрная пятница: скидка 50% в аквапарк</h1>
          <div class="article__body"><p>С 23 по 27 ноября покупайте билеты в аквапарк со скидкой 50%.</p></div>''', 'html.parser')
        offer = promotions.article_offer(page, source, "https://aqua.luzhniki.ru/news/promo/black-friday/", "2026-12-01T00:00:00Z")
        self.assertEqual(offer["expiresOn"], "2026-11-27")
        self.assertEqual(offer["state"], "expired")
        self.assertEqual(promotions.date_end("Посещение 24 и 25 сентября, а также 1 и 2 октября.", 2026), "2026-10-02")

    def test_keeps_previous_offer_when_source_fails(self):
        prior = promotions.item("rinks", "Каток", "https://example.ru/offer/", "https://example.ru/offers/", "Скидка 20%", "До 31 декабря 2026", "2026-11-30T00:00:00Z")
        result = promotions.update({"items": [prior]}, [], set(), set(), "2026-12-01T00:00:00Z")
        self.assertEqual(result["items"][0]["state"], "unavailable")
        result = promotions.update({"items": [prior]}, [], {prior["origin"]}, set(), "2026-12-01T00:00:00Z")
        self.assertEqual(result["items"][0]["state"], "unconfirmed")
        result = promotions.update(result, [], {prior["origin"]}, set(), "2026-12-01T03:00:00Z")
        self.assertEqual(result["items"][0]["state"], "removed")

    def test_updates_conditions_without_losing_first_seen(self):
        old = promotions.item("aquaparks", "Аквапарк", "https://example.ru/actions/one/", "https://example.ru/actions/", "Скидка на билет", "Скидка 10%", "2026-11-30T00:00:00Z")
        new = promotions.item("aquaparks", "Аквапарк", "https://example.ru/actions/one/", "https://example.ru/actions/", "Скидка на билет", "Скидка 20%", "2026-12-01T00:00:00Z")
        result = promotions.update({"items": [old]}, [new], {old["origin"]}, set(), "2026-12-01T00:00:00Z")
        self.assertEqual(result["items"][0]["details"], "Скидка 20%")
        self.assertEqual(result["items"][0]["firstSeen"], "2026-11-30T00:00:00Z")

    def test_expired_offer_stays_archived_if_source_fails(self):
        prior = promotions.item("aquaparks", "Аквапарк", "https://example.ru/actions/one/", "https://example.ru/actions/", "Акция в октябре", "Действует по 2 октября 2026 года", "2026-11-30T00:00:00Z")
        result = promotions.update({"items": [prior]}, [], set(), set(), "2026-12-01T00:00:00Z")
        self.assertEqual(result["items"][0]["state"], "expired")


if __name__ == "__main__":
    unittest.main()
