(() => {
  const overview = document.querySelector('.reviews-overview');
  const visitorReviews = document.getElementById('visitor-reviews');
  const instagram = document.getElementById('instagram-mentions');
  const viewLinks = overview.querySelectorAll('.reviews-overview-views a');
  const object = document.getElementById('reviews-overview-object');
  const rinkTabs = document.getElementById('review-rink-tabs');
  const requestedRink = rinkSections.selectedRink();
  const requestedObject = new URLSearchParams(location.search).get('object');
  if (requestedRink) object.value = 'rink';
  else if ([...object.options].some(option => option.value === requestedObject)) object.value = requestedObject;
  const rink = object.value === 'rink' ? requestedRink || 'luzhniki' : '';
  if (rink) {
    rinkTabs.hidden = false;
    rinkSections.showTabs(rinkTabs, 'reviews', rink);
    for (const link of rinkTabs.querySelectorAll('a')) link.hash = location.hash;
  }
  object.dataset.rink = rink;
  const viewTitle = rink ? rinkSections.venues[rink].name : '';
  if (viewTitle) {
    overview.querySelector('h1').textContent = 'Отзывы и упоминания · ' + viewTitle;
    document.title = 'Отзывы и упоминания · ' + viewTitle;
  }
  const period = document.getElementById('instagram-mentions-period');
  if (rink) period.querySelector('[value="90"]').hidden = true;
  const chartPanel = document.getElementById('instagram-stats');
  const chart = document.getElementById('instagram-stats-chart');
  const chartRange = document.getElementById('instagram-stats-range');
  const chartDetail = document.getElementById('instagram-stats-day');
  const chartTotals = document.getElementById('instagram-stats-totals');
  const chartReset = document.getElementById('instagram-stats-reset');
  const search = document.getElementById('instagram-mentions-search');
  const status = document.getElementById('instagram-mentions-status');
  const count = document.getElementById('instagram-mentions-count');
  const list = document.getElementById('instagram-mentions-list');
  const more = document.getElementById('instagram-mentions-more');

  const moscow = 'Europe/Moscow';
  const date = new Intl.DateTimeFormat('ru-RU', {timeZone: moscow, dateStyle: 'medium'});
  const dateTime = new Intl.DateTimeFormat('ru-RU', {timeZone: moscow, dateStyle: 'short', timeStyle: 'short'});
  const day = new Intl.DateTimeFormat('sv-SE', {timeZone: moscow});
  const shortDay = new Intl.DateTimeFormat('ru-RU', {timeZone: moscow, day: '2-digit', month: '2-digit'});
  const number = new Intl.NumberFormat('ru-RU');
  const tones = {negative: 'Негативных', neutral: 'Нейтральных', positive: 'Позитивных'};
  const toneKeys = Object.keys(tones);
  const emptyCounts = {total: 0, negative: 0, neutral: 0, positive: 0};
  const dayLength = 86_400_000;
  const pageSize = 25;
  const snapshot = 'instagram-mentions.json';
  const liveSnapshot = `https://raw.githubusercontent.com/FEDEREGOROV/moscow-rinks-2026/main/${snapshot}`;
  const publication = /^https:\/\/www\.instagram\.com\/(?:p|reel|tv)\/[A-Za-z0-9_-]+\/$/;
  let posts = [];
  let loaded = false;
  let loading = false;
  let limit = pageSize;
  let chartPeriod = 7;
  let filterByPeriod = false;
  let selectedDay = '';
  let selectedTone = 'total';
  let revealRecent = true;

  function normalize(value) {
    return value.toLocaleLowerCase('ru-RU').replaceAll('ё', 'е').replace(/\s+/g, ' ').trim();
  }

  function postItem(post) {
    const row = document.createElement('li');
    const meta = document.createElement('div');
    meta.className = 'news-article-top';
    const time = document.createElement('time');
    time.dateTime = post.date;
    time.textContent = date.format(post.timestamp);
    meta.append(post.source, time);
    const caption = document.createElement('p');
    caption.className = 'instagram-description';
    caption.textContent = post.description || 'Описание недоступно.';
    const link = document.createElement('a');
    link.className = 'review-item-link';
    link.href = post.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = /\/(?:reel|tv)\//.test(post.url) ? 'Открыть видео в Instagram ↗' : 'Открыть публикацию в Instagram ↗';
    row.append(meta, caption, link);
    return row;
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function describeDay(value, counts) {
    return [
      date.format(new Date(value)),
      `Всего ${number.format(counts.total)}`,
      ...toneKeys.map(tone => `${tones[tone]} ${number.format(counts[tone])}`)
    ].join(' · ');
  }

  function renderChart(matching) {
    const last = day.format(Date.now());
    const today = Date.parse(last);
    const days = Array.from({length: chartPeriod}, (_, index) =>
      new Date(today - (chartPeriod - 1 - index) * dayLength).toISOString().slice(0, 10));
    const first = days[0];
    const daily = new Map(days.map(value => [value, {...emptyCounts}]));
    const totals = {...emptyCounts};
    for (const post of matching) {
      const counts = daily.get(post.day);
      if (!counts) continue;
      counts[post.sentiment] += 1;
      counts.total += 1;
      totals[post.sentiment] += 1;
      totals.total += 1;
    }

    if (!daily.has(selectedDay)) selectedDay = '';
    chartRange.textContent = `${date.format(new Date(first))} — ${date.format(new Date(last))}`;
    chartReset.hidden = !selectedDay && !filterByPeriod && selectedTone === 'total';
    const summary = selectedDay ? daily.get(selectedDay) : totals;
    for (const tile of chartTotals.querySelectorAll('button[data-tone]')) {
      const tone = tile.dataset.tone;
      tile.setAttribute('aria-pressed', String(tone === selectedTone));
      tile.querySelector('.news-stats-tile-count').textContent = number.format(summary[tone]);
    }

    const peak = Math.max(...[...daily.values()].map(counts => counts.total));
    const step = Math.max(1, Math.ceil(peak / 4));
    const scale = 4 * step;
    const axis = element('div', 'news-stats-axis');
    axis.setAttribute('aria-hidden', 'true');
    for (let tick = scale; tick >= 0; tick -= step) axis.append(element('span', '', number.format(tick)));

    const plot = element('div', 'news-stats-plot');
    const focusedDay = chart.contains(document.activeElement) ? document.activeElement.dataset.day : '';
    let focusedColumn;
    for (const [value, counts] of daily) {
      const column = element('button', 'news-stats-column');
      column.type = 'button';
      column.dataset.day = value;
      column.title = describeDay(value, counts);
      column.setAttribute('aria-label', column.title);
      column.setAttribute('aria-controls', list.id);
      column.setAttribute('aria-pressed', String(selectedDay === value));
      if (value === focusedDay) focusedColumn = column;
      const bar = element('span', 'news-stats-bar');
      bar.style.height = `${counts.total / scale * 100}%`;
      bar.setAttribute('aria-hidden', 'true');
      for (const tone of toneKeys) {
        if (!counts[tone]) continue;
        const segment = element('span', `news-stats-segment is-${tone}`);
        segment.style.flexGrow = counts[tone];
        bar.append(segment);
      }
      bar.append(element('span', 'news-stats-number', number.format(counts.total)));
      const label = element('time', 'news-stats-date', shortDay.format(new Date(value)));
      label.dateTime = value;
      column.append(bar, label);
      plot.append(column);
    }
    chart.dataset.period = chartPeriod;
    chart.style.setProperty('--days', chartPeriod);
    chart.replaceChildren(axis, plot);
    const detail = selectedDay || days.findLast(value => daily.get(value).total > 0) || last;
    chartDetail.textContent = describeDay(detail, daily.get(detail));
    if (revealRecent && chart.clientWidth) {
      chart.parentElement.scrollLeft = chart.scrollWidth;
      revealRecent = false;
    }
    focusedColumn?.focus({preventScroll: true});
    return {first, last};
  }

  function render() {
    if (!loaded) return;
    const topic = object.selectedOptions[0].dataset.topic;
    const text = normalize(search.value);
    const matching = posts.filter(post => (rink || !topic || post.topics.includes(topic))
      && (!text || post.searchText.includes(text)));
    chartPanel.hidden = false;
    const {first, last} = renderChart(matching);
    const filterByTone = selectedTone !== 'total';
    const found = matching.filter(post => {
      if (selectedDay && post.day !== selectedDay) return false;
      if ((filterByPeriod || filterByTone) && (post.day < first || post.day > last)) return false;
      return !filterByTone || post.sentiment === selectedTone;
    });
    const suffix = selectedDay ? ` · ${date.format(new Date(selectedDay))}` : '';
    count.textContent = found.length
      ? `Найдено публикаций: ${number.format(found.length)}${suffix}`
      : `По выбранным условиям публикаций нет.${suffix}`;
    list.replaceChildren(...found.slice(0, limit).map(postItem));
    list.hidden = found.length === 0;
    more.hidden = limit >= found.length;
  }

  async function fetchSnapshot(url) {
    const revision = Math.floor(Date.now() / 60_000);
    const response = await fetch(`${url}?v=${revision}`, {
      cache: 'no-store', signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error('Выгрузка недоступна.');
    const data = await response.json();
    if (!Array.isArray(data.posts)) throw new Error('Выгрузка недоступна.');
    return data;
  }

  async function load(refresh = false) {
    if ((loaded && !refresh) || loading) return;
    loading = true;
    if (!loaded) status.textContent = 'Загружаем публикации из мониторинга…';
    try {
      const data = await (rink ? rinkSections.loadMentions() :
        location.hostname === 'federegorov.github.io'
          ? fetchSnapshot(liveSnapshot).catch(() => fetchSnapshot(snapshot))
          : fetchSnapshot(snapshot));
      const rows = rink ? data.rinks[rink]?.instagram : data.posts;
      if (!Array.isArray(rows)) throw new Error('Выгрузка недоступна.');
      posts = rows.flatMap(post => {
        const timestamp = Date.parse(post.date);
        if (!publication.test(post.url) || !Number.isFinite(timestamp) || (!rink && !Array.isArray(post.topics))) return [];
        return [{
          ...post, timestamp, day: day.format(timestamp), searchText: normalize(post.description || ''),
          sentiment: Object.hasOwn(tones, post.sentiment) ? post.sentiment : 'neutral'
        }];
      });
      const updatedAt = Date.parse(data.updatedAt);
      status.dataset.snapshotAt = Number.isFinite(updatedAt) ? data.updatedAt : '';
      status.textContent = Number.isFinite(updatedAt)
        ? `Данные мониторинга на ${dateTime.format(updatedAt)} мск`
        : 'Данные мониторинга Instagram';
      if (rink) status.textContent += ' · последние 30 дней';
      loaded = true;
      render();
    } catch {
      if (loaded) return;
      status.textContent = 'Не удалось загрузить публикации Instagram.';
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'news-link-button';
      retry.textContent = 'Повторить';
      retry.addEventListener('click', () => load());
      status.append(' ', retry);
    } finally {
      loading = false;
    }
  }

  function showView() {
    const showInstagram = location.hash === '#instagram-mentions';
    visitorReviews.hidden = showInstagram;
    instagram.hidden = !showInstagram;
    for (const link of viewLinks) {
      if (link.hash === (showInstagram ? '#instagram-mentions' : '#visitor-reviews')) {
        link.setAttribute('aria-current', 'location');
      } else {
        link.removeAttribute('aria-current');
      }
    }
    for (const link of rinkTabs.querySelectorAll('a')) link.hash = location.hash;
    if (showInstagram) {
      if (loaded && revealRecent) render();
      else load();
    }
  }

  period.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const days = Number(button.value);
    revealRecent = revealRecent || days !== chartPeriod;
    chartPeriod = days;
    filterByPeriod = true;
    selectedDay = '';
    for (const option of period.querySelectorAll('button')) {
      option.setAttribute('aria-pressed', String(option === button));
    }
    limit = pageSize;
    render();
  });
  chart.addEventListener('click', event => {
    const date = event.target.closest('button[data-day]')?.dataset.day;
    if (!date) return;
    selectedDay = selectedDay === date ? '' : date;
    limit = pageSize;
    render();
  });
  chartTotals.addEventListener('click', event => {
    const tone = event.target.closest('button[data-tone]')?.dataset.tone;
    if (!tone) return;
    selectedTone = selectedTone === tone ? 'total' : tone;
    limit = pageSize;
    render();
  });
  chartReset.addEventListener('click', () => {
    selectedDay = '';
    selectedTone = 'total';
    filterByPeriod = false;
    limit = pageSize;
    render();
    period.querySelector('[aria-pressed="true"]').focus({preventScroll: true});
  });
  object.addEventListener('change', () => {
    const url = new URL(location.href);
    if (rink || object.value === 'rink') {
      url.searchParams.delete('rink');
      url.searchParams.delete('object');
      if (object.value === 'rink') url.searchParams.set('rink', 'luzhniki');
      else if (object.value !== 'all') url.searchParams.set('object', object.value);
      location.assign(url);
      return;
    }
    limit = pageSize;
    render();
  });
  search.addEventListener('input', () => {
    limit = pageSize;
    render();
  });
  more.addEventListener('click', () => {
    limit += pageSize;
    render();
  });
  for (const link of viewLinks) {
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (link.hash !== location.hash) history.pushState(null, '', link.hash);
      showView();
    });
  }
  window.addEventListener('hashchange', showView);
  showView();
  if (rink) setInterval(() => {
    if (!document.hidden && !instagram.hidden) void load(true);
  }, 5 * 60_000);
})();
