(() => {
  const page = location.pathname.split('/').pop() || 'index.html';
  const params = new URLSearchParams(location.search);
  const object = params.get('object');
  const aqua = page.startsWith('aquaparks');
  const bsa = page.startsWith('bsa');
  const tennis = page.startsWith('tennis');
  const news = page.startsWith('news');
  const marketing = page === 'marketing.html';
  const updates = page === 'updates.html';
  const feedback = page === 'feedback.html';
  const reviewHub = page === 'reviews-overview.html';
  const rinkReviews = page === 'reviews.html' || page === 'rink-voices.html';
  const objectReviews = page.endsWith('-reviews.html');
  const reviews = reviewHub || rinkReviews || objectReviews;
  const objectSection = aqua ? 'aquaparks' : bsa ? 'bsa' : tennis ? 'tennis' : 'rinks';
  const section = marketing ? 'marketing' : news ? 'news' : updates ? 'updates' : feedback ? 'feedback' : reviews ? 'reviews' : 'objects';

  // Standalone review pages keep the colour of their object.
  document.documentElement.dataset.section = reviewHub ? 'reviews' : section === 'objects' || reviews ? objectSection : section;

  const commonTopics = [
    ['luzhniki', 'Лужники'],
    ['rinks', 'Катки'],
    ['aquaparks', 'Аквапарки'],
    ['bsa', 'Арены и стадионы'],
    ['tennis', 'Теннис']
  ];
  const groups = [
    ['objects', 'Объекты', [
      ['rinks', 'Катки', 'index.html'],
      ['aquaparks', 'Аквакомплексы', 'aquaparks.html'],
      ['bsa', 'БСА', 'bsa.html'],
      ['tennis', 'Теннис', 'tennis.html']
    ]],
    ['marketing', 'Маркетинг', [
      ['social', 'Каналы', 'marketing.html#social'],
      ['campaigns', 'Каталог', 'marketing.html#campaigns']
    ]],
    ['news', 'Новости', [...commonTopics, ['excursions', 'Экскурсии']].map(([key, label]) => [
      key, label, key === 'luzhniki' ? 'news.html' : 'news.html?object=' + key
    ])],
    ['reviews', 'Отзывы', [
      ['all', 'Все объекты Лужников', 'reviews-overview.html'],
      ['rink', 'Катки', 'reviews-overview.html?rink=luzhniki'],
      ['aqua', 'Аквакомплекс', 'reviews-overview.html?object=aqua'],
      ['bsa', 'БСА', 'reviews-overview.html?object=bsa'],
      ['tennis', 'Дворец тенниса', 'reviews-overview.html?object=tennis'],
      ['excursions', 'Экскурсионный центр', 'reviews-overview.html?object=excursions']
    ]],
    ['updates', 'Обновления', commonTopics.map(([key, label]) => [
      key, label, 'updates.html?object=' + key
    ])]
  ];

  document.addEventListener('DOMContentLoaded', () => {
    const header = document.querySelector('.topbar');
    const anchor = reviewHub ? document.getElementById('reviews-overview') : header;
    if (!anchor) return;

    const nav = document.createElement('nav');
    nav.className = 'primary-nav has-sections wrap';
    nav.setAttribute('aria-label', 'Главные разделы');
    const sections = document.createElement('div');
    sections.className = 'primary-sections';
    nav.append(sections);

    const reviewObject = document.getElementById('reviews-overview-object');
    const currentKeys = {
      objects: objectSection,
      marketing: location.hash.slice(1) || 'social',
      news: header?.querySelector('[data-news-topic][aria-current="page"]')?.dataset.newsTopic || 'luzhniki',
      reviews: reviewObject?.value || (
        rinkReviews ? 'rink' : aqua ? 'aqua' : page.startsWith('bsa-excursions') ? 'excursions' : objectSection
      ),
      updates: object
    };
    const newsTopicLinks = new Map(news ? Array.from(header.querySelectorAll('[data-news-topic]'),
      link => [link.dataset.newsTopic, link]) : []);
    let openMenu;

    function closeMenu(restoreFocus = false) {
      if (!openMenu) return;
      const {button, list} = openMenu;
      openMenu = undefined;
      list.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      if (restoreFocus) button.focus();
    }

    for (const [id, label, items] of groups) {
      const group = document.createElement('div');
      group.className = 'primary-nav-group';
      group.dataset.navGroup = id;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'primary-nav-trigger';
      button.textContent = label;
      button.setAttribute('aria-expanded', 'false');
      if (id === section) button.classList.add('is-current');

      const list = document.createElement('ul');
      list.className = 'primary-nav-dropdown';
      list.id = 'primary-nav-' + id;
      list.hidden = true;
      button.setAttribute('aria-controls', list.id);

      const links = items.map(([key, title, href]) => {
        const item = document.createElement('li');
        const link = document.createElement('a');
        link.href = href;
        link.textContent = title;
        link.dataset.navItem = key;
        item.append(link);
        list.append(item);
        return link;
      });
      if (id === section) {
        const markCurrent = key => {
          for (const link of links) {
            if (link.dataset.navItem === key) link.setAttribute('aria-current', 'page');
            else link.removeAttribute('aria-current');
          }
        };
        markCurrent(currentKeys[id]);
        if (id === 'marketing') window.addEventListener('hashchange', () => markCurrent(location.hash.slice(1) || 'social'));
        if (id === 'reviews') reviewObject?.addEventListener('change', () => markCurrent(reviewObject.value));
      }

      function showMenu() {
        if (openMenu?.button === button) return;
        closeMenu();
        if (id === 'news' && news) {
          for (const link of links) {
            const topicLink = newsTopicLinks.get(link.dataset.navItem);
            if (topicLink) link.href = topicLink.href;
          }
        }
        list.hidden = false;
        button.setAttribute('aria-expanded', 'true');
        openMenu = {button, list, group};
      }
      button.addEventListener('click', () => {
        if (openMenu?.button === button) closeMenu();
        else showMenu();
      });
      button.addEventListener('keydown', event => {
        if (event.key !== 'ArrowDown') return;
        event.preventDefault();
        showMenu();
        links[0].focus();
      });
      group.append(button, list);
      sections.append(group);
    }

    const feedbackLink = document.createElement('a');
    feedbackLink.href = 'feedback.html';
    feedbackLink.className = 'feedback-link';
    feedbackLink.setAttribute('aria-label', 'Вопросы и предложения');
    feedbackLink.innerHTML = '<span class="feedback-full">Вопросы и предложения</span><span class="feedback-short" aria-hidden="true">Предложения</span>';
    if (feedback) feedbackLink.setAttribute('aria-current', 'page');
    nav.append(feedbackLink);
    anchor.before(nav);

    document.addEventListener('click', event => {
      if (openMenu && !openMenu.group.contains(event.target)) closeMenu();
      else if (openMenu?.list.contains(event.target) && event.target.closest('a')) closeMenu(true);
    });
    document.addEventListener('focusin', event => {
      if (openMenu && !openMenu.group.contains(event.target)) closeMenu();
    });
    nav.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !openMenu) return;
      event.preventDefault();
      closeMenu(true);
    });

    if (news || updates) {
      const topicNav = header.querySelector('nav');
      const selectedTopic = topicNav.querySelector('[aria-current="page"]');
      const context = document.createElement('span');
      context.className = 'section-nav-context';
      context.textContent = selectedTopic?.dataset.updatesTopic === 'all' ? 'Все площадки' : selectedTopic?.textContent || '';
      header.querySelector('.site-title').append(context);
      if (news || selectedTopic?.dataset.updatesTopic === 'all') topicNav.hidden = true;
      else {
        for (const link of topicNav.querySelectorAll('a')) link.hidden = link.dataset.updatesTopic !== 'all';
        topicNav.querySelector('[data-updates-topic="all"]').textContent = 'Все обновления';
      }
      header.classList.add('topbar--section-context');
    }
    if (marketing) {
      for (const link of header.querySelectorAll('nav a[href="#social"], nav a[href="#campaigns"]')) link.hidden = true;
      header.classList.add('topbar--section-context');
    }

    if (!updates) {
      fetch('updates-data.json', {cache: 'no-store'}).then(response => response.ok ? response.json() : null).then(data => {
        if (!data) return;
        const seen = localStorage.getItem('luzhniki-updates-seen') || '';
        const count = (data.changes || []).filter(change => change.detectedAt > seen).length;
        if (!count) return;
        const badge = document.createElement('span');
        badge.className = 'nav-badge';
        badge.textContent = count > 99 ? '99+' : String(count);
        badge.setAttribute('aria-label', `${count} новых изменений`);
        nav.querySelector('[data-nav-group="updates"] button').append(badge);
      }).catch(() => {});
    }
    const localNav = header?.querySelector('nav:not([hidden])');
    const current = localNav?.querySelector('[aria-current="page"]');
    if (current && localNav.scrollWidth > localNav.clientWidth) {
      localNav.scrollLeft += current.getBoundingClientRect().left - localNav.getBoundingClientRect().left
        - (localNav.clientWidth - current.clientWidth) / 2;
    }
  });
})();
