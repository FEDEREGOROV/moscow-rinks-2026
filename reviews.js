(() => {
  const sortInput = document.getElementById('reviews-sort');
  const list = document.getElementById('reviews-list');
  const count = document.getElementById('reviews-count');
  const dataView = document.getElementById('reviews-data-view');
  const widgetView = document.getElementById('reviews-widget-view');
  const pagination = document.getElementById('reviews-pagination');
  const pageInfo = document.getElementById('reviews-page');
  const previous = document.getElementById('reviews-prev');
  const next = document.getElementById('reviews-next');
  const sourceButtons = document.getElementById('reviews-providers');
  const empty = document.getElementById('reviews-empty');
  const refresh = document.getElementById('reviews-refresh');
  const syncStatus = document.getElementById('reviews-sync');
  const yandexCounter = document.getElementById('reviews-yandex-counter');
  const yandexTotal = document.getElementById('reviews-yandex-total');
  const yandexArchiveCount = document.getElementById('reviews-yandex-archive-count');
  const chart = document.getElementById('reviews-chart');
  const chartViewport = chart.parentElement;
  const chartPeriods = document.getElementById('reviews-chart-period');
  const chartRange = document.getElementById('reviews-chart-range');
  const chartDay = document.getElementById('reviews-chart-day');
  const chartReset = document.getElementById('reviews-chart-reset');
  const chartFilters = document.getElementById('reviews-chart-totals');
  const categoryReset = document.getElementById('reviews-category-reset');
  const filteredEmpty = document.getElementById('reviews-filtered-empty');
  const chartCategories = { negative: 'Негативных', unrated: 'Без оценки', positive: 'Положительных' };
  const chartTotals = Object.fromEntries(['total', ...Object.keys(chartCategories)].map(key =>
    [key, document.getElementById(`reviews-chart-${key}`)]));
  const pageSize = 30;
  const venue = document.querySelector('[data-review-venue]')?.dataset;
  const overview = document.getElementById('reviews-overview-object');
  const overviewRink = overview?.dataset.rink;
  const rinkConfig = overviewRink ? rinkSections.venues[overviewRink] : null;
  const overviewBadges = document.getElementById('reviews-yandex-badges');
  const yandexCardId = venue?.yandexId || '213700526687';
  const twoGisCardId = venue?.twoGisId;
  const centralRink = 'Каток «Лужники»';
  const venueArchive = id => id === 'rink' ? 'reviews-data.json' : `${id}-reviews-data.json`;
  const snapshotFile = venueArchive(venue?.reviewVenue || 'rink');
  const overviewObjects = rinkConfig
    ? [{id: overviewRink, label: rinkConfig.name, archive: rinkConfig.archive, card: rinkConfig}]
    : [...(overview?.options || [])].filter(option => option.value !== 'all').map(option => ({
      id: option.value,
      label: option.value === 'rink' ? centralRink : option.textContent,
      archive: venueArchive(option.value),
      card: option.dataset
    }));
  const providers = { yandex: 'Яндекс Карты', '2gis': '2ГИС', afisha: 'Яндекс Афиша', otzovik: 'Отзовик' };
  const linkedProviders = ['afisha', 'otzovik'];
  const providerHosts = {
    yandex: ['yandex.ru', 'www.yandex.ru'], '2gis': ['2gis.ru', 'www.2gis.ru'],
    afisha: ['afisha.yandex.ru'], otzovik: ['otzovik.com', 'www.otzovik.com']
  };
  const liveSnapshot = `https://raw.githubusercontent.com/FEDEREGOROV/moscow-rinks-2026/main/${snapshotFile}`;
  const liveBranch = 'https://api.github.com/repos/FEDEREGOROV/moscow-rinks-2026/git/ref/heads/main';
  const reviewCheckEndpoint = location.hostname === 'federegorov.github.io'
    ? 'https://luzhniki-feedback-api.darkvxdbxn.chatgpt.site/api/rink-review-check'
    : '/api/rink-review-check';
  const dateFormatter = new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Moscow'
  });
  const timeFormatter = new Intl.DateTimeFormat('ru-RU', {
    dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Moscow'
  });
  const dayKey = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' });
  const shortDay = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Moscow' });
  const numberFormat = new Intl.NumberFormat('ru-RU');
  let published = [];
  const overviewArchives = new Map();
  const overviewCounters = new Map();
  const badgeElements = new Map();
  let activeBadges = '';
  let personal = [];
  let latestYandexCounter = null;
  let publishedYandexCheck = 0;
  let sourceFilter = 'all';
  let chartPeriod = 7;
  let filterByPeriod = false;
  let selectedDay = '';
  let selectedCategory = 'total';
  let page = 0;

  const database = overview ? null : new Promise((resolve, reject) => {
    const request = indexedDB.open('luzhniki-rink-reviews', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('archives');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Хранилище открыто в другой вкладке.'));
  });

  function selectedOverviewObjects() {
    const selected = overviewRink || overview.value;
    return overviewObjects.filter(({id}) => selected === 'all' || id === selected);
  }

  function logSelection() {
    if (!overview) {
      const label = document.querySelector('.page-heading h1')?.textContent || 'Объект';
      return [{id: snapshotFile, label}];
    }
    return selectedOverviewObjects().map(({archive, label}) => ({id:archive, label}));
  }
  const logs = window.createReviewLogs?.(refresh, logSelection);

  async function localArchive() {
    const db = await database;
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('archives', 'readonly');
      const store = transaction.objectStore('archives');
      const request = store.get(venue?.reviewVenue || 'central');
      transaction.oncomplete = () => resolve(request.result || []);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  function csvRows(source) {
    const header = source.split(/\r?\n/, 1)[0] || '';
    const delimiter = (header.match(/;/g) || []).length > (header.match(/,/g) || []).length ? ';' : ',';
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < source.length; i += 1) {
      const char = source[i];
      if (char === '"') {
        if (quoted && source[i + 1] === '"') { cell += '"'; i += 1; }
        else quoted = !quoted;
      } else if (char === delimiter && !quoted) {
        row.push(cell); cell = '';
      } else if ((char === '\n' || char === '\r') && !quoted) {
        if (char === '\r' && source[i + 1] === '\n') i += 1;
        row.push(cell); cell = '';
        if (row.some(value => value.trim())) rows.push(row);
        row = [];
      } else cell += char;
    }
    if (quoted) throw new Error('В CSV не закрыты кавычки.');
    row.push(cell);
    if (row.some(value => value.trim())) rows.push(row);
    const names = (rows.shift() || []).map(value => value.trim().replace(/^\uFEFF/, '').toLowerCase());
    return rows.map(values => Object.fromEntries(names.map((name, index) => [name, values[index] || ''])));
  }

  function field(row, names) {
    for (const name of names) {
      const value = row[name];
      if (value !== undefined && value !== null && String(value).trim()) return String(value).trim();
    }
    return '';
  }

  function dateValue(raw) {
    const value = raw.trim();
    const russian = value.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    const normalized = russian ? `${russian[3]}-${russian[2]}-${russian[1]}` : value;
    const time = Date.parse(normalized);
    if (!Number.isFinite(time)) throw new Error(`Некорректная дата: ${value}`);
    return time;
  }

  function normalize(rows, provider = 'yandex') {
    if (!Array.isArray(rows)) throw new Error('Нужен массив отзывов или объект с полем reviews.');
    return rows.map((original, index) => {
      if (!original || typeof original !== 'object') throw new Error(`Отзыв ${index + 1}: неверный формат.`);
      const row = Object.fromEntries(Object.entries(original).map(([key, value]) => [key.toLowerCase(), value]));
      const author = field(row, ['author', 'автор', 'имя']);
      const text = field(row, ['text', 'текст', 'отзыв']);
      const date = field(row, ['date', 'дата']);
      const ratingText = field(row, ['rating', 'оценка', 'звезды']);
      const rating = ratingText ? Number(ratingText.replace(',', '.')) : null;
      const url = field(row, ['url', 'ссылка']);
      const id = field(row, ['review_id', 'id']);
      const reply = field(row, ['business_reply', 'reply', 'ответ организации']);
      const unconfirmed = provider === '2gis' && row.unconfirmed === true;
      if (!author || (!text && !(linkedProviders.includes(provider) && url)) || (!date && !unconfirmed)) {
        throw new Error(`Отзыв ${index + 1}: нужны автор, текст и дата.`);
      }
      if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 5)) {
        throw new Error(`Отзыв ${index + 1}: укажите от 1 до 5 звёзд или оставьте поле пустым.`);
      }
      let safeUrl = '';
      if (url) {
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:' || !providerHosts[provider]?.includes(parsed.hostname)) {
          throw new Error(`Отзыв ${index + 1}: ссылка не соответствует источнику.`);
        }
        safeUrl = parsed.href;
      }
      return { author, text, date: date ? dateValue(date) : null, rating, url: safeUrl, index, id, reply, provider, unconfirmed };
    });
  }

  function render() {
    if (overviewBadges) renderOverviewBadges();
    const reviews = overview
      ? published.filter(review => overview.value === 'all' || review.venueId === (overviewRink || overview.value))
      : mergeReviews(personal, published);
    if (yandexArchiveCount) {
      const count = published.filter(review => review.provider === 'yandex').length;
      yandexArchiveCount.textContent = `В архиве сайта ${reviewCount(count)}`;
      yandexArchiveCount.hidden = false;
    }
    const available = sourceFilter === 'all' ? reviews : reviews.filter(review => review.provider === sourceFilter);
    const hasWidget = widgetView && ['all', 'yandex'].includes(sourceFilter) && !reviews.some(review => review.provider === 'yandex');
    dataView.hidden = available.length === 0;
    if (widgetView) widgetView.hidden = !hasWidget;
    empty.hidden = available.length > 0 || hasWidget;
    const period = available.length ? renderChart(available) : null;
    const filterByCategory = selectedCategory !== 'total';
    const showArchive = period?.showArchive === true;
    const limitToChart = !showArchive && (filterByPeriod || filterByCategory);
    const from = selectedDay || (limitToChart && period?.first);
    const to = selectedDay || (limitToChart && period?.last);
    const visible = from ? available.filter(review => {
      const day = review.date === null ? '' : dayKey.format(review.date);
      return day >= from && day <= to && (!filterByCategory || reviewCategory(review) === selectedCategory);
    }) : available;
    const sorted = sortReviews(visible, sortInput.value);
    const total = sorted.length;
    count.textContent = showArchive ? `В архиве · ${reviewCount(total)}` : reviewCount(total);
    const pages = Math.ceil(total / pageSize);
    page = Math.max(0, Math.min(page, pages - 1));
    filteredEmpty.hidden = !from || total > 0;
    filteredEmpty.textContent = selectedDay && !filterByCategory ? 'За этот день отзывов нет.' : 'По выбранным условиям отзывов нет.';
    pagination.hidden = pages <= 1;
    pageInfo.textContent = `Страница ${page + 1} из ${pages}`;
    previous.disabled = page === 0;
    next.disabled = page + 1 >= pages;
    const grouped = sortInput.value === 'newest' || sortInput.value === 'oldest';
    renderFeed(sorted.slice(page * pageSize, (page + 1) * pageSize), grouped);
  }

  function chartElement(tag, className, value) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (value !== undefined) element.textContent = value;
    return element;
  }

  function describeChartDay(day, counts) {
    const breakdown = Object.entries(chartCategories).map(([key, label]) => `${label} ${numberFormat.format(counts[key])}`);
    return [dateFormatter.format(new Date(day)), `Всего ${numberFormat.format(counts.total)}`, ...breakdown].join(' · ');
  }

  function reviewCategory(review) {
    if (review.rating === null) return 'unrated';
    return review.rating >= 4 ? 'positive' : 'negative';
  }

  function selectReviewCategory(category) {
    selectedCategory = category;
    chartFilters.querySelectorAll('button').forEach(tile => {
      tile.setAttribute('aria-pressed', String(tile.dataset.reviewCategory === selectedCategory));
    });
    categoryReset.hidden = selectedCategory === 'total';
    page = 0;
    render();
  }

  function renderChart(reviews) {
    const today = Date.parse(dayKey.format(Date.now()));
    const totals = { total: 0, negative: 0, unrated: 0, positive: 0 };
    const days = Array.from({ length: chartPeriod }, (_, index) => {
      const offset = chartPeriod - 1 - index;
      return new Date(today - offset * 86_400_000).toISOString().slice(0, 10);
    });
    const daily = new Map(days.map(day => [day, { ...totals }]));
    if (!daily.has(selectedDay)) selectedDay = '';
    for (const review of reviews) {
      if (review.date === null) continue;
      const counts = daily.get(dayKey.format(review.date));
      if (!counts) continue;
      const category = reviewCategory(review);
      counts[category] += 1;
      counts.total += 1;
      totals[category] += 1;
      totals.total += 1;
    }
    const first = days[0];
    const last = days.at(-1);
    chartRange.textContent = selectedDay
      ? dateFormatter.format(new Date(selectedDay))
      : `${dateFormatter.format(new Date(first))} — ${dateFormatter.format(new Date(last))}`;
    const showArchive = linkedProviders.includes(sourceFilter) && totals.total === 0
      && !selectedDay && selectedCategory === 'total';
    const chartWasHidden = chartViewport.hidden;
    chartViewport.hidden = showArchive;
    chartReset.hidden = showArchive || (!selectedDay && !filterByPeriod);
    chartReset.textContent = selectedDay ? 'Все даты' : 'Весь архив';
    const summary = selectedDay ? daily.get(selectedDay) : totals;
    for (const [key, total] of Object.entries(summary)) chartTotals[key].textContent = numberFormat.format(total);
    if (showArchive) {
      chart.replaceChildren();
      chartDay.textContent = 'За выбранный период отзывов нет. Ниже показан архив.';
      return { first, last, showArchive };
    }

    const peak = Math.max(...[...daily.values()].map(counts => counts.total));
    const step = Math.max(1, Math.ceil(peak / 4));
    const scale = 4 * step;
    const axis = chartElement('div', 'news-stats-axis');
    axis.setAttribute('aria-hidden', 'true');
    for (let tick = scale; tick >= 0; tick -= step) axis.append(chartElement('span', '', numberFormat.format(tick)));
    const plot = chartElement('div', 'news-stats-plot');
    const focusedDay = chart.contains(document.activeElement) ? document.activeElement.dataset.day : '';
    let focusedColumn;
    for (const [day, counts] of daily) {
      const column = chartElement('button', 'news-stats-column');
      column.type = 'button';
      column.dataset.day = day;
      column.title = describeChartDay(day, counts);
      column.setAttribute('aria-label', column.title);
      column.setAttribute('aria-controls', list.id);
      column.setAttribute('aria-pressed', String(day === selectedDay));
      if (day === focusedDay) focusedColumn = column;
      const bar = chartElement('span', 'news-stats-bar');
      bar.style.height = `${counts.total / scale * 100}%`;
      bar.setAttribute('aria-hidden', 'true');
      for (const category of Object.keys(chartCategories)) {
        if (!counts[category]) continue;
        const color = category === 'unrated' ? 'neutral' : category;
        const segment = chartElement('span', `news-stats-segment is-${color}`);
        segment.style.flexGrow = counts[category];
        bar.append(segment);
      }
      bar.append(chartElement('span', 'news-stats-number', numberFormat.format(counts.total)));
      const date = chartElement('time', 'news-stats-date', shortDay.format(new Date(day)));
      date.dateTime = day;
      column.append(bar, date);
      plot.append(column);
    }
    const periodChanged = chart.dataset.period !== String(chartPeriod);
    chart.dataset.period = chartPeriod;
    chart.style.setProperty('--days', chartPeriod);
    chart.replaceChildren(axis, plot);
    const detailDay = selectedDay || days.findLast(day => daily.get(day).total > 0) || last;
    chartDay.textContent = describeChartDay(detailDay, daily.get(detailDay));
    if (periodChanged || chartWasHidden) chartViewport.scrollLeft = chart.scrollWidth;
    focusedColumn?.focus({ preventScroll: true });
    return { first, last };
  }

  function sortReviews(items, order) {
    return [...items].sort((a, b) => {
      if (order === 'oldest') return (a.date ?? Infinity) - (b.date ?? Infinity) || a.index - b.index;
      if (order === 'highest') return (b.rating ?? 0) - (a.rating ?? 0) || b.date - a.date || a.index - b.index;
      if (order === 'lowest') return (a.rating ?? 6) - (b.rating ?? 6) || b.date - a.date || a.index - b.index;
      return b.date - a.date || a.index - b.index;
    });
  }

  function reviewCount(total) {
    const ending = total % 10 === 1 && total % 100 !== 11 ? 'отзыв' : total % 10 >= 2 && total % 10 <= 4 && (total % 100 < 12 || total % 100 > 14) ? 'отзыва' : 'отзывов';
    return `${numberFormat.format(total)} ${ending}`;
  }

  function renderFeed(reviews, grouped) {
    const fragment = document.createDocumentFragment();
    const now = Date.now();
    const today = dateFormatter.format(now);
    const yesterday = dateFormatter.format(now - 86_400_000);
    let rows;
    let currentDay;
    for (const review of reviews) {
      const day = grouped ? (review.date === null ? 'Без даты' : dateFormatter.format(review.date)) : '';
      if (day !== currentDay) {
        currentDay = day;
        rows = document.createElement('ul');
        rows.className = 'news-list';
        if (grouped) {
          const section = document.createElement('section');
          section.className = 'news-day';
          const heading = document.createElement('h2');
          heading.className = 'news-day-heading';
          heading.textContent = day === today ? `Сегодня, ${day}` : day === yesterday ? `Вчера, ${day}` : day;
          section.append(heading, rows);
          fragment.append(section);
        } else {
          fragment.append(rows);
        }
      }
      rows.append(createReviewItem(review, { feed: true, showDate: !grouped }));
    }
    list.replaceChildren(fragment);
  }

  function renderList(target, items, sourceName) {
    const fragment = document.createDocumentFragment();
    items.forEach(review => fragment.append(createReviewItem(review, { sourceName })));
    target.replaceChildren(fragment);
  }

  function createReviewItem(review, { sourceName, feed = false, showDate = true }) {
    const item = document.createElement(feed ? 'li' : 'article');
    item.className = 'review-item';
    const head = document.createElement('div');
    head.className = feed ? 'news-article-top' : 'review-item-head';
    if (feed) {
      const platform = document.createElement('span');
      platform.className = 'news-platform';
      platform.textContent = providers[review.provider];
      head.append(platform);
      if (review.venueName) {
        const venueLabel = document.createElement('span');
        venueLabel.className = 'review-venue-name';
        venueLabel.textContent = review.venueName;
        head.append(venueLabel);
      }
    }
    const author = document.createElement('span');
    author.className = 'review-item-author';
    author.textContent = review.author;
    const meta = document.createElement('span');
    meta.className = 'review-item-meta';
    if (review.rating !== null) {
      const stars = document.createElement('span');
      stars.className = 'review-item-stars';
      stars.setAttribute('aria-hidden', 'true');
      stars.textContent = '★'.repeat(review.rating) + '☆'.repeat(5 - review.rating);
      meta.append(stars, ` ${review.rating} из 5`);
    } else {
      meta.append('Без оценки');
    }
    if (review.unconfirmed) meta.append(' · Неподтверждённый');
    if (showDate) meta.append(` · ${review.date === null ? 'Без даты' : dateFormatter.format(review.date)}`);
    if (!feed && !sourceName) meta.append(` · ${providers[review.provider]}`);
    head.append(author, meta);
    item.append(head);
    if (review.text) {
      const body = document.createElement('p');
      body.className = 'review-item-text';
      body.textContent = review.text;
      item.append(body);
    }
    if (review.reply) {
      const reply = document.createElement('div');
      reply.className = 'review-item-reply';
      const label = document.createElement('strong');
      label.textContent = 'Ответ организации';
      const replyText = document.createElement('p');
      replyText.textContent = review.reply;
      reply.append(label, replyText);
      item.append(reply);
    }
    if (review.url) {
      const link = document.createElement('a');
      link.className = 'review-item-link';
      link.href = review.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = review.provider === 'afisha' ? 'Отзывы на Яндекс Афише'
        : review.provider === 'otzovik' ? 'Читать отзыв на Отзовике'
        : `Открыть в ${sourceName || (review.provider === '2gis' ? '2ГИС' : 'Яндекс Картах')}`;
      item.append(link);
    }
    return item;
  }

  function parseArchive(rows, defaultProvider, card = { yandexId: yandexCardId, twoGisId: twoGisCardId }) {
    if (!Array.isArray(rows)) throw new Error('В файле должен быть список отзывов.');
    return rows
      .filter(row => row?._type !== 'info')
      .filter(row => !row?.rink || row.rink === centralRink)
      .flatMap(row => {
        const provider = row?.provider || defaultProvider;
        if (!Object.hasOwn(providers, provider)) {
          throw new Error('Неизвестный источник отзывов.');
        }
        if (provider === 'yandex' && row?.place_id && String(row.place_id) !== card.yandexId) return [];
        if (provider === '2gis' && card.twoGisId) {
          const firm = row?.url?.match(/\/firm\/(\d+)(?:\/|$)/)?.[1];
          if (firm && firm !== card.twoGisId) return [];
        }
        const record = row?.review_id && !row.author ? {...row, author: row.author_name || 'Без имени'} : row;
        return normalize([record], provider);
      });
  }

  function mergeReviews(...groups) {
    const indexed = new Map();
    for (const review of groups.flat()) {
      const key = JSON.stringify([review.provider, review.id || [review.author, review.date, review.rating, review.text]]);
      if (!indexed.has(key) || indexed.get(key).date <= review.date) indexed.set(key, review);
    }
    return [...indexed.values()];
  }

  function chooseSource(provider) {
    sourceFilter = provider;
    selectedDay = '';
    sourceButtons.querySelectorAll('button[data-provider]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.provider === provider));
    });
    page = 0;
    render();
  }

  sourceButtons.addEventListener('click', event => {
    const button = event.target.closest('button[data-provider]');
    if (button) chooseSource(button.dataset.provider);
  });

  async function fetchSnapshot(force, file = snapshotFile) {
    const revision = String(force ? Date.now() : Math.floor(Date.now() / 60_000));
    if (location.hostname === 'federegorov.github.io') {
      try {
        const url = new URL(file, liveSnapshot);
        url.searchParams.set('v', revision);
        const latest = await fetch(url.toString(), { cache: 'no-store', signal: AbortSignal.timeout(8000) });
        if (latest.ok) return await latest.json();
      } catch {
        // The published page includes the latest available snapshot as a fallback.
      }
    }
    const response = await fetch(`${file}?v=${revision}`, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('Лента недоступна.');
    return response.json();
  }

  async function fetchCommittedSnapshot(previousCommit) {
    const ref = await fetch(`${liveBranch}?v=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!ref.ok) throw new Error('Review archive revision unavailable.');
    const commit = (await ref.json()).object?.sha;
    if (!/^[\da-f]{40}$/.test(commit || '')) throw new Error('Invalid review archive revision.');
    if (commit === previousCommit) return { commit, snapshot: null };
    const url = liveSnapshot.replace('/main/', `/${commit}/`);
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('Review archive unavailable.');
    return { commit, snapshot: await response.json() };
  }

  function showYandexCounter(widget) {
    const checkedAt = Date.parse(widget?.checkedAt || '');
    if (!Number.isInteger(widget?.reviewCount) || !Number.isFinite(checkedAt) ||
        (latestYandexCounter && checkedAt < Date.parse(latestYandexCounter.checkedAt))) return;
    latestYandexCounter = widget;
    yandexTotal.textContent = reviewCount(widget.reviewCount);
    yandexTotal.setAttribute('aria-label', `${yandexTotal.textContent} в Яндекс Картах`);
    const diff = Number.isInteger(widget.change)
      ? ` · изменение счётчика ${widget.change > 0 ? '+' : ''}${widget.change}`
      : '';
    yandexCounter.textContent = `Проверено ${timeFormatter.format(checkedAt)}${diff}`;
    yandexCounter.hidden = false;
  }

  function requestYandexReviews(method) {
    return fetch(reviewCheckEndpoint, {
      method,
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
      headers: { 'X-Luzhniki-Password': sessionStorage.getItem('luzhniki-market-password-v1') || '' }
    });
  }

  async function checkYandexReviews() {
    const response = await requestYandexReviews('GET');
    if (response.status === 401) return { message: 'Войдите заново, чтобы проверить отзывы в Яндекс Картах.' };
    if (!response.ok) return null;
    return response.json();
  }

  function yandexIds(reviews) {
    return new Set(reviews.filter(review => review.provider === 'yandex' && review.id).map(review => review.id));
  }

  async function saveYandexReviews(fresh, known) {
    const baseline = publishedYandexCheck;
    const response = await requestYandexReviews('POST');
    if (response.status === 401) throw new Error('Войдите заново, чтобы обновить отзывы.');
    if (!response.ok) throw new Error('Не удалось запустить проверку. Показан сохранённый архив.');
    let commit = '';
    const maxAttempts = venue ? 35 : 18;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      let snapshot;
      try {
        ({ commit, snapshot } = await fetchCommittedSnapshot(commit));
      } catch {
        snapshot = await fetchSnapshot(true).catch(() => null);
      }
      const checkedAt = Date.parse(snapshot?.sources?.yandex?.checkedAt || '');
      if (checkedAt > publishedYandexCheck) {
        published = mergeReviews(published, parseArchive(snapshot.reviews, 'yandex'));
        publishedYandexCheck = checkedAt;
        showYandexCounter(snapshot.yandexWidget);
        logs?.save(snapshotFile, snapshot);
        page = 0;
        render();
      }
      if (publishedYandexCheck > baseline) {
        const ids = yandexIds(published);
        if ([...fresh].every(id => ids.has(id))) {
          return [...ids].filter(id => !known.has(id)).length;
        }
      }
      if (attempt + 1 < maxAttempts) await new Promise(resolve => setTimeout(resolve, 4_000));
    }
    return null;
  }

  async function showYandexCheck(result) {
    if (!result) {
      syncStatus.textContent = 'Яндекс Карты сейчас недоступны. Показан сохранённый список.';
      return;
    }
    if (result.message) {
      syncStatus.textContent = result.message;
      return;
    }
    const previous = latestYandexCounter?.reviewCount;
    const change = Number.isInteger(previous) && Number.isInteger(result.total) ? result.total - previous : null;
    showYandexCounter({ reviewCount: result.total, checkedAt: result.checkedAt, change });
    if (!Array.isArray(result.recentReviewIds)) {
      syncStatus.textContent = Number.isInteger(result.total)
        ? 'Счётчик Яндекса проверен. Сравнение последних отзывов с архивом недоступно.'
        : 'Список Яндекса временно недоступен.';
      return;
    }
    const known = yandexIds(published);
    const fresh = new Set(result.recentReviewIds.filter(id => !known.has(id)));
    syncStatus.textContent = fresh.size
      ? `Яндекс Карты · найдено новых ${fresh.size} · добавляем в список…`
      : 'Яндекс Карты · сохраняем результат проверки…';
    try {
      const added = await saveYandexReviews(fresh, known);
      syncStatus.textContent = added === null
        ? 'Обновление запущено. Список появится после публикации выгрузки.'
        : `Яндекс Карты · проверено ${result.recentReviewIds.length} последних отзывов · добавлено ${added}`;
    } catch {
      syncStatus.textContent = 'Не удалось сохранить результат проверки. Показан сохранённый список.';
    }
  }

  async function refreshPublished(force = false) {
    refresh.disabled = true;
    syncStatus.textContent = force ? 'Проверяем последние отзывы в Яндекс Картах…' : 'Проверяем общую ленту…';
    const manual = force && !venue ? checkYandexReviews().catch(() => null) : null;
    try {
      const snapshot = await fetchSnapshot(force);
      const current = parseArchive(snapshot.reviews, 'yandex');
      const legacyResponse = venue ? null : await fetch('rink-reviews-data.json').catch(() => null);
      const legacy = legacyResponse?.ok ? await legacyResponse.json().catch(() => null) : null;
      const previousCentral = legacy?.reviews?.filter(row => row?.rink === centralRink) || [];
      published = mergeReviews(parseArchive(previousCentral, 'yandex'), current);
      publishedYandexCheck = Date.parse(snapshot.sources?.yandex?.checkedAt || '') || 0;
      showYandexCounter(snapshot.yandexWidget);
      logs?.save(snapshotFile, snapshot);
      const sourceStatus = Object.entries(providers).map(([provider, name]) => {
        const checkedAt = Date.parse(snapshot.sources?.[provider]?.checkedAt || '');
        return Number.isFinite(checkedAt) ? `${name} · ${timeFormatter.format(checkedAt)}` : '';
      }).filter(Boolean);
      if (!force) {
        syncStatus.textContent = sourceStatus.length
          ? `Общая лента проверена по Москве. ${sourceStatus.join(' • ')}`
          : 'Автообновление текстовых отзывов ожидает подключения выгрузки.';
      }
      render();
    } catch {
      if (!force) syncStatus.textContent = 'Обновление недоступно. Доступны ранее загруженные отзывы.';
    } finally {
      try {
        if (manual) await showYandexCheck(await manual);
        if (force && venue) {
          try {
            const added = await saveYandexReviews(new Set(), yandexIds(published));
            syncStatus.textContent = added === null
              ? 'Проверка запущена. Архив появится после выгрузки.'
              : `Яндекс Карты · проверка завершена · добавлено ${added}`;
          } catch (error) {
            syncStatus.textContent = error.message === 'Войдите заново, чтобы обновить отзывы.'
              ? error.message
              : 'Не удалось запустить проверку. Показан сохранённый архив.';
          }
        }
      } finally {
        refresh.disabled = false;
      }
    }
  }

  function makeOverviewBadge({label, card}) {
    const badge = document.createElement('div');
    badge.className = 'reviews-yandex-badge';
    const name = document.createElement('span');
    name.className = 'reviews-badge-name';
    name.textContent = label;
    const frame = document.createElement('iframe');
    frame.title = `Рейтинг в Яндекс Картах · ${label}`;
    frame.src = `https://yandex.ru/sprav/widget/rating-badge/${card.yandexId}?type=rating`;
    frame.width = 150;
    frame.height = 50;
    frame.loading = 'lazy';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    const detail = document.createElement('div');
    const total = document.createElement('a');
    total.href = `https://yandex.ru/maps/org/${card.yandexId}/reviews/`;
    total.target = '_blank';
    total.rel = 'noopener noreferrer';
    const checked = document.createElement('p');
    checked.className = 'reviews-note';
    detail.append(total, checked);
    badge.append(name, frame, detail);
    return {badge, total, checked};
  }

  function renderOverviewBadges() {
    const selection = overviewRink || overview.value;
    const objects = selectedOverviewObjects();
    if (activeBadges !== selection) {
      activeBadges = selection;
      overviewBadges.classList.toggle('is-aggregate', objects.length > 1);
      overviewBadges.replaceChildren(...objects.map(object => {
        if (!badgeElements.has(object.id)) badgeElements.set(object.id, makeOverviewBadge(object));
        return badgeElements.get(object.id).badge;
      }));
    }
    for (const {id, label} of objects) {
      const {total, checked} = badgeElements.get(id);
      const counter = overviewCounters.get(id);
      total.textContent = counter ? reviewCount(counter.reviewCount) : 'Открыть отзывы';
      total.setAttribute('aria-label', `${label} · ${total.textContent} в Яндекс Картах`);
      checked.textContent = counter ? `Проверено ${timeFormatter.format(new Date(counter.checkedAt))}`
        : 'Число отзывов недоступно';
    }
  }

  function saveOverviewObject({id, archive, card, label}, snapshot) {
    logs?.save(archive, snapshot);
    const counter = snapshot.yandexWidget;
    const saved = overviewCounters.get(id);
    if (Number.isInteger(counter?.reviewCount) && counter.reviewCount >= 0
        && Number.isFinite(Date.parse(counter.checkedAt))
        && (!saved || Date.parse(counter.checkedAt) >= Date.parse(saved.checkedAt))) {
      overviewCounters.set(id, counter);
    }
    const reviews = mergeReviews(parseArchive(snapshot.reviews, 'yandex', card));
    overviewArchives.set(id, reviews.map(review => ({...review, venueId: id, venueName: label})));
  }

  function renderOverview() {
    published = [...overviewArchives.values()].flat();
    render();
  }

  async function refreshOverview() {
    if (refresh.disabled) return;
    refresh.disabled = true;
    syncStatus.textContent = 'Загружаем отзывы об объектах…';
    try {
      const results = await Promise.allSettled(overviewObjects.map(async object => {
        saveOverviewObject(object, await fetchSnapshot(false, object.archive));
      }));
      const unavailable = overviewObjects.filter((_, index) => results[index].status === 'rejected');
      syncStatus.textContent = unavailable.length
        ? `Не удалось загрузить: ${unavailable.map(item => item.label).join(', ')}.`
        : '';
      renderOverview();
    } finally {
      refresh.disabled = false;
    }
  }

  async function requestOverviewUpdate(objects, ids) {
    const requestedAt = Date.now();
    refresh.disabled = true;
    syncStatus.textContent = 'Отправляем запрос на проверку отзывов…';
    try {
      const response = await requestYandexReviews('POST');
      if (response.status === 401) throw new Error('Войдите заново, чтобы запустить проверку отзывов.');
      if (!response.ok) throw new Error('Не удалось запустить проверку отзывов.');
      const {status} = await response.json();
      if (!['started', 'pending'].includes(status)) throw new Error('Сборщик не подтвердил запуск.');
      syncStatus.textContent = status === 'started'
        ? 'Сбор запущен для всех объектов. Ожидаем публикацию отзывов.'
        : 'Сбор уже запрошен. Ожидаем публикацию отзывов.';
      logs?.record(ids, 'Ручная проверка принята', syncStatus.textContent);
      const earliest = status === 'pending' ? requestedAt - 90_000 : Math.floor(requestedAt / 1000) * 1000;
      const waiting = new Set(objects);
      let added = 0;
      let partial = false;
      for (let attempt = 0; attempt < 30 && waiting.size; attempt += 1) {
        await new Promise(resolve => setTimeout(resolve, 8000));
        await Promise.allSettled([...waiting].map(async object => {
          const snapshot = await fetchSnapshot(true, object.archive);
          const checks = snapshot.updateHistory?.find(rows => rows.some(row =>
            row.source === 'yandex' && Date.parse(row.checkedAt) >= earliest));
          if (!checks) return;
          saveOverviewObject(object, snapshot);
          for (const check of checks) {
            if (Number.isInteger(check.added)) added += check.added;
            if (['error', 'partial'].includes(check.status)) partial = true;
          }
          waiting.delete(object);
        }));
        renderOverview();
      }
      if (waiting.size) {
        syncStatus.textContent = 'Сбор продолжает работу. Результат появится в логах после публикации.';
        return;
      }
      syncStatus.textContent = `Проверка завершена. Добавлено отзывов: ${added}.`
        + (partial ? ' Ошибки по источникам указаны в логах.' : '');
      logs?.record(ids, 'Ручная проверка завершена', syncStatus.textContent, partial);
    } catch (error) {
      const messages = ['Войдите заново, чтобы запустить проверку отзывов.', 'Сборщик не подтвердил запуск.'];
      syncStatus.textContent = messages.includes(error.message) ? error.message : 'Не удалось запустить проверку отзывов.';
      logs?.record(ids, 'Ручная проверка не запущена', syncStatus.textContent, true);
    } finally {
      refresh.disabled = false;
    }
  }

  refresh.addEventListener('click', async () => {
    const ids = logSelection().map(({id}) => id);
    logs?.record(ids, 'Ручная проверка запрошена', 'Запрос из раздела отзывов');
    if (overview) {
      await requestOverviewUpdate(selectedOverviewObjects(), ids);
    } else {
      await refreshPublished(true);
      logs?.record(ids, 'Результат ручной проверки', syncStatus.textContent,
        /недоступ|не удалось|войдите/i.test(syncStatus.textContent));
    }
  });
  setInterval(() => {
    if (document.hidden || refresh.disabled || dataView.closest('section')?.hidden) return;
    if (overview) void refreshOverview();
    else void refreshPublished();
  }, 5 * 60_000);
  function updateOverviewSourceButtons() {
    const show = Boolean(overviewRink) || ['all', 'rink'].includes(overview.value);
    for (const provider of linkedProviders) {
      sourceButtons.querySelector(`[data-provider="${provider}"]`).hidden = !show;
    }
    if (!show && linkedProviders.includes(sourceFilter)) chooseSource('all');
  }
  if (overview) {
    updateOverviewSourceButtons();
    overview.addEventListener('change', () => {
      page = 0;
      updateOverviewSourceButtons();
      render();
    });
  }
  chartPeriods.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || (filterByPeriod && !selectedDay && chartPeriod === Number(button.value))) return;
    chartPeriod = Number(button.value);
    filterByPeriod = true;
    chartPeriods.querySelectorAll('button').forEach(period => {
      period.setAttribute('aria-pressed', String(period === button));
    });
    selectedDay = '';
    page = 0;
    render();
  });
  chartFilters.addEventListener('click', event => {
    const button = event.target.closest('button[data-review-category]');
    if (!button) return;
    const category = button.dataset.reviewCategory;
    selectReviewCategory(category === selectedCategory ? 'total' : category);
    if (event.detail > 0 && count.getBoundingClientRect().top > window.innerHeight - 120) {
      count.scrollIntoView({ block: 'center' });
    }
  });
  categoryReset.addEventListener('click', () => {
    selectReviewCategory('total');
    sortInput.focus({ preventScroll: true });
  });
  chart.addEventListener('click', event => {
    const day = event.target.closest('button[data-day]')?.dataset.day;
    if (!day) return;
    selectedDay = day === selectedDay ? '' : day;
    page = 0;
    render();
  });
  chartReset.addEventListener('click', () => {
    const day = selectedDay;
    selectedDay = '';
    if (!day) filterByPeriod = false;
    page = 0;
    render();
    const focus = day ? chart.querySelector(`button[data-day="${day}"]`) : chartPeriods.querySelector('[aria-pressed="true"]');
    focus?.focus({ preventScroll: true });
  });
  sortInput.addEventListener('change', () => {
    page = 0;
    render();
  });
  previous.addEventListener('click', () => {
    page -= 1;
    render();
    count.scrollIntoView({ block: 'start' });
  });
  next.addEventListener('click', () => {
    page += 1;
    render();
    count.scrollIntoView({ block: 'start' });
  });
  window.reviewToolkit = { csvRows, normalize, sortReviews, reviewCount, renderList };
  if (overview) {
    refreshOverview();
  } else {
    localArchive().then(rows => {
      personal = rows;
      render();
    }).catch(() => {});
    refreshPublished();
  }
})();
