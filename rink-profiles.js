(() => {
  const root = document.getElementById('rink-profiles');
  const card = document.getElementById('rink-profile');
  const name = document.getElementById('rink-profile-name');
  const subnav = document.getElementById('rink-profile-subnav');
  const content = document.getElementById('rink-profile-content');
  const rinkLinks = [...root.querySelectorAll('.rink-profile-nav a')];
  const views = {overview:'О катке и тарифы', offers:'Акции', reviews:'Отзывы и Instagram', news:'Новости', analytics:'Аналитика'};
  const providers = {yandex:'Яндекс Карты', '2gis':'2ГИС'};
  const platforms = {all:'Все площадки', sites:'СМИ и сайты', Telegram:'Telegram', VK:'VK', MAX:'MAX', Instagram:'Instagram'};
  const newsMetrics = {views:'Просмотры', forwards:'Репосты', reactions:'Реакции', comments:'Комментарии'};
  const cached = new Map();
  const calendar = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Moscow'});
  const dateLabel = new Intl.DateTimeFormat('ru-RU', {day:'numeric', month:'long', timeZone:'Europe/Moscow'});
  const shortDay = new Intl.DateTimeFormat('ru-RU', {day:'2-digit', month:'2-digit', timeZone:'Europe/Moscow'});
  const snapshotDate = new Intl.DateTimeFormat('ru-RU', {day:'numeric', month:'long', hour:'2-digit', minute:'2-digit', timeZone:'Europe/Moscow'});
  const number = new Intl.NumberFormat('ru-RU');
  const dayLength = 86400000;
  const refreshDelay = 60000;
  const ratingLabels = {negative:'Негативные · 1–3 ★', neutral:'Без оценки', positive:'Положительные · 4–5 ★'};
  const toneLabels = {negative:'Негативные', neutral:'Нейтральные', positive:'Позитивные'};
  let generation = 0;
  let analyticsObserver;
  let mentionTimer;
  let mentionRequest;
  let mentionRequestAt = 0;
  let latestMentions;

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

  function fetchMentions() {
    const now = Date.now();
    if (mentionRequest && now - mentionRequestAt < refreshDelay) return mentionRequest;
    mentionRequestAt = now;
    const read = async path => {
      const response = await fetch(path, {cache:'no-cache'});
      if (!response.ok) throw Error('HTTP ' + response.status);
      return response.json();
    };
    const load = async base => {
      const query = '?t=' + Math.floor(now / refreshDelay);
      const version = await read(base + 'news-version.json' + query);
      if (latestMentions?.updatedAt === version.updatedAt) return latestMentions;
      const snapshot = await read(base + 'rink-mentions.json?v=' + encodeURIComponent(version.updatedAt));
      if (!snapshot.rinks || !Number.isFinite(Date.parse(snapshot.updatedAt))) throw Error('Неверный формат ленты');
      if (Date.parse(snapshot.updatedAt) < Date.parse(version.updatedAt)) throw Error('Выгрузка ещё публикуется');
      if (!latestMentions || Date.parse(snapshot.updatedAt) >= Date.parse(latestMentions.updatedAt)) latestMentions = snapshot;
      return latestMentions;
    };
    const raw = 'https://raw.githubusercontent.com/FEDEREGOROV/moscow-rinks-2026/main/';
    mentionRequest = location.hostname === 'federegorov.github.io' ? load(raw).catch(() => load('')) : load('');
    return mentionRequest;
  }

  function watchMentions(token, onSnapshot, onFailure) {
    let updated = -Infinity;
    async function refresh() {
      try {
        const snapshot = await fetchMentions();
        const timestamp = Date.parse(snapshot.updatedAt);
        if (token !== generation || timestamp <= updated) return;
        onSnapshot(snapshot);
        updated = timestamp;
      } catch {
        if (token === generation && updated === -Infinity) onFailure();
      }
    }
    void refresh();
    mentionTimer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, refreshDelay);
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

  function itemCard({title, text, label, date, href, rating, linkLabel = 'Открыть источник'}) {
    const article = node('article', '', 'rink-profile-item');
    const heading = node('h4');
    heading.append(href && !text ? external(title, href) : node('span', title));
    const info = node('p', [label, rating, date && dateLabel.format(new Date(date))].filter(Boolean).join(' · '), 'rink-profile-meta');
    article.append(heading);
    if (info.textContent) article.append(info);
    if (text) article.append(node('p', text, 'rink-profile-text'));
    if (href && text) article.append(external(linkLabel, href));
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

  function loadingPane(title, host = content) {
    const panel = node('section', '', 'rink-profile-list');
    const heading = node('h3', title);
    const status = node('p', 'Загрузка…', 'rink-profile-note');
    status.setAttribute('role', 'status');
    panel.append(heading, status);
    host.append(panel);
    return {panel, heading, status};
  }

  function markPressed(button, active) {
    button.setAttribute('aria-pressed', String(active));
  }

  function reviewSwitches(label, choices, onSelect) {
    const group = node('div', '', 'news-views rink-profile-review-switches');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    let active;
    for (const [key, title, controls] of choices) {
      const button = node('button', title);
      button.type = 'button';
      button.setAttribute('aria-controls', controls);
      active ||= button;
      markPressed(button, button === active);
      button.addEventListener('click', () => {
        if (button === active) return;
        markPressed(active, false);
        active = button;
        markPressed(active, true);
        onSelect(key);
      });
      group.append(button);
    }
    return group;
  }

  function renderDailyFeed({panel, heading, status}, rows, {
    id, totalLabel, labels, category, empty, renderItem, updatedAt, periodOptions = [7, 14, 30], byPlatform = false
  }) {
    const categories = Object.keys(labels);
    let records, today;
    const section = node('section', '', 'news-stats');
    const header = node('div', '', 'news-stats-header');
    const headingBlock = node('div');
    const range = node('div', '', 'news-stats-range');
    const rangeText = node('p');
    const reset = node('button', 'Сбросить фильтры', 'news-link-button');
    const period = node('div', '', 'news-stats-period');
    const periods = node('div', '', 'news-stats-period-buttons');
    const totals = node('div', '', 'news-stats-totals');
    const sources = node('div', '', 'news-stats-period-buttons rink-profile-platforms');
    const freshness = node('p', '', 'rink-profile-meta');
    const viewport = node('div', '', 'news-stats-viewport');
    const chart = node('div', '', 'news-stats-chart');
    const detail = node('p', '', 'news-stats-detail');
    const count = node('p', '', 'rink-profile-chart-results');
    const list = node('div');
    let days = 30;
    let selectedDay = '';
    let selectedCategory = 'total';
    let selectedPlatform = 'all';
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
    section.append(header);
    if (byPlatform) {
      sources.setAttribute('role', 'group');
      sources.setAttribute('aria-label', 'Площадки');
      section.append(sources, freshness);
    }
    section.append(totals, viewport, detail);
    status.remove();
    panel.prepend(section);
    panel.append(count, list);

    const periodButtons = periodOptions.map(value => {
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

    const platformButtons = byPlatform ? Object.entries(platforms).map(([key, label]) => {
      const button = node('button', label);
      button.type = 'button';
      button.setAttribute('aria-controls', list.id);
      button.addEventListener('click', () => {
        selectedPlatform = key;
        render();
      });
      sources.append(button);
      return [key, button];
    }) : [];

    const tiles = Object.entries({total:totalLabel, ...labels}).map(([key, label]) => {
      const button = node('button', '', 'news-stats-tile');
      const title = node('span', '', 'news-stats-tile-label');
      const amount = node('span', '', 'news-stats-tile-count');
      button.type = 'button';
      button.setAttribute('aria-controls', list.id);
      if (key !== 'total') title.append(node('span', '', 'news-stats-key is-' + key));
      title.append(label);
      button.append(title, amount);
      const metrics = node('span', '', 'news-stats-engagement news-stats-metric-list');
      if (byPlatform) button.append(metrics);
      button.addEventListener('click', () => {
        selectedCategory = selectedCategory === key ? 'total' : key;
        render();
      });
      totals.append(button);
      return {key, button, amount, metrics};
    });

    reset.addEventListener('click', () => {
      days = 30;
      selectedDay = '';
      selectedCategory = 'total';
      selectedPlatform = 'all';
      render();
      periodButtons.find(([value]) => value === days)[1].focus({preventScroll:true});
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
      if (selectedDay && !daily.has(selectedDay)) selectedDay = '';
      const inPeriod = records.filter(record => daily.has(record.day) &&
        (selectedPlatform === 'all' || selectedPlatform === record.row.platform));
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
      reset.hidden = !selectedDay && selectedCategory === 'total' && selectedPlatform === 'all' && days === 30;
      for (const [value, button] of periodButtons) markPressed(button, value === days);
      for (const [key, button] of platformButtons) markPressed(button, key === selectedPlatform);
      for (const {key, button, amount, metrics} of tiles) {
        markPressed(button, key === selectedCategory);
        amount.textContent = number.format(summary[key]);
        if (byPlatform) {
          renderMetrics(metrics, key === 'total' ? selectedDates : selectedDates.filter(row => row.category === key));
        }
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
      const detailDay = selectedDay || dates.at(-1);
      detail.textContent = describe(detailDay, daily.get(detailDay));
      count.textContent = 'В списке ' + number.format(visible.length);
      list.replaceChildren();
      paged(list, visible.map(record => record.row), empty, renderItem);
    }

    function replaceRows(newRows, snapshotAt, {clearDay = false} = {}) {
      const now = Date.now();
      today = Date.parse(calendar.format(snapshotAt ? new Date(snapshotAt) : now));
      if (clearDay) selectedDay = '';
      if (byPlatform && snapshotAt) freshness.textContent = 'Сбор ' + snapshotDate.format(new Date(snapshotAt)) + ' МСК';
      records = newRows.flatMap(row => {
        const timestamp = Date.parse(row.date);
        if (!Number.isFinite(timestamp) || (!snapshotAt && timestamp > now)) return [];
        return [{row, timestamp, day:calendar.format(timestamp), category:category(row)}];
      }).sort((a, b) => b.timestamp - a.timestamp);
      render();
    }
    replaceRows(rows, updatedAt);
    return replaceRows;
  }

  function renderMetrics(metrics, records) {
    metrics.replaceChildren(...Object.entries(newsMetrics).map(([key, label]) => {
      let sum = 0;
      let measured = 0;
      for (const {row} of records) {
        const value = row.engagement?.[key];
        if (!Number.isFinite(value) || value < 0) continue;
        sum += value;
        measured++;
      }
      const line = node('span', '', 'news-stats-metric');
      line.dataset.metric = key;
      const value = node('span', measured ? number.format(sum) : '—', 'news-stats-metric-amount');
      const coverage = measured ? `Данные по ${number.format(measured)} из ${number.format(records.length)} публикаций` : 'Нет данных';
      value.title = coverage;
      value.setAttribute('aria-label', value.textContent + ' · ' + coverage);
      line.append(node('span', label, 'news-stats-metric-label'), value);
      return line;
    }));
  }

  function publicationCategory(row) {
    return Object.hasOwn(toneLabels, row.sentiment) ? row.sentiment : 'neutral';
  }

  async function renderReviews(profile, rink, token) {
    const visitor = node('div');
    visitor.id = 'rink-visitor-reviews';
    const reviews = loadingPane('Отзывы по дням', visitor);
    reviews.panel.id = 'rink-review-results';
    const social = node('div');
    social.id = 'rink-instagram-mentions';
    social.hidden = true;
    const instagram = loadingPane('Публикации по дням · Instagram', social);
    const providerUrls = {yandex:profile.yandex, '2gis':profile.twoGis};
    const providerLinks = node('div');
    let provider = 'all';
    let selectReviews;
    let instagramStarted = false;

    const viewSwitches = reviewSwitches('Отзывы и публикации', [
      ['reviews', 'Отзывы посетителей', visitor.id],
      ['instagram', 'Instagram', social.id],
    ], key => {
      const showInstagram = key === 'instagram';
      visitor.hidden = showInstagram;
      social.hidden = !showInstagram;
      if (showInstagram && !instagramStarted) {
        instagramStarted = true;
        let updateInstagram;
        watchMentions(token, snapshot => {
          const posts = snapshot.rinks[rink].instagram;
          if (updateInstagram) {
            updateInstagram(posts, snapshot.updatedAt);
            return;
          }
          updateInstagram = renderDailyFeed(instagram, posts, {
            id:'rink-daily-instagram', totalLabel:'Всего публикаций', labels:toneLabels, category:publicationCategory,
            empty:'По выбранным условиям публикаций в Instagram нет.', updatedAt:snapshot.updatedAt,
            renderItem:post => itemCard({title:post.source || 'Публикация Instagram', text:post.description, date:post.date,
              label:'Instagram', href:post.url, linkLabel:'Открыть публикацию в Instagram'}),
          });
        }, () => {
          instagram.status.textContent = 'Не удалось загрузить публикации Instagram.';
        });
      }
    });
    const sourceSwitches = reviewSwitches('Источник отзывов',
      Object.entries({all:'Все', ...providers}).map(([key, title]) => [key, title, reviews.panel.id]), key => {
        provider = key;
        selectReviews?.();
      });
    visitor.prepend(sourceSwitches);
    content.append(viewSwitches, visitor, social);

    try {
      const snapshot = await fetchSnapshot(profile.reviews);
      if (token !== generation) return;
      const currentReviews = () => provider === 'all' ? snapshot.reviews :
        snapshot.reviews.filter(row => (row.provider || 'yandex') === provider);
      const updateReviews = renderDailyFeed(reviews, currentReviews(), {
        id:'rink-daily-reviews', totalLabel:'Всего отзывов', labels:ratingLabels,
        category:row => Number.isInteger(row.rating) ? (row.rating >= 4 ? 'positive' : 'negative') : 'neutral',
        periodOptions:rink === 'luzhniki' ? [7, 14, 30, 90] : [7, 14, 30],
        empty:'По выбранным условиям сохранённых отзывов нет.',
        renderItem(review) {
          const source = review.provider || 'yandex';
          return itemCard({title:review.author || 'Без имени', text:review.text, date:review.date, label:providers[source],
            rating:Number.isInteger(review.rating) ? '★'.repeat(review.rating) + ' ' + review.rating + ' из 5' : '',
            href:review.url || providerUrls[source]});
        },
      });
      function showProviderLinks() {
        const selected = Object.entries(providerUrls).filter(([key]) => provider === 'all' || provider === key);
        providerLinks.replaceChildren(links(selected.map(([key, url]) =>
          [key === 'yandex' ? 'Открыть в Яндекс Картах' : 'Открыть в 2ГИС', url])));
      }
      showProviderLinks();
      reviews.panel.append(providerLinks);
      selectReviews = () => {
        updateReviews(currentReviews(), undefined, {clearDay:true});
        showProviderLinks();
      };
    } catch {
      if (token === generation) reviews.status.textContent = 'Не удалось загрузить сохранённые отзывы.';
    }
  }

  function renderNews(rink, token) {
    const news = loadingPane('Публикации по дням');
    let updateNews;
    watchMentions(token, snapshot => {
      const rows = snapshot.rinks[rink].news;
      if (updateNews) {
        updateNews(rows, snapshot.updatedAt);
        return;
      }
      updateNews = renderDailyFeed(news, rows, {
        id:'rink-daily-news', totalLabel:'Всего новостей', labels:toneLabels, category:publicationCategory,
        empty:'По выбранным условиям публикаций нет.', updatedAt:snapshot.updatedAt, byPlatform:true,
        renderItem(article) {
          const label = [platforms[article.platform], article.source].filter(Boolean).join(' · ');
          if (article.platform === 'Instagram') {
            return itemCard({title:article.source || 'Публикация Instagram', label:'Instagram', date:article.date,
              text:article.description || article.title, href:article.url, linkLabel:'Открыть публикацию в Instagram'});
          }
          return itemCard({title:article.title, label, date:article.date, href:article.url});
        }
      });
      const all = node('a', 'Открыть общую ленту новостей');
      all.href = rink === 'luzhniki' ? 'news.html?subtopic=rinks' : 'news-rinks.html';
      news.panel.append(all);
    }, () => {
      news.status.textContent = 'Не удалось загрузить ленту новостей.';
    });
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
    clearInterval(mentionTimer);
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
    if (view === 'news') renderNews(rink, token);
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
