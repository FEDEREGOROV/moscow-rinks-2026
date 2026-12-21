(() => {
  const $ = id => document.getElementById(id);
  const legacySite = location.hostname === 'federegorov.github.io';
  const raw = 'https://raw.githubusercontent.com/FEDEREGOROV/moscow-rinks-2026/main/';
  const moscow = 'Europe/Moscow';
  const dayFormat = new Intl.DateTimeFormat('sv-SE', {timeZone: moscow});
  const shortDate = new Intl.DateTimeFormat('ru-RU', {timeZone: moscow, day: 'numeric', month: 'short'});
  const longDate = new Intl.DateTimeFormat('ru-RU', {timeZone: moscow, day: 'numeric', month: 'long', year: 'numeric'});
  const dateTime = new Intl.DateTimeFormat('ru-RU', {timeZone: moscow, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});
  const number = new Intl.NumberFormat('ru-RU');
  const decimal = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 1});
  const signed = new Intl.NumberFormat('ru-RU', {signDisplay: 'exceptZero', maximumFractionDigits: 1});
  const duration = seconds => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const rinks = {luzhniki: 'Лужники', gorky: 'Парк Горького', vdnh: 'ВДНХ', gum: 'ГУМ-каток'};
  const archives = {
    luzhniki: 'reviews-data.json', aqua: 'aqua-reviews-data.json', bsa: 'bsa-reviews-data.json',
    tennis: 'tennis-reviews-data.json', excursions: 'excursions-reviews-data.json',
    gorky: 'gorky-rink-reviews.json', vdnh: 'vdnh-rink-reviews.json', gum: 'gum-rink-reviews.json'
  };
  const luzhnikiObjects = ['luzhniki', 'aqua', 'bsa', 'tennis', 'excursions'];
  const complaintThemes = [
    ['Лёд и уборка снега', /(?:неровн|плох|разбит|бугр|ям|снег|трещин|дыр|убор|скольз|качеств).{0,30}(?:л[её]д|льд)|(?:л[её]д|льд).{0,30}(?:неровн|плох|разбит|бугр|ям|снег|трещин|дыр|убор)|убор\w* снега/iu],
    ['Прокат и детские помощники', /заточ|прокат|помощник\w*|коньк\w*.{0,20}(?:размер|туп|не выдал)/iu],
    ['Очереди и ожидание', /очеред|толп|долго ждал|ожидани|многолюд/iu],
    ['Билеты, стоимость и возвраты', /билет|льгот|возврат|верну\w* деньг|дорогов|дорого|цен[аыуе]|стоимост/iu],
    ['Работа персонала', /персонал|сотрудник|хамств|нагруб|администратор|охран(ник|а)/iu],
    ['Раздевалки и шкафчики', /раздевал|шкафчик|гардероб|камер\w* хранени/iu],
    ['Чистота и санитарные условия', /гряз|запах|антисанитар|плесен|мусор|туалет|душев/iu],
    ['Безопасность и травмы', /травм|ушиб|перелом|опасн|упал|падени/iu]
  ];
  const venues = new Set(['Каток «Лужники»', 'Каток Парка Горького', 'Каток на ВДНХ', 'ГУМ-каток']);
  const changePriority = ['Цена', 'Расписание', 'Условия', 'Акция'];
  const state = {};
  const emptyRow = {total: 0, negative: 0, neutral: 0, positive: 0, views: 0, withViews: 0};

  function element(tag, value = '', className = '') {
    const node = document.createElement(tag);
    node.textContent = value;
    if (className) node.className = className;
    return node;
  }

  function day(value) {
    if (!value) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    const time = new Date(value);
    return Number.isNaN(time.getTime()) ? null : dayFormat.format(time);
  }

  function shift(value, days) {
    const date = new Date(value + 'T12:00:00Z');
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }

  function label(value, format = shortDate) {
    return format.format(new Date(value.length === 10 ? value + 'T12:00:00Z' : value));
  }

  function delta(current, previous) {
    if (!Number.isFinite(previous)) return 'Нет базы для сравнения';
    if (previous === 0) return 'Пред. период: 0';
    return signed.format((current / previous - 1) * 100) + ' % к пред. периоду';
  }

  function metric(id, value, note) {
    $('dashboard-' + id).textContent = value;
    $('dashboard-' + id + '-note').textContent = note;
  }

  async function json(url, options = {}) {
    const response = await fetch(url, {cache: 'no-store', signal: AbortSignal.timeout(7000), ...options});
    if (!response.ok) throw Error('HTTP ' + response.status);
    return response.json();
  }

  function snapshot(path) {
    return legacySite ? json(raw + path).catch(() => json(path)) : json(path);
  }

  function observe(key, data) {
    data.then(value => state[key] = value, () => state[key] = null).then(render);
  }

  function newsSummary(scope, range) {
    const group = state.news?.scopes?.[scope];
    if (!group || !group.from || range.to < group.from || range.from > day(state.news.updatedAt)) return null;
    const topics = new Map();
    const totals = {...emptyRow};
    for (const [date, row] of Object.entries(group.days)) {
      if (date < range.from || date > range.to) continue;
      for (const key of Object.keys(totals)) totals[key] += row[key] || 0;
      for (const [name, count] of Object.entries(row.topics)) topics.set(name, (topics.get(name) || 0) + count);
    }
    const complete = range.from >= group.from && range.to < day(state.news.updatedAt);
    return {...totals, complete, topics, series: group.days, from: group.from};
  }

  function reviewArchive(archive) {
    if (!Array.isArray(archive.reviews)) throw Error('Неверная выгрузка отзывов');
    const rows = new Map();
    for (const review of archive.reviews) {
      const date = day(review.date);
      if (!date) continue;
      const key = JSON.stringify([review.provider, review.review_id || [review.author, date, review.rating, review.text]]);
      const rating = Number(review.rating);
      rows.set(key, {date, rating: rating >= 1 && rating <= 5 ? rating : null, text: review.text || ''});
    }
    const checks = Object.values(archive.sources || {}).map(row => row.checkedAt).filter(value => day(value)).sort();
    return {rows: [...rows.values()], checkedAt: checks.at(-1), oldestCheck: checks[0]};
  }

  function reviewSummary(keys, range) {
    const available = keys.map(key => state.reviews?.[key]).filter(Boolean);
    if (!available.length) return null;
    if (!available.some(archive => archive.checkedAt && day(archive.checkedAt) >= range.from)) return null;
    const series = {};
    const complaints = new Map();
    let rated = 0;
    let negative = 0;
    let total = 0;
    for (const {rows} of available) {
      for (const {date, rating, text} of rows) {
        if (date < range.from || date > range.to) continue;
        const row = series[date] ||= {total: 0, negative: 0, neutral: 0, positive: 0};
        const tone = rating === null ? 'neutral' : rating <= 3 ? 'negative' : 'positive';
        row.total++;
        row[tone]++;
        total++;
        if (rating !== null) rated++;
        if (tone !== 'negative') continue;
        negative++;
        for (const [name, pattern] of complaintThemes) {
          if (pattern.test(text)) complaints.set(name, (complaints.get(name) || 0) + 1);
        }
      }
    }
    const complete = available.length === keys.length && available.every(row => day(row.oldestCheck) > range.to);
    return {total, negative, rated, series, complaints, complete};
  }

  function renderChart(summary, range, reviews) {
    const chart = $('dashboard-chart');
    const caption = $('dashboard-caption');
    $('dashboard-trend-title').textContent = reviews ? 'Динамика отзывов' : 'Динамика публикаций';
    chart.hidden = !summary;
    $('dashboard-chart-dates').hidden = !summary;
    $('dashboard-legend').hidden = !summary;
    $('dashboard-legend-neutral').textContent = reviews ? 'Без оценки' : 'Нейтральные';
    if (!summary) {
      caption.textContent = (reviews ? state.reviews : state.news) === undefined ? 'Загрузка данных…' : 'Нет данных за период';
      return;
    }
    const days = Array.from({length: range.days}, (_, index) => shift(range.from, index));
    $('dashboard-chart-dates').replaceChildren(...[days[0], days[Math.floor(days.length / 2)], days.at(-1)]
      .map(date => element('span', label(date))));
    const max = Math.max(1, ...days.map(date => summary.series[date]?.total || 0));
    chart.style.setProperty('--days', days.length);
    chart.replaceChildren(...days.map(date => {
      const covered = reviews ? summary.complete : date >= summary.from && date < day(state.news.updatedAt);
      const known = covered || Boolean(summary.series[date]);
      const row = summary.series[date] || emptyRow;
      const button = element('button', '', 'dashboard-column');
      button.type = 'button';
      button.setAttribute('aria-pressed', 'false');
      const detail = known ? `${label(date)} · всего ${number.format(row.total)} · позитивных ${row.positive} · ${reviews ? 'без оценки' : 'нейтральных'} ${row.neutral} · негативных ${row.negative}` : `${label(date)} · нет данных`;
      button.setAttribute('aria-label', detail);
      button.title = detail;
      const stack = element('span', '', 'dashboard-stack');
      stack.setAttribute('aria-hidden', 'true');
      stack.style.setProperty('--height', (known && row.total ? row.total / max * 100 : 0) + '%');
      for (const tone of ['negative', 'neutral', 'positive']) {
        const part = element('i', '', 'dashboard-tone-' + tone);
        part.style.setProperty('--count', row[tone] || 0);
        stack.append(part);
      }
      button.append(stack);
      const show = () => { caption.textContent = detail; };
      button.addEventListener('focus', show);
      button.addEventListener('pointerenter', show);
      button.addEventListener('click', () => {
        chart.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-pressed', 'true');
        show();
      });
      return button;
    }));
    caption.textContent = `${label(range.from)} — ${label(range.to)} · всего ${number.format(summary.total)}`;
  }

  function leading(map, max) {
    return [...(map || [])].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ru')).slice(0, max);
  }

  function renderMarket(range) {
    let partial = false;
    const rows = Object.entries(rinks).map(([key, name]) => {
      const news = newsSummary(key, range);
      const reviews = reviewSummary([key], range);
      partial ||= Boolean((news && !news.complete) || (reviews && !reviews.complete));
      const row = element('tr');
      const heading = element('th');
      heading.scope = 'row';
      const link = element('a', name);
      link.href = 'rinks.html?rink=' + key + '#rink-profiles';
      heading.append(link);
      const media = element('td', news ? number.format(news.total) + (news.complete ? '' : '*') : '—');
      if (news?.withViews) {
        const views = element('small', number.format(news.views) + ' просм.');
        views.title = `Счётчики у ${number.format(news.withViews)} из ${number.format(news.total)} публикаций`;
        media.append(views);
      }
      row.append(heading, media,
        element('td', reviews ? number.format(reviews.total) + (reviews.complete ? '' : '*') : '—'),
        element('td', reviews?.rated ? decimal.format(reviews.negative / reviews.rated * 100) + ' %' : '—'));
      return row;
    });
    $('dashboard-market').replaceChildren(...rows);
    $('dashboard-partial').hidden = !partial;
  }

  function renderChanges(range, central) {
    const list = $('dashboard-changes');
    const notes = $('dashboard-changes-note');
    $('dashboard-changes-title').textContent = central ? 'Изменения на сайтах катков' : 'Изменения на сайтах Лужников';
    const choices = (state.updates?.changes || []).flatMap(change => {
      const date = day(change.detectedAt);
      if (!date || date < range.from || date > range.to) return [];
      const venue = change.venues.find(name => central ? venues.has(name) : /«Лужники»\s*$/u.test(name));
      if (!venue) return [];
      return change.differences.filter(diff => (diff.after || diff.before) && changePriority.includes(diff.type))
        .map(diff => ({venue, date, type: diff.type, value: diff.after, previous: diff.before}));
    });
    choices.sort((a, b) => changePriority.indexOf(a.type) - changePriority.indexOf(b.type)
      || b.date.localeCompare(a.date));
    const selected = choices.filter((item, index) => choices.findIndex(current => current.venue === item.venue) === index).slice(0, 2);
    list.replaceChildren(...selected.map(({venue, date, type, value, previous}) => {
      const row = element('li');
      const text = value || 'Убрано со страницы: ' + previous;
      const skateRental = type === 'Цена' && value && /прокат/iu.test(value) && /коньк/iu.test(value);
      const amounts = skateRental ? [previous, value].map(text =>
        text?.match(/(\d[\d\s]*)\s*(?:₽|руб[а-яё]*)/iu)?.[1]?.trim()) : [];
      const rentalChange = amounts.length === 2 && amounts.every(Boolean) && amounts[0] !== amounts[1];
      const excerpt = rentalChange
        ? `Прокат коньков · ${amounts[0]} ₽ → ${amounts[1]} ₽${/за сеанс/iu.test(value) ? ' за сеанс' : ''}`
        : text.length > 142 ? text.slice(0, 139).trimEnd() + '…' : text;
      row.append(element('small', `${venue} · ${type} · ${label(date)}`), element('span', excerpt));
      return row;
    }));
    notes.textContent = selected.length ? 'По подтверждённым правкам в журнале.'
      : !state.updates ? state.updates === undefined ? 'Загрузка журнала…' : 'Журнал недоступен.'
      : day(state.updates.generatedAt) <= range.to ? 'Нет свежей выгрузки за весь период.' : 'Изменений цен, расписания, условий и акций не найдено.';
  }

  function renderAudience(range) {
    const rows = (state.social?.accounts || []).filter(account => account.brand === 'luzhniki');
    $('dashboard-audience').replaceChildren(...rows.map(account => {
      const points = account.history.filter(point => Number.isFinite(point.value) && day(point.at) <= range.to)
        .sort((a, b) => a.at.localeCompare(b.at));
      const end = points.at(-1);
      const before = points.findLast(point => day(point.at) < range.from);
      const count = end && day(end.at) >= range.from ? end : null;
      const comparison = count && before && day(before.at) === shift(range.from, -1) && day(count.at) === range.to
        ? `${count.approximate || before.approximate ? '≈ ' : ''}${signed.format(count.value - before.value)}` : '—';
      const item = element('li');
      if (count) item.title = 'Последний замер ' + label(count.at, dateTime) + ' МСК';
      item.append(element('span', account.platform), element('strong',
        count ? `${count.approximate ? '≈ ' : ''}${number.format(count.value)} · ${comparison}` : '—'));
      return item;
    }));
    $('dashboard-audience-note').textContent = rows.length ? 'Последний замер за период · изменение при наличии сопоставимой базы.'
      : state.social === undefined ? 'Загрузка замеров…' : 'Нет данных.';
  }

  function metricaSummary(range) {
    const rows = state.metrica?.rows.filter(row => row.date >= range.from && row.date <= range.to
      && Number.isFinite(row.visits) && Number.isFinite(row.avgDuration));
    if (!rows || rows.length !== range.days || new Set(rows.map(row => row.date)).size !== range.days) return null;
    const visits = rows.reduce((sum, row) => sum + row.visits, 0);
    const seconds = visits ? Math.round(rows.reduce((sum, row) => sum + row.visits * row.avgDuration, 0) / visits) : null;
    return {visits, seconds};
  }

  function renderSources() {
    const checked = Object.values(state.reviews || {}).map(row => row?.checkedAt).filter(Boolean).sort().at(-1);
    const rows = [
      ['Новости', state.news?.updatedAt], ['Последний полный сбор новостей', state.news?.fullUpdatedAt],
      ['Последняя проверка отзывов', checked], ['Изменения на сайтах', state.updates?.generatedAt],
      ['Каналы', state.social?.generatedAt], ['Яндекс Метрика', state.metrica?.updatedAt || state.metrica?.generatedAt]
    ];
    $('dashboard-sources').replaceChildren(...rows.map(([name, time]) =>
      element('li', `${name} · ${day(time) ? label(time, dateTime) + ' МСК' : 'время выгрузки недоступно'}`)));
  }

  function render() {
    const days = Number(document.querySelector('[name="dashboard-days"]:checked').value);
    const scope = $('dashboard-scope').value;
    const central = scope === 'luzhniki';
    const to = shift(day(Date.now()), -1);
    const range = {from: shift(to, 1 - days), to, days};
    const previous = {from: shift(range.from, -days), to: shift(to, -days), days};
    $('dashboard-range').textContent = `${label(range.from)} — ${label(range.to, longDate)} · МСК`;
    $('dashboard-compare').textContent = `Сравнение с ${label(previous.from)} — ${label(previous.to)}`;
    const collected = state.news?.updatedAt;
    $('dashboard-news-freshness').textContent = day(collected) ? `Новости по данным на ${label(collected, dateTime)} МСК` : '';
    const newsParams = new URLSearchParams({from: range.from, to: range.to});
    if (central) {
      newsParams.set('object', 'rinks');
      newsParams.set('rink', 'luzhniki');
    }
    const reviewLink = central ? 'reviews-overview.html?rink=luzhniki' : 'reviews-overview.html';
    $('dashboard-news-link').href = 'news.html?' + newsParams;
    newsParams.set('sort', 'views');
    $('dashboard-views-link').href = 'news.html?' + newsParams;
    $('dashboard-reviews-link').href = reviewLink;
    $('dashboard-feedback-link').href = reviewLink;
    $('dashboard-updates-link').href = central ? 'updates.html?object=rinks' : 'updates.html?object=luzhniki';

    const news = newsSummary(scope, range);
    const previousNews = newsSummary(scope, previous);
    const newsComplete = news?.complete && previousNews?.complete;
    const newsUnavailable = state.news === undefined ? 'Загрузка новостей…' : 'Нет данных за период';
    metric('publications', news ? number.format(news.total) : '—',
      news ? news.complete ? delta(news.total, newsComplete ? previousNews.total : null) : 'Неполная выгрузка' : newsUnavailable);
    const viewsDelta = newsComplete && previousNews.withViews ? delta(news.views, previousNews.views) + ' · ' : '';
    metric('views', news?.withViews ? number.format(news.views) : '—', news ? news.withViews
      ? `${viewsDelta}Счётчики у ${number.format(news.withViews)} из ${number.format(news.total)}`
      : 'Нет доступных счётчиков' : newsUnavailable);

    const reviewKeys = central ? ['luzhniki'] : luzhnikiObjects;
    const reviews = reviewSummary(reviewKeys, range);
    const previousReviews = reviewSummary(reviewKeys, previous);
    const ratio = reviews?.rated ? reviews.negative / reviews.rated * 100 : null;
    const previousRatio = previousReviews?.rated ? previousReviews.negative / previousReviews.rated * 100 : null;
    const shiftRatio = ratio !== null && previousRatio !== null && reviews.complete && previousReviews.complete
      ? ' · ' + signed.format(ratio - previousRatio) + ' п. п.' : '';
    metric('negative', reviews ? number.format(reviews.negative) : '—', reviews
      ? (ratio === null ? 'Нет оценок' : `${decimal.format(ratio)} % из ${number.format(reviews.rated)} с оценкой${shiftRatio}`)
        + (reviews.complete ? '' : ' · неполная выгрузка')
      : state.reviews === undefined ? 'Загрузка отзывов…' : 'Нет данных за период');

    const metrica = metricaSummary(range);
    const previousMetrica = metricaSummary(previous);
    metric('visits', metrica ? number.format(metrica.visits) : '—', metrica
      ? [metrica.seconds !== null ? 'В среднем ' + duration(metrica.seconds) : '', delta(metrica.visits, previousMetrica?.visits)].filter(Boolean).join(' · ')
      : state.metrica === undefined ? 'Загрузка Метрики…' : 'Нет данных Метрики за период');

    const showReviews = document.querySelector('[name="dashboard-chart"]:checked').value === 'reviews';
    renderChart(showReviews ? reviews : news, range, showReviews);
    const topics = leading(news?.topics, 3);
    $('dashboard-topics').hidden = !topics.length || showReviews;
    $('dashboard-topic-list').replaceChildren(...topics.map(([name, total]) => element('li', `${name} · ${total}`)));

    const complaints = leading(reviews?.complaints, 3);
    $('dashboard-complaints').replaceChildren(...complaints.map(([name, total]) => {
      const row = element('li');
      row.append(element('span', name), element('strong', number.format(total)));
      return row;
    }));
    $('dashboard-complaints-note').textContent = complaints.length ? 'По текстам отзывов на 1–3 ★. В одном отзыве может быть несколько тем.'
      : reviews ? reviews.negative ? 'Темы по тексту не выделены.' : 'В выгрузке нет отзывов на 1–3 ★.'
      : state.reviews === undefined ? 'Загрузка отзывов…' : 'Нет данных за период';

    renderChanges(range, central);
    renderMarket(range);
    renderAudience(range);
    renderSources();
  }

  function loadMetrica() {
    const password = sessionStorage.getItem('luzhniki-market-password-v1');
    const endpoint = legacySite ? 'https://luzhniki-feedback-api.darkvxdbxn.chatgpt.site/api/metrica' : '/api/metrica';
    const headers = legacySite ? {'X-Luzhniki-Password': password || ''} : {};
    observe('metrica', json(endpoint + '?days=90', {headers, signal: AbortSignal.timeout(18500)}).then(data =>
      String(data.counterId) === '114182652' && Array.isArray(data.rows) ? data : null));
  }

  $('dashboard').addEventListener('change', render);
  render();
  window.dashboardUpdates = snapshot('updates-data.json').catch(() => null);
  observe('updates', window.dashboardUpdates);
  observe('news', snapshot('dashboard-news.json'));
  observe('social', snapshot('social-data.json'));
  observe('reviews', Promise.all(Object.entries(archives).map(([key, path]) =>
    snapshot(path).then(reviewArchive).then(result => [key, result], () => [key, null]))).then(Object.fromEntries));
  if (document.documentElement.classList.contains('access-locked')) {
    document.addEventListener('access-unlocked', loadMetrica, {once: true});
  } else loadMetrica();
})();
