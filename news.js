(() => {
  const topicLabels = {luzhniki: 'о Лужниках', rinks: 'о катках', aquaparks: 'об аквапарках', bsa: 'об аренах и стадионах', tennis: 'о теннисе', excursions: 'об экскурсиях'};
  const topicQueries = {
    rinks: /^(?:кат(?:ок|ка|ку|ке|ки|ков|кам|ками|ках|ком)|ледов[а-я]* площадк[а-я]*|массов[а-я]* катани[а-я]*|(?:покататься|ката(?:ться|ни[а-я]*)) на коньк[а-я]*|катани[а-я]* на льду)$/u,
    aquaparks: /^(?:аква[ -]?(?:парк|комплекс)[а-я]*|водн[а-я]* парк[а-я]*)$/u,
    bsa: /^(?:бса|стадион[а-я]*|(?:спортивн[а-я]*|футбольн[а-я]*) арен[а-я]*)$/u,
    tennis: /^теннис[а-я]*(?: корт[а-я]*)?$/u,
    excursions: /^(?:экскурс(?:и|овод)[а-я]*|(?:прогулк[а-я]*|тур[а-я]*) с гид[а-я]*)$/u,
  };
  const defaultFeed = document.body.dataset.newsFeed;
  const params = new URLSearchParams(location.search);
  const requestedTopic = params.get('object');
  const feed = defaultFeed === 'luzhniki' && Object.hasOwn(topicLabels, requestedTopic) ? requestedTopic : defaultFeed;
  const requestedObject = params.get('subtopic');
  let objectFilter = feed === 'luzhniki' && Object.hasOwn(topicQueries, requestedObject) ? requestedObject : 'all';
  const byId = id => document.getElementById(id);
  const rinkTabs = byId('news-rink-tabs');
  const rink = feed === 'rinks' ? rinkSections.selectedRink() : '';
  const rinkName = rink ? rinkSections.venues[rink].name : '';
  const list = byId('news-list');
  if (!list) return;
  const topicLinks = [...document.querySelectorAll('[data-news-topic]')];
  const promotionTopics = byId('news-promotion-topics');
  const objectFilters = byId('news-object-filters');
  const topicButtons = [...document.querySelectorAll('[data-news-object]')];

  const filter = {
    search: byId('news-search'), period: byId('news-period'), platform: byId('news-platform'),
    source: byId('news-source'), sort: byId('news-sort'), from: byId('news-from'), to: byId('news-to')
  };
  const filterToggle = byId('news-filter-toggle');
  const filterFields = byId('news-feed-filter-fields');
  const ranking = {
    search: byId('publishers-search'),
    tier: byId('publishers-tier'), sort: byId('publishers-sort'), list: byId('publishers-list'),
    count: byId('publishers-count'), more: byId('publishers-more')
  };
  const instagramPosts = {
    panel: byId('news-instagram-posts'), list: byId('news-instagram-list'),
    count: byId('news-instagram-count'), empty: byId('news-instagram-empty'),
    more: byId('news-instagram-more'), resetDay: byId('news-instagram-reset-day'),
    search: byId('news-instagram-search')
  };
  const media = {
    search: byId('media-search'), format: byId('media-format'), sort: byId('media-sort'),
    list: byId('media-list'), count: byId('media-count'), more: byId('media-more')
  };
  const sourceMentions = {
    panel: byId('source-mentions'), search: byId('source-mentions-search'), period: byId('source-mentions-period'),
    platform: byId('source-mentions-platform'), sort: byId('source-mentions-sort'),
    list: byId('source-mentions-list'), more: byId('source-mentions-more')
  };
  const sourceRatingChart = byId('source-rating-chart');
  const sourceRatingBars = byId('source-rating-bars');
  const sourceRatingMore = byId('source-rating-more');
  const sourcePlatformButtons = [...sourceMentions.platform.querySelectorAll('button')];
  const sourcePeriodButtons = [...sourceMentions.period.querySelectorAll('button')];
  const health = {
    search: byId('health-search'), platform: byId('health-platform'), status: byId('health-status'),
    list: byId('news-health-list'), count: byId('news-health-summary'), more: byId('health-more'),
    overview: byId('health-overview'), problems: byId('health-problems'), reasons: byId('health-reasons'),
    refreshStatus: byId('health-refresh-status'), exportStatus: byId('health-export-status')
  };
  const panels = [...document.querySelectorAll('[data-news-view]')];
  const sourceLinks = [...document.querySelectorAll('[data-news-source-view]')];
  const sourcePlatforms = {telegram: 'Telegram', vk: 'VK', instagram: 'Instagram', max: 'MAX', media: 'sites'};
  const sourceSections = {
    telegram: byId('news-rank-panel'), vk: byId('news-rank-panel'), instagram: byId('news-rank-panel'), max: byId('news-rank-panel'),
    media: byId('news-media-panel'), check: byId('news-health-panel')
  };
  const toneTabs = [...document.querySelectorAll('[data-news-tone]')];
  const count = byId('news-count');
  const more = byId('news-more');
  const refresh = byId('news-refresh');
  const updated = byId('news-updated');
  const logDialog = byId('news-logs');
  const logHistoryKey = 'luzhniki-news-refresh-history';
  const fullSyncWaitMinutes = 340;
  const sourceSyncWaitMinutes = 180;
  const refreshBusyMessage = 'Уже идёт обновление новостей. Дождитесь его завершения.';
  const refreshPlatforms = new Map([
    ['Telegram', 'telegram'], ['VK', 'vk'], ['MAX', 'max'], ['Instagram', 'instagram'],
    ['СМИ / RSS', 'media'], ['Официальный сайт', 'official'], ['Google News', 'google']
  ]);
  const workflowRuns = 'https://api.github.com/repos/FEDEREGOROV/moscow-rinks-2026/actions/workflows/update-news.yml/runs?branch=main&per_page=10';
  const legacySite = location.hostname === 'federegorov.github.io';
  const remote = 'https://raw.githubusercontent.com/FEDEREGOROV/moscow-rinks-2026/main/news-data.json';
  const remoteVersion = new URL('news-version.json', remote);
  const liveApi = legacySite ? 'https://luzhniki-feedback-api.darkvxdbxn.chatgpt.site/api/news' : '/api/news';
  const passwordKey = 'luzhniki-market-password-v1';
  const moscow = 'Europe/Moscow';
  const dateFormat = new Intl.DateTimeFormat('ru-RU', {
    timeZone: moscow, day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit'
  });
  const calendarFormat = new Intl.DateTimeFormat('en-CA', {timeZone: moscow, year: 'numeric', month: '2-digit', day: '2-digit'});
  const dayFormat = new Intl.DateTimeFormat('ru-RU', {timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric'});
  const timeFormat = new Intl.DateTimeFormat('ru-RU', {timeZone: moscow, hour: '2-digit', minute: '2-digit'});
  const shortDayFormat = new Intl.DateTimeFormat('ru-RU', {timeZone: 'UTC', day: '2-digit', month: '2-digit'});
  const number = new Intl.NumberFormat('ru-RU');
  const percent = new Intl.NumberFormat('ru-RU', {style: 'percent', maximumFractionDigits: 1});
  const collator = new Intl.Collator('ru');
  const isoDay = /^\d{4}-\d{2}-\d{2}$/;
  const toneLabels = {negative: 'Негативная', neutral: 'Нейтральная', positive: 'Позитивная'};
  const statsTones = Object.keys(toneLabels);
  const statsCard = byId('news-stats');
  const statsFeedHome = statsCard.parentElement;
  const statsTitle = statsCard.querySelector('h2');
  const statsToneTiles = [...statsCard.querySelectorAll('[data-stats-tone]')];
  const statsPeriodButtons = [...byId('news-stats-period').querySelectorAll('button')];
  const statsSelections = {
    feed: {period: '7', day: '', storageKey: 'luzhniki-news-stats-period'},
    promotions: {period: '7', day: '', storageKey: 'luzhniki-news-promotions-stats-period'},
    sources: {period: '30', day: '', storageKey: 'luzhniki-news-source-stats-period'},
    instagram: {period: '30', day: '', storageKey: 'luzhniki-news-instagram-stats-period'}
  };
  const statsChart = byId('news-stats-chart');
  const statsDayLabel = byId('news-stats-day');
  const statsResetDay = byId('news-stats-reset-day');
  const metricNames = {views: 'просм.', reactions: 'реакций', forwards: 'репостов', comments: 'комментариев'};
  const statsMetrics = {views: 'Просмотры', forwards: 'Репосты', reactions: 'Реакции', comments: 'Комментарии'};
  // «Акция» alone also describes public events and shares, so look for a visitor benefit.
  const promotionSignals = /(?:промо[ -]?код|спецпредложени|специальн[а-я]* предложени|распродаж|кешб[эе]к|скидк[а-я]*[^.!?·]{0,20}\d+\s*%|\d+\s*%[^.!?·]{0,20}скидк|(?:дарим|получите|действу[а-я]*|предлага[а-я]*)\s+скидк)/u;
  const visitorOffer = '(?:вход|билет|абонемент|сеанс|посещени|катани|прокат|тренировк|мастер[- ]класс|экскурси|концерт|фестивал|кат(?:ок|к)|аквапарк|ледов[а-я]+ шоу)[а-я]*';
  const benefit = '(?:(?<![а-я])(?:бесплатн|льготн|скидк)[а-я]*|в подарок)';
  const nearby = '[^.!?·]{0,26}';
  const visitorPromotion = new RegExp([
    `${benefit}${nearby}${visitorOffer}`, `${visitorOffer}${nearby}${benefit}`,
    `(?:розыгрыш[а-я]*|разыгрыва[а-я]*)${nearby}(?:билет|пригласительн|абонемент|сертификат)`
  ].join('|'), 'u');
  const luzhnikiChannels = new Set([
    'Telegram:luzhniki_life', 'Telegram:aqualuzhniki_live', 'Telegram:tennis_luzhniki', 'VK:luzhniki', 'VK:aqualuzhniki',
    'Instagram:luzhniki_official', 'Instagram:aqua.luzhniki', 'Instagram:tennis_luzhniki',
    'MAX:luzhniki_life', 'MAX:aqualuzhniki_live'
  ]);
  const sourceMentionsPageSize = 12;
  const sourceRatingPageSize = 6;

  let items = [];
  let promotionItems;
  let publisherMentions = new Map();
  let instagramTone = '';
  let sources = [];
  let healthOverviewSources;
  let healthExportPlatform = '';
  let publishers = [];
  let lastSnapshotAt = null;
  let lastSnapshot = null;
  let lastFullSnapshotAt = null;
  let loading = false;
  let newsRefreshKey = '';
  let tone = 'all';
  let view = 'feed';
  let sourceView = 'rating';
  let followStatsPeriod = false;
  let sourceMentionsLimit = sourceMentionsPageSize;
  let sourceRatingLimit = sourceRatingPageSize;
  let logHistory = [];
  try {
    const stored = JSON.parse(sessionStorage.getItem(logHistoryKey) || '[]');
    if (Array.isArray(stored)) logHistory = stored.slice(0, 8);
  } catch { /* The journal can also be kept in this page's memory. */ }
  const pageSize = {feed: 30, telegram: 40, vk: 40, instagram: 40, instagramPosts: 30, max: 40, media: 40, check: 40};
  const limits = {...pageSize};

  function element(tag, className = '', content = '') {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== '') node.textContent = content;
    return node;
  }

  function publicUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' ? url.href : null;
    } catch { return null; }
  }

  function externalLink(value, label, className = '') {
    const url = publicUrl(value);
    const link = element(url ? 'a' : 'span', className, label);
    if (url) {
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
    return link;
  }

  function dayKey(value) {
    if (typeof value === 'string' && isoDay.test(value)) return value;
    const date = new Date(value);
    if (!value || !Number.isFinite(date.getTime())) return '';
    const parts = Object.fromEntries(calendarFormat.formatToParts(date).map(part => [part.type, part.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  }

  function daysBefore(day, amount) {
    const date = new Date(day + 'T00:00:00Z');
    date.setUTCDate(date.getUTCDate() - amount);
    return date.toISOString().slice(0, 10);
  }

  function formatDate(value) {
    const date = new Date(value);
    if (!value || !Number.isFinite(date.getTime())) return '—';
    return (isoDay.test(value) ? dayFormat : dateFormat).format(date);
  }

  function dateNode(value, short = false) {
    const date = new Date(value);
    if (!value || !Number.isFinite(date.getTime())) return element('span', '', '—');
    const label = short ? (isoDay.test(value) ? 'Без времени' : timeFormat.format(date)) : formatDate(value);
    const node = element('time', '', label);
    node.dateTime = value;
    return node;
  }

  const normalize = value => String(value ?? '').toLocaleLowerCase('ru').replace(/ё/g, 'е').trim();
  const socialPlatform = value => ['Telegram', 'VK', 'Instagram', 'MAX'].includes(value);
  const platformLabel = value => value === 'sites' ? 'СМИ / сайт' : value;
  const mediaFormatLabels = {
    rss: 'RSS', sitemap: 'Карта новостей', google: 'Через Google News', official: 'Официальный сайт',
    dzen: 'Дзен', forum: 'Форум', blog: 'Блог', site: 'Сайт · RSS / Atom'
  };
  const separateMediaSources = new Set(['Дзен', 'Форум', 'Блог']);
  const moscowNewsHost = 'msk-news.net';
  const moscowNewsMirrors = new Set([moscowNewsHost, 'moskva-news.ru', 'msknews77.ru']);
  const mirrorPublicationWindow = 15 * 60_000;
  const score = value => Number.isFinite(value) ? value : -1;
  const recent = value => Number.isFinite(Date.parse(value)) ? Date.parse(value) : -1;

  function platformBadge(platform) {
    const badge = element('span', 'news-platform', platform);
    badge.dataset.platform = platform;
    return badge;
  }

  function sourceType(source) {
    if (source.type) return source.type;
    const url = publicUrl(source.url);
    if (!url) return 'СМИ / RSS';
    const host = new URL(url).hostname;
    if (host === 't.me') return 'Telegram';
    if (host === 'vk.ru' || host === 'vk.com') return 'VK';
    if (host === 'instagram.com' || host === 'www.instagram.com') return 'Instagram';
    if (host === 'max.ru') return 'MAX';
    if (host === 'news.google.com') return 'Google News';
    return 'СМИ / RSS';
  }

  function networkKey(value, platform) {
    const url = publicUrl(value);
    if (!url) return '';
    const path = new URL(url).pathname.replace(/^\/s\//, '/').split('/')[1];
    return path ? `${platform}:${path.toLowerCase()}` : '';
  }

  function publisherName(source) {
    return source.name.replace(/\s+·\s+(?:Telegram|VK|Instagram|MAX)(?:\s+@[^\s]+)?$/, '');
  }

  function mediaHost(value) {
    const url = publicUrl(value);
    const host = url ? new URL(url).hostname.replace(/^www\./, '') : '';
    return host === 'news.google.com' ? '' : host;
  }

  function canonicalMediaHost(host) {
    return moscowNewsMirrors.has(host) ? moscowNewsHost : host;
  }

  function mergeMirrorPosts(articles) {
    const result = [];
    const stories = new Map();
    for (const article of articles) {
      const domain = article.platform === 'sites' ? mediaHost(article.sourceUrl) : '';
      if (!moscowNewsMirrors.has(domain) || article.timestamp < 0) {
        result.push(article);
        continue;
      }

      const title = normalize(article.title).replace(/\s+/g, ' ');
      const posts = stories.get(title) || [];
      const matched = posts.find(post => !post.domains.has(domain)
        && Math.abs(post.timestamp - article.timestamp) <= mirrorPublicationWindow);
      if (!matched) {
        posts.push({index: result.length, timestamp: article.timestamp, domains: new Set([domain])});
        stories.set(title, posts);
        result.push(article);
        continue;
      }

      matched.domains.add(domain);
      const previous = result[matched.index];
      const previousHost = mediaHost(previous.url);
      const currentHost = mediaHost(article.url);
      const useCurrent = currentHost === moscowNewsHost
        || (moscowNewsMirrors.has(currentHost) && !moscowNewsMirrors.has(previousHost));
      result[matched.index] = {
        ...(useCurrent ? article : previous),
        topics: new Set([...previous.topics, ...article.topics])
      };
    }
    return result;
  }

  function tier(value) {
    if (!Number.isFinite(value)) return 'unknown';
    if (value >= 500000) return 'S';
    if (value >= 100000) return 'A';
    if (value >= 25000) return 'B';
    return 'C';
  }

  async function setData(snapshot) {
    if (!isNewsSnapshot(snapshot)) throw Error('Неверный формат ленты');
    let rinkArticles;
    if (feed === 'rinks') {
      const projection = await rinkSections.loadMentions(snapshot.updatedAt);
      const originalByUrl = new Map(Object.values(snapshot.feeds).flat()
        .filter(article => article?.url).map(article => [archiveUrlKey(article.url), article]));
      const archived = rink ? projection.rinks[rink]?.news
        : Object.values(projection.rinks).flatMap(venue => venue.news || []);
      if (!Array.isArray(archived)) throw new Error('Выгрузка катка недоступна.');
      const generalFeed = rink ? [] : snapshot.feeds.rinks;
      const byUrl = new Map(generalFeed.map(article => [archiveUrlKey(article.url), article]));
      const urlsById = new Map(generalFeed.filter(article => article.id)
        .map(article => [article.id, archiveUrlKey(article.url)]));
      for (const row of archived) {
        const key = archiveUrlKey(row.url);
        const original = originalByUrl.get(key);
        const id = original?.id || row.id || row.url;
        const previousUrl = urlsById.get(id);
        if (previousUrl && previousUrl !== key) byUrl.delete(previousUrl);
        urlsById.set(id, key);
        byUrl.set(key, {...original, ...row, id,
          via: original?.via || row.via || row.platform, publishedAt: row.date});
      }
      rinkArticles = [...byUrl.values()];
    }
    lastSnapshot = snapshot;
    lastSnapshotAt = snapshot.updatedAt;
    updated.dataset.snapshotAt = lastSnapshotAt;
    lastFullSnapshotAt = fullSnapshotAt(snapshot);
    sources = (Array.isArray(snapshot.sources) ? snapshot.sources : [])
      .filter(source => source && typeof source.name === 'string')
      .map(source => ({...source, type: sourceType(source)}));

    const aliases = new Map();
    const groups = new Map();
    const officialPublishers = new Set();
    for (const source of sources) {
      if (!socialPlatform(source.type)) continue;
      const alias = networkKey(source.url, source.type);
      if (!alias) continue;
      const audience = source.audience || {};
      const key = audience.profileId ? `${source.type}:id-${audience.profileId}` : alias;
      aliases.set(alias, key);
      if (luzhnikiChannels.has(alias)) officialPublishers.add(key);
      const old = groups.get(key);
      const row = {...source, key, label: publisherName(source), audience};
      if (!old || (Number.isFinite(audience.subscribers) && !Number.isFinite(old.audience.subscribers))) groups.set(key, row);
    }

    const isArticle = item => item && typeof item.title === 'string' && typeof item.source === 'string' && publicUrl(item.url)
      && (item.via !== 'Instagram' || isInstagramPublication(item.url));
    const articles = (rinkArticles || snapshot.feeds[feed]).filter(isArticle);
    const articleKey = item => item.id || item.url;
    const memberships = new Map(articles.map(item => [articleKey(item), new Set([feed])]));
    for (const topic of Object.keys(topicQueries)) {
      if (topic === feed) continue;
      const posts = snapshot.feeds[topic];
      if (!Array.isArray(posts)) continue;
      for (const post of posts) {
        if (post) memberships.get(articleKey(post))?.add(topic);
      }
    }
    const mediaHosts = new Map();
    for (const article of articles) {
      if (socialPlatform(article.via)) continue;
      const host = canonicalMediaHost(mediaHost(article.sourceUrl));
      if (!host) continue;
      const name = normalize(article.source);
      const known = mediaHosts.get(name);
      mediaHosts.set(name, known === undefined || known === host ? host : '');
    }

    const toNewsItem = item => {
      const platform = socialPlatform(item.via) ? item.via : 'sites';
      const name = normalize(item.source);
      const host = platform === 'sites' ? canonicalMediaHost(mediaHost(item.sourceUrl)) || mediaHosts.get(name) || '' : '';
      const alias = platform === 'sites' ? '' : networkKey(item.sourceUrl, platform);
      const mediaAddress = separateMediaSources.has(item.via) ? publicUrl(item.sourceUrl) : '';
      const publisher = platform === 'sites' ? `sites:${mediaAddress || host || name}` : (aliases.get(alias) || alias || `${platform}:${item.source}`);
      const official = /(^|\.)luzhniki\.ru$/.test(host) || officialPublishers.has(publisher) || luzhnikiChannels.has(alias);
      const text = platform === 'Instagram' ? item.description || item.title : `${item.title} ${item.source}`;
      return {...item, platform, publisher, host, official, topics: memberships.get(articleKey(item)),
        searchText: normalize(text).replace(/\s+/g, ' '),
        day: dayKey(item.publishedAt), timestamp: recent(item.publishedAt),
        sentiment: Object.hasOwn(toneLabels, item.sentiment) ? item.sentiment : 'neutral'};
    };
    items = mergeMirrorPosts(articles.map(toNewsItem));
    promotionItems = undefined;
    publishers = [...groups.values()];
    publisherMentions = new Map();
    for (const {publisher} of items) {
      publisherMentions.set(publisher, (publisherMentions.get(publisher) || 0) + 1);
    }
    updateFeedSources();
    render();
    if (logDialog.open) renderLogSnapshot();
  }

  function updateFeedSources() {
    const labels = new Map(publishers.map(row => [row.key, row.label]));
    const selected = filter.source.value;
    const names = new Map();
    for (const {publisher, source} of articlesForView()) {
      names.set(publisher, labels.get(publisher) || source);
    }
    const options = [...names.entries()].sort((a, b) => collator.compare(a[1], b[1]));
    filter.source.replaceChildren(new Option('Все источники', 'all'), ...options.map(([key, name]) => {
      const platform = key.split(':')[0];
      return new Option(socialPlatform(platform) ? `${name} · ${platform}` : name, key);
    }));
    if (names.has(selected)) filter.source.value = selected;
  }

  function isNewsSnapshot(snapshot) {
    return Array.isArray(snapshot?.feeds?.[feed]);
  }

  function updateTopicNavigation() {
    for (const link of topicLinks) {
      if (link.dataset.newsTopic === feed) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
      const promotionLink = element('a', '', link.textContent);
      promotionLink.href = `${link.href}#promotions`;
      if (link.dataset.newsTopic === feed) promotionLink.setAttribute('aria-current', 'page');
      promotionTopics.append(promotionLink);
    }
    if (objectFilters) objectFilters.hidden = feed !== 'luzhniki';
    rinkTabs.hidden = feed !== 'rinks';
    if (!rinkTabs.hidden) rinkSections.showTabs(rinkTabs, 'news', rink, true);
  }

  function updateObjectButtons() {
    for (const button of topicButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.newsObject === objectFilter));
    }
  }

  function setObjectFilter(topic) {
    if (topic === objectFilter) return;
    objectFilter = topic;
    const url = new URL(location.href);
    if (topic === 'all') url.searchParams.delete('subtopic');
    else url.searchParams.set('subtopic', topic);
    history.replaceState(null, '', url);
    limits.feed = pageSize.feed;
    updateObjectButtons();
  }

  function articlesForObject(articles = items) {
    return objectFilter === 'all' ? articles : articles.filter(item => item.topics.has(objectFilter));
  }

  function isPromotion(item) {
    const text = normalize([item.title, item.description].filter(Boolean).join(' · ')).replace(/\s+/g, ' ');
    return promotionSignals.test(text) || visitorPromotion.test(text);
  }

  function articlesForView() {
    if (view !== 'promotions') return items;
    return promotionItems ??= items.filter(isPromotion);
  }

  function createArticle(item, grouped, sort) {
    const row = element('li');
    const instagram = item.platform === 'Instagram';
    const author = socialPlatform(item.platform) ? publisherName({name: item.source}) : item.source;
    const meta = element('div', 'news-article-top');
    meta.append(
      platformBadge(separateMediaSources.has(item.via) ? item.via : platformLabel(item.platform)),
      instagram ? element('span', '', author) : externalLink(item.sourceUrl, author),
      dateNode(item.publishedAt, grouped)
    );
    const link = externalLink(item.url, instagram ? 'Открыть публикацию ↗' : item.title, 'news-title');
    const details = element('div', 'news-meta');
    details.append(element('span', `news-tone-label is-${item.sentiment}`, toneLabels[item.sentiment]));
    for (const [metric, label] of Object.entries(metricNames)) {
      const value = item.engagement?.[metric];
      if (!Number.isFinite(value)) continue;
      const active = sort === metric ? ' is-sort-key' : '';
      details.append(element('span', 'news-engagement' + active, `${number.format(value)} ${label}`));
    }
    row.append(meta);
    if (instagram) row.append(element('p', 'instagram-description', item.description || item.title));
    row.append(link, details);
    return row;
  }

  function archiveUrlKey(url) {
    if (!isInstagramPublication(url)) return url;
    const [, , shortcode] = new URL(url).pathname.split('/');
    return 'instagram:' + shortcode;
  }

  function isInstagramPublication(value) {
    const url = publicUrl(value);
    if (!url) return false;
    const parsed = new URL(url);
    return ['https://www.instagram.com', 'https://instagram.com'].includes(parsed.origin)
      && /^\/(?:p|reels?|tv)\/[\w-]+\/?$/.test(parsed.pathname);
  }

  function renderFeed() {
    const today = dayKey(new Date());
    const term = normalize(filter.search.value).replace(/\s+/g, ' ');
    const matchingTopic = Object.entries(topicQueries).find(([, query]) => query.test(term))?.[0];
    const period = filter.period.value;
    const sort = filter.sort.value;
    const byDate = sort === 'new' || sort === 'old';
    const lower = period === 'custom' ? filter.from.value : period === 'all' ? '' : daysBefore(today, Number(period) - 1);
    const upper = period === 'custom' ? filter.to.value : period === 'all' ? '' : today;
    const invalidRange = Boolean(lower && upper && lower > upper);
    byId('news-range').hidden = period !== 'custom';
    const filtersActive = objectFilter !== 'all' || period !== 'all' || filter.platform.value !== 'all'
      || filter.source.value !== 'all' || sort !== 'new' || tone !== 'all';
    byId('news-reset').hidden = !filtersActive && !term;
    byId('news-filters-active').hidden = !filtersActive;

    const matching = invalidRange ? [] : articlesForObject(articlesForView()).filter(item => {
      if (lower && (!item.day || item.day < lower)) return false;
      if (upper && (!item.day || item.day > upper)) return false;
      if (filter.platform.value !== 'all' && item.platform !== filter.platform.value) return false;
      if (filter.source.value !== 'all' && item.publisher !== filter.source.value) return false;
      return !term || (matchingTopic ? item.topics.has(matchingTopic) : item.searchText.includes(term));
    });
    const found = matching.filter(item => tone === 'all' || item.sentiment === tone);
    found.sort((a, b) => {
      if (sort === 'old') return Number(!a.day) - Number(!b.day) || a.timestamp - b.timestamp;
      if (sort === 'new') return b.timestamp - a.timestamp;
      return score(b.engagement?.[sort]) - score(a.engagement?.[sort]) || b.timestamp - a.timestamp;
    });

    for (const tab of toneTabs) {
      const value = tab.dataset.newsTone;
      const amount = value === 'all' ? matching.length : matching.filter(item => item.sentiment === value).length;
      tab.querySelector('span').textContent = number.format(amount);
      tab.setAttribute('aria-pressed', String(value === tone));
    }
    for (const tile of statsToneTiles) {
      tile.setAttribute('aria-pressed', String(followStatsPeriod && tile.dataset.statsTone === (tone === 'all' ? 'total' : tone)));
    }

    const displayed = renderArticles(list, found, limits.feed, sort, today);
    count.textContent = `Показано ${number.format(displayed)} из ${number.format(found.length)} публикаций`;
    byId('news-list-hint').textContent = invalidRange ? 'Проверьте начало и конец периода'
      : byDate ? 'Даты и время по Москве' : 'Сортировка за выбранный период';
    byId('news-empty').hidden = found.length > 0;
    more.hidden = found.length <= limits.feed;
  }

  function renderArticles(container, found, limit, sort, today) {
    const visible = found.slice(0, limit);
    const fragment = document.createDocumentFragment();
    if (sort === 'new' || sort === 'old') {
      const dayTotals = new Map();
      for (const item of found) dayTotals.set(item.day, (dayTotals.get(item.day) || 0) + 1);
      const groups = new Map();
      const yesterday = daysBefore(today, 1);
      for (const item of visible) {
        if (!groups.has(item.day)) {
          const label = item.day === today ? 'Сегодня' : item.day === yesterday ? 'Вчера' : '';
          const date = item.day ? dayFormat.format(new Date(item.day)) : 'Без даты';
          const group = element('section', 'news-day');
          const heading = element('h2', 'news-day-heading', label ? `${label}, ${date}` : date);
          heading.append(element('span', '', number.format(dayTotals.get(item.day))));
          const rows = element('ul', 'news-list');
          group.append(heading, rows);
          groups.set(item.day, rows);
          fragment.append(group);
        }
        groups.get(item.day).append(createArticle(item, true, sort));
      }
    } else if (visible.length) {
      const rows = element('ul', 'news-list');
      rows.append(...visible.map(item => createArticle(item, false, sort)));
      fragment.append(rows);
    }
    container.replaceChildren(fragment);
    return visible.length;
  }

  function renderInstagramPosts() {
    const keyword = normalize(instagramPosts.search.value).replace(/\s+/g, ' ');
    const articles = articlesForObject().filter(item => item.platform === 'Instagram' &&
      (!keyword || item.searchText.includes(keyword)));
    renderStats(articles);
    const {day, period} = statsSelections.instagram;
    const {first, last} = getStatsPeriod(period);
    const found = articles.filter(item => (!day || item.day === day)
      && (!instagramTone || (item.day >= first && item.day <= last))
      && (!instagramTone || instagramTone === 'total' || item.sentiment === instagramTone))
      .sort((a, b) => b.timestamp - a.timestamp);
    const displayed = renderArticles(instagramPosts.list, found, limits.instagramPosts, 'new', dayKey(new Date()));
    const date = day ? ` · ${dayFormat.format(new Date(day))}` : '';
    instagramPosts.count.textContent = `Показано ${number.format(displayed)} из ${number.format(found.length)} публикаций${date}`;
    instagramPosts.empty.hidden = found.length > 0;
    instagramPosts.more.hidden = found.length <= displayed;
    instagramPosts.resetDay.hidden = !day && !instagramTone;
    for (const tile of statsToneTiles) tile.setAttribute('aria-pressed', String(tile.dataset.statsTone === instagramTone));
  }

  function valueCell(label, ...nodes) {
    const cell = element('td', 'publisher-value');
    cell.dataset.label = label;
    cell.append(...nodes);
    return cell;
  }

  function openPublisherArticles(key, from, to) {
    resetFeed();
    filter.source.value = key;
    if (from && to) {
      filter.period.value = 'custom';
      filter.from.value = from;
      filter.to.value = to;
    }
    selectView('feed', true);
    setFeedFiltersOpen(true);
    filter.source.focus();
  }

  function publisherMentionsButton(row, from = '', to = '') {
    if (!row.mentions) return element('span', '', '0');
    const button = element('button', 'publisher-mentions', number.format(row.mentions));
    button.type = 'button';
    button.setAttribute('aria-label', `Показать публикации: ${row.label}`);
    button.addEventListener('click', () => openPublisherArticles(row.key, from, to));
    return button;
  }

  function renderSourceRatingChart(rows, peak, from, to) {
    const visible = rows.slice(0, sourceRatingLimit);
    sourceRatingChart.hidden = rows.length === 0;
    byId('source-rating-footer').hidden = rows.length <= sourceRatingPageSize;
    byId('source-rating-count').textContent = `Показано ${number.format(visible.length)} из ${number.format(rows.length)}`;
    sourceRatingMore.hidden = visible.length === rows.length;
    sourceRatingBars.replaceChildren(...visible.map(row => {
      const item = element('li');
      const button = element('button', 'source-rating-bar');
      button.type = 'button';
      button.dataset.platform = row.platform;
      const platform = platformLabel(row.platform);
      const {negative, neutral, positive} = row.tones;
      button.setAttribute('aria-label', `${row.label} · ${platform} · Публикаций ${number.format(row.mentions)}. Негативных ${number.format(negative)}, нейтральных ${number.format(neutral)}, позитивных ${number.format(positive)}. Открыть список`);
      button.addEventListener('click', () => openPublisherArticles(row.key, from, to));

      const label = element('span', 'source-rating-bar-label');
      label.append(element('span', 'source-rating-bar-name', row.label), platformBadge(platform));
      const track = element('span', 'source-rating-track');
      const breakdown = element('span', 'source-rating-breakdown');
      track.setAttribute('aria-hidden', 'true');
      for (const tone of statsTones) {
        const count = row.tones[tone];
        const value = element('span', 'source-rating-tone');
        value.dataset.tone = tone;
        value.append(element('span', `news-stats-key is-${tone}`), number.format(count));
        breakdown.append(value);
        if (count > 0) {
          const segment = element('span', `source-rating-segment is-${tone}`);
          segment.style.width = `${100 * count / peak}%`;
          track.append(segment);
        }
      }
      button.append(label, track, breakdown, element('span', 'source-rating-bar-count', number.format(row.mentions)));
      item.append(button);
      return item;
    }));
  }

  function resetSourceLimits() {
    sourceMentionsLimit = sourceMentionsPageSize;
    sourceRatingLimit = sourceRatingPageSize;
  }

  function renderSourceMentions() {
    const isRating = sourceView === 'rating';
    const platform = isRating ? sourceMentions.platform.querySelector('[aria-pressed="true"]').value : sourcePlatforms[sourceView];
    const showSubscribers = platform === 'all' || socialPlatform(platform);
    const period = sourceMentions.period.querySelector('[aria-pressed="true"]').value;
    const chosenDay = isRating ? '' : statsSelections.sources.day;
    const to = chosenDay || dayKey(lastSnapshotAt);
    const from = chosenDay || (period !== 'all' && to ? daysBefore(to, Number(period) - 1) : '');
    for (const button of sourcePeriodButtons) button.disabled = Boolean(chosenDay);
    const profiles = new Map(publishers.map(row => [row.key, row]));
    const groups = new Map();

    for (const item of items) {
      const matchesPlatform = platform === 'all' || item.platform === platform;
      if ((isRating && item.official) || !matchesPlatform || (from && (item.day < from || item.day > to))) continue;
      let row = groups.get(item.publisher);
      if (!row) {
        const profile = profiles.get(item.publisher);
        const sourceUrl = item.platform === 'sites' && !separateMediaSources.has(item.via)
          ? (item.host ? `https://${item.host}/` : null) : item.sourceUrl;
        row = {
          key: item.publisher, label: profile?.label || publisherName({name: item.source}),
          url: profile?.url || sourceUrl,
          platform: item.platform, host: item.host, official: item.official, audience: profile?.audience || {},
          mentions: 0, tones: {negative: 0, neutral: 0, positive: 0},
          views: 0, measured: 0, publishedAt: item.publishedAt, latest: item.timestamp
        };
        groups.set(row.key, row);
      }
      row.mentions += 1;
      row.tones[item.sentiment] += 1;
      if (row.label === row.host && item.source !== row.host) row.label = item.source;
      if (item.timestamp > row.latest) {
        row.publishedAt = item.publishedAt;
        row.latest = item.timestamp;
      }
      const views = item.engagement?.views;
      if (Number.isFinite(views) && views >= 0) {
        row.views += views;
        row.measured += 1;
      }
    }

    const query = normalize(sourceMentions.search.value);
    const allRows = [...groups.values()];
    const hasViews = allRows.some(row => row.measured > 0);
    const showViews = showSubscribers || hasViews;
    if (!isRating) {
      sourceMentions.sort.querySelector('option[value="views"]').disabled = !hasViews;
      if (!hasViews) sourceMentions.sort.value = 'mentions';
    }
    const byViews = !isRating && sourceMentions.sort.value === 'views';
    const observed = row => row.measured ? row.views : -1;
    allRows.sort((a, b) => (byViews ? observed(b) - observed(a) : 0)
      || b.mentions - a.mentions || observed(b) - observed(a) || collator.compare(a.label, b.label));
    allRows.forEach((row, index) => { row.place = index + 1; });
    const rows = allRows.filter(row => !query || normalize(`${row.label} ${row.host} ${row.url || ''}`).includes(query));

    const total = rows.reduce((sum, row) => sum + row.mentions, 0);
    const measured = rows.reduce((sum, row) => sum + row.measured, 0);
    const views = rows.reduce((sum, row) => sum + row.views, 0);
    const coverage = (sample, count) => `${number.format(sample)} из ${number.format(count)} со счётчиком`;
    byId('source-mentions-title').textContent = `${isRating ? 'Кто чаще пишет' : 'Кто пишет'} ${topicLabels[feed]}`;
    byId('source-mentions-range').textContent = chosenDay ? formatDate(chosenDay)
      : from ? `${formatDate(from)} — ${formatDate(to)}` : 'Вся доступная выгрузка';
    byId('source-mentions-total').textContent = number.format(total);
    byId('source-mentions-unique').textContent = number.format(rows.length);
    byId('source-mentions-views').textContent = measured ? number.format(views) : '—';
    byId('source-mentions-coverage').textContent = measured ? coverage(measured, total) : 'Нет данных о просмотрах';
    byId('source-mentions-views-col').hidden = !showViews;
    byId('source-mentions-subscribers-col').hidden = !showSubscribers;
    if (isRating) renderSourceRatingChart(rows, allRows[0]?.mentions, from, to);
    else sourceRatingChart.hidden = true;

    sourceMentions.list.replaceChildren(...rows.slice(0, sourceMentionsLimit).map(row => {
      const tr = element('tr');
      const name = element('th', 'publisher-name-cell');
      name.scope = 'row';
      const nameLink = externalLink(row.url, row.label, 'publisher-name');
      if (isRating) {
        const heading = element('div', 'source-rating-name');
        const place = element('span', 'source-rating-place', number.format(row.place));
        place.prepend(element('span', 'sr-only', 'Место '));
        heading.append(place, nameLink);
        name.append(heading);
      } else name.append(nameLink);
      const subline = element('div', 'publisher-subline');
      if (isRating) subline.append(platformBadge(platformLabel(row.platform)));
      if (row.host && row.host !== row.label) subline.append(element('span', 'publisher-detail', row.host));
      if (row.official) subline.append(element('span', 'news-platform', 'Площадка Лужников'));
      if (subline.childElementCount) name.append(subline);
      tr.append(name, valueCell('Публикации', publisherMentionsButton(row, from, to)));
      if (showViews) {
        const viewsCell = valueCell('Просмотры публикаций', row.measured ? number.format(row.views) : '—');
        if (row.measured) viewsCell.append(element('span', 'publisher-detail', coverage(row.measured, row.mentions)));
        tr.append(viewsCell);
      }
      if (showSubscribers) {
        const {subscribers, approximate} = row.audience;
        tr.append(valueCell('Подписчики', Number.isFinite(subscribers) ? `${approximate ? '≈ ' : ''}${number.format(subscribers)}` : '—'));
      }
      tr.append(valueCell('Последняя публикация', dateNode(row.publishedAt)));
      return tr;
    }));
    byId('source-mentions-table').hidden = !rows.length;
    byId('source-mentions-empty').hidden = rows.length > 0;
    sourceMentions.more.hidden = rows.length <= sourceMentionsLimit;
  }

  function renderRanking(platform) {
    const query = normalize(ranking.search.value);
    const sort = ranking.sort.value;
    const rowsByPlatform = publishers.filter(row => row.type === platform);
    const rows = rowsByPlatform.filter(row => {
      if (ranking.tier.value !== 'all' && ranking.tier.value !== tier(row.audience.subscribers)) return false;
      return !query || normalize(`${row.name} ${row.url}`).includes(query);
    });
    rows.sort((a, b) => {
      if (sort === 'name') return collator.compare(a.label, b.label);
      const rankValue = row => sort === 'mentions' ? publisherMentions.get(row.key) || 0
        : sort === 'recent' ? recent(row.lastPublishedAt) : score(row.audience[sort]);
      return rankValue(b) - rankValue(a) || collator.compare(a.label, b.label);
    });

    ranking.list.replaceChildren(...rows.slice(0, limits[sourceView]).map(row => {
      const tr = element('tr');
      const badgeCell = element('td', 'publisher-rank-cell');
      const level = tier(row.audience.subscribers);
      const badge = element('span', 'publisher-tier', level === 'unknown' ? '—' : level);
      badge.dataset.tier = level;
      if (level === 'unknown') badge.title = 'Нет данных о числе подписчиков';
      badgeCell.append(badge);
      const nameCell = element('th', 'publisher-name-cell');
      nameCell.scope = 'row';
      const subline = element('div', 'publisher-subline');
      subline.append(platformBadge(row.type));
      nameCell.append(externalLink(row.url, row.label, 'publisher-name'), subline);

      const audience = row.audience;
      const subscribers = Number.isFinite(audience.subscribers)
        ? `${audience.approximate ? '≈ ' : ''}${number.format(audience.subscribers)}` : '—';
      const subscriberCell = valueCell('Подписчики', subscribers);
      if (audience.measuredAt && subscribers !== '—') subscriberCell.title = `Замер ${formatDate(audience.measuredAt)}`;
      const viewsCell = valueCell('Медиана просмотров', Number.isFinite(audience.medianViews) ? number.format(audience.medianViews) : '—');
      if (audience.viewsSample) viewsCell.append(element('span', 'publisher-detail', `Постов в расчёте: ${number.format(audience.viewsSample)}`));
      const mentions = publisherMentions.get(row.key) || 0;
      tr.append(badgeCell, nameCell, subscriberCell, viewsCell, valueCell('Упоминания в ленте', publisherMentionsButton({...row, mentions})),
        valueCell('Последний пост', dateNode(row.lastPublishedAt)));
      return tr;
    }));
    const measured = rowsByPlatform.filter(row => Number.isFinite(row.audience.subscribers)).length;
    const labels = {Telegram: ['Каналов', 'Каналы Telegram'], VK: ['Сообществ', 'Сообщества VK'],
      Instagram: ['Страниц', 'Публичные страницы Instagram'], MAX: ['Каналов', 'Публичные каналы MAX']};
    const [label, caption] = labels[platform];
    byId('publishers-caption').textContent = caption;
    byId('max-catalogue-credit').hidden = platform !== 'MAX';
    const checked = ['Instagram', 'MAX'].includes(platform) ? ` · Доступно: ${number.format(rowsByPlatform.filter(row => row.ok).length)}` : '';
    ranking.count.textContent = `${label}: ${number.format(rows.length)} из ${number.format(rowsByPlatform.length)}${checked} · С данными об аудитории: ${number.format(measured)}`;
    byId('publishers-table-shell').hidden = !rows.length;
    byId('publishers-empty').hidden = rows.length > 0;
    ranking.more.hidden = rows.length <= limits[sourceView];
  }

  function mediaDetails(source) {
    const url = publicUrl(source.url);
    const format = source.type === 'Официальный сайт' ? 'official' : source.format || 'rss';
    const feedUrl = url ? new URL(url) : null;
    const indexedDomain = format === 'google'
      ? feedUrl?.searchParams.get('q')?.match(/\bsite:([a-z0-9.-]+)(?=\s|$)/i)?.[1]
      : null;
    const website = publicUrl(source.site) || (indexedDomain ? publicUrl(`https://${indexedDomain}/`) : feedUrl?.origin);
    return {format, label: mediaFormatLabels[format] || source.type, website, hostname: website ? new URL(website).hostname : ''};
  }

  function renderMedia() {
    const query = normalize(media.search.value);
    const sort = media.sort.value;
    const directory = sources.filter(source => ['СМИ / RSS', 'Официальный сайт'].includes(source.type))
      .map(source => ({...source, ...mediaDetails(source)}));
    const rows = directory.filter(row => {
      if (media.format.value !== 'all' && row.format !== media.format.value) return false;
      return !query || normalize(`${row.name} ${row.hostname} ${row.url}`).includes(query);
    });
    rows.sort((a, b) => {
      const byName = collator.compare(a.name, b.name);
      if (sort === 'recent') return recent(b.lastPublishedAt) - recent(a.lastPublishedAt) || byName;
      if (sort === 'count') return score(b.count) - score(a.count) || byName;
      return byName;
    });
    media.list.replaceChildren(...rows.slice(0, limits.media).map(row => {
      const tr = element('tr');
      const name = element('th', 'publisher-name-cell');
      name.scope = 'row';
      name.append(externalLink(row.website || row.url, row.name, 'publisher-name'));
      if (row.hostname) name.append(element('span', 'publisher-detail', row.hostname));
      const read = row.ok ? number.format(row.count ?? 0) : healthStatus(row) === 'deferred' ? 'Отложено' : 'Ошибка проверки';
      tr.append(name, valueCell('Подключение', externalLink(row.format === 'dzen' ? row.website || row.url : row.feedUrl || row.url, row.label)),
        valueCell('Прочитано записей', read), valueCell('Последняя публикация', dateNode(row.lastPublishedAt)));
      return tr;
    }));
    media.count.textContent = `Источников: ${number.format(rows.length)} из ${number.format(directory.length)}`;
    byId('media-table-shell').hidden = !rows.length;
    byId('media-empty').hidden = rows.length > 0;
    media.more.hidden = rows.length <= limits.media;
  }

  function healthStatus(source) {
    if (source.ok) return 'ok';
    return source.deferred || String(source.error ?? '').startsWith('Проверка отложена') ? 'deferred' : 'failed';
  }

  function healthRefreshButton(platform, label, url = '') {
    const key = url || platform;
    const button = element('button', 'news-button news-health-refresh', 'Обновить');
    button.type = 'button';
    button.setAttribute('aria-label', `Обновить ${label}`);
    button.dataset.refreshKey = key;
    button.addEventListener('click', () => refreshSource(platform, label, url));
    setHealthRefreshState(button);
    return button;
  }

  function setHealthRefreshState(button) {
    button.disabled = Boolean(newsRefreshKey);
    button.textContent = newsRefreshKey === button.dataset.refreshKey ? 'В работе…' : 'Обновить';
  }

  function setHealthExportState(button) {
    button.disabled = Boolean(healthExportPlatform);
    button.textContent = healthExportPlatform === button.dataset.exportPlatform ? 'Готовим Excel…' : 'Выгрузить Excel';
  }

  function setRefreshLabel() {
    const instagramView = view === 'sources' && sourceView === 'instagram';
    if (newsRefreshKey === 'full') refresh.textContent = 'Проверка…';
    else if (instagramView) refresh.textContent = newsRefreshKey === 'Instagram' ? 'Поиск…' : 'Обновить Instagram';
    else refresh.textContent = 'Обновить';
  }

  function setNewsRefreshKey(key) {
    newsRefreshKey = key;
    refresh.disabled = loading || Boolean(key);
    setRefreshLabel();
    for (const button of sourceSections.check.querySelectorAll('.news-health-refresh')) {
      setHealthRefreshState(button);
    }
  }

  function renderHealthOverview() {
    if (healthOverviewSources === sources) return;
    const newCounts = () => ({total: 0, ok: 0, failed: 0, deferred: 0});
    const counts = new Map([...health.platform.options].map(option => [option.value, newCounts()]));
    const overall = counts.get('all');
    for (const source of sources) {
      if (!counts.has(source.type)) {
        health.platform.add(new Option(source.type, source.type));
        counts.set(source.type, newCounts());
      }
      const status = healthStatus(source);
      const platformCounts = counts.get(source.type);
      overall.total += 1;
      overall[status] += 1;
      if (platformCounts === overall) continue;
      platformCounts.total += 1;
      platformCounts[status] += 1;
    }
    const options = [...health.platform.options];
    options.push(options.shift());
    health.overview.replaceChildren(...options.map(option => {
      const {total, ok, failed, deferred} = counts.get(option.value);
      const tr = element('tr');
      if (option.value === 'all') tr.className = 'news-health-total';
      const name = element('th');
      name.scope = 'row';
      const button = element('button', 'news-health-platform', option.value === 'all' ? 'Всего проверок' : option.textContent);
      button.type = 'button';
      button.value = option.value;
      button.setAttribute('aria-controls', health.list.id);
      const controls = element('div', 'news-health-platform-controls');
      controls.append(button);
      if (total) {
        const actions = element('div', 'news-health-platform-actions');
        if (refreshPlatforms.has(option.value)) actions.append(healthRefreshButton(option.value, option.textContent));
        const download = element('button', 'news-button news-health-export');
        const label = option.value === 'all' ? 'Все площадки' : option.textContent;
        download.type = 'button';
        download.dataset.exportPlatform = option.value;
        download.setAttribute('aria-label', `Выгрузить Excel · ${label}`);
        download.addEventListener('click', () => downloadHealthSources(option.value, label));
        setHealthExportState(download);
        actions.append(download);
        controls.append(actions);
      }
      name.append(controls);
      const available = element('td', 'news-health-available', number.format(ok));
      const share = element('small', 'publisher-detail', total ? percent.format(ok / total) : '—');
      share.title = 'Доля доступных';
      available.append(share);
      tr.append(name, element('td', '', number.format(total)), available,
        element('td', failed ? 'news-health-unavailable' : '', number.format(failed)),
        element('td', deferred ? 'news-health-deferred' : '', number.format(deferred)));
      return tr;
    }));
    healthOverviewSources = sources;
  }

  function healthFailureReason(source, status) {
    const error = source.error || '';
    if (status === 'deferred' && /^Ожидает первой проверки/i.test(error)) return 'Ожидает первой проверки';
    if (status === 'deferred') return /истекло время/i.test(error) ? 'Истекло время сбора' : 'Достигнут лимит запросов';
    if (/\b429\b/.test(error)) return 'Источник ограничил запросы';
    if (/\b(?:401|403)\b/.test(error)) return 'Доступ закрыт';
    if (/\b(?:404|410)\b/.test(error)) return 'Страница не найдена';
    if (/timed?\s*out|timeout|\b408\b/i.test(error)) return 'Источник долго не отвечал';
    if (/\b50[0-9]\b/.test(error)) return 'Ошибка сервера источника';
    if (/no element found|invalid token|not well-formed|syntax error|mismatched tag/i.test(error)) return 'Неверный формат ленты';
    if (/не отдал|не найдена в открытой|нет (?:доступных |текстовых )?(?:записей|постов)/i.test(error)) return 'Публичные записи не получены';
    if (/certificate|ssl/i.test(error)) return 'Ошибка защищённого соединения';
    if (/urlopen error|connection|network|name resolution|nodename|incomplete/i.test(error)) return 'Ошибка подключения';
    return 'Другие причины';
  }

  function healthRows(platform) {
    const query = normalize(health.search.value);
    const selectedStatus = health.status.value;
    const rows = [];
    for (const source of sources) {
      if (platform !== 'all' && platform !== source.type) continue;
      const status = healthStatus(source);
      if (selectedStatus !== 'all' && selectedStatus !== status) continue;
      if (query && !normalize(`${source.name} ${source.url}`).includes(query)) continue;
      rows.push({...source, status});
    }
    const order = {failed: 0, deferred: 1, ok: 2};
    rows.sort((a, b) => order[a.status] - order[b.status]
      || recent(b.checkedAt) - recent(a.checkedAt) || collator.compare(a.name, b.name));
    return rows;
  }

  function renderHealth() {
    renderHealthOverview();
    for (const button of health.overview.querySelectorAll('.news-health-platform')) {
      button.setAttribute('aria-pressed', String(button.value === health.platform.value));
    }
    const rows = healthRows(health.platform.value);
    const reasons = new Map();
    for (const source of rows) {
      if (source.status === 'ok') continue;
      const label = healthFailureReason(source, source.status);
      reasons.set(label, 1 + (reasons.get(label) || 0));
    }
    const displayed = rows.slice(0, limits.check);
    health.list.replaceChildren(...displayed.map(source => {
      const row = element('li', `news-health-row is-${source.status}`);
      const name = element('div');
      const detail = mediaFormatLabels[source.format];
      name.append(externalLink(source.site || source.url, source.name), element('span', 'publisher-detail', detail || source.type));
      const description = source.ok ? `Доступен · прочитано записей ${number.format(source.count ?? 0)}`
        : source.status === 'deferred' ? (source.error || 'Проверка отложена') : `Недоступен · ${source.error || 'нет данных'}`;
      const result = element('span', '', description);
      if (source.lastPublishedAt) result.append(element('span', 'publisher-detail', `Последняя публикация ${formatDate(source.lastPublishedAt)}`));
      const checked = element('div');
      checked.append(element('span', 'publisher-detail', source.status === 'deferred' ? 'Отложено' : 'Проверено'), dateNode(source.checkedAt));
      row.append(name, result, checked);
      if (refreshPlatforms.has(source.type) && source.url) {
        row.append(healthRefreshButton(source.type, source.name, source.url));
      }
      return row;
    }));
    health.problems.hidden = !reasons.size;
    health.reasons.replaceChildren(...[...reasons].sort((a, b) => b[1] - a[1] || collator.compare(a[0], b[0])).map(([label, amount]) => {
      const li = element('li');
      li.append(element('span', '', label), element('strong', '', number.format(amount)));
      return li;
    }));
    health.count.textContent = `Показано ${number.format(displayed.length)} из ${number.format(rows.length)}`;
    byId('news-health-run').textContent = lastFullSnapshotAt && lastFullSnapshotAt !== lastSnapshotAt
      ? `Общий сбор от ${formatDate(lastFullSnapshotAt)} · Выгрузка от ${formatDate(lastSnapshotAt)}`
      : `Выгрузка от ${formatDate(lastSnapshotAt)}`;
    byId('health-empty').hidden = rows.length > 0;
    health.more.hidden = rows.length <= displayed.length;
  }

  async function downloadHealthSources(platform, label) {
    if (healthExportPlatform) return;
    const rows = healthRows(platform);
    health.exportStatus.hidden = false;
    health.exportStatus.classList.remove('is-error');
    if (!rows.length) {
      health.exportStatus.textContent = `${label} · Нет источников по заданным условиям.`;
      return;
    }
    const exportedDay = dayKey(lastSnapshotAt);
    healthExportPlatform = platform;
    health.overview.querySelectorAll('.news-health-export').forEach(setHealthExportState);
    health.exportStatus.textContent = `${label} · Готовим Excel…`;
    try {
      const {makeSourcesWorkbook} = await import('./news-sources-excel.mjs?v=1');
      const labels = {ok: 'Доступен', deferred: 'Проверка отложена', failed: 'Недоступен'};
      const platforms = new Map([...health.platform.options].map(option => [option.value, option.textContent]));
      const file = await makeSourcesWorkbook(rows, source => {
        const checkedAt = source.status === 'deferred' ? source.lastAttemptedAt : source.checkedAt;
        return [
          publisherName(source), platforms.get(source.type) || source.type, source.site || source.url,
          labels[source.status], source.ok ? source.count ?? 0 : null, checkedAt ? formatDate(checkedAt) : '',
          source.lastPublishedAt ? formatDate(source.lastPublishedAt) : '',
          source.ok ? '' : healthFailureReason(source, source.status)
        ];
      });
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      const filename = platform === 'all' ? 'Источники новостей' : `Источники новостей — ${label.replace(/[\\/:*?"<>|]/g, ' ')}`;
      link.download = `${filename} ${exportedDay}.xlsx`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 20000);
      health.exportStatus.textContent = `${label} · Строк в файле ${number.format(rows.length)}`;
    } catch {
      health.exportStatus.classList.add('is-error');
      health.exportStatus.textContent = `${label} · Не удалось создать файл. Попробуйте ещё раз.`;
    } finally {
      healthExportPlatform = '';
      health.overview.querySelectorAll('.news-health-export').forEach(setHealthExportState);
    }
  }

  function statsDescription(day, counts) {
    return `${dayFormat.format(new Date(day))} · Всего ${number.format(counts.total)} · Негативных ${number.format(counts.negative)} · Нейтральных ${number.format(counts.neutral)} · Позитивных ${number.format(counts.positive)}`;
  }

  function currentStatsSelection() {
    return statsSelections[view === 'sources' && sourceView === 'instagram' ? 'instagram' : view];
  }

  function openStatsDay(day) {
    const selection = currentStatsSelection();
    selection.day = day;
    if (selection === statsSelections.instagram) {
      limits.instagramPosts = pageSize.instagramPosts;
      renderInstagramPosts();
      return;
    }
    if (view !== 'sources') followStatsPeriod = true;
    else sourceMentionsLimit = sourceMentionsPageSize;
    render();
  }

  function setFeedDates(from, to) {
    if (filter.period.value !== 'custom' || filter.from.value !== from || filter.to.value !== to) limits.feed = pageSize.feed;
    filter.period.value = 'custom';
    filter.from.value = from;
    filter.to.value = to;
  }

  function getStatsPeriod(period) {
    const days = Number(period);
    const last = dayKey(lastSnapshotAt);
    return {days, last, first: last ? daysBefore(last, days - 1) : ''};
  }

  function setPressedButtonValue(buttons, value) {
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.value === value));
  }

  function openStatsTone(group) {
    const selection = currentStatsSelection();
    if (selection === statsSelections.instagram) {
      instagramTone = group;
      limits.instagramPosts = pageSize.instagramPosts;
      renderInstagramPosts();
      instagramPosts.panel.scrollIntoView({block: 'start'});
      return;
    }
    const {period, day} = selection;
    const {first, last} = getStatsPeriod(period);
    if (!last) return;
    const platform = view === 'sources' ? sourcePlatforms[sourceView] : '';
    const sort = filter.sort.value;
    resetFeed(view !== 'sources');
    filter.sort.value = sort;
    tone = group === 'total' ? 'all' : group;
    followStatsPeriod = !platform;
    setFeedDates(day || first, day || last);
    if (platform) {
      filter.platform.value = platform;
      selectView('feed', true);
    }
    showNewsResults();
  }

  function showNewsResults() {
    renderFeed();
    if (count.getBoundingClientRect().top > window.innerHeight - 120) count.scrollIntoView({block: 'center'});
  }

  function renderStatsMetrics(group, metrics, count) {
    const list = element('span', 'news-stats-metric-list');
    for (const [key, label] of Object.entries(statsMetrics)) {
      const {sum, measured} = metrics[key];
      const row = element('span', 'news-stats-metric');
      row.dataset.metric = key;
      const value = element('span', 'news-stats-metric-amount');
      const coverage = measured ? `Данные по ${number.format(measured)} из ${number.format(count)} публикаций` : 'Нет данных';
      value.title = coverage;
      value.append(element('span', 'news-stats-metric-value', measured ? number.format(sum) : '—'), element('span', 'sr-only', ` · ${coverage}`));
      row.append(element('span', 'news-stats-metric-label', label), value);
      list.append(row);
    }
    byId(`news-stats-${group}-metrics`).replaceChildren(list);
  }

  function renderStats(articles) {
    const selection = currentStatsSelection();
    const {period} = selection;
    const {days, first, last} = getStatsPeriod(period);
    if (!last) return;
    const totals = {total: 0, negative: 0, neutral: 0, positive: 0};
    const engagement = Object.fromEntries(Object.keys(totals).map(group => [group,
      Object.fromEntries(Object.keys(statsMetrics).map(metric => [metric, {sum: 0, measured: 0}]))]));
    const daily = new Map(Array.from({length: days}, (_, index) => [daysBefore(last, days - 1 - index), {...totals}]));
    const dayOutsidePeriod = selection.day && !daily.has(selection.day);
    if (dayOutsidePeriod) selection.day = '';
    const selectedDay = selection.day;
    for (const item of articles) {
      const counts = daily.get(item.day);
      if (!counts) continue;
      counts.total += 1;
      counts[item.sentiment] += 1;
      if (selectedDay && item.day !== selectedDay) continue;
      for (const group of ['total', item.sentiment]) {
        totals[group] += 1;
        for (const [metric, stat] of Object.entries(engagement[group])) {
          const value = item.engagement?.[metric];
          if (!Number.isFinite(value) || value < 0) continue;
          stat.sum += value;
          stat.measured += 1;
        }
      }
    }

    if (view !== 'sources' && followStatsPeriod) setFeedDates(selectedDay || first, selectedDay || last);
    byId('news-stats-range').textContent = selectedDay
      ? dayFormat.format(new Date(selectedDay))
      : `${dayFormat.format(new Date(first))} — ${dayFormat.format(new Date(last))}`;
    statsResetDay.hidden = !selectedDay;
    for (const [group, count] of Object.entries(totals)) {
      byId(`news-stats-${group}`).textContent = number.format(count);
      renderStatsMetrics(group, engagement[group], count);
    }

    const peak = Math.max(...[...daily.values()].map(counts => counts.total));
    const step = Math.max(1, Math.ceil(peak / 4));
    const scale = 4 * step;
    const axis = element('div', 'news-stats-axis');
    axis.setAttribute('aria-hidden', 'true');
    for (let tick = scale; tick >= 0; tick -= step) axis.append(element('span', '', number.format(tick)));

    const plot = element('div', 'news-stats-plot');
    const activeDay = statsChart.contains(document.activeElement) ? document.activeElement.dataset.day : '';
    const detailDay = selectedDay || last;
    const revealDetailDay = statsChart.dataset.period !== period || dayOutsidePeriod;
    let detailButton;
    let activeButton;
    for (const [day, counts] of daily) {
      const button = element('button', 'news-stats-column');
      button.type = 'button';
      button.dataset.day = day;
      button.title = statsDescription(day, counts);
      button.setAttribute('aria-label', button.title);
      button.setAttribute('aria-controls', selection === statsSelections.instagram
        ? instagramPosts.list.id : view !== 'sources' ? list.id : sourceMentions.panel.id);
      button.setAttribute('aria-pressed', String(day === selectedDay));
      button.addEventListener('click', () => openStatsDay(day));
      if (day === activeDay) activeButton = button;
      if (day === detailDay) detailButton = button;

      const bar = element('span', 'news-stats-bar');
      bar.style.height = `${counts.total / scale * 100}%`;
      bar.setAttribute('aria-hidden', 'true');
      for (const key of statsTones) {
        if (!counts[key]) continue;
        const segment = element('span', `news-stats-segment is-${key}`);
        segment.style.flexGrow = counts[key];
        bar.append(segment);
      }
      bar.append(element('span', 'news-stats-number', number.format(counts.total)));
      const date = element('time', 'news-stats-date', shortDayFormat.format(new Date(day)));
      date.dateTime = day;
      button.append(bar, date);
      plot.append(button);
    }

    statsChart.dataset.period = period;
    statsChart.style.setProperty('--days', days);
    statsChart.replaceChildren(axis, plot);
    statsDayLabel.textContent = statsDescription(detailDay, daily.get(detailDay));
    statsCard.hidden = false;
    if (revealDetailDay) {
      const viewport = statsChart.parentElement;
      viewport.scrollLeft = detailButton.offsetLeft + detailButton.offsetWidth - viewport.clientWidth;
    }
    activeButton?.focus({preventScroll: true});
  }

  function render() {
    if (!lastSnapshotAt) return;
    if (view !== 'sources') {
      const selectedObject = objectFilter === 'all' ? null : topicButtons.find(button => button.dataset.newsObject === objectFilter);
      const topic = view === 'promotions' && feed !== 'luzhniki' ? topicLinks.find(link => link.dataset.newsTopic === feed) : null;
      const subject = rinkName || selectedObject?.textContent || topic?.textContent;
      const title = view === 'promotions' ? 'Акции по дням' : 'Публикации по дням';
      statsTitle.textContent = subject ? `${title} · ${subject}` : title;
      renderStats(articlesForObject(articlesForView()));
      renderFeed();
    } else if (sourceView === 'check') renderHealth();
    else if (sourceView === 'rating') renderSourceMentions();
    else if (sourceView === 'instagram') {
      renderInstagramPosts();
      renderRanking('Instagram');
    }
    else {
      renderStats(items.filter(item => item.platform === sourcePlatforms[sourceView]));
      renderSourceMentions();
      if (sourceView === 'media') renderMedia();
      else renderRanking(sourcePlatforms[sourceView]);
    }
  }

  function selectView(next, updateUrl, section = sourceView) {
    const promotions = next === 'promotions';
    const promotionsChanged = promotions !== (view === 'promotions');
    if (promotionsChanged) {
      limits.feed = pageSize.feed;
      if (followStatsPeriod) {
        filter.period.value = 'all';
        filter.from.value = filter.to.value = '';
        followStatsPeriod = false;
      }
    }
    view = next;
    if (promotionsChanged && lastSnapshotAt) updateFeedSources();
    const instagram = section === 'instagram';
    if (section !== sourceView) resetSourceLimits();
    sourceView = section;
    setRefreshLabel();
    instagramPosts.panel.hidden = !instagram;
    sourceMentions.panel.hidden = section === 'check' || instagram;
    sourceMentions.platform.hidden = section !== 'rating';
    sourceMentions.sort.closest('label').hidden = section === 'rating';
    const statsHome = next === 'sources' ? sourceMentions.panel.parentElement : statsFeedHome;
    const statsAnchor = next === 'sources' ? sourceMentions.panel : byId('news-feed-filters');
    if (statsCard !== statsAnchor && (statsCard.parentElement !== statsHome || statsCard.nextElementSibling !== statsAnchor)) {
      statsHome.insertBefore(statsCard, statsAnchor);
      delete statsChart.dataset.period;
    }
    statsCard.hidden = !lastSnapshotAt || (next === 'sources' && ['check', 'rating'].includes(section));
    setPressedButtonValue(statsPeriodButtons, currentStatsSelection().period);
    for (const tile of statsToneTiles) {
      tile.setAttribute('aria-controls', next === 'sources' && instagram ? instagramPosts.list.id : list.id);
      if (next === 'sources') tile.setAttribute('aria-pressed', 'false');
    }
    for (const tab of panels) {
      const selected = tab.dataset.newsView === next;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }
    statsFeedHome.hidden = next === 'sources';
    promotionTopics.hidden = !promotions;
    byId('news-sources-panel').hidden = next !== 'sources';
    statsFeedHome.setAttribute('aria-labelledby', promotions ? 'news-promotions-tab' : 'news-feed-tab');
    const searchLabel = promotions ? 'Поиск по акциям' : 'Поиск по новостям';
    filter.search.placeholder = searchLabel;
    byId('news-search-label').textContent = searchLabel;
    byId('news-empty').textContent = promotions ? 'Публикаций об акциях по заданным условиям нет.' : 'Публикаций по заданным условиям нет.';
    const pageTitle = promotions ? 'Акции' : 'Новости';
    document.title = rinkName ? `${pageTitle} · ${rinkName}` : `${pageTitle} ${topicLabels[feed]}`;
    const listTitle = promotions ? 'Публикации об акциях' : 'Публикации';
    list.setAttribute('aria-label', rinkName ? `${listTitle} · ${rinkName}` : `${listTitle} ${topicLabels[feed]}`);
    const currentLink = sourceLinks.find(link => link.dataset.newsSourceView === sourceView);
    statsTitle.textContent = next === 'feed' ? 'Публикации по дням' : `Публикации по дням · ${currentLink.textContent.trim()}`;
    for (const link of sourceLinks) {
      if (link === currentLink) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    }
    for (const panel of new Set(Object.values(sourceSections))) panel.hidden = panel !== sourceSections[sourceView];
    if (sourceSections[sourceView] === byId('news-rank-panel')) {
      byId('news-rank-panel').setAttribute('aria-labelledby', currentLink.id);
    }
    const sectionHash = next === 'sources' ? currentLink.hash : promotions ? '#promotions' : '';
    for (const link of [...topicLinks, ...rinkTabs.querySelectorAll('a')]) link.hash = sectionHash;
    if (updateUrl) {
      const url = new URL(location.href);
      url.hash = sectionHash;
      history.replaceState(null, '', url);
    }
    render();
  }

  function resetFeed(keepObject = false) {
    if (!keepObject) setObjectFilter('all');
    followStatsPeriod = false;
    filter.search.value = filter.from.value = filter.to.value = '';
    filter.period.value = filter.platform.value = filter.source.value = 'all';
    filter.sort.value = 'new';
    tone = 'all';
    limits.feed = pageSize.feed;
  }

  function setFeedFiltersOpen(open) {
    filterToggle.setAttribute('aria-expanded', String(open));
    filterFields.hidden = !open;
  }

  function sourceCoverage(rows) {
    const counts = {ok: 0, failed: 0, deferred: 0};
    for (const row of rows) counts[healthStatus(row)]++;
    return counts;
  }

  function renderLogSnapshot() {
    const coverage = sourceCoverage(sources);
    byId('news-log-snapshot').textContent = lastSnapshotAt ? formatDate(lastSnapshotAt) : 'Выгрузка ещё не загружена.';
    const coverageLine = byId('news-log-coverage');
    coverageLine.hidden = !lastSnapshotAt;
    coverageLine.textContent = `Доступны ${number.format(coverage.ok)} из ${number.format(sources.length)} · Недоступны ${number.format(coverage.failed)} · Отложены ${number.format(coverage.deferred)}`;
    const fullLine = byId('news-log-full');
    fullLine.hidden = !lastFullSnapshotAt || lastFullSnapshotAt === lastSnapshotAt;
    fullLine.textContent = fullLine.hidden ? '' : `Последний полный сбор от ${formatDate(lastFullSnapshotAt)}.`;
    byId('news-log-check').hidden = !coverage.failed && !coverage.deferred;
  }

  function renderLogHistory() {
    byId('news-log-empty').hidden = logHistory.length > 0;
    byId('news-log-history').replaceChildren(...logHistory.map(entry => {
      const row = element('li', entry.failed ? 'is-error' : '');
      row.append(dateNode(entry.at), element('strong', '', entry.message));
      return row;
    }));
  }

  function recordNewsLog(attempt, message, failed = false) {
    const entry = {attempt, message, failed, at: new Date().toISOString()};
    logHistory = [entry, ...logHistory.filter(item => item.attempt !== attempt)].slice(0, 8);
    try { sessionStorage.setItem(logHistoryKey, JSON.stringify(logHistory)); }
    catch { /* Keep the current in-memory log when storage is unavailable. */ }
    if (logDialog.open) renderLogHistory();
  }

  function requestFailure(error) {
    if (error?.name === 'AbortError' || error?.name === 'TimeoutError') return 'превышено время ожидания';
    if (Number.isInteger(error?.status)) return `HTTP ${error.status}`;
    return 'ответ недоступен';
  }

  function dispatchFailure(snapshot) {
    if (snapshot.fullSync === 'not_configured') return 'Сбор не запущен. На сервере отсутствует ключ GitHub Actions.';
    const status = snapshot.fullSyncHttpStatus;
    const reason = {401: 'GitHub отклонил ключ', 403: 'GitHub ограничил доступ к запуску', 404: 'GitHub не нашёл сборщик или ограничил к нему доступ',
      422: 'GitHub отклонил параметры запуска', 429: 'GitHub ограничил частоту запросов'}[status];
    if (Number.isInteger(status)) return `GitHub не запустил сбор (HTTP ${status}).${reason ? ` ${reason}.` : ''}`;
    if (snapshot.fullSyncError === 'timeout') return 'Запрос на запуск сбора не дождался ответа GitHub.';
    if (snapshot.fullSyncError === 'connection') return 'Сервер не смог подключиться к GitHub для запуска сбора.';
    return 'Сервер сообщил об ошибке запуска сбора.';
  }

  async function showNewsLogs() {
    renderLogSnapshot();
    renderLogHistory();
    const connection = byId('news-log-connection');
    const runsStatus = byId('news-log-runs-status');
    const runs = byId('news-log-runs');
    connection.classList.remove('is-error');
    connection.textContent = 'Проверяю подключение…';
    runsStatus.hidden = false;
    runsStatus.textContent = 'Загрузка журнала…';
    runs.replaceChildren();
    logDialog.showModal();

    await Promise.all([
      getLive('GET', '?status=1').then(data => {
        if (typeof data?.fullSyncConfigured !== 'boolean') {
          connection.textContent = 'Сервер не предоставил статус подключения.';
          return;
        }
        connection.classList.toggle('is-error', !data.fullSyncConfigured);
        connection.textContent = data.fullSyncConfigured
          ? 'Ключ для ручного запуска настроен.'
          : 'Полный сбор с кнопки недоступен. На сервере отсутствует ключ GitHub Actions.';
      }).catch(error => {
        connection.classList.add('is-error');
        connection.textContent = `Не удалось проверить сервер (${requestFailure(error)}).`;
      }),
      getNewsRuns().then(workflowHistory => {
        runsStatus.hidden = workflowHistory.length > 0;
        runsStatus.textContent = 'В GitHub пока нет запусков.';
        const lastSuccessfulFull = workflowHistory.find(run => run.status === 'completed' &&
          run.conclusion === 'success' && ['Update news', 'Full news scan'].includes(run.display_title));
        runs.replaceChildren(...workflowHistory.slice(0, 6).map(run => {
          const outcomes = {success:'Завершён', failure:'Ошибка', cancelled:'Отменён', timed_out:'Истекло время', skipped:'Пропущен', action_required:'Требуется действие'};
          const inProgress = {queued:'В очереди', waiting:'Ожидает', pending:'Ожидает', requested:'Запрошен', in_progress:'Выполняется'};
          const mode = {'Full news scan':'Полный сбор', 'Incremental news scan':'Быстрый сбор'}[run.display_title];
          const trigger = mode || {schedule:'По расписанию', workflow_dispatch:'Вручную', push:'При изменении кода'}[run.event] || 'Запуск';
          const status = run.status === 'completed' ? outcomes[run.conclusion] || 'Завершён' : inProgress[run.status] || 'Ожидает';
          const row = element('li', ['failure', 'timed_out'].includes(run.conclusion) ? 'is-error' : '');
          const title = element('strong');
          title.append(externalLink(run.html_url, `${trigger} · ${status}`));
          row.append(title, dateNode(run.run_started_at || run.created_at));
          if (run === lastSuccessfulFull && lastFullSnapshotAt && recent(lastFullSnapshotAt) < recent(run.created_at)) {
            row.append(element('span', '', 'Общая выгрузка по этому запуску пока не обновилась.'));
          }
          return row;
        }));
      }).catch(error => { runsStatus.textContent = `Не удалось получить журнал GitHub (${requestFailure(error)}).`; })
    ]);
  }

  async function getJson(url, options = {}, timeout = 12000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(url, {cache: 'no-store', ...options, signal: controller.signal});
      if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), {status: response.status});
      return await response.json();
    } finally { clearTimeout(timer); }
  }

  async function getLive(method, query = '') {
    const headers = legacySite ? {'X-Luzhniki-Password': sessionStorage.getItem(passwordKey) || ''} : {};
    const body = await getJson(`${liveApi}${query}`, {method, headers}, method === 'POST' ? 90000 : 12000);
    return body.data;
  }

  async function getPublishedSnapshot(address) {
    const snapshot = await getJson(address, {}, 10000);
    if (snapshot?.sourcesFile !== 'news-data-sources.json') return snapshot;
    const dataUrl = new URL(address, location.href);
    const sourceUrl = new URL(snapshot.sourcesFile, dataUrl);
    sourceUrl.search = dataUrl.search;
    const statuses = await getJson(sourceUrl, {}, 10000);
    if (statuses?.updatedAt !== snapshot.updatedAt || !Array.isArray(statuses.sources)) {
      throw new Error('Выгрузки новостей и источников относятся к разным сборам');
    }
    return {...snapshot, sources: statuses.sources};
  }

  async function getPublished() {
    const now = Date.now();
    const versionUrl = new URL(remoteVersion);
    versionUrl.searchParams.set('t', Math.floor(now / 60000));
    const manifest = await getJson(versionUrl, {}, 2000).catch(() => null);
    const versionTime = Date.parse(manifest?.updatedAt);
    if (Number.isFinite(versionTime) && lastSnapshot && versionTime <= Date.parse(lastSnapshotAt)) return lastSnapshot;
    const version = Number.isFinite(versionTime) ? versionTime : now;
    const local = `news-data.json?t=${version}`;

    if (Number.isFinite(versionTime)) {
      const snapshot = await getPublishedSnapshot(`${remote}?t=${version}`).catch(() => null);
      if (isNewsSnapshot(snapshot) && Date.parse(snapshot.updatedAt) >= versionTime) return snapshot;
    }
    const results = await Promise.allSettled([
      getPublishedSnapshot(local),
      getPublishedSnapshot(`${remote}?t=${version}`)
    ]);
    let latest = null;
    for (const result of results) {
      if (result.status !== 'fulfilled') continue;
      const snapshot = result.value;
      if (!isNewsSnapshot(snapshot) || !Number.isFinite(Date.parse(snapshot.updatedAt))) continue;
      if (!latest || recent(snapshot.updatedAt) > recent(latest.updatedAt)) latest = snapshot;
    }
    if (latest) return latest;
    throw results.find(result => result.status === 'rejected')?.reason || new Error('Выгрузка новостей недоступна');
  }

  function fullSnapshotAt(snapshot) {
    return Object.hasOwn(snapshot, 'fullUpdatedAt') ? snapshot.fullUpdatedAt : snapshot.updatedAt;
  }

  async function getNewsRuns() {
    const data = await getJson(workflowRuns);
    if (!Array.isArray(data?.workflow_runs)) throw Error('Invalid workflow response');
    return data.workflow_runs;
  }

  async function waitForPublishedNews(isReady, requestedAt, waitMinutes) {
    const deadline = requestedAt + waitMinutes * 60_000;
    let checksWithoutStatus = 0;
    while (Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 90000));
      const runs = await getNewsRuns().catch(() => null);
      if (runs) {
        checksWithoutStatus = 0;
      } else if (++checksWithoutStatus % 4 !== 0) {
        continue;
      }
      try {
        const snapshot = await getPublished();
        if (recent(snapshot.updatedAt) > recent(lastSnapshotAt)) await setData(snapshot);
        if (isReady(snapshot)) return snapshot;
      } catch { /* Повторяем проверку публикации файла. */ }
      if (runs?.every(run => run.status === 'completed')) {
        const finished = runs.filter(run => recent(run.updated_at) >= requestedAt);
        if (finished.length && !finished.some(run => run.conclusion === 'success')) return null;
      }
    }
    return null;
  }

  async function waitForFullSync(since, attemptId, requestedAt) {
    const snapshot = await waitForPublishedNews(
      data => recent(fullSnapshotAt(data)) > (since ? recent(since) : 0), requestedAt, fullSyncWaitMinutes
    );
    if (snapshot) {
      if (recent(snapshot.updatedAt) >= recent(lastSnapshotAt)) await setData(snapshot);
      const {deferred} = sourceCoverage(snapshot.sources);
      const detail = deferred ? ` Отложены: ${number.format(deferred)}.` : '';
      updated.textContent = `Выгрузка общего сбора от ${formatDate(fullSnapshotAt(snapshot))}.${detail}`;
      recordNewsLog(attemptId, `Новая выгрузка получена.${detail}`);
      return;
    }
    updated.textContent = `Новая выгрузка пока не получена. Последний сбор ${formatDate(lastSnapshotAt)}.`;
    recordNewsLog(attemptId, 'Новая выгрузка не получена. Статус запуска доступен в журнале.', true);
  }

  async function refreshSource(platform, label, source) {
    const key = source || platform;
    if (newsRefreshKey) return;
    const requestId = crypto.randomUUID();
    const report = (message, isError = false, log = message) => {
      if (platform === 'Instagram' && !source) updated.textContent = `${label} — ${message}`;
      health.refreshStatus.hidden = false;
      health.refreshStatus.textContent = `${label} — ${message}`;
      health.refreshStatus.classList.toggle('is-error', isError);
      recordNewsLog(requestId, `${label} — ${log}`, isError);
    };
    setNewsRefreshKey(key);
    report('Проверяю состояние текущего сбора…');
    try {
      if ((await getNewsRuns()).some(run => run.status !== 'completed')) {
        report(refreshBusyMessage);
        return;
      }
      const requestedAt = Math.floor(Date.now() / 1000) * 1000;
      const params = new URLSearchParams({platform: refreshPlatforms.get(platform), requestId});
      if (source) params.set('source', source);
      const response = await getLive('POST', `?${params}`);
      if (response?.fullSync === 'pending') {
        report(refreshBusyMessage);
        return;
      }
      if (response?.fullSync !== 'started' || response.requestId !== requestId) {
        report('Не удалось запустить обновление.', true, dispatchFailure(response || {}));
        return;
      }
      report(platform === 'Instagram' && !source
        ? 'Запрос принят. Ожидаю поиск публикаций и проверку источников.'
        : 'Запрос принят. Ожидаю завершения проверки.');
      const snapshot = await waitForPublishedNews(
        data => data.sourceRefreshes?.some(row => row.id === requestId), requestedAt, sourceSyncWaitMinutes
      );
      if (!snapshot) {
        report(`Результат ещё не опубликован. Последний запуск можно посмотреть в логах.`, true);
        return;
      }
      if (recent(snapshot.updatedAt) >= recent(lastSnapshotAt)) await setData(snapshot);
      const {available, deferred, total} = snapshot.sourceRefreshes.find(row => row.id === requestId);
      const failed = total - available - deferred;
      const summary = source
        ? (available ? 'Источник доступен.' : deferred ? 'Проверка отложена.' : 'Источник недоступен.')
        : `Проверка завершена. Доступны ${number.format(available)} из ${number.format(total)}, недоступны ${number.format(failed)}, отложены ${number.format(deferred)}.`;
      report(summary, available === 0);
    } catch (error) {
      report(`Не удалось обновить (${requestFailure(error)}).`, true);
    } finally {
      setNewsRefreshKey('');
    }
  }

  async function load(manual = false) {
    if (loading || (manual && newsRefreshKey)) return;
    loading = true;
    const attemptId = manual ? crypto.randomUUID() : null;
    const previousIds = new Set(items.map(item => item.id));
    const previousFullSnapshotAt = lastFullSnapshotAt;
    refresh.disabled = true;
    if (manual) {
      updated.textContent = 'Проверяю состояние текущего сбора…';
      setNewsRefreshKey('full');
    }
    try {
      if (!manual) {
        const snapshot = await getPublished().catch(() => getLive('GET'));
        if (!lastSnapshotAt || recent(snapshot.updatedAt) > recent(lastSnapshotAt)) await setData(snapshot);
        if (!newsRefreshKey) {
          updated.textContent = `Сбор ${formatDate(lastSnapshotAt)} · Доступно ${number.format(sources.filter(source => source.ok).length)} из ${number.format(sources.length)} источников`;
        }
        return;
      }
      if ((await getNewsRuns()).some(run => run.status !== 'completed')) {
        updated.textContent = refreshBusyMessage;
        recordNewsLog(attemptId, refreshBusyMessage);
        return;
      }
      const requestedAt = Math.floor(Date.now() / 1000) * 1000;
      const snapshot = await getLive('POST');
      const published = await getPublished().catch(() => null);
      const publishedSources = published?.sources ?? [];
      const liveSources = snapshot?.sources ?? [];
      const hasPublishedRanking = publishedSources.some(source => source.audience);
      const hasLiveRanking = liveSources.some(source => source.audience);
      const display = !isNewsSnapshot(snapshot) || publishedSources.length > liveSources.length || (hasPublishedRanking && !hasLiveRanking)
        ? published : snapshot;
      if (display && (!lastSnapshotAt || recent(display.updatedAt) >= recent(lastSnapshotAt))) await setData(display);
      const found = items.filter(item => !previousIds.has(item.id)).length;
      if (['started', 'pending'].includes(snapshot?.fullSync)) {
        updated.textContent = `Полный сбор запущен. Показаны данные от ${formatDate(lastSnapshotAt)}.`;
        recordNewsLog(attemptId, snapshot.fullSync === 'started' ? 'GitHub принял запрос на полный сбор.' : 'Полный сбор уже запрошен. Ожидаю выгрузку.');
        await waitForFullSync(previousFullSnapshotAt || (published && fullSnapshotAt(published)), attemptId, requestedAt);
      } else if (['not_configured', 'failed'].includes(snapshot?.fullSync)) {
        updated.textContent = `Не удалось запустить полный сбор с сайта. Показана выгрузка от ${formatDate(lastSnapshotAt)}.`;
        recordNewsLog(attemptId, dispatchFailure(snapshot), true);
      } else {
        updated.textContent = `Новых публикаций: ${number.format(found)}. Сбор ${formatDate(lastSnapshotAt)}.`;
        recordNewsLog(attemptId, `Проверка завершилась. Новых публикаций в ленте: ${number.format(found)}.`);
      }
    } catch (error) {
      updated.textContent = lastSnapshotAt
        ? `Не удалось обновить новости. Показана выгрузка от ${formatDate(lastSnapshotAt)}.`
        : 'Не удалось загрузить новости.';
      if (manual) {
        recordNewsLog(attemptId, `Запрос на обновление не завершился (${requestFailure(error)}).`, true);
      }
    } finally {
      loading = false;
      if (manual) setNewsRefreshKey('');
      else refresh.disabled = Boolean(newsRefreshKey);
    }
  }

  function watchFilters(controls, section) {
    for (const control of controls) {
      control.addEventListener(control.type === 'search' ? 'input' : 'change', () => {
        limits[section] = pageSize[section];
        if (section === 'feed') {
          if (control !== filter.sort) followStatsPeriod = false;
          renderFeed();
        } else render();
      });
    }
  }

  function syncViewFromUrl() {
    const link = sourceLinks.find(item => item.hash === location.hash);
    if (link) selectView('sources', false, link.dataset.newsSourceView);
    else if (location.hash === '#publishers') selectView('sources', false, 'telegram');
    else if (location.hash === '#sources') selectView('sources', false, 'check');
    else if (location.hash === '#promotions') selectView('promotions', false);
    else selectView('feed', location.hash === '#stats');
  }

  watchFilters(Object.values(filter), 'feed');
  for (const button of topicButtons) {
    button.addEventListener('click', () => {
      setObjectFilter(button.dataset.newsObject);
      render();
    });
  }
  for (const control of [ranking.search, ranking.tier, ranking.sort]) {
    control.addEventListener(control.type === 'search' ? 'input' : 'change', () => {
      limits.telegram = pageSize.telegram;
      limits.vk = pageSize.vk;
      limits.instagram = pageSize.instagram;
    limits.max = pageSize.max;
      render();
    });
  }
  watchFilters([media.search, media.format, media.sort], 'media');
  watchFilters([health.search, health.platform, health.status], 'check');
  health.overview.addEventListener('click', event => {
    const button = event.target.closest('.news-health-platform');
    if (!button || health.platform.value === button.value) return;
    health.platform.value = button.value;
    limits.check = pageSize.check;
    renderHealth();
  });
  for (const control of [sourceMentions.search, sourceMentions.sort]) {
    control.addEventListener(control.type === 'search' ? 'input' : 'change', () => {
      resetSourceLimits();
      renderSourceMentions();
    });
  }
  for (const buttons of [sourcePlatformButtons, sourcePeriodButtons]) {
    for (const button of buttons) {
      button.addEventListener('click', () => {
        if (button.getAttribute('aria-pressed') === 'true') return;
        setPressedButtonValue(buttons, button.value);
        resetSourceLimits();
        if (lastSnapshotAt) renderSourceMentions();
      });
    }
  }
  sourceRatingMore.addEventListener('click', () => {
    const firstNewRow = sourceRatingLimit;
    sourceRatingLimit += sourceRatingPageSize;
    renderSourceMentions();
    sourceRatingBars.children[firstNewRow]?.querySelector('button').focus();
  });
  sourceMentions.more.addEventListener('click', () => {
    sourceMentionsLimit += sourceMentionsPageSize;
    renderSourceMentions();
  });
  for (const selection of Object.values(statsSelections)) {
    const saved = sessionStorage.getItem(selection.storageKey);
    if (statsPeriodButtons.some(button => button.value === saved)) selection.period = saved;
  }
  setPressedButtonValue(sourcePeriodButtons, statsSelections.sources.period);
  for (const button of statsPeriodButtons) {
    button.addEventListener('click', () => {
      const selection = currentStatsSelection();
      if (button.value === selection.period) return;
      selection.period = button.value;
      selection.day = '';
      setPressedButtonValue(statsPeriodButtons, selection.period);
      sessionStorage.setItem(selection.storageKey, selection.period);
      if (view === 'sources') {
        if (selection !== statsSelections.instagram) setPressedButtonValue(sourcePeriodButtons, selection.period);
        sourceMentionsLimit = sourceMentionsPageSize;
      }
      render();
    });
  }
  function resetStatsDay() {
    const selection = currentStatsSelection();
    selection.day = '';
    if (selection === statsSelections.instagram) {
      instagramTone = '';
      limits.instagramPosts = pageSize.instagramPosts;
    }
    else if (view === 'sources') sourceMentionsLimit = sourceMentionsPageSize;
    render();
  }
  statsResetDay.addEventListener('click', () => {
    statsPeriodButtons.find(button => button.value === currentStatsSelection().period)?.focus({preventScroll: true});
    resetStatsDay();
  });
  instagramPosts.resetDay.addEventListener('click', resetStatsDay);
  instagramPosts.search.addEventListener('input', () => {
    instagramTone = '';
    statsSelections.instagram.day = '';
    limits.instagramPosts = pageSize.instagramPosts;
    renderInstagramPosts();
  });
  instagramPosts.more.addEventListener('click', () => {
    limits.instagramPosts += pageSize.instagramPosts;
    renderInstagramPosts();
  });
  for (const tile of statsToneTiles) tile.addEventListener('click', () => openStatsTone(tile.dataset.statsTone));
  for (const tab of toneTabs) tab.addEventListener('click', () => {
    tone = tab.dataset.newsTone;
    limits.feed = pageSize.feed;
    renderFeed();
  });
  byId('news-reset').addEventListener('click', () => { resetFeed(); render(); filter.search.focus(); });
  filterToggle.addEventListener('click', () => setFeedFiltersOpen(filterFields.hidden));
  for (const button of [more, ranking.more, media.more, health.more]) {
    button.addEventListener('click', () => {
      const section = view === 'sources' ? sourceView : 'feed';
      limits[section] += pageSize[section];
      if (section === 'feed') renderFeed();
      else render();
    });
  }
  panels.forEach((tab, index) => {
    tab.addEventListener('click', () => selectView(tab.dataset.newsView, true));
    tab.addEventListener('keydown', event => {
      const targets = {ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: panels.length - 1};
      if (!Object.hasOwn(targets, event.key)) return;
      event.preventDefault();
      const next = panels[(targets[event.key] + panels.length) % panels.length];
      selectView(next.dataset.newsView, true);
      next.focus();
    });
  });
  window.addEventListener('hashchange', syncViewFromUrl);
  refresh.addEventListener('click', () => {
    if (view === 'sources' && sourceView === 'instagram') void refreshSource('Instagram', 'Instagram');
    else void load(true);
  });
  byId('news-log-open').addEventListener('click', showNewsLogs);
  byId('news-log-check').addEventListener('click', () => logDialog.close());
  updateTopicNavigation();
  updateObjectButtons();
  const from = params.get('from') || '';
  const to = params.get('to') || '';
  if (isoDay.test(from) && isoDay.test(to) && from <= to) {
    filter.from.value = from;
    filter.to.value = to;
    if (filter.from.value && filter.to.value) filter.period.value = 'custom';
  }
  if (params.get('sort') === 'views') filter.sort.value = 'views';
  if (objectFilter !== 'all' || filter.period.value === 'custom' || filter.sort.value === 'views') setFeedFiltersOpen(true);
  syncViewFromUrl();
  load();
  setInterval(() => load(), 5 * 60 * 1000);
})();
