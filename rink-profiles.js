(() => {
  const root = document.getElementById('rink-profiles');
  const card = document.getElementById('rink-profile');
  const name = document.getElementById('rink-profile-name');
  const subnav = document.getElementById('rink-profile-subnav');
  const content = document.getElementById('rink-profile-content');
  const rinkLinks = [...root.querySelectorAll('.rink-profile-nav a')];
  const views = {overview:'О катке и тарифы', offers:'Акции', reviews:'Отзывы и Instagram', news:'Новости', analytics:'Аналитика'};
  const dateLabel = new Intl.DateTimeFormat('ru-RU', {day:'numeric', month:'long', timeZone:'Europe/Moscow'});
  let generation = 0;
  let embeddedObserver;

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

  function embedSection(url, title, mainId, token) {
    const full = node('a', 'Открыть в разделе «' + title + '»');
    full.href = url;
    const frame = node('iframe', '', 'rink-profile-analytics');
    frame.title = title;
    frame.addEventListener('load', () => {
      if (token !== generation) return;
      const main = frame.contentDocument?.getElementById(mainId);
      if (!main) return;
      embeddedObserver?.disconnect();
      embeddedObserver = new ResizeObserver(() => {
        frame.style.height = Math.ceil(main.getBoundingClientRect().height + 32) + 'px';
      });
      embeddedObserver.observe(main);
    });
    const embeddedUrl = new URL(url, location.href);
    embeddedUrl.searchParams.set('embed', 'rink');
    frame.src = embeddedUrl.href;
    content.append(full, frame);
  }

  function render() {
    const token = ++generation;
    embeddedObserver?.disconnect();
    embeddedObserver = null;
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
    if (view === 'reviews') embedSection(rinkSections.pageUrl('reviews', rink), 'Отзывы', 'reviews-overview', token);
    if (view === 'news') embedSection(rinkSections.pageUrl('news', rink), 'Новости', 'news-content', token);
    if (view === 'analytics') embedSection('rinks-metrica.html', 'Аналитика', 'metrica', token);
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
