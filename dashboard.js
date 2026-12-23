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
  const dayTick = new Intl.DateTimeFormat('ru-RU', {timeZone: moscow, day: '2-digit', month: '2-digit'});
  const monthTick = new Intl.DateTimeFormat('ru-RU', {timeZone: moscow, month: 'short'});
  const rinks = {
    luzhniki: 'Каток «Лужники»', gorky: 'Каток Парка Горького',
    vdnh: 'Каток на ВДНХ', gum: 'ГУМ-каток'
  };
  const archives = {
    luzhniki: 'reviews-data.json', gorky: 'gorky-rink-reviews.json',
    vdnh: 'vdnh-rink-reviews.json', gum: 'gum-rink-reviews.json'
  };
  const state = {reviews: {}};
  const refreshEvery = 5 * 60 * 1000;
  const seasonStart = '2026-11-25';
  const dayMS = 86400000;
  const dateForm = $('dashboard-dates');
  const fromInput = $('dashboard-from');
  const toInput = $('dashboard-to');
  const customButton = $('dashboard-custom');
  const presets = [...document.querySelectorAll('[name="dashboard-days"]')];
  let customRange;
  let refreshStartedAt = 0;
  let refreshPending = false;
  let collectionLoad = Promise.resolve();
  let visitorRequest;
  const emptyRow = {total: 0, negative: 0, neutral: 0, positive: 0, views: 0, withViews: 0};
  const publisherCollator = new Intl.Collator('ru');
  const reviewProviders = {yandex: 'Яндекс Карты', '2gis': '2ГИС'};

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

  async function json(url, options = {}) {
    const response = await fetch(url, {cache: 'no-store', signal: AbortSignal.timeout(7000), ...options});
    if (!response.ok) throw Error('HTTP ' + response.status);
    return response.json();
  }

  function snapshot(path) {
    return legacySite ? json(raw + path).catch(() => json(path)) : json(path);
  }

  function sourceCaption(label, entries) {
    return entries.length ? label + ' · ' + entries.join(' · ') : '';
  }

  function countedSource(name, count) {
    return name + ' (' + (count === null ? '—' : number.format(count)) + ')';
  }

  function comparisonSources() {
    const platforms = new Set(['Telegram', 'VK', 'MAX', 'СМИ и сайты', 'Instagram']);
    for (const scope of Object.keys(rinks)) {
      for (const row of Object.values(state.news?.scopes?.[scope]?.days || {})) {
        for (const platform of Object.keys(row.platforms || {})) platforms.add(platform);
      }
    }
    return {
      news: sourceCaption('Площадки', [...platforms]),
      reviews: sourceCaption('Источники отзывов', Object.values(reviewProviders))
    };
  }

  function newsSummary(scope, range) {
    const group = state.news?.scopes?.[scope];
    if (!group || !group.from || range.to < group.from || range.from > day(state.news.updatedAt)) return null;
    const totals = {...emptyRow};
    const platforms = new Map();
    const publishers = new Map();
    for (const [date, row] of Object.entries(group.days)) {
      if (date < range.from || date > range.to) continue;
      for (const key of Object.keys(totals)) totals[key] += row[key] || 0;
      for (const [platform, count] of Object.entries(row.platforms || {})) {
        platforms.set(platform, (platforms.get(platform) || 0) + count);
      }
      for (const [id, stats] of Object.entries(row.publishers || {})) {
        if (!publishers.has(id)) publishers.set(id, {name: stats.name, platform: stats.platform, ...emptyRow});
        const entry = publishers.get(id);
        for (const key of Object.keys(emptyRow)) entry[key] += stats[key] || 0;
      }
    }
    const through = day(state.news.updatedAt);
    const breakdown = [...platforms].sort((a, b) => b[1] - a[1] || publisherCollator.compare(a[0], b[0]));
    const sources = sourceCaption('Площадки', breakdown.map(([platform, count]) => countedSource(platform, count)));
    const ranking = [...publishers.values()].sort((a, b) => b.total - a.total
      || (b.withViews ? b.views : -1) - (a.withViews ? a.views : -1)
      || publisherCollator.compare(a.name, b.name)).slice(0, 10);
    return {...totals, series: group.days, from: group.from, through, coveredUntil: through, sources, ranking};
  }

  function reviewArchive(archive) {
    if (!Array.isArray(archive.reviews)) throw Error('Неверная выгрузка отзывов');
    const rows = new Map();
    for (const review of archive.reviews) {
      const date = day(review.date);
      if (!date) continue;
      const key = JSON.stringify([review.provider, review.review_id || [review.author, date, review.rating, review.text]]);
      const rating = Number(review.rating);
      rows.set(key, {date, provider: review.provider, rating: rating >= 1 && rating <= 5 ? rating : null});
    }
    const checks = Object.values(archive.sources || {}).map(row => row.checkedAt).filter(value => day(value)).sort();
    const records = [...rows.values()];
    const from = records.reduce((oldest, row) => !oldest || row.date < oldest ? row.date : oldest, null);
    return {rows: records, from, checkedAt: checks.at(-1), oldestCheck: checks[0], providerChecks: archive.sources || {}};
  }

  function reviewSummary(key, range) {
    const archive = state.reviews[key];
    if (!archive || (archive.from && range.to < archive.from)
      || (archive.checkedAt && day(archive.checkedAt) < range.from)) return null;
    const series = {};
    const totals = {total: 0, negative: 0, neutral: 0, positive: 0};
    const counts = {};
    for (const {date, rating, provider} of archive.rows) {
      if (date < range.from || date > range.to) continue;
      const row = series[date] ||= {...emptyRow};
      const tone = rating === null ? 'neutral' : rating <= 3 ? 'negative' : 'positive';
      row.total++;
      row[tone]++;
      totals.total++;
      totals[tone]++;
      const key = Object.hasOwn(reviewProviders, provider) ? provider : 'unknown';
      counts[key] = (counts[key] || 0) + 1;
    }
    const coveredUntil = day(archive.oldestCheck);
    const through = day(archive.checkedAt) || range.to;
    const breakdown = Object.entries(reviewProviders).map(([provider, name]) => {
      const checked = day(archive.providerChecks[provider]?.checkedAt);
      const count = counts[provider] ?? (checked && range.to < checked ? 0 : null);
      return countedSource(name, count);
    });
    if (counts.unknown) breakdown.push(countedSource('Источник не указан', counts.unknown));
    const sources = sourceCaption('Источники отзывов', breakdown);
    return {...totals, series, from: archive.from || range.from, through, coveredUntil, sources};
  }

  function chartSeries(summary, range) {
    if (!summary) return [];
    const from = range.days > 365 && range.from < summary.from ? summary.from : range.from;
    const to = range.days > 365 && range.to > summary.through ? summary.through : range.to;
    const length = (Date.parse(to) - Date.parse(from)) / dayMS + 1;
    return Array.from({length}, (_, index) => {
      const date = shift(from, index);
      const row = summary.series[date];
      const covered = date >= summary.from && summary.coveredUntil && date < summary.coveredUntil;
      return {date, row: row || emptyRow, known: covered || Boolean(row)};
    });
  }

  function renderChart(host, summary, range, reviews) {
    host.hidden = !summary;
    if (!summary) return;
    const viewport = host.querySelector('.news-stats-viewport');
    const chart = host.querySelector('.news-stats-chart');
    const detail = host.querySelector('.news-stats-detail');
    const previousKey = chart.dataset.range;
    const key = rangeKey(range);
    const previousScroll = viewport.scrollLeft;
    const selectedDay = previousKey === key ? chart.querySelector('[aria-pressed="true"]')?.dataset.day : null;
    const activeDay = chart.contains(document.activeElement) ? document.activeElement.dataset.day : '';
    const series = chartSeries(summary, range);
    const peak = Math.max(0, ...series.map(({row}) => row.total));
    const step = Math.max(1, Math.ceil(peak / 4));
    const scale = 4 * step;
    const axis = element('div', '', 'news-stats-axis');
    axis.setAttribute('aria-hidden', 'true');
    for (let tick = scale; tick >= 0; tick -= step) axis.append(element('span', number.format(tick)));
    const plot = element('div', '', 'news-stats-plot');
    detail.hidden = true;
    let activeButton;
    let previousMonth = series[0]?.date.slice(0, 7);
    for (const {date, row, known} of series) {
      const button = element('button', '', 'news-stats-column');
      button.type = 'button';
      button.dataset.day = date;
      const selected = date === selectedDay;
      button.setAttribute('aria-pressed', String(selected));
      const middle = reviews ? 'без оценки' : 'нейтральных';
      const text = known
        ? `${label(date)} · всего ${number.format(row.total)} · положительных ${row.positive} · негативных ${row.negative} · ${middle} ${row.neutral}`
        : `${label(date)} · нет данных`;
      button.title = text;
      button.setAttribute('aria-label', text);
      if (selected) {
        detail.hidden = false;
        detail.textContent = text;
      }
      if (activeDay === date) activeButton = button;
      button.addEventListener('click', () => {
        const pressed = button.getAttribute('aria-pressed') === 'true';
        plot.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-pressed', String(!pressed));
        detail.hidden = pressed;
        detail.textContent = text;
      });
      const bar = element('span', '', 'news-stats-bar');
      bar.style.height = `${row.total / scale * 100}%`;
      bar.setAttribute('aria-hidden', 'true');
      for (const tone of ['negative', 'neutral', 'positive']) {
        if (!row[tone]) continue;
        const segment = element('span', '', 'news-stats-segment is-' + tone);
        segment.style.flexGrow = row[tone];
        bar.append(segment);
      }
      bar.append(element('span', known ? number.format(row.total) : '—', 'news-stats-number'));
      const calendar = element('time', label(date, dayTick), 'news-stats-date');
      calendar.dateTime = date;
      button.append(bar, calendar);
      const month = date.slice(0, 7);
      if (month !== previousMonth) {
        button.classList.add('dashboard-month-start');
        const monthLabel = element('span', label(date, monthTick), 'dashboard-month-label');
        monthLabel.setAttribute('aria-hidden', 'true');
        button.append(monthLabel);
      }
      previousMonth = month;
      plot.append(button);
    }
    chart.dataset.range = key;
    chart.style.setProperty('--days', series.length);
    chart.replaceChildren(axis, plot);
    viewport.scrollLeft = previousKey === key ? previousScroll : viewport.scrollWidth;
    activeButton?.focus({preventScroll: true});
  }

  const comparisonFields = {
    news: ['total', 'views', 'positive', 'negative', 'neutral'],
    reviews: ['total', 'positive', 'negative']
  };

  function createComparisonRow(kind, name, href) {
    const row = element('tr');
    const heading = element('th');
    heading.scope = 'row';
    const link = element('a', name);
    link.href = href;
    heading.append(link);
    const metrics = comparisonFields[kind].map(field => [field, element('td', '—')]);
    row.append(heading, ...metrics.map(([, cell]) => cell));
    $('dashboard-comparison-' + kind).append(row);
    return metrics;
  }

  function metricValue(summary, field) {
    return summary && (field !== 'views' || summary.withViews) ? number.format(summary[field]) : '—';
  }

  function createRinkBlocks() {
    const list = $('dashboard-rink-list');
    const template = $('dashboard-rink-template');
    const traffic = $('dashboard-traffic-template');
    return Object.entries(rinks).map(([scope, name]) => {
      const block = template.content.firstElementChild.cloneNode(true);
      block.id = 'summary-' + scope;
      const heading = block.querySelector('h2');
      heading.id = block.id + '-title';
      heading.textContent = name;
      block.setAttribute('aria-labelledby', heading.id);
      block.querySelector('[data-profile]').href = 'rinks.html?rink=' + scope + '#rink-profiles';
      block.querySelector('[data-reviews-link]').href = 'reviews-overview.html?rink=' + scope;
      if (scope === 'luzhniki') block.append(traffic.content.cloneNode(true));
      list.append(block);

      const href = '#' + block.id;
      const newsMetrics = createComparisonRow('news', name, href);
      const reviewMetrics = createComparisonRow('reviews', name, href);
      return {scope, block, newsMetrics, reviewMetrics};
    });
  }

  const blocks = createRinkBlocks();
  const periodLabels = [$('dashboard-range'), ...document.querySelectorAll('[data-dashboard-range]')];

  function renderNewsRanking(block, summary) {
    const panel = block.querySelector('[data-news-ranking]');
    const rows = summary?.ranking || [];
    panel.hidden = !rows.length;
    const peak = rows[0]?.total || 1;
    const tones = {negative: 'Негативных', neutral: 'Нейтральных', positive: 'Позитивных'};
    panel.querySelector('.source-rating-bars').replaceChildren(...rows.map(publisher => {
      const row = element('li');
      const bar = element('div', '', 'source-rating-bar');
      const label = element('div', '', 'source-rating-bar-label');
      const badge = element('span', publisher.platform, 'news-platform');
      badge.dataset.platform = publisher.platform;
      label.append(element('span', publisher.name, 'source-rating-bar-name'), badge);
      const track = element('span', '', 'source-rating-track');
      track.setAttribute('aria-hidden', 'true');
      const breakdown = element('span', '', 'source-rating-breakdown');
      for (const [tone, name] of Object.entries(tones)) {
        const count = publisher[tone];
        if (count) {
          const segment = element('span', '', 'source-rating-segment is-' + tone);
          segment.style.width = 100 * count / peak + '%';
          track.append(segment);
        }
        const value = element('span', '', 'source-rating-tone');
        const dot = element('span', '', 'news-stats-key is-' + tone);
        dot.setAttribute('aria-hidden', 'true');
        value.append(dot, element('span', name + ' ', 'sr-only'), number.format(count));
        breakdown.append(value);
      }
      const total = element('strong', number.format(publisher.total), 'source-rating-bar-count');
      total.prepend(element('span', 'Всего публикаций ', 'sr-only'));
      bar.append(label, track, breakdown, total);
      row.append(bar);
      return row;
    }));
  }

  function renderReport(item, kind, source, range, summary) {
    const {block} = item;
    const chart = block.querySelector('[data-chart="' + kind + '"]');
    if (chart.source === source && chart.range === rangeKey(range)) return;
    chart.source = source;
    chart.range = rangeKey(range);
    const reviews = kind === 'reviews';
    const sources = block.querySelector('[data-' + kind + '-sources]');
    sources.textContent = summary?.sources || (reviews ? sourceCaption('Источники отзывов', Object.values(reviewProviders)) : '');
    if (!reviews && item.scope === 'luzhniki') renderNewsRanking(block, summary);
    for (const cell of block.querySelectorAll('[data-' + kind + ']')) {
      const field = cell.dataset[kind];
      cell.textContent = metricValue(summary, field);
    }
    block.querySelector('[data-' + kind + '-status]').textContent = summary ? ''
      : source === undefined ? 'Загрузка данных…' : 'Нет данных за выбранные даты.';
    renderChart(chart, summary, range, reviews);
  }

  function presetRange(preset) {
    const to = shift(day(Date.now()), -1);
    const from = preset === 'season' ? seasonStart : shift(to, 1 - Number(preset));
    return {from, to, days: (Date.parse(to) - Date.parse(from)) / dayMS + 1};
  }

  const selectedPreset = () => presets.find(input => input.checked)?.value || '7';

  function getRange() {
    return customRange || presetRange(selectedPreset());
  }

  function rangeLabel(range) {
    const from = label(range.from, range.from.slice(0, 4) === range.to.slice(0, 4) ? shortDate : longDate);
    return range.from === range.to ? label(range.to, longDate) : `${from} — ${label(range.to, longDate)}`;
  }

  function rangeKey(range) {
    return range.from + '/' + range.to;
  }

  function renderVisitors(range) {
    const current = state.visitors?.key === rangeKey(range) ? state.visitors : null;
    const result = current?.data;
    const prefix = result?.sampled ? '≈ ' : '';
    $('dashboard-visitors').textContent = result ? prefix + number.format(result.visitors) : '—';
    const seconds = Number.isFinite(result?.avgDuration) && result.avgDuration >= 0 ? Math.round(result.avgDuration) : null;
    $('dashboard-duration').textContent = seconds === null ? '—' :
      prefix + Math.floor(seconds / 60) + ' мин ' + String(seconds % 60).padStart(2, '0') + ' с';
    $('dashboard-visitors-note').textContent = result
      ? current.error ? 'Показан последний замер.' : ''
      : current?.error ? 'Нет данных Метрики за выбранные даты.'
      : document.documentElement.classList.contains('access-locked') ? 'Данные доступны после входа.' : 'Загрузка Метрики…';
  }

  function render() {
    const range = getRange();
    const period = rangeLabel(range);
    for (const periodLabel of periodLabels) periodLabel.textContent = period;
    const sources = comparisonSources();
    $('dashboard-comparison-news-sources').textContent = sources.news;
    $('dashboard-comparison-reviews-sources').textContent = sources.reviews;
    for (const item of blocks) {
      const {scope, block, newsMetrics, reviewMetrics} = item;
      const newsParams = new URLSearchParams({object: 'rinks', rink: scope, from: range.from, to: range.to});
      block.querySelector('[data-news-link]').href = 'news.html?' + newsParams;
      const news = newsSummary(scope, range);
      const reviews = reviewSummary(scope, range);
      for (const [summary, metrics] of [[news, newsMetrics], [reviews, reviewMetrics]]) {
        for (const [field, cell] of metrics) {
          cell.textContent = metricValue(summary, field);
        }
      }
      renderReport(item, 'news', state.news, range, news);
      renderReport(item, 'reviews', state.reviews[scope], range, reviews);
    }
    $('dashboard-metrica-link').href = 'rinks-metrica.html?' + new URLSearchParams({from: range.from, to: range.to});
    renderVisitors(range);
  }

  async function fetchVisitors(range, signal) {
    const password = sessionStorage.getItem('luzhniki-market-password-v1');
    const endpoint = legacySite ? 'https://luzhniki-feedback-api.darkvxdbxn.chatgpt.site/api/metrica' : '/api/metrica';
    const headers = legacySite ? {'X-Luzhniki-Password': password || ''} : {};
    const query = new URLSearchParams({report: 'visitors', from: range.from, to: range.to});
    const data = await json(endpoint + '?' + query, {
      headers, signal: AbortSignal.any([signal, AbortSignal.timeout(18500)])
    });
    if (String(data.counterId) !== '114182652' || data.from !== range.from || data.to !== range.to
      || !Number.isFinite(data.visitors) || data.visitors < 0) throw Error('Неверная сводка Метрики');
    return data;
  }

  async function refreshVisitors(range) {
    if (document.documentElement.classList.contains('access-locked')) return;
    const key = rangeKey(range);
    if (visitorRequest?.key === key) return;
    visitorRequest?.controller.abort();
    const controller = new AbortController();
    const request = {key, controller};
    visitorRequest = request;
    try {
      const data = await fetchVisitors(range, controller.signal);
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
    collectionLoad = Promise.all([
      update(snapshot('dashboard-news.json').then(data => {
        const firstDay = Object.values(data.scopes?.luzhniki?.days || {})[0];
        return legacySite && firstDay && !firstDay.platforms ? json('dashboard-news.json').catch(() => data) : data;
      }).then(data => {
        if (!data.scopes || !day(data.updatedAt)) throw Error('Неверная сводка новостей');
        return data;
      }), state, 'news'),
      ...Object.entries(archives).map(([key, path]) => update(snapshot(path).then(reviewArchive), state.reviews, key))
    ]);
    await collectionLoad;
    $('dashboard-refresh-status').textContent = partial
      ? 'Часть источников недоступна' : 'Проверено ' + label(new Date().toISOString(), dateTime);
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
  function setupReportExport() {
    const dialog = $('dashboard-export');
    const form = $('dashboard-export-form');
    const apply = $('dashboard-export-apply');
    const status = $('dashboard-export-status');
    const dates = $('dashboard-export-dates');
    const from = $('dashboard-export-from');
    const to = $('dashboard-export-to');
    const buttons = [...dialog.querySelectorAll('[data-report-format]')];
    const periodInputs = [...dialog.querySelectorAll('[name="report-days"]')];
    let request;
    let prepared;

    const disableDownloads = disabled => buttons.forEach(button => { button.disabled = disabled; });
    const selection = () => periodInputs.find(input => input.checked).value;

    function reset() {
      request?.abort();
      request = null;
      prepared = null;
      apply.disabled = false;
      disableDownloads(true);
      status.textContent = '';
      from.setCustomValidity('');
    }

    function showCustomDateInputs() {
      const custom = selection() === 'custom';
      dates.hidden = !custom;
      from.disabled = to.disabled = !custom;
    }

    $('dashboard-export-open').addEventListener('click', () => {
      const range = getRange();
      const value = customRange ? 'custom' : selectedPreset();
      reset();
      for (const input of periodInputs) input.checked = input.value === value;
      from.max = to.max = day(Date.now());
      from.value = range.from;
      to.value = range.to;
      showCustomDateInputs();
      dialog.showModal();
    });

    $('dashboard-export-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', reset);
    for (const input of periodInputs) input.addEventListener('change', () => {
      reset();
      showCustomDateInputs();
    });
    for (const input of [from, to]) input.addEventListener('input', reset);

    form.addEventListener('submit', async event => {
      event.preventDefault();
      const custom = selection() === 'custom';
      if (custom && from.value > to.value) {
        from.setCustomValidity('Начальная дата должна быть раньше конечной или совпадать с ней.');
        from.reportValidity();
        return;
      }
      const range = custom ? {
        from: from.value, to: to.value, days: (Date.parse(to.value) - Date.parse(from.value)) / dayMS + 1
      } : presetRange(selection());
      reset();
      apply.disabled = true;
      status.textContent = 'Готовим отчёт…';
      const controller = new AbortController();
      request = controller;
      const cached = state.visitors?.key === rangeKey(range) ? state.visitors.data : null;
      const [traffic] = await Promise.all([
        cached || fetchVisitors(range, controller.signal).catch(() => null),
        collectionLoad
      ]);
      if (request !== controller) return;
      request = null;
      apply.disabled = false;
      const reports = Object.entries(rinks).map(([scope, name]) => {
        const news = newsSummary(scope, range);
        const reviews = reviewSummary(scope, range);
        return {scope, name, news, reviews, newsDays: chartSeries(news, range), reviewDays: chartSeries(reviews, range)};
      });
      if (!traffic && reports.every(report => !report.news && !report.reviews)) {
        status.textContent = 'За выбранный период нет данных для отчёта.';
        return;
      }
      prepared = {
        range, traffic, rinks: reports, comparisonSources: comparisonSources(),
        period: rangeLabel(range), createdAt: new Date().toISOString()
      };
      status.textContent = rangeLabel(range);
      disableDownloads(false);
    });

    for (const button of buttons) button.addEventListener('click', async () => {
      const report = prepared;
      if (!report) return;
      disableDownloads(true);
      const format = button.dataset.reportFormat;
      status.textContent = format === 'docx' ? 'Готовим Word…' : 'Готовим PDF…';
      try {
        const {exportReport} = await import('./dashboard-export.js?v=7');
        const file = await exportReport(report, format);
        if (prepared !== report) return;
        const url = URL.createObjectURL(file);
        const link = document.createElement('a');
        link.href = url;
        link.download = `Отчёт по каткам ${report.range.from} — ${report.range.to}.${format}`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 20000);
        status.textContent = rangeLabel(report.range);
      } catch {
        if (prepared === report) status.textContent = 'Не удалось создать файл. Попробуйте ещё раз.';
      } finally {
        if (prepared === report) disableDownloads(false);
      }
    });
  }

  function setupHomeTabs() {
    const tabs = [$('dashboard-tab-comparison'), $('dashboard-tab-analytics')];
    const panels = tabs.map(tab => $(tab.getAttribute('aria-controls')));
    const frame = $('dashboard-analytics-frame');
    let frameObserver;

    frame.addEventListener('load', () => {
      frameObserver?.disconnect();
      const documentInside = frame.contentDocument;
      const main = documentInside?.getElementById('metrica');
      if (!main) return;
      frameObserver = new ResizeObserver(() => {
        if (panels[1].hidden) return;
        const height = documentInside.documentElement.classList.contains('access-locked')
          ? 440 : Math.ceil(main.getBoundingClientRect().height);
        if (height > 0) frame.style.height = height + 'px';
      });
      frameObserver.observe(main);
    });

    function openAnalytics() {
      if (!panels[1].hidden && !frame.hasAttribute('src')
          && !document.documentElement.classList.contains('access-locked')) {
        frame.src = frame.dataset.src;
      }
    }

    function select(index, focus = false) {
      for (const [position, tab] of tabs.entries()) {
        tab.setAttribute('aria-selected', String(position === index));
        tab.tabIndex = position === index ? 0 : -1;
        panels[position].hidden = position !== index;
      }
      if (focus) tabs[index].focus();
      openAnalytics();
    }

    function selectFromUrl() {
      select(Number(new URLSearchParams(location.search).get('tab') === 'analytics'));
    }

    function activate(index, focus = false) {
      const url = new URL(location.href);
      if (index === 1) url.searchParams.set('tab', 'analytics');
      else url.searchParams.delete('tab');
      if (url.href !== location.href) history.pushState(null, '', url);
      select(index, focus);
    }

    for (const [index, tab] of tabs.entries()) {
      tab.addEventListener('click', () => activate(index));
      tab.addEventListener('keydown', event => {
        const next = {ArrowLeft:1-index, ArrowRight:1-index, Home:0, End:1};
        if (!Object.hasOwn(next, event.key)) return;
        event.preventDefault();
        activate(next[event.key], true);
      });
    }
    window.addEventListener('popstate', selectFromUrl);
    document.addEventListener('access-unlocked', openAnalytics, {once:true});
    selectFromUrl();
  }

  setupHomeTabs();
  setupReportExport();
  document.addEventListener('access-unlocked', () => refreshVisitors(getRange()), {once: true});
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - refreshStartedAt >= refreshEvery) refresh();
  });
  setInterval(() => { if (!document.hidden) refresh(); }, refreshEvery);
  render();
  refresh();
})();
