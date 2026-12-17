(() => {
  const root = document.getElementById('rink-profiles');
  const card = document.getElementById('rink-profile');
  const name = document.getElementById('rink-profile-name');
  const subnav = document.getElementById('rink-profile-subnav');
  const content = document.getElementById('rink-profile-content');
  const rinkLinks = [...root.querySelectorAll('.rink-profile-nav a')];
  const views = {overview:'О катке и тарифы', offers:'Акции', reviews:'Отзывы и Instagram', news:'Новости', analytics:'Аналитика'};
  const providers = {yandex:'Яндекс Карты', '2gis':'2ГИС'};
  const cached = new Map();
  const calendar = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Moscow'});
  const dateLabel = new Intl.DateTimeFormat('ru-RU', {day:'numeric', month:'long', timeZone:'Europe/Moscow'});
  const shortDay = new Intl.DateTimeFormat('ru-RU', {day:'2-digit', month:'2-digit', timeZone:'Europe/Moscow'});
  const number = new Intl.NumberFormat('ru-RU');
  const dayLength = 86400000;
  const ratingLabels = {negative:'Негативные · 1–3 ★', neutral:'Без оценки', positive:'Положительные · 4–5 ★'};
  const toneLabels = {negative:'Негативные', neutral:'Нейтральные', positive:'Позитивные'};
  let generation = 0;
  let analyticsObserver;

  function node(tag, value = '', className = '') {
    const element = document.createElement(tag);
    if (value) element.textContent = value;
    if (className) element.className = className;
    return element;
  }

  function external(label, value) {
    try {
      const url = new URL(value);
      if (!['https:', 'http:'].includes(url.protocol)) return node('span', label);
      const a = node('a', label);
      a.href = url.href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      return a;
    } catch {
      return node('span', label);
    }
  }

  function navigation(rink, view = 'overview') {
    const params = new URLSearchParams({rink});
    if (view !== 'overview') params.set('view', view);
    return '?' + params + '#rink-profiles';
  }

  function fetchSnapshot(path) {
    if (!cached.has(path)) {
      cached.set(path, fetch(path, {cache:'no-cache'}).then(response => {
        if (!response.ok) throw Error('HTTP ' + response.status);
        return response.json();
      }).catch(error => {
        cached.delete(path);
        throw error;
      }));
    }
    return cached.get(path);
  }

  function dataList(rows) {
    const list = node('dl', '', 'rink-profile-facts');
    for (const [label, value] of rows) {
      const item = node('div');
      item.append(node('dt', label), node('dd', value));
      list.append(item);
    }
    return list;
  }

  function links(items) {
    const row = node('div', '', 'rink-profile-links');
    row.append(...items.map(([label, value]) => external(label, value)));
    return row;
  }

  function renderOverview(profile) {
    const rink = rinks.find(item => item.name === profile.name);
    const facts = dataList([
      ['Статус', profile.status || rink.status],
      ['Адрес', rink.address],
      ['Расписание', rink.hours],
    ]);
    const extra = node('ul', '', 'rink-profile-details');
    extra.append(...rink.facts.map(value => node('li', value)));
    const tariffs = profile.tariffs || [...rink.tariffs.map(([label, value]) => [label, profile.tariffOverrides?.[label] || value]), ...(profile.extraTariffs || [])];
    content.append(facts, node('h3', 'Тарифы сезона 2026/27'), dataList(tariffs));
    if (profile.name === 'ГУМ-каток') content.insertAdjacentHTML('beforeend', gumTariffsHtml());
    if (profile.scheduleNote) content.append(node('p', profile.scheduleNote, 'rink-profile-note'));
    content.append(node('h3', 'Условия посещения'), extra,
      node('h3', 'Официальные источники'), links([['Сайт катка', rink.source], ...profile.links, ...(rink.moreSources || []), ...rink.socials]));
  }

  function itemCard({title, text, label, date, href, rating}) {
    const article = node('article', '', 'rink-profile-item');
    const heading = node('h4');
    heading.append(href && !text ? external(title, href) : node('span', title));
    const info = node('p', [label, rating, date && dateLabel.format(new Date(date))].filter(Boolean).join(' · '), 'rink-profile-meta');
    article.append(heading);
    if (info.textContent) article.append(info);
    if (text) article.append(node('p', text, 'rink-profile-text'));
    if (href && text) article.append(external(label === 'Instagram' ? 'Открыть публикацию в Instagram' : 'Открыть источник', href));
    return article;
  }

  function paged(host, rows, empty, renderItem) {
    if (!rows.length) {
      host.append(node('p', empty, 'rink-profile-note'));
      return;
    }
    const list = node('div', '', 'rink-profile-feed');
    const more = node('button', 'Показать ещё', 'rink-profile-more');
    more.type = 'button';
    let offset = 0;
    function showNext() {
      list.append(...rows.slice(offset, offset + 15).map(renderItem));
      offset += 15;
      more.hidden = offset >= rows.length;
    }
    more.addEventListener('click', showNext);
    host.append(list, more);
    showNext();
  }

  function renderOffers(profile) {
    const saved = promotions.filter(promotion => promotion.rink === profile.name);
    const current = [...(profile.offers || []), ...saved.filter(promotion => promotion.season === '2026/27')];
    const archive = saved.filter(promotion => promotion.season !== '2026/27');
    const cardFor = offer => itemCard({title:offer.title, label:[offer.season, offer.period, offer.benefit].filter(Boolean).join(' · '),
      text:offer.terms, href:offer.source});
    content.append(node('h3', 'Предложения сезона 2026/27'));
    paged(content, current, 'В каталоге пока нет предложений этого катка.', cardFor);
    if (archive.length) {
      const details = node('details', '', 'rink-profile-archive');
      details.append(node('summary', 'Предложения прошлых сезонов'));
      paged(details, archive, '', cardFor);
      content.append(details);
    }
  }

  function loadingPane(title) {
    const panel = node('section', '', 'rink-profile-list');
    const heading = node('h3', title);
    const status = node('p', 'Загрузка…', 'rink-profile-note');
    status.setAttribute('role', 'status');
    panel.append(heading, status);
    content.append(panel);
    return {panel, heading, status};
  }

  function markPressed(button, active) {
    button.setAttribute('aria-pressed', String(active));
  }

  function renderDailyFeed({panel, heading, status}, rows, {id, totalLabel, labels, category, empty, renderItem}) {
    const now = Date.now();
    const today = Date.parse(calendar.format(now));
    const categories = Object.keys(labels);
    const records = rows.flatMap(row => {
      const timestamp = Date.parse(row.date);
      if (!Number.isFinite(timestamp) || timestamp > now) return [];
      return [{row, timestamp, day:calendar.format(timestamp), category:category(row)}];
    }).sort((a, b) => b.timestamp - a.timestamp);
    const section = node('section', '', 'news-stats');
    const header = node('div', '', 'news-stats-header');
    const headingBlock = node('div');
    const range = node('div', '', 'news-stats-range');
    const rangeText = node('p');
    const reset = node('button', 'Сбросить фильтры', 'news-link-button');
    const period = node('div', '', 'news-stats-period');
    const periods = node('div', '', 'news-stats-period-buttons');
    const totals = node('div', '', 'news-stats-totals');
    const viewport = node('div', '', 'news-stats-viewport');
    const chart = node('div', '', 'news-stats-chart');
    const detail = node('p', '', 'news-stats-detail');
    const count = node('p', '', 'rink-profile-chart-results');
    const list = node('div');
    let days = 30;
    let selectedDay = '';
    let selectedCategory = 'total';
    list.id = id + '-list';
    heading.id = id + '-title';
    section.setAttribute('aria-labelledby', heading.id);
    reset.type = 'button';
    periods.setAttribute('role', 'group');
    periods.setAttribute('aria-label', 'Период графика');
    totals.setAttribute('role', 'group');
    totals.setAttribute('aria-label', 'Фильтр по категориям');
    viewport.tabIndex = 0;
    viewport.setAttribute('role', 'region');
    viewport.setAttribute('aria-label', heading.textContent);
    detail.setAttribute('role', 'status');
    range.append(rangeText, reset);
    headingBlock.append(heading, range);
    period.append(node('span', 'Период графика'), periods);
    header.append(headingBlock, period);
    viewport.append(chart);
    section.append(header, totals, viewport, detail);
    status.remove();
    panel.prepend(section);
    panel.append(count, list);

    const periodButtons = [7, 14, 30].map(value => {
      const button = node('button', value + ' дн.');
      button.type = 'button';
      button.setAttribute('aria-controls', list.id);
      button.addEventListener('click', () => {
        days = value;
        selectedDay = '';
        render();
      });
      periods.append(button);
      return [value, button];
    });

    const tiles = Object.entries({total:totalLabel, ...labels}).map(([key, label]) => {
      const button = node('button', '', 'news-stats-tile');
      const title = node('span', '', 'news-stats-tile-label');
      const amount = node('span', '', 'news-stats-tile-count');
      button.type = 'button';
      button.setAttribute('aria-controls', list.id);
      if (key !== 'total') title.append(node('span', '', 'news-stats-key is-' + key));
      title.append(label);
      button.append(title, amount);
      button.addEventListener('click', () => {
        selectedCategory = selectedCategory === key ? 'total' : key;
        render();
      });
      totals.append(button);
      return {key, button, amount};
    });

    reset.addEventListener('click', () => {
      days = 30;
      selectedDay = '';
      selectedCategory = 'total';
      render();
      periodButtons.at(-1)[1].focus({preventScroll:true});
    });

    const dayText = day => dateLabel.format(new Date(day));
    const describe = (day, counts) => [dayText(day), 'Всего ' + number.format(counts.total),
      ...categories.map(key => labels[key] + ' ' + number.format(counts[key]))].join(' · ');

    function render() {
      const emptyCounts = {total:0, negative:0, neutral:0, positive:0};
      const daily = new Map(Array.from({length:days}, (_, index) => {
        const day = new Date(today - (days - 1 - index) * dayLength).toISOString().slice(0, 10);
        return [day, {...emptyCounts}];
      }));
      const dates = [...daily.keys()];
      const inPeriod = records.filter(record => daily.has(record.day));
      for (const record of inPeriod) {
        const counts = daily.get(record.day);
        counts[record.category]++;
        counts.total++;
      }

      const selectedDates = selectedDay ? inPeriod.filter(record => record.day === selectedDay) : inPeriod;
      const summary = {...emptyCounts, total:selectedDates.length};
      for (const record of selectedDates) summary[record.category]++;
      const visible = selectedDates.filter(record => selectedCategory === 'total' || record.category === selectedCategory);
      rangeText.textContent = dayText(dates[0]) + ' — ' + dayText(dates.at(-1)) + ' · Москва';
      reset.hidden = !selectedDay && selectedCategory === 'total' && days === 30;
      for (const [value, button] of periodButtons) markPressed(button, value === days);
      for (const {key, button, amount} of tiles) {
        markPressed(button, key === selectedCategory);
        amount.textContent = number.format(summary[key]);
      }

      const firstDraw = chart.dataset.period !== String(days);
      const activeDay = chart.contains(document.activeElement) ? document.activeElement.dataset.day : '';
      const scrollLeft = viewport.scrollLeft;
      const step = Math.max(1, Math.ceil(Math.max(...Array.from(daily.values(), counts => counts.total)) / 4));
      const scale = 4 * step;
      const axis = node('div', '', 'news-stats-axis');
      axis.setAttribute('aria-hidden', 'true');
      for (let tick = scale; tick >= 0; tick -= step) axis.append(node('span', number.format(tick)));
      const plot = node('div', '', 'news-stats-plot');
      let activeColumn;
      for (const [day, counts] of daily) {
        const column = node('button', '', 'news-stats-column');
        column.type = 'button';
        column.dataset.day = day;
        column.title = describe(day, counts);
        column.setAttribute('aria-label', column.title);
        column.setAttribute('aria-controls', list.id);
        markPressed(column, selectedDay === day);
        column.addEventListener('click', () => {
          selectedDay = selectedDay === day ? '' : day;
          render();
        });
        if (day === activeDay) activeColumn = column;
        const bar = node('span', '', 'news-stats-bar');
        bar.style.height = (counts.total / scale * 100) + '%';
        bar.setAttribute('aria-hidden', 'true');
        for (const key of categories) {
          if (!counts[key]) continue;
          const segment = node('span', '', 'news-stats-segment is-' + key);
          segment.style.flexGrow = counts[key];
          bar.append(segment);
        }
        bar.append(node('span', number.format(counts.total), 'news-stats-number'));
        const date = node('time', shortDay.format(new Date(day)), 'news-stats-date');
        date.dateTime = day;
        column.append(bar, date);
        plot.append(column);
      }
      chart.dataset.period = String(days);
      chart.style.setProperty('--days', days);
      chart.replaceChildren(axis, plot);
      viewport.scrollLeft = firstDraw ? chart.scrollWidth : scrollLeft;
      activeColumn?.focus({preventScroll:true});
      const detailDay = selectedDay || dates.findLast(day => daily.get(day).total) || dates.at(-1);
      detail.textContent = describe(detailDay, daily.get(detailDay));
      count.textContent = 'В списке ' + number.format(visible.length);
      list.replaceChildren();
      paged(list, visible.map(record => record.row), empty, renderItem);
    }

    render();
  }

  function publicationCategory(row) {
    return Object.hasOwn(toneLabels, row.sentiment) ? row.sentiment : 'neutral';
  }

  async function renderReviews(profile, rink, token) {
    const reviews = loadingPane('Отзывы по дням');
    const instagram = loadingPane('Публикации по дням · Instagram');
    const [reviewResult, mentionResult] = await Promise.allSettled([fetchSnapshot(profile.reviews), fetchSnapshot('rink-mentions.json')]);
    if (token !== generation) return;
    if (reviewResult.status === 'fulfilled') {
      reviews.panel.append(links([['Карточка в Яндекс Картах', profile.yandex], ['Карточка в 2ГИС', profile.twoGis]]));
      renderDailyFeed(reviews, reviewResult.value.reviews, {
        id:'rink-daily-reviews', totalLabel:'Всего отзывов', labels:ratingLabels,
        category:row => Number.isInteger(row.rating) ? (row.rating >= 4 ? 'positive' : 'negative') : 'neutral',
        empty:'По выбранным условиям отзывов нет.',
        renderItem(review) {
          const provider = review.provider || 'yandex';
          return itemCard({title:review.author || 'Без имени', text:review.text, date:review.date, label:providers[provider],
            rating:Number.isInteger(review.rating) ? '★'.repeat(review.rating) + ' ' + review.rating + ' из 5' : '',
            href:review.url || (provider === '2gis' ? profile.twoGis : profile.yandex)});
        }
      });
    } else {
      reviews.status.textContent = 'Не удалось загрузить сохранённые отзывы.';
    }
    if (mentionResult.status === 'fulfilled') {
      renderDailyFeed(instagram, mentionResult.value.rinks[rink].instagram, {
        id:'rink-daily-instagram', totalLabel:'Всего публикаций', labels:toneLabels, category:publicationCategory,
        empty:'По выбранным условиям публикаций в Instagram нет.',
        renderItem:post => itemCard({title:post.source || 'Публикация Instagram', text:post.description, date:post.date,
          label:'Instagram', href:post.url}),
      });
    } else {
      instagram.status.textContent = 'Не удалось загрузить публикации Instagram.';
    }
  }

  async function renderNews(rink, token) {
    const news = loadingPane('Публикации по дням · СМИ и сайты');
    try {
      const snapshot = await fetchSnapshot('rink-mentions.json');
      if (token !== generation) return;
      renderDailyFeed(news, snapshot.rinks[rink].news, {
        id:'rink-daily-news', totalLabel:'Всего новостей', labels:toneLabels, category:publicationCategory,
        empty:'По выбранным условиям в ленте СМИ публикаций нет.',
        renderItem:article => itemCard({title:article.title, label:article.source, date:article.date, href:article.url}),
      });
      const all = node('a', 'Открыть общую ленту новостей');
      all.href = 'news-rinks.html';
      news.panel.append(all);
    } catch {
      if (token === generation) news.status.textContent = 'Не удалось открыть сохранённую ленту СМИ.';
    }
  }

  function renderAnalytics(token) {
    const frame = node('iframe', '', 'rink-profile-analytics');
    frame.title = 'Яндекс Метрика катка «Лужники»';
    frame.addEventListener('load', () => {
      if (token !== generation) return;
      const main = frame.contentDocument?.getElementById('metrica');
      if (!main) return;
      analyticsObserver = new ResizeObserver(() => {
        frame.style.height = Math.ceil(main.getBoundingClientRect().height + 32) + 'px';
      });
      analyticsObserver.observe(main);
    });
    frame.src = 'rinks-metrica.html?embed=rink';
    const full = node('a', 'Открыть аналитику отдельно');
    full.href = 'rinks-metrica.html';
    content.append(full, frame);
  }

  function render() {
    const token = ++generation;
    analyticsObserver?.disconnect();
    analyticsObserver = null;
    const query = new URLSearchParams(location.search);
    const rink = query.get('rink') || '';
    const selected = Object.hasOwn(rinkProfiles, rink) ? rinkProfiles[rink] : null;
    for (const a of rinkLinks) {
      if (a.dataset.rink === rink) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    card.hidden = !selected;
    content.replaceChildren();
    if (!selected) return;
    const allowed = Object.keys(views).filter(view => view !== 'analytics' || rink === 'luzhniki');
    const requestedView = query.get('view');
    const view = allowed.includes(requestedView) ? requestedView : 'overview';
    name.textContent = selected.name;
    subnav.replaceChildren(...allowed.map(key => {
      const a = node('a', views[key]);
      a.href = navigation(rink, key);
      a.dataset.view = key;
      if (key === view) a.setAttribute('aria-current', 'page');
      return a;
    }));
    if (view === 'overview') renderOverview(selected);
    if (view === 'offers') renderOffers(selected);
    if (view === 'reviews') void renderReviews(selected, rink, token);
    if (view === 'news') void renderNews(rink, token);
    if (view === 'analytics') renderAnalytics(token);
  }

  root.addEventListener('click', event => {
    const anchor = event.target.closest('a[data-rink], a[data-view]');
    if (!anchor || event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    if (anchor.href !== location.href) history.pushState(null, '', anchor.href);
    render();
    if (anchor.dataset.rink === '') {
      root.scrollIntoView();
      rinkLinks[0].focus({preventScroll:true});
    } else if (anchor.dataset.view) {
      subnav.querySelector('[aria-current]').focus({preventScroll:true});
    }
  });
  window.addEventListener('popstate', render);
  render();
})();
