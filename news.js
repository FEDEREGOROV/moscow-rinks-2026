(() => {
  const feed = document.body.dataset.newsFeed;
  const list = document.getElementById('news-list');
  if (!list || !['luzhniki', 'rinks'].includes(feed)) return;
  const search = document.getElementById('news-search');
  const toneTabs = [...document.querySelectorAll('[data-news-tone]')];
  const source = document.getElementById('news-source');
  const count = document.getElementById('news-count');
  const total = document.getElementById('news-total');
  const updated = document.getElementById('news-updated');
  const more = document.getElementById('news-more');
  const refresh = document.getElementById('news-refresh');
  const empty = document.getElementById('news-empty');
  const healthList = document.getElementById('news-health-list');
  const healthSummary = document.getElementById('news-health-summary');
  const legacySite = location.hostname === 'federegorov.github.io';
  const remote = 'https://raw.githubusercontent.com/FEDEREGOROV/moscow-rinks-2026/main/news-data.json';
  const liveApi = legacySite ? 'https://luzhniki-feedback-api.darkvxdbxn.chatgpt.site/api/news' : '/api/news';
  const passwordKey = 'luzhniki-market-password-v1';
  const dateFormat = new Intl.DateTimeFormat('ru-RU', {timeZone:'Europe/Moscow',day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'});
  const dayFormat = new Intl.DateTimeFormat('ru-RU', {timeZone:'UTC',day:'numeric',month:'long',year:'numeric'});
  const timeFormat = new Intl.DateTimeFormat('ru-RU', {timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit'});
  let items = [];
  let limit = 30;
  let lastSnapshotAt = null;
  let loading = false;
  let sourceCount = 0;
  let tone = 'all';

  const validUrl = value => {try {const url = new URL(value);return url.protocol === 'https:' ? url.href : null} catch {return null}};
  const formatDate = value => {const date = new Date(value);return Number.isFinite(date.getTime()) ? (/^\d{4}-\d{2}-\d{2}$/.test(value) ? dayFormat : dateFormat).format(date) : 'Дата не указана'};
  const render = () => {
    const term = search.value.toLocaleLowerCase('ru').trim();
    const matching = items.filter(item => (source.value === 'all' || item.source === source.value) && item.title.toLocaleLowerCase('ru').includes(term));
    const found = matching.filter(item => tone === 'all' || item.sentiment === tone);
    toneTabs.forEach(tab => {
      const value = tab.dataset.newsTone;
      const amount = value === 'all' ? matching.length : matching.filter(item => item.sentiment === value).length;
      tab.querySelector('span').textContent = amount.toLocaleString('ru-RU');
      tab.setAttribute('aria-pressed', String(value === tone));
    });
    list.replaceChildren(...found.slice(0, limit).map(item => {
      const row = document.createElement('li');
      const link = document.createElement('a');
      link.href = validUrl(item.url) || '#';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = item.title;
      const meta = document.createElement('div');
      meta.className = 'news-meta';
      const date = document.createElement('time');
      date.dateTime = item.publishedAt;
      date.textContent = formatDate(item.publishedAt);
      const publisher = document.createElement(validUrl(item.sourceUrl) ? 'a' : 'span');
      publisher.textContent = item.source;
      if (publisher.tagName === 'A') {
        publisher.href = validUrl(item.sourceUrl);
        publisher.target = '_blank';
        publisher.rel = 'noopener noreferrer';
      }
      meta.append(date, publisher);
      const toneLabel = document.createElement('span');
      toneLabel.className = `news-tone-label is-${item.sentiment}`;
      toneLabel.textContent = {positive:'Позитивная',negative:'Негативная',neutral:'Нейтральная'}[item.sentiment] || 'Нейтральная';
      meta.append(toneLabel);
      if (['Telegram', 'VK'].includes(item.via) && item.engagement) {
        const stats = document.createElement('span');
        stats.className = 'news-engagement';
        const parts = [];
        if (Number.isFinite(item.engagement.views)) parts.push(`${item.engagement.views.toLocaleString('ru-RU')} просмотров`);
        if (Number.isFinite(item.engagement.reactions)) parts.push(`${item.engagement.reactions.toLocaleString('ru-RU')} реакций`);
        if (Number.isFinite(item.engagement.forwards)) parts.push(`${item.engagement.forwards.toLocaleString('ru-RU')} пересылок`);
        if (Number.isFinite(item.engagement.comments)) parts.push(`${item.engagement.comments.toLocaleString('ru-RU')} комментариев`);
        stats.textContent = parts.join(' · ');
        if (parts.length) meta.append(stats);
      }
      row.append(link, meta);
      return row;
    }));
    count.textContent = `${found.length} публикаций`;
    const publishers = new Set(items.map(item => item.source)).size;
    total.textContent = `${items.length} публикаций · ${publishers} источников`;
    empty.hidden = found.length !== 0;
    more.hidden = found.length <= limit;
  };
  const setData = data => {
    if (!data || !data.feeds || !Array.isArray(data.feeds[feed])) throw Error('Неверный формат ленты');
    items = data.feeds[feed].filter(item => item && typeof item.title === 'string' && typeof item.source === 'string' && validUrl(item.url)).map(item => ({...item,sentiment:['positive','negative','neutral'].includes(item.sentiment) ? item.sentiment : 'neutral'}));
    items.sort((a,b) => new Date(b.publishedAt) - new Date(a.publishedAt));
    lastSnapshotAt = data.updatedAt;
    if (Array.isArray(data.sources) && healthList) {
      sourceCount = data.sources.length;
      const available = data.sources.filter(item => item.ok).length;
      healthSummary.textContent = `· ${available} из ${sourceCount} доступны`;
      const sourceType = item => item.type || (item.url?.includes('t.me/') ? 'Telegram' : item.url?.includes('vk.ru/') ? 'VK' : item.url?.includes('news.google.com') ? 'Google News' : item.url?.includes('sitemap.xml') ? 'Официальный сайт' : 'СМИ / RSS');
      const groups = ['Официальный сайт', 'СМИ / RSS', 'Google News', 'Telegram', 'VK'];
      healthList.replaceChildren(...groups.map(type => {
        const groupItems = data.sources.filter(item => sourceType(item) === type);
        if (!groupItems.length) return null;
        const section = document.createElement('details');
        section.className = 'news-health-group';
        section.open = groupItems.some(item => !item.ok);
        const heading = document.createElement('summary');
        const label = type === 'СМИ / RSS' ? 'Сайты СМИ' : type;
        heading.textContent = `${label} · ${groupItems.filter(item => item.ok).length} из ${groupItems.length} доступны`;
        section.append(heading, ...groupItems.map(item => {
        const row = document.createElement('div');
        row.className = `news-health-row ${item.ok ? 'is-ok' : 'is-failed'}`;
        const link = document.createElement('a');
        link.href = validUrl(item.url) || '#';
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        const format = {sitemap: 'карта новостей', google: 'через Google News'}[item.format];
        link.textContent = format ? `${item.name} · ${format}` : item.name;
        const result = document.createElement('span');
        const stale = item.lastPublishedAt && Date.now() - Date.parse(item.lastPublishedAt) > 30 * 86400000;
        result.textContent = item.ok ? `Доступен · ${item.count ?? 0} записей${item.lastPublishedAt ? ` · последняя: ${formatDate(item.lastPublishedAt)}` : ''}${stale ? ' · давно не обновлялся' : ''}` : `Недоступен${item.error ? ` · ${item.error}` : ''}`;
        const checked = document.createElement('time');
        if (item.checkedAt) {checked.dateTime = item.checkedAt;checked.textContent = formatDate(item.checkedAt)}
        row.append(link,result,checked);
        return row;
        }));
        return section;
      }).filter(Boolean));
    }
    const chosen = source.value;
    source.replaceChildren(new Option('Все источники', 'all'), ...[...new Set(items.map(item => item.source))].sort((a,b) => a.localeCompare(b,'ru')).map(name => new Option(name,name)));
    if ([...source.options].some(option => option.value === chosen)) source.value = chosen;
    render();
  };
  const getJson = async url => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {const response = await fetch(url, {cache:'no-store',signal:controller.signal});if (!response.ok) throw Error(`HTTP ${response.status}`);return await response.json()}
    finally {clearTimeout(timer)}
  };
  const getLive = async method => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), method === 'POST' ? 90000 : 12000);
    try {
      const response = await fetch(liveApi, {method, headers:legacySite ? {'X-Luzhniki-Password':sessionStorage.getItem(passwordKey) || ''} : {},cache:'no-store',signal:controller.signal});
      if (!response.ok) throw Error(`HTTP ${response.status}`);
      const body = await response.json();
      return body.data;
    } finally {clearTimeout(timer)}
  };
  const snapshotSourceCount = data => Array.isArray(data?.sources) ? data.sources.length : 0;
  const latestSnapshot = async () => {
    const version = Date.now();
    const [live, published] = await Promise.allSettled([getLive('GET'),getJson(`news-data.json?t=${version}`).catch(error => legacySite ? getJson(`${remote}?t=${version}`) : Promise.reject(error))]);
    const candidates = [live,published].filter(result => result.status === 'fulfilled' && result.value?.feeds).map(result => result.value);
    if (!candidates.length) throw Error('Нет доступной ленты');
    const fullest = Math.max(...candidates.map(snapshotSourceCount));
    const comparable = candidates.filter(data => snapshotSourceCount(data) === fullest);
    return comparable.sort((a,b) => {
      const available = data => Array.isArray(data.sources) ? data.sources.filter(item => item.ok).length : 0;
      return Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0) || available(b) - available(a);
    })[0];
  };
  const waitForFullSync = async since => {
    for (let attempt = 0; attempt < 12; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 15000));
      try {
        const snapshot = await getJson(`news-data.json?t=${Date.now()}`);
        if (Date.parse(snapshot.updatedAt) <= Date.parse(since)) continue;
        setData(snapshot);
        updated.textContent = `Полная выгрузка опубликована: ${formatDate(snapshot.updatedAt)}.`;
        return;
      } catch { /* Продолжаем ждать публикацию. */ }
    }
    updated.textContent += ' Сбор ещё выполняется; новая выгрузка появится автоматически.';
  };
  const load = async (manual = false) => {
    if (loading) return;
    loading = true;
    const previousIds = new Set(items.map(item => item.id));
    const hadData = items.length > 0;
    refresh.disabled = true;
    refresh.textContent = 'Проверка…';
    if (manual) updated.textContent = `Проверяю ${sourceCount || 'все'} каналы сбора…`;
    try {
      const snapshot = manual ? await getLive('POST') : await latestSnapshot();
      const quickAvailable = Array.isArray(snapshot.sources) ? snapshot.sources.filter(item => item.ok).length : null;
      let display = snapshot;
      if (manual) {
        try {
          const published = await getJson(`news-data.json?t=${Date.now()}`);
          const publishedAvailable = Array.isArray(published.sources) ? published.sources.filter(item => item.ok).length : 0;
          if (snapshotSourceCount(published) > snapshotSourceCount(snapshot) || publishedAvailable > (quickAvailable ?? 0)) display = published;
        } catch { /* Показываем результат моментальной проверки. */ }
      }
      setData(display);
      const newCount = items.filter(item => !previousIds.has(item.id)).length;
      const checkedAt = timeFormat.format(new Date());
      const checked = quickAvailable;
      const failed = Array.isArray(snapshot.sources) ? snapshot.sources.filter(item => !item.ok).map(item => item.name) : [];
      const fullSyncStarted = ['started','pending'].includes(snapshot.fullSync);
      const pendingFullSync = manual && fullSyncStarted;
      if (manual && snapshot.fullSync === 'not_configured') {
        updated.textContent = `Полный сбор не запущен: на сервере не настроен GitHub-токен для запуска проверки. Быстрая проверка прочитала ${checked} из ${snapshot.sources.length} каналов. Показана последняя полная выгрузка: ${formatDate(lastSnapshotAt)}. Плановый сбор задан раз в час.`;
      } else if (manual && snapshot.fullSync === 'failed') {
        updated.textContent = `Полный сбор не запущен: GitHub отклонил запрос на запуск. Быстрая проверка прочитала ${checked} из ${snapshot.sources.length} каналов. Показана выгрузка: ${formatDate(lastSnapshotAt)}.`;
      } else if (pendingFullSync) {
        updated.textContent = `Полная проверка запущена для всех ${snapshotSourceCount(display)} каналов; ожидаю публикацию новой выгрузки. Показаны данные от ${formatDate(lastSnapshotAt)}.`;
      } else {
        updated.textContent = `${manual ? (newCount ? `Новых публикаций: ${newCount}. ` : 'Новых публикаций нет. ') : ''}${checked === null ? '' : `${manual ? 'Проверено каналов' : 'Доступно каналов сбора'}: ${checked} из ${snapshot.sources.length}. `}${manual && failed.length ? `Недоступны: ${failed.join(', ')}. ` : ''}Сбор: ${formatDate(lastSnapshotAt)}. Открыто в ${checkedAt}.`;
      }
      if (manual && fullSyncStarted) void waitForFullSync(snapshot.updatedAt);
    }
    catch {
      if (!hadData) {updated.textContent = 'Не удалось загрузить новости.';render()}
      else updated.textContent = `Не удалось проверить источники. Показаны данные от ${formatDate(lastSnapshotAt)}.`;
    }
    finally {refresh.disabled = false;refresh.textContent = 'Обновить';loading = false}
  };
  search.addEventListener('input', () => {limit = 30;render()});
  source.addEventListener('change', () => {limit = 30;render()});
  toneTabs.forEach(tab => tab.addEventListener('click', () => {tone = tab.dataset.newsTone;limit = 30;render()}));
  more.addEventListener('click', () => {limit += 30;render()});
  refresh.addEventListener('click', () => load(true));
  load();
  setInterval(() => load(), 5 * 60 * 1000);
})();
