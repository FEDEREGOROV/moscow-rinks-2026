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

  function range() {
    const to = calendar.format(new Date());
    const from = new Date(Date.parse(to + 'T00:00:00Z') - 29 * 86400000).toISOString().slice(0, 10);
    return {from, to};
  }

  function periodRows(rows, {from, to}) {
    return rows.filter(row => {
      const timestamp = Date.parse(row.date);
      if (!Number.isFinite(timestamp) || timestamp > Date.now()) return false;
      const date = calendar.format(timestamp);
      return date >= from && date <= to;
    }).sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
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

  function dateRangeLabel(window) {
    return dateLabel.format(new Date(window.from)) + ' — ' + dateLabel.format(new Date(window.to)) + ' · 30 дней по Москве';
  }

  function loadingPane(title, window) {
    const panel = node('section', '', 'rink-profile-list');
    const heading = node('h3', title);
    const status = node('p', 'Загрузка…', 'rink-profile-note');
    status.setAttribute('role', 'status');
    panel.append(heading, node('p', dateRangeLabel(window), 'rink-profile-meta'), status);
    content.append(panel);
    return {panel, heading, status};
  }

  async function renderReviews(profile, rink, token) {
    const window = range();
    const reviews = loadingPane('Отзывы посетителей', window);
    const instagram = loadingPane('Публикации в Instagram', window);
    const [reviewResult, mentionResult] = await Promise.allSettled([fetchSnapshot(profile.reviews), fetchSnapshot('rink-mentions.json')]);
    if (token !== generation) return;
    if (reviewResult.status === 'fulfilled') {
      const rows = periodRows(reviewResult.value.reviews, window);
      reviews.heading.textContent += ' · ' + rows.length;
      reviews.status.remove();
      reviews.panel.append(links([['Карточка в Яндекс Картах', profile.yandex], ['Карточка в 2ГИС', profile.twoGis]]));
      paged(reviews.panel, rows, 'За этот период в доступной выгрузке отзывов нет.', review => {
        const provider = review.provider || 'yandex';
        return itemCard({title:review.author || 'Без имени', text:review.text, date:review.date, label:providers[provider],
          rating:Number.isInteger(review.rating) ? '★'.repeat(review.rating) + ' ' + review.rating + ' из 5' : '',
          href:review.url || (provider === '2gis' ? profile.twoGis : profile.yandex)});
      });
    } else {
      reviews.status.textContent = 'Не удалось загрузить сохранённые отзывы.';
    }
    if (mentionResult.status === 'fulfilled') {
      const rows = periodRows(mentionResult.value.rinks[rink].instagram, window);
      instagram.heading.textContent += ' · ' + rows.length;
      instagram.status.remove();
      paged(instagram.panel, rows, 'За этот период в мониторинге публикаций нет.', post =>
        itemCard({title:post.source || 'Публикация Instagram', text:post.description, date:post.date, label:'Instagram', href:post.url}));
    } else {
      instagram.status.textContent = 'Не удалось загрузить публикации Instagram.';
    }
  }

  async function renderNews(rink, token) {
    const window = range();
    const news = loadingPane('СМИ и сайты из раздела «Новости»', window);
    try {
      const snapshot = await fetchSnapshot('rink-mentions.json');
      if (token !== generation) return;
      const rows = periodRows(snapshot.rinks[rink].news, window);
      news.heading.textContent += ' · ' + rows.length;
      news.status.remove();
      paged(news.panel, rows, 'За этот период в ленте СМИ публикаций нет.', article =>
        itemCard({title:article.title, label:article.source, date:article.date, href:article.url}));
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
