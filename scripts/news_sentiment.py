"""Estimate the tone of a Russian news item from the available text."""

import re


def terms(*patterns: str) -> re.Pattern:
    return re.compile(r"\b(?:" + "|".join(patterns) + r")\b")


NAMED_ENTITIES = terms(
    r"(?:парк|сквер|площад|поезд|музе|проспект|улиц|день|дня|дню|днем)\w*\s+[«\"„]?победы",
    r"авиакомпани\w*\s+[«\"„]?победа",
    r"очередн\w+",
    r"закрыт(?:ый|ая|ое|ые|ого|ой|ому|ом|ых|ыми|ую)\s+(?:каток|катк\w*|турнир\w*|корт\w*|бассейн\w*|комплекс\w*)",
    r"закрыти\w*\s+(?:ледов\w+\s+|зимн\w+\s+|летн\w+\s+)?сезон\w*",
)
CLAUSE_BREAK = re.compile(r"[.!?;…\n]+|[,:]\s*(?=(?:но|однако|зато|а)\b)")
LINK_OR_TAG = re.compile(r"https?://\S+|(?:^|\s)[#@][\w.-]+")
INCIDENT = terms(
    r"погиб(?:ли|ла|ло|нет|нуть)?", r"госпитализ\w*", r"пострад\w*", r"травм\w*",
    r"утону\w*", r"пожар(?:ы|а|е|ом|ов)?", r"возгорани\w*", r"обруш\w*", r"авари\w*",
    r"эвакуир\w*", r"мошенничеств\w*", r"сбил[аи]?\s+(?:ребенк\w*|человек\w*|пешеход\w*)",
)
NEGATIVE = terms(
    r"закры(?:т|та|то|ты|л|ли|ла|ло|вают|вается|ться|ть|лись|тся)",
    r"закро(?:ют|ет|ется|ются)", r"закрыти\w*\s+(?:катк\w*|корт\w*|аквапарк\w*|стадион\w*|бассейн\w*)",
    r"отмен(?:а|или|ила|ил|ят|яется|ены|ено|ена|ен|яют|ить|ой)",
    r"не\s+(?:работа\w*|откро\w*|состо\w*|пуска\w*|пуст\w*|удал\w*|безопас\w*)",
    r"не\s+буд(?:ет|ут)\s+работать", r"не\s+вернул\w*\s+деньги", r"подорож\w*",
    r"повысил\w*\s+(?:цен\w*|стоимост\w*|тариф\w*)", r"штраф\w*", r"жал(?:оба|обу|обы|обами|обой|уют\w*|ует\w*)",
    r"задержк\w*", r"бардак\w*", r"недоволь\w*", r"ужасн\w*", r"отвратительн\w*",
    r"разочар\w*", r"отказали", r"переполн\w*", r"огранич(?:или|ения\s+посещени\w*)",
    r"(?:длинн\w*|огромн\w*|больш\w*|долг\w*|часов\w*)\s+очеред\w*",
    r"очеред\w*\s+(?:на\s+час\w*|по\s+два\s+часа|растянул\w*)",
    r"(?:плох\w*|грязн\w*|скользк\w*)\s+(?:лед|льда|покрыти\w*|вод[ауы])",
    r"из-за\s+(?:непогод\w*|оттепел\w*|поломк\w*|неисправност\w*)",
)
POSITIVE = terms(
    r"бесплатн\w*", r"(?:вход|посещени\w*)\s+свободн\w*", r"скидк\w*", r"подар(?:ок|к\w*|или|им|ят)", r"розыгрыш\w*",
    r"побед(?:а|или|ил|ила|ить|у|ой|ы|ят|им)", r"рекорд\w*", r"наград\w*", r"улучш\w*",
    r"возобнов\w*\s+(?:работ\w*|катани\w*|сеанс\w*|трениров\w*)",
    r"(?:сняли|отменили)\s+ограничени\w*", r"понрави\w*", r"восторг\w*",
    r"отличн\w*", r"замечательн\w*", r"потрясающ\w*", r"великолепн\w*",
    r"с\s+удовольствием", r"здорово", r"классно", r"спасибо\s+(?:организатор\w*|команд\w*|сотрудник\w*)",
)
UNCONFIRMED = terms(
    r"фейк\w*", r"опроверг\w*", r"не\s+подтверди\w*", r"не\s+произош\w*",
    r"не\s+зафиксир\w*", r"не\s+обнаруж\w*", r"не\s+зарегистрир\w*",
)
PREVENTION = re.compile(
    r"\b(?:без|нет|избеж\w*|избежать|предотврат\w*|предупред\w*|профилактик\w*|"
    r"риски?|опасност\w*|в\s+случае|на\s+случай|защит\w*\s+от)"
    r"(?:\s+\w+){0,3}\s*$"
)
NEGATION = re.compile(r"\b(?:не|нет|без|никаких)(?:\s+(?:будет|было|будут|больше|стали|стало|оказалось|очень|совсем|особо))?\s*$")
ABSENT_INCIDENT = terms(r"нет", r"не\s+(?:было|будет|оказалось)")
RESOLUTION = terms(r"устрани\w*", r"ликвидир\w*", r"после")


def reported_signals(pattern: re.Pattern, clause: str, *, incident: bool = False) -> set[str]:
    signals = set()
    for match in pattern.finditer(clause):
        before = clause[:match.start()].rstrip(" «\"—–:-")
        after = clause[match.end():].lstrip(" ,»\"—–:-")
        phrase = match.group()
        if NEGATION.search(before) or UNCONFIRMED.match(after):
            continue
        if incident and (
            PREVENTION.search(before) or ABSENT_INCIDENT.match(after)
            or UNCONFIRMED.search(before[-65:]) or UNCONFIRMED.search(after[:65])
        ):
            continue
        if incident and RESOLUTION.search(before[-55:]) and not re.search(r"\b(?:произош\w*|пострад\w*|погиб\w*)\b", after):
            continue
        if pattern is NEGATIVE and phrase.startswith("отмен") and re.match(r"ограничени\w*\b", after):
            continue
        signals.add(phrase)
    return signals


def classify_sentiment(value: str) -> str:
    text = LINK_OR_TAG.sub(" ", value[:8000].casefold().replace("ё", "е"))
    text = NAMED_ENTITIES.sub(" ", text)
    negative = set()
    positive = set()
    for clause in CLAUSE_BREAK.split(text):
        if reported_signals(INCIDENT, clause, incident=True):
            return "negative"
        negative.update(reported_signals(NEGATIVE, clause))
        positive.update(reported_signals(POSITIVE, clause))
        if re.search(r"\bне\s+понрави\w*\b", clause):
            negative.add("не понравилось")
    if len(negative) > len(positive):
        return "negative"
    if len(positive) > len(negative):
        return "positive"
    return "neutral"
