(() => {
  const overview = document.querySelector('.reviews-overview');
  const visitorReviews = document.getElementById('visitor-reviews');
  const instagram = document.getElementById('instagram-mentions');
  const viewLinks = overview.querySelectorAll('.reviews-overview-views a');
  const object = document.getElementById('reviews-overview-object');
  const period = document.getElementById('instagram-mentions-period');
  const search = document.getElementById('instagram-mentions-search');
  const status = document.getElementById('instagram-mentions-status');
  const count = document.getElementById('instagram-mentions-count');
  const list = document.getElementById('instagram-mentions-list');
  const more = document.getElementById('instagram-mentions-more');

  const moscow = 'Europe/Moscow';
  const date = new Intl.DateTimeFormat('ru-RU', {timeZone: moscow, dateStyle: 'medium'});
  const dateTime = new Intl.DateTimeFormat('ru-RU', {timeZone: moscow, dateStyle: 'short', timeStyle: 'short'});
  const day = new Intl.DateTimeFormat('sv-SE', {timeZone: moscow});
  const number = new Intl.NumberFormat('ru-RU');
  const pageSize = 25;
  const snapshot = 'instagram-mentions.json';
  const liveSnapshot = `https://raw.githubusercontent.com/FEDEREGOROV/moscow-rinks-2026/main/${snapshot}`;
  const publication = /^https:\/\/www\.instagram\.com\/(?:p|reel)\/[A-Za-z0-9_-]+\/$/;
  let posts = [];
  let loaded = false;
  let loading = false;
  let limit = pageSize;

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
    link.textContent = post.url.includes('/reel/') ? 'Открыть видео в Instagram ↗' : 'Открыть публикацию в Instagram ↗';
    row.append(meta, caption, link);
    return row;
  }

  function render() {
    if (!loaded) return;
    const topic = object.selectedOptions[0].dataset.topic;
    const text = normalize(search.value);
    const today = day.format(Date.now());
    const from = period.value === 'all' ? '' : new Date(
      Date.parse(today) - (Number(period.value) - 1) * 86_400_000
    ).toISOString().slice(0, 10);
    const found = posts.filter(post => (!topic || post.topics.includes(topic))
      && (!from || (post.day >= from && post.day <= today))
      && (!text || post.searchText.includes(text)));
    count.textContent = found.length ? `Найдено публикаций: ${number.format(found.length)}` : 'По выбранным условиям публикаций нет.';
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

  async function load() {
    if (loaded || loading) return;
    loading = true;
    status.textContent = 'Загружаем публикации из мониторинга…';
    try {
      const data = await (location.hostname === 'federegorov.github.io'
        ? fetchSnapshot(liveSnapshot).catch(() => fetchSnapshot(snapshot))
        : fetchSnapshot(snapshot));
      posts = data.posts.flatMap(post => {
        const timestamp = Date.parse(post.date);
        if (!publication.test(post.url) || !Number.isFinite(timestamp) || !Array.isArray(post.topics)) return [];
        return [{
          ...post, timestamp, day: day.format(timestamp), searchText: normalize(post.description || '')
        }];
      });
      const updatedAt = Date.parse(data.updatedAt);
      status.textContent = Number.isFinite(updatedAt)
        ? `Данные мониторинга на ${dateTime.format(updatedAt)} мск`
        : 'Данные мониторинга Instagram';
      loaded = true;
      render();
    } catch {
      status.textContent = 'Не удалось загрузить публикации Instagram.';
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'news-link-button';
      retry.textContent = 'Повторить';
      retry.addEventListener('click', load);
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
    if (showInstagram) load();
  }

  for (const [field, event] of [[object, 'change'], [period, 'change'], [search, 'input']]) {
    field.addEventListener(event, () => {
      limit = pageSize;
      render();
    });
  }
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
})();
