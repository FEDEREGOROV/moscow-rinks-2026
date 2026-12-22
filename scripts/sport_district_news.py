"""Recognize the two publishing accounts of «Мой спортивный район»."""

import re
from urllib.parse import urlsplit


PUBLISHER_ID = "moysportrayon"
PUBLISHER_NAME = "Мой спортивный район"
CANCELLATIONS = re.compile(r"\bотмен[аы]\s+(?:всех\s+)?тренировок\b", re.I)
SCHEDULE_TIME = re.compile(r"\b\d{1,2}:\d{2}\b")
LUZHNIKI = re.compile(r"\bлужник\w*", re.I)


def platform_for(article):
    address = urlsplit(article.get("sourceUrl") or article.get("url") or "")
    host = (address.hostname or "").removeprefix("www.")
    path = address.path.strip("/").lower().removeprefix("s/").split("/")[0]
    if host == "t.me" and path == PUBLISHER_ID:
        return "Telegram"
    if host in {"vk.com", "vk.ru"} and (path in {PUBLISHER_ID, "club211658089"} or path.startswith("wall-211658089_")):
        return "VK"
    return None


def luzhniki_sentiment_text(text):
    """Assess the scheduled sessions independently of cancellations at other venues."""
    cancellations = CANCELLATIONS.search(text)
    if cancellations:
        schedule = text[:cancellations.start()]
        if SCHEDULE_TIME.search(schedule) and not LUZHNIKI.search(text[cancellations.start():]):
            return schedule
    return text
