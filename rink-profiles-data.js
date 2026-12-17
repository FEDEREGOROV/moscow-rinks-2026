// Official sources checked on 17 December 2026.
const gorkyPriceList = 'https://parkgorkogo.ru/wp-content/uploads/2026/11/prejskurant-na-uslugi-ledovogo-katka-predostavlyaemye-czpkio-im.-gorkogo.pdf';
const vdnhRinkRules = 'https://s3.vdnh.ru/vdnhru/2026/12/16/2f2947d782d0b19c82c09c34134cd220a24aa23d.pdf';
const luzhnikiNewYear = 'https://katok.luzhniki.ru/novogodnyaya-noch-2027';

const rinkProfiles = {
  luzhniki: {
    name: 'Каток «Лужники»',
    reviews: 'reviews-data.json',
    yandex: 'https://yandex.ru/maps/org/katok_luzhniki/213700526687/reviews/',
    twoGis: 'https://2gis.ru/moscow/firm/70000001109847197/tab/reviews',
    links: [['Билеты и услуги', 'https://katok.luzhniki.ru/#tickets'], ['Как добраться', 'https://katok.luzhniki.ru/#contacts']],
    tariffOverrides: {
      'Прокат коньков': 'В условиях проката указано 500 ₽ за сеанс, в FAQ — 600 ₽. Стоимость к оплате уточняйте при выборе сеанса.',
    },
    extraTariffs: [
      ['Инструктор · 30 минут', '2 700 ₽ на одного, 4 400 ₽ на двоих'],
      ['Инструктор · 45 минут', '3 800 ₽ на одного, 5 600 ₽ на двоих'],
      ['Специальный новогодний сеанс', 'От 3 627 ₽. 31 декабря, с 23:00 до 03:00'],
    ],
    offers: [
      {title:'Новогодняя ночь на катке', period:'31 декабря 2026, 23:00 — 1 января 2027, 03:00', benefit:'Специальный сеанс от 3 627 ₽', terms:'Катание, концерт, диджей-сет, мастер-классы, приветственный напиток и 3D-шоу.', source:luzhnikiNewYear},
      {title:'Праздничное открытие катка', period:'12 декабря 2026', benefit:'Программа открытия', terms:'Праздничная программа на Центральной площади. Мероприятие завершено.', source:'https://katok.luzhniki.ru/otkrytiye_katka'},
    ],
  },
  gorky: {
    name: 'Каток Парка Горького',
    status: 'Открыт с 4 декабря',
    reviews: 'gorky-rink-reviews.json',
    yandex: 'https://yandex.ru/maps/org/teatralny_katok_v_parke_gorkogo/43294988865/reviews/',
    twoGis: 'https://2gis.ru/moscow/firm/70000001109947939/tab/reviews',
    links: [['Официальный прейскурант', gorkyPriceList], ['Билеты', 'https://tickets.mos.ru/widget/wv2?agentId=agent35_mc_notmos&eventId=156547'], ['Льготы', 'https://parkgorkogo.ru/wp-content/uploads/2026/11/lgoty-na-katke-parka-gorkogo.pdf']],
    scheduleNote: '17 и 18 декабря детский каток закрыт вечером, 19 декабря — весь день. 21 и 28 декабря утренние сеансы отменены.',
    tariffs: [
      ['Будни · взрослый', '600 ₽ днём; 850 ₽ вечером'],
      ['Будни · дети 3–6 лет', '420 ₽ днём с учётом льготы; 500 ₽ вечером'],
      ['Будни · дети 7–17 лет', '420 ₽ днём с учётом льготы; 650 ₽ вечером'],
      ['Выходные и праздники · взрослый', '900 ₽ днём; 1 300 ₽ вечером'],
      ['Выходные и праздники · дети 3–6 лет', '650 ₽ днём; 850 ₽ вечером'],
      ['Выходные и праздники · дети 7–17 лет', '850 ₽ днём; 1 000 ₽ вечером'],
      ['31 декабря — 10 января · взрослый', '1 200 ₽ днём; 1 500 ₽ вечером'],
      ['31 декабря — 10 января · дети 3–6 лет', '750 ₽ днём; 900 ₽ вечером'],
      ['31 декабря — 10 января · дети 7–17 лет', '900 ₽ днём; 1 100 ₽ вечером'],
      ['Павильон № 3', 'Будни — 4 000 ₽ днём, 6 000 ₽ вечером; выходные и праздники — 8 000 ₽; 31 декабря — 10 января — 10 000 ₽. Включены отдельный вход, коньки, защита, ячейка и заточка.'],
      ['Дополнительные услуги', 'Коньки — 800 ₽, защита — 500 ₽, заточка — 700 ₽, индивидуальное занятие 60 минут — 3 500 ₽'],
    ],
    offers: [
      {title:'Программа «Театрального катка»', period:'10–18 декабря 2026', benefit:'Выступления, мастер-классы и диджей-сеты', terms:'В афише также есть лекции и экскурсии. Условия посещения зависят от события.', source:'https://parkgorkogo.ru/rinks/'},
    ],
  },
  vdnh: {
    name: 'Каток на ВДНХ',
    reviews: 'vdnh-rink-reviews.json',
    yandex: 'https://yandex.ru/maps/org/katok_na_vdnkh/28838459376/reviews/',
    twoGis: 'https://2gis.ru/moscow/firm/70000001094764351/tab/reviews',
    links: [['Цены катка', 'https://vdnh.ru/katok/price/'], ['Правила от 16 декабря', vdnhRinkRules], ['Билет с открытой датой', 'https://vdnh.ru/events/2187/']],
    offers: [
      {title:'Чай по билету на каток', period:'До 10 января 2027 включительно', benefit:'Стакан китайского чая бесплатно', terms:'Покажите билет на Каток ВДНХ на площадке акции.', source:'https://vdnh.ru/events/4395/'},
      {title:'Скидка для резидентов ВДНХ', period:'По программе лояльности', benefit:'−20% на вход', terms:'Входной билет без проката. При покупке онлайн авторизуйтесь в аккаунте участника программы.', source:'https://vdnh.ru/programma-loyalnosti-rezident-vdnh/'},
      {title:'Билет с открытой датой', period:'Сезон 2026/27', benefit:'Разовый вход с прокатом коньков', terms:'Доступны варианты с разными исключениями для новогодних каникул и новогоднего сеанса.', source:'https://vdnh.ru/events/2187/'},
      {title:'Корпоративные предложения', period:'Сезон 2026/27', benefit:'Групповые билеты и сертификаты', terms:'Можно выбрать сеанс для команды или сертификаты с открытой датой.', source:'https://vdnh.ru/zima-vsem/special_katok/'},
      {title:'Каток и канатная дорога «Воздушный трамвай»', period:'Сезон 2026/27', benefit:'Единый билет', terms:'Условия и доступность билета указаны у организатора.', source:'https://orion.vdnh.ru/promotions'},
      {title:'Ночные катания', period:'Ночи с 12 на 13 и с 26 на 27 декабря, с 6 на 7 и с 23 на 24 января, с 13 на 14 февраля', benefit:'Ночные сеансы', terms:'Вход через павильоны № 1 и № 2. Сеансы и билеты опубликованы на официальном сайте.', source:'https://vdnh.ru/news/5354/'},
    ],
  },
  gum: {
    name: 'ГУМ-каток',
    reviews: 'gum-rink-reviews.json',
    yandex: 'https://yandex.ru/maps/org/gum_katok/1008627065/reviews/',
    twoGis: 'https://2gis.ru/moscow/firm/70000001066727003/tab/reviews',
    links: [['Открытие сезона и условия посещения', 'https://gum.ru/news/36010489/29.11.2026/']],
    offers: [
      {title:'Дети до 6 лет включительно', period:'Сезон 2026/27', benefit:'Бесплатный вход', terms:'Нужен взрослый билет для сопровождающего, который выходит на лёд.', source:'https://gum.ru/news/36010489/29.11.2026/'},
    ],
  },
};
