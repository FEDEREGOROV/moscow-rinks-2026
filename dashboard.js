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
  const rinks = {luzhniki: 'Лужники', gorky: 'Парк Горького', vdnh: 'ВДНХ', gum: 'ГУМ-каток'};
  const archives = {
    luzhniki: 'reviews-data.json', gorky: 'gorky-rink-reviews.json',
    vdnh: 'vdnh-rink-reviews.json', gum: 'gum-rink-reviews.json'
  };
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
  const state = {reviews: {}};
  const refreshEvery = 5 * 60 * 1000;
  const dayMS = 86400000;
  const dateForm = $('dashboard-dates');
  const fromInput = $('dashboard-from');
  const toInput = $('dashboard-to');
  const customButton = $('dashboard-custom');
  const presets = [...document.querySelectorAll('[name="dashboard-days"]')];
  let customRange;
  let refreshStartedAt = 0;
  let refreshPending = false;
  let visitorRequest;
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
    const records = [...rows.values()];
    const from = records.reduce((oldest, row) => !oldest || row.date < oldest ? row.date : oldest, null);
    return {rows: records, from, checkedAt: checks.at(-1), oldestCheck: checks[0]};
  }

  function reviewSummary(key, range) {
    const archive = state.reviews[key];
    if (!archive || (archive.from && range.to < archive.from)
      || (archive.checkedAt && day(archive.checkedAt) < range.from)) return null;
    const series = {};
    const complaints = new Map();
    let rated = 0;
    let negative = 0;
    let total = 0;
    for (const {date, rating, text} of archive.rows) {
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
    const complete = Boolean(archive.oldestCheck && day(archive.oldestCheck) > range.to
      && (!archive.from || range.from >= archive.from));
    return {total, neutral: total - rated, positive: rated - negative, negative, rated, series, complaints, complete};

  }

  function renderChart(summary, range, reviews) {
    const chart = $('dashboard-chart');
    const caption = $('dashboard-caption');
    chart.hidden = !summary;
    $('dashboard-chart-dates').hidden = !summary;
    $('dashboard-legend').hidden = !summary;
    $('dashboard-legend-neutral').textContent = reviews ? 'Без оценки' : 'Нейтральные';
    if (!summary) {
      caption.textContent = 'Нет данных за период';
      return;
    }
    const step = Math.ceil(range.days / 30);
    const bins = Array.from({length: Math.ceil(range.days / step)}, (_, index) => ({
      from: shift(range.from, index * step),
      to: shift(range.from, Math.min(range.days, (index + 1) * step) - 1),
      ...emptyRow,
      recorded: false
    }));
    for (const [date, row] of Object.entries(summary.series)) {
      if (date < range.from || date > range.to) continue;
      const index = Math.floor((Date.parse(date) - Date.parse(range.from)) / dayMS / step);
      bins[index].recorded = true;
      for (const tone of ['total', 'negative', 'neutral', 'positive']) bins[index][tone] += row[tone];
    }
    const max = Math.max(1, ...bins.map(bin => bin.total));
    chart.style.setProperty('--days', bins.length);
    const dates = [...new Set([range.from, bins[Math.floor(bins.length / 2)].from, range.to])];
    $('dashboard-chart-dates').replaceChildren(...dates.map(date => element('span', label(date))));
    chart.replaceChildren(...bins.map(row => {
      const covered = reviews ? summary.complete : row.from >= summary.from && row.to < day(state.news.updatedAt);
      const known = covered || row.recorded;
      const button = element('button', '', 'dashboard-column');
      button.type = 'button';
      button.setAttribute('aria-pressed', 'false');
      const dates = row.from === row.to ? label(row.from) : `${label(row.from)} — ${label(row.to)}`;
      const detail = known
        ? `${dates} · всего ${number.format(row.total)} · позитивных ${row.positive} · ${reviews ? 'без оценки' : 'нейтральных'} ${row.neutral} · негативных ${row.negative}`
        : `${dates} · нет данных`;
      button.setAttribute('aria-label', detail);
      button.title = detail;
      const stack = element('span', '', 'dashboard-stack');
      stack.setAttribute('aria-hidden', 'true');
      stack.style.setProperty('--height', (known && row.total ? row.total / max * 100 : 0) + '%');
      for (const tone of ['negative', 'neutral', 'positive']) {
        const part = element('i', '', 'dashboard-tone-' + tone);
        part.style.setProperty('--count', row[tone]);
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

  function renderMarket(range, scope) {
    let partial = false;
    const rows = Object.entries(rinks).map(([key, name]) => {
      const news = newsSummary(key, range);
      const reviews = reviewSummary(key, range);
      partial ||= Boolean((news && !news.complete) || (reviews && !reviews.complete));
      const row = element('tr');
      if (key === scope) row.classList.add('is-selected');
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

  function getRange() {
    const days = Number(presets.find(input => input.checked)?.value || 7);
    if (customRange) return customRange;
    const to = shift(day(Date.now()), -1);
    return {from: shift(to, 1 - days), to, days};
  }

  function rangeKey(range) {
    return range.from + '/' + range.to;
  }

  function renderVisitors(range) {
    const current = state.visitors?.key === rangeKey(range) ? state.visitors : null;
    const result = current?.data;
    const prefix = result?.sampled ? '≈ ' : '';
    metric('visitors', result ? prefix + number.format(result.visitors) : '—', result
      ? 'Уникальные посетители за период' + (current.error ? ' · показан последний замер' : '')
      : current?.error ? 'Нет данных Метрики за выбранные даты'
      : document.documentElement.classList.contains('access-locked') ? 'Данные доступны после входа' : 'Загрузка Метрики…');
  }

  function renderSources(scope) {
    const venue = state.reviews[scope];
    const rows = [
      ['Новости', state.news?.updatedAt], ['Последний полный сбор новостей', state.news?.fullUpdatedAt],
      ['Последняя проверка отзывов выбранного катка', venue?.checkedAt],
      ['Яндекс Метрика', state.visitors?.data?.updatedAt]
    ];
    $('dashboard-sources').replaceChildren(...rows.map(([name, time]) =>
      element('li', `${name} · ${day(time) ? label(time, dateTime) + ' МСК' : 'время выгрузки недоступно'}`)));
  }

  function render() {
    const range = getRange();
    const scope = document.querySelector('[name="dashboard-rink"]:checked').value;
    const previous = {from: shift(range.from, -range.days), to: shift(range.to, -range.days)};
    $('dashboard-range').textContent = `${label(range.from)} — ${label(range.to, longDate)} · МСК`;
    const params = new URLSearchParams({object: 'rinks', rink: scope, from: range.from, to: range.to});
    $('dashboard-news-link').href = 'news.html?' + params;
    $('dashboard-reviews-link').href = 'reviews-overview.html?rink=' + scope;
    $('dashboard-metrica-link').href = 'rinks-metrica.html?' + new URLSearchParams({from: range.from, to: range.to});

    const news = newsSummary(scope, range);
    const previousNews = newsSummary(scope, previous);
    const compareNews = news?.complete && previousNews?.complete;
    metric('publications', news ? number.format(news.total) : '—',
      compareNews ? delta(news.total, previousNews.total) : '');
    const viewsNote = news?.withViews ? `Счётчики у ${number.format(news.withViews)} из ${number.format(news.total)}`
      : news ? 'Нет доступных счётчиков' : '';
    metric('views', news?.withViews ? number.format(news.views) : '—', viewsNote);
    for (const tone of ['positive', 'negative', 'neutral']) {
      metric('news-' + tone, news ? number.format(news[tone]) : '—', '');
    }
    $('dashboard-news-status').textContent = news
      ? news.complete ? '' : 'За часть периода данные неполные.'
      : state.news === undefined ? 'Загрузка данных…' : 'Нет данных за выбранные даты.';

    const reviews = reviewSummary(scope, range);
    const previousReviews = reviewSummary(scope, previous);
    metric('review-total', reviews ? number.format(reviews.total) : '—',
      reviews?.complete && previousReviews?.complete ? delta(reviews.total, previousReviews.total) : '');
    metric('review-positive', reviews ? number.format(reviews.positive) : '—', '');
    metric('review-negative', reviews ? number.format(reviews.negative) : '—',
      reviews?.rated ? decimal.format(reviews.negative / reviews.rated * 100) + ' % от оценок' : '');
    metric('review-unrated', reviews ? number.format(reviews.neutral) : '—', '');
    $('dashboard-reviews-status').textContent = reviews
      ? reviews.complete ? '' : 'За часть периода данные неполные.'
      : state.reviews[scope] === undefined ? 'Загрузка данных…' : 'Нет данных за выбранные даты.';

    renderVisitors(range);
    renderMarket(range, scope);
    renderSources(scope);
    if ($('dashboard-details').open) {
      const showReviews = document.querySelector('[name="dashboard-chart"]:checked').value === 'reviews';
      renderChart(showReviews ? reviews : news, range, showReviews);
      const topics = leading(showReviews ? reviews?.complaints : news?.topics, 3);
      $('dashboard-topics').hidden = !topics.length;
      $('dashboard-topics-title').textContent = showReviews ? 'Темы отзывов на 1–3 ★' : 'О чём пишут';
      $('dashboard-topic-list').replaceChildren(...topics.map(([name, total]) => element('li', `${name} · ${total}`)));
    }
  }

  async function refreshVisitors(range) {
    if (document.documentElement.classList.contains('access-locked')) return;
    const key = rangeKey(range);
    if (visitorRequest?.key === key) return;
    visitorRequest?.controller.abort();
    const controller = new AbortController();
    const request = {key, controller};
    visitorRequest = request;
    const password = sessionStorage.getItem('luzhniki-market-password-v1');
    const endpoint = legacySite ? 'https://luzhniki-feedback-api.darkvxdbxn.chatgpt.site/api/metrica' : '/api/metrica';
    const headers = legacySite ? {'X-Luzhniki-Password': password || ''} : {};
    const query = new URLSearchParams({report: 'visitors', from: range.from, to: range.to});
    try {
      const data = await json(endpoint + '?' + query, {
        headers, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(18500)])
      });
      if (String(data.counterId) !== '114182652' || data.from !== range.from || data.to !== range.to
        || !Number.isFinite(data.visitors) || data.visitors < 0) throw Error('Неверная сводка Метрики');
      if (visitorRequest === request) state.visitors = {key, data};
    } catch {
      if (visitorRequest === request) {
        const previous = state.visitors?.key === key ? state.visitors.data : null;
        state.visitors = {key, data: previous, error: true};
      }
    } finally {
      if (visitorRequest === request) {
        visitorRequest = undefined;
        render();
      }
    }
  }

  async function refresh() {
    if (refreshPending) return;
    refreshPending = true;
    refreshStartedAt = Date.now();
    refreshVisitors(getRange());
    let partial = false;
    async function update(load, target, key) {
      try {
        target[key] = await load;
      } catch {
        partial = true;
        if (target[key] === undefined) target[key] = null;
      }
      render();
    }
    await Promise.all([
      update(snapshot('dashboard-news.json').then(data => {
        if (!data.scopes || !day(data.updatedAt)) throw Error('Неверная сводка новостей');
        return data;
      }), state, 'news'),
      ...Object.entries(archives).map(([key, path]) => update(snapshot(path).then(reviewArchive), state.reviews, key))
    ]);
    $('dashboard-refresh-status').textContent =
      `${partial ? 'Часть источников недоступна' : 'Проверено ' + label(new Date().toISOString(), dateTime) + ' МСК'} · автообновление каждые 5 мин`;
    refreshPending = false;
  }

  function showDateForm(open) {
    dateForm.hidden = !open;
    customButton.setAttribute('aria-expanded', String(open));
    if (open) {
      const range = getRange();
      fromInput.value = range.from;
      toInput.value = range.to;
      fromInput.max = toInput.max = day(Date.now());
      fromInput.setCustomValidity('');
      fromInput.focus();
    }
  }

  customButton.addEventListener('click', () => showDateForm(dateForm.hidden));
  fromInput.addEventListener('input', () => fromInput.setCustomValidity(''));
  toInput.addEventListener('input', () => fromInput.setCustomValidity(''));
  dateForm.addEventListener('submit', event => {
    event.preventDefault();
    if (fromInput.value > toInput.value) {
      fromInput.setCustomValidity('Начальная дата должна быть раньше конечной или совпадать с ней.');
      fromInput.reportValidity();
      return;
    }
    const from = fromInput.value;
    const to = toInput.value;
    customRange = {from, to, days: (Date.parse(to) - Date.parse(from)) / dayMS + 1};
    for (const input of presets) input.checked = false;
    customButton.classList.add('is-current');
    showDateForm(false);
    customButton.focus();
    render();
    refreshVisitors(getRange());
  });
  for (const input of presets) {
    input.addEventListener('change', () => {
      customRange = null;
      customButton.classList.remove('is-current');
      showDateForm(false);
      render();
      refreshVisitors(getRange());
    });
  }
  for (const input of document.querySelectorAll('[name="dashboard-rink"], [name="dashboard-chart"]')) {
    input.addEventListener('change', render);
  }
  $('dashboard-details').addEventListener('toggle', render);
  document.addEventListener('access-unlocked', () => refreshVisitors(getRange()), {once: true});
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - refreshStartedAt >= refreshEvery) refresh();
  });
  setInterval(() => { if (!document.hidden) refresh(); }, refreshEvery);
  render();
  refresh();
})();
