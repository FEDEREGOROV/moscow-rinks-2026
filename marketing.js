(() => {
  const $ = id => document.getElementById(id);
  const form = $('campaign-form');
  const report = $('campaign-report');
  const status = $('campaign-status');
  const refresh = $('campaign-refresh');
  const remove = $('campaign-delete');
  const list = $('campaign-list');
  const detail = $('campaign-detail');
  const scopes = $('campaign-scopes');
  const logs = $('campaign-logs');
  const update = $('campaign-update');
  const management = $('campaign-management');
  const editorStatus = $('campaign-form-status');
  const venueButtons = [...document.querySelectorAll('#campaigns [data-venue]')];
  const catalogButtons = [...document.querySelectorAll('#campaigns [data-catalog-view]')];
  const shortcutButtons = [...document.querySelectorAll('#campaigns [data-quick-scope]')];
  const passwordKey = 'luzhniki-market-password-v1';
  const base = location.hostname === 'federegorov.github.io' ? 'https://luzhniki-feedback-api.darkvxdbxn.chatgpt.site' : '';
  const counters = {aqua:'56127103', rink:'114182652'};
  const platforms = {telegram:'Телеграм', vk:'VK', max:'MAX', instagram:'Instagram', other:'Другой источник'};
  const scopeNames = {all:'Все источники', smm:'Соцсети', paid:'Рекламная кампания', ...platforms};
  const sourceNames = new Map([
    ['tg', 'Телеграм'], ['telegram', 'Телеграм'], ['t.me', 'Телеграм'],
    ['vk', 'VK'], ['vk.com', 'VK'], ['vk.ru', 'VK'],
    ['max', 'MAX'], ['max.ru', 'MAX'],
    ['ig', 'Instagram'], ['instagram', 'Instagram'], ['instagram.com', 'Instagram'],
    ['yandex', 'Яндекс'], ['ya', 'Яндекс'],
  ]);
  const sourceTones = new Map([['Реклама','yandex'], ['Яндекс','yandex'], ['Телеграм','telegram'], ['VK','vk'], ['MAX','max'], ['Instagram','instagram']]);
  const paidMode = form.elements.namedItem('paidMode');
  const format = new Intl.NumberFormat('ru-RU');
  const percentage = new Intl.NumberFormat('ru-RU', {style:'percent', maximumFractionDigits:1});
  const shortTime = new Intl.DateTimeFormat('ru-RU', {day:'numeric', month:'short', hour:'2-digit', minute:'2-digit', timeZone:'Europe/Moscow'});
  const reportDate = new Intl.DateTimeFormat('ru-RU', {dateStyle:'medium', timeZone:'Europe/Moscow'});
  const moscowCalendar = new Intl.DateTimeFormat('sv-SE', {year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',timeZone:'Europe/Moscow',hourCycle:'h23'});
  const refreshAfter = 5 * 60 * 1000;
  let campaigns = [];
  let venue = 'aqua';
  let catalogView = 'all';
  let selected = null;
  let scope = 'all';
  let editing;
  let deleting = false;
  let writeGeneration = 0;
  let activeRequest;
  let reportPoll;
  let checkedAt = 0;
  let initialized = false;

  function node(tag, value = '', className = '') {
    const element = document.createElement(tag);
    if (value) element.textContent = value;
    if (className) element.className = className;
    return element;
  }

  function option(value, label) {
    const item = node('option', label);
    item.value = value;
    return item;
  }

  function duration(value) {
    const seconds = Math.max(0, Math.round(value));
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  }

  async function api(path, {method = 'GET', body, signal} = {}) {
    const requestSignal = AbortSignal.timeout(24000);
    const response = await fetch(base + path, {
      method, body:body ? JSON.stringify(body) : undefined, cache:'no-store',
      headers:{'X-Luzhniki-Password':sessionStorage.getItem(passwordKey) || '', ...(body ? {'Content-Type':'application/json'} : {})},
      signal:signal ? AbortSignal.any([signal, requestSignal]) : requestSignal,
    });
    if (response.status === 401) throw Error('Войдите на сайт снова, чтобы открыть кампании.');
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
      const error = Error(data?.error && !/^[\x00-\x7f]+$/.test(data.error) ? data.error : 'Не удалось получить данные. Попробуйте ещё раз.');
      error.status = response.status;
      throw error;
    }
    return data;
  }

  const current = () => campaigns.find(item => item.id === selected && item.venue === venue);
  const socialPlatforms = item => Object.keys(platforms).filter(platform => item.links[platform]);
  const socialLinks = item => [
    ...socialPlatforms(item).map(platform => ({platform, href:item.links[platform]})),
    ...(item.references || []),
  ];

  function hasReusedSocialLink(item) {
    if (scope === 'paid') return false;
    const tagKey = ({href, target}) => {
      const url = new URL(target || href);
      return JSON.stringify([url.origin, url.pathname, ...['source', 'medium', 'campaign', 'content', 'term']
        .map(tag => url.searchParams.get('utm_' + tag) || '')]);
    };
    const activeKeys = new Set(socialLinks(item).filter(link => scope === 'all' || scope === 'smm' || link.platform === scope).map(tagKey));
    return activeKeys.size > 0 && campaigns.some(other => other.id !== item.id && other.venue === item.venue &&
      socialLinks(other).some(link => activeKeys.has(tagKey(link))));
  }
  function hasOwnPaidTraffic(item) {
    if (item.paidMode === 'direct-ad') return Boolean(item.ad);
    if (item.paidMode === 'direct-group') return Boolean(item.group);
    return Boolean(item.paid);
  }

  function linkedAds(item) {
    if (item.relatedId) return [];
    return campaigns.filter(entry => entry.relatedId === item.id && entry.id !== item.id &&
      entry.venue === item.venue && hasOwnPaidTraffic(entry));
  }

  function hasPaidTraffic(item) {
    return hasOwnPaidTraffic(item) || linkedAds(item).length > 0;
  }

  function drawList() {
    const rootIds = new Set(campaigns.filter(item => item.venue === venue && !item.relatedId).map(item => item.id));
    const items = campaigns.filter(item => item.venue === venue &&
      !(hasOwnPaidTraffic(item) && rootIds.has(item.relatedId)) && (catalogView === 'all' || hasPaidTraffic(item)))
      .sort((a, b) => {
        const catalogDate = item => item.from || (item.kind === 'news' ? item.createdAt?.slice(0, 10) : '') || '';
        return catalogDate(b).localeCompare(catalogDate(a)) || (b.createdAt || '').localeCompare(a.createdAt || '');
      });
    for (const control of venueButtons) control.setAttribute('aria-pressed', String(control.dataset.venue === venue));
    for (const control of catalogButtons) control.setAttribute('aria-pressed', String(control.dataset.catalogView === catalogView));
    if (!items.some(item => item.id === selected)) selected = null;
    const focused = document.activeElement;
    const focusedId = focused?.dataset.campaignId;
    let restoredFocus;
    list.replaceChildren(...items.map(item => {
      const row = node('li');
      const control = node('button', item.title, 'campaign-list-toggle');
      control.type = 'button';
      control.dataset.campaignId = item.id;
      control.setAttribute('aria-expanded', 'false');
      control.setAttribute('aria-controls', detail.id);
      if (item.id === focusedId) restoredFocus = control;
      row.append(control);
      return row;
    }));
    list.hidden = !items.length;
    placeDetail();
    if (detail.contains(focused)) focused.focus({preventScroll:true});
    restoredFocus?.focus({preventScroll:true});
    $('campaign-list-status').textContent = items.length ? '' : catalogView === 'paid'
      ? 'Для этого объекта пока нет карточек с настроенной рекламой.'
      : 'Для этого объекта пока нет записей.';
  }

  function placeDetail() {
    let expanded;
    for (const row of list.children) {
      const control = row.firstElementChild;
      const open = control.dataset.campaignId === selected;
      control.setAttribute('aria-expanded', String(open));
      if (open) expanded = control;
    }
    if (expanded) {
      if (expanded.nextElementSibling !== detail) expanded.after(detail);
    } else if (list.previousElementSibling !== detail) {
      list.before(detail);
    }
  }

  function copyCell(href, label, openLink = false) {
    const cell = node('td');
    if (openLink) {
      const link = node('a', 'Открыть', 'marketing-text-link');
      link.href = href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.setAttribute('aria-label', 'Открыть ссылку — ' + label);
      cell.append(link);
    }
    const control = node('button', 'Скопировать', 'marketing-button');
    control.type = 'button';
    control.setAttribute('aria-label', 'Скопировать ссылку — ' + label);
    const field = node('input', '', 'campaign-copy-field');
    field.value = href;
    field.readOnly = true;
    field.hidden = true;
    field.setAttribute('aria-label', 'Ссылка — ' + label);
    control.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(href);
        $('campaign-copy-status').textContent = 'Ссылка скопирована.';
      } catch {
        field.hidden = false;
        field.focus();
        field.select();
        $('campaign-copy-status').textContent = 'Ссылка выделена для копирования.';
      }
    });
    cell.append(control, field);
    return cell;
  }

  function drawCase() {
    const item = current();
    management.hidden = !item;
    $('campaign-case').hidden = !item;
    $('campaign-traffic').hidden = !item;
    $('campaign-edit').hidden = !item;
    remove.hidden = !item;
    refresh.hidden = !item;
    $('campaign-options').hidden = !item;
    $('campaign-links').hidden = true;
    $('campaign-landing').hidden = true;
    $('campaign-publications').hidden = true;
    $('campaign-goal-total').hidden = true;
    $('campaign-updated').hidden = true;
    $('campaign-media-ids').textContent = '';
    if (!item) return;
    $('campaign-name').textContent = item.title;
    const landing = $('campaign-landing');
    landing.hidden = !item.landing;
    if (item.landing) {
      landing.href = item.landing;
      $('campaign-landing-label').textContent = item.kind === 'news' || new URL(item.landing).pathname.startsWith('/news/') ? 'Новость' : 'Страница';
    }
    const publications = Object.entries(platforms).filter(([platform]) => item.publicationLinks?.[platform]).map(([platform, label]) => {
      const link = node('a', label, 'marketing-text-link');
      link.href = item.publicationLinks[platform];
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.setAttribute('aria-label', 'Открыть публикацию в канале «' + label + '»');
      return link;
    });
    const publicationLinks = $('campaign-publications');
    if (publications.length) publicationLinks.replaceChildren(node('span', 'Публикации'), ...publications);
    publicationLinks.hidden = !publications.length;
    const mediaIds = [
      item.group ? 'Группа ' + item.group : '',
      item.ad ? 'Объявление ' + item.ad : '',
      item.goal ? 'Цель Метрики ' + item.goal : '',
    ].filter(Boolean).join(' · ');
    $('campaign-media-ids').textContent = [
      mediaIds,
      ...linkedAds(item).map(ad => [ad.title, ad.group ? 'группа ' + ad.group : '', ad.ad ? 'объявление ' + ad.ad : ''].filter(Boolean).join(' · ')),
    ].filter(Boolean).join('\n');
    const channels = socialLinks(item);
    const rows = channels.map(({platform, href, target}) => {
      const tags = new URL(target || href).searchParams;
      const row = node('tr');
      row.append(node('th', platforms[platform]), node('td', tags.getAll('utm_source').join(', ') || '—'),
        node('td', tags.getAll('utm_campaign').join(', ') || '—'), copyCell(href, platforms[platform], true));
      return row;
    });
    if (item.paid) {
      const href = /^https:\/\//i.test(item.paid) ? item.paid : '';
      const tags = href ? new URL(href).searchParams : null;
      const row = node('tr');
      row.append(node('th', 'Платная реклама'), node('td', tags?.get('utm_source') || '—'),
        node('td', tags ? tags.get('utm_campaign') : item.paid), href ? copyCell(href, 'Платная реклама') : node('td'));
      rows.push(row);
    }
    $('campaign-links').hidden = !rows.length;
    $('campaign-copy-status').textContent = '';
    $('campaign-links-rows').replaceChildren(...rows);
    const paid = hasPaidTraffic(item);
    for (const control of shortcutButtons) control.hidden = control.dataset.quickScope === 'paid' && !paid;
    const available = [...new Set([
      ...shortcutButtons.filter(control => !control.hidden).map(control => control.dataset.quickScope),
      ...(channels.length ? ['smm', ...channels.map(link => link.platform)] : []),
    ])];
    if (!available.includes(scope)) scope = 'all';
    scopes.replaceChildren(...available.map(key => option(key, scopeNames[key])));
    syncScope();
  }

  function syncScope() {
    scopes.value = scope;
    for (const control of shortcutButtons) control.setAttribute('aria-pressed', String(control.dataset.quickScope === scope));
  }

  function sourceLabel(source, {item, isPlacement, paidMode}) {
    const tag = source.source;
    if (!tag) return isPlacement ? ['Площадка не указана', ''] : ['Без метки источника', 'Пустое поле utm_source в Метрике'];
    if (isPlacement) return [tag, ''];

    const named = sourceNames.get(tag.toLowerCase());
    const linked = [...new Set(socialLinks(item).filter(link => new URL(link.target || link.href).searchParams.get('utm_source') === tag).map(link => link.platform))];
    if (named === 'Яндекс' && paidMode && !linked.length) return ['Реклама', 'utm_source=' + tag];
    const [channel] = linked;
    if (linked.length === 1 && channel !== 'other' && named !== platforms[channel]) {
      return named ? [named, 'utm_source=' + tag + ' · ссылка подписана «' + platforms[channel] + '»'] : [platforms[channel], 'utm_source=' + tag];
    }
    return named && named !== tag ? [named, 'utm_source=' + tag] : [tag, ''];
  }

  function sourceMetrics(source) {
    return {
      visits:format.format(source.visits),
      users:Number.isFinite(source.users) ? format.format(source.users) : '—',
      bounce:source.visits && Number.isFinite(source.bounceRate) ? percentage.format(source.bounceRate / 100) : '—',
      duration:source.visits && Number.isFinite(source.avgDuration) ? duration(source.avgDuration) : '—',
    };
  }

  function renderReport(data, sources) {
    const item = current();
    const isPlacement = data.dimensionKind === 'placement';
    const ids = [item, ...linkedAds(item)].map(entry => entry.paidMode === 'direct-ad' ? entry.ad : entry.group).filter(Boolean);
    const directLabel = ids.length === 1
      ? 'Яндекс Директ · ' + (data.paidMode === 'direct-ad' ? 'объявление' : 'группа') + ' № ' + ids[0]
      : 'Яндекс Директ';
    $('campaign-table-title').textContent = isPlacement ? 'Рекламные площадки' : 'Трафик по источникам';
    $('campaign-source-heading').textContent = isPlacement ? 'Площадка' : 'Источник';
    $('campaign-report-range').textContent = isPlacement ? directLabel : scope !== 'all' ? scopeNames[scope] : '';
    const showConversion = Object.hasOwn(data.totals, 'purchaseVisits');
    const conversionHeading = $('campaign-conversion-heading');
    conversionHeading.hidden = !showConversion;
    const updated = $('campaign-updated');
    updated.hidden = !data.updatedAt;
    if (data.updatedAt) {
      const end = new Date(data.to);
      const coverage = Number.isFinite(end.getTime()) ? 'Данные по ' + reportDate.format(end) + ' · ' : '';
      updated.textContent = coverage + 'Обновлено ' + shortTime.format(new Date(data.updatedAt)) + ' МСК';
    }
    const goal = Number.isFinite(data.totals.goalVisits);
    $('campaign-goal-total').hidden = !goal;
    if (goal) {
      $('campaign-goal-total').textContent = 'Целевые визиты ' + format.format(data.totals.goalVisits) +
        (data.totals.visits ? ' · ' + percentage.format(data.totals.goalVisits / data.totals.visits) : '');
    }
    const notes = [];
    if (data.sampled) notes.push('Данные по выборке' + (data.sampleShare > 0 ? ' (' + percentage.format(data.sampleShare) + ')' : ''));
    if (data.goalUnavailable) notes.push('Метрика не приняла ID цели. Проверьте его в настройках счётчика.');
    if (data.purchaseUnavailable) notes.push('Метрика не вернула данные о покупках.');
    if (hasReusedSocialLink(item)) notes.push('Эта UTM-ссылка есть и в другой карточке. Метрика учитывает переходы по ней вместе.');
    $('campaign-sampling').hidden = !notes.length;
    $('campaign-sampling').textContent = notes.join(' · ');
    const rowFor = (source, isTotal = false) => {
      const [label, detail] = isTotal ? ['Всего', ''] : sourceLabel(source, {item, isPlacement, paidMode:data.paidMode});
      const tone = isPlacement && source.source ? 'direct' : sourceTones.get(label);
      const row = node('tr', '', tone ? 'campaign-tone-' + tone : '');
      if (!isTotal && !source.source) row.classList.add('campaign-source-undefined');
      const heading = node('th');
      heading.scope = 'row';
      const name = node('span', label, 'campaign-source-name');
      if (detail) name.append(node('span', detail, 'campaign-source-label'));
      heading.append(name);
      row.append(heading);
      const share = data.totals.visits ? source.visits / data.totals.visits : null;
      const metrics = sourceMetrics(source);
      const cells = [
        ['visits', 'Визиты', metrics.visits],
        ['share', 'Доля визитов', share === null ? '—' : percentage.format(share)],
        ['users', 'Посетители', metrics.users],
        ['bounce', 'Отказы', metrics.bounce],
        ['duration', 'Время на сайте', metrics.duration],
      ];
      if (showConversion) {
        const rate = source.visits > 0 && Number.isFinite(source.purchaseVisits)
          ? percentage.format(source.purchaseVisits / source.visits) : '—';
        cells.push(['conversion', conversionHeading.textContent, rate]);
      }
      for (const [key, cellLabel, value] of cells) {
        const cell = node('td', '', 'campaign-cell-' + key);
        cell.dataset.label = cellLabel;
        cell.append(node(key === 'visits' ? 'strong' : 'span', value));
        if (!isTotal && key === 'share' && share !== null) {
          const track = node('span', '', 'campaign-share-track');
          const bar = node('span');
          track.setAttribute('aria-hidden', 'true');
          bar.style.width = Math.min(1, share) * 100 + '%';
          track.append(bar);
          cell.append(track);
        }
        row.append(cell);
      }
      return row;
    };
    const activeSources = sources.filter(row => row.visits);
    const rows = activeSources.map(source => rowFor(source));
    if (!rows.length) {
      const empty = node('tr', '', 'campaign-empty-row');
      const message = node('td', data.totals.visits ? 'Разбивки за этот период нет.' : 'За этот период визитов нет.');
      message.colSpan = showConversion ? 7 : 6;
      empty.append(message);
      rows.push(empty);
    }
    $('campaign-source-rows').replaceChildren(...rows);
    const total = $('campaign-total');
    total.hidden = scope !== 'all' && !showConversion && !(scope === 'paid' && (catalogView === 'paid' || !socialLinks(item).length));
    total.replaceChildren(...(total.hidden ? [] : [rowFor(data.totals, true)]));
    report.hidden = false;
  }

  async function loadReport({preserve = false, retryUntil = Date.now() + 50000} = {}) {
    clearTimeout(reportPoll);
    activeRequest?.abort();
    const item = current();
    if (!preserve) {
      report.hidden = true;
      $('campaign-goal-total').hidden = true;
      $('campaign-updated').hidden = true;
    }
    refresh.disabled = false;
    checkedAt = Date.now();
    if (!item) return;
    const links = socialLinks(item);
    const hasSocial = links.length > 0;
    const hasPaid = hasPaidTraffic(item);
    const configured = scope === 'all' ? hasSocial || hasPaid : scope === 'smm' ? hasSocial : scope === 'paid' ? hasPaid : links.some(link => link.platform === scope);
    if (!configured) {
      status.textContent = scope === 'paid' ? 'Укажите в карточке номер группы или объявления Директа либо рекламную UTM-метку.' :
        Object.hasOwn(platforms, scope) ? 'Добавьте ссылку с UTM для ' + platforms[scope] + ' в карточку.' :
        'Для отчёта добавьте UTM-ссылку или настройте рекламу в карточке.';
      return;
    }
    const request = new AbortController();
    activeRequest = request;
    refresh.disabled = true;
    status.textContent = 'Проверяем данные Метрики…';
    try {
      let offset = 1;
      let firstPage;
      const sources = new Map();
      while (offset) {
        const query = new URLSearchParams({report:'campaign', venue:item.venue, campaignId:item.id, scope, period:'lifetime', fresh:'1', offset});
        const data = await api('/api/metrica?' + query, {signal:request.signal});
        if (request.signal.aborted) return;
        const refreshState = data.state || data.refreshState;
        if (data.campaignId === item.id && refreshState === 'refreshing' && Date.now() < retryUntil) {
          reportPoll = setTimeout(() => {
            if (!document.hidden && form.hidden) void loadReport({preserve:true, retryUntil});
          }, 4000);
        }
        if (data.campaignId === item.id && ['refreshing', 'unavailable'].includes(data.state)) {
          status.textContent = data.state === 'refreshing' ? 'Загружаем статистику из Метрики…' : 'Метрика пока недоступна. Повторите проверку позже.';
          return;
        }
        if (data.campaignId === item.id && data.state === 'unconfigured') {
          status.textContent = 'Для этой подборки ссылок нет однозначной UTM-разметки.';
          return;
        }
        if (data.campaignId === item.id && data.state === 'upcoming') {
          status.textContent = 'Продвижение ещё не началось.';
          return;
        }
        if (data.campaignId === item.id && ['waiting', 'failed'].includes(data.state)) {
          report.hidden = true;
          status.textContent = data.state === 'failed'
            ? 'Отчёт ещё не сохранён. Причина в логах обновления.'
            : 'Отчёт появится после планового обновления.';
          return;
        }
        if (data.campaignId !== item.id || data.counterId !== counters[item.venue] ||
          !Array.isArray(data.rows) || !data.totals || (data.nextOffset !== null && (!Number.isSafeInteger(data.nextOffset) || data.nextOffset <= offset))) {
          throw Error('Метрика вернула неполный отчёт.');
        }
        firstPage ??= data;
        for (const row of data.rows) sources.set(row.source, row);
        offset = data.nextOffset;
      }
      renderReport(firstPage, [...sources.values()]);
      status.textContent = firstPage.refreshState === 'refreshing' ? 'Запрашиваем свежие данные. Пока показана последняя выгрузка.' :
        firstPage.refreshState === 'unavailable' ? 'Метрика пока недоступна. Показана последняя выгрузка.' : '';
    } catch (error) {
      if (!request.signal.aborted) status.textContent = error.name === 'TimeoutError' || error.name === 'TypeError'
        ? 'Нет связи с хранилищем отчётов. Попробуйте ещё раз.' : error.message;
    } finally {
      if (activeRequest === request) {
        activeRequest = null;
        refresh.disabled = false;
      }
    }
  }

  let logPoll;
  let logGeneration = 0;
  let trackingUpdate = false;
  let sendingUpdate = false;
  const runIsActive = run => !run.finishedAt && Date.now() - Date.parse(run.lastReportAt || run.startedAt) < 20 * 60 * 1000;

  async function loadLogs() {
    clearTimeout(logPoll);
    const generation = ++logGeneration;
    const state = $('campaign-logs-status');
    const runList = $('campaign-log-runs');
    const issues = $('campaign-log-issues');
    try {
      const {runs, issues:errors, pending} = await api('/api/campaign-metrics-logs');
      if (generation !== logGeneration) return;
      const [today, hour] = moscowCalendar.format(new Date()).split(' ');
      const latest = runs[0];
      const queued = Boolean(pending && !pending.error);
      const active = runs.some(runIsActive);
      const scheduledToday = runs.some(run => run.day === today);
      update.disabled = sendingUpdate || queued || active;
      state.textContent = queued ? 'Обновление поставлено в очередь.' :
        active ? 'Каталог обновляется. Прогресс виден в журнале.' :
        pending?.error || (!latest ? 'Сбор ещё не запускался.' :
          !scheduledToday && Number(hour) >= 9 ? 'Сегодняшний автоматический сбор ещё не зарегистрирован.' : '');
      runList.replaceChildren(...runs.map(run => {
        const row = node('li');
        const source = run.day.includes('#') ? 'Вручную' : 'Автоматически';
        const date = node('time', shortTime.format(new Date(run.startedAt)) + ' МСК · ' + source);
        date.dateTime = run.startedAt;
        const name = run.finishedAt ? (run.failed ? 'Завершено с ошибками' : 'Завершено') :
          runIsActive(run) ? 'Идёт сбор' : 'Сбор прерван';
        const count = 'Готово ' + format.format(run.saved) + ' из ' + format.format(run.total) +
          (run.failed ? ' · ошибок ' + format.format(run.failed) : '');
        row.append(date, node('strong', name), node('span', count));
        return row;
      }));
      issues.hidden = !errors.length;
      $('campaign-log-errors').replaceChildren(...errors.map(entry =>
        node('li', [entry.title, scopeNames[entry.scope], entry.error].filter(Boolean).join(' · '))));
      if (queued || active) {
        trackingUpdate = true;
        logPoll = setTimeout(loadLogs, 12000);
      } else if (trackingUpdate && !sendingUpdate) {
        trackingUpdate = false;
        if (latest?.finishedAt) void loadList({preserve:true});
      }
    } catch (error) {
      if (generation !== logGeneration) return;
      state.textContent = error.message + (trackingUpdate ? ' Повторим проверку журнала.' : '');
      if (trackingUpdate) logPoll = setTimeout(loadLogs, 12000);
    }
  }

  $('campaign-logs-open').addEventListener('click', () => {
    if (!logs.open) logs.showModal();
    $('campaign-logs-status').textContent = 'Загружаем журнал…';
    void loadLogs();
  });

  update.addEventListener('click', async () => {
    clearTimeout(logPoll);
    logGeneration++;
    sendingUpdate = true;
    update.disabled = true;
    if (!logs.open) logs.showModal();
    const state = $('campaign-logs-status');
    state.textContent = 'Запускаем обновление каталога…';
    try {
      await api('/api/campaign-metrics-logs', {method:'POST'});
      sendingUpdate = false;
      trackingUpdate = true;
      await loadLogs();
    } catch (error) {
      sendingUpdate = false;
      update.disabled = false;
      state.textContent = error.message;
    }
  });

  function selectCampaign(id, nextVenue = venue) {
    selected = id;
    if (venue !== nextVenue) {
      venue = nextVenue;
      drawList();
    } else {
      placeDetail();
    }
    scope = 'all';
    management.open = false;
    $('campaign-links').open = false;
    drawCase();
    void loadReport();
  }

  async function loadList({preserve = false, reportOnLoad = true} = {}) {
    const generation = writeGeneration;
    if (!preserve) $('campaign-list-status').textContent = 'Загружаем каталог…';
    try {
      const data = await api('/api/campaigns');
      if (generation !== writeGeneration) return;
      if (!Array.isArray(data.campaigns)) throw Error('Не удалось загрузить каталог.');
      const previous = current();
      campaigns = data.campaigns;
      $('campaign-list-retry').hidden = true;
      $('campaign-add').disabled = false;
      drawList();
      const next = current();
      const changed = previous?.id !== next?.id || previous?.revision !== next?.revision;
      if (changed) {
        if (previous?.id !== next?.id) scope = 'all';
        drawCase();
      }
      if (reportOnLoad) await loadReport({preserve:preserve && !changed});
    } catch (error) {
      $('campaign-list-retry').hidden = false;
      $('campaign-list-status').textContent = error.message;
    }
  }

  function fillSavedLinks(item) {
    form.querySelectorAll('.campaign-social-extra,.campaign-imported-source').forEach(element => element.remove());
    const savedReferences = (item?.references || []).map(reference => ({reference}));
    for (const [platform, label] of Object.entries(platforms)) {
      const field = form.elements.namedItem(platform);
      field.value = item?.links?.[platform] || '';
      field.oninput = null;
      form.elements.namedItem(platform + '-publication').value = item?.publicationLinks?.[platform] || '';
      let row = field.closest('.campaign-social-field');
      const imported = savedReferences.filter(({reference}) => reference.platform === platform);
      imported.forEach((saved, index) => {
        if (index === 0 && !field.value) {
          saved.field = field;
        } else {
          const extra = node('div', '', 'campaign-social-field campaign-social-extra');
          const inputLabel = node('label', '', 'campaign-social-input');
          const input = node('input');
          input.type = 'url';
          input.maxLength = 2000;
          input.setAttribute('aria-label', label + ' — дополнительная сохранённая ссылка ' + (index + 1));
          const hint = node('span', 'Сохранённая ссылка');
          hint.setAttribute('aria-hidden', 'true');
          inputLabel.append(hint, input);
          extra.append(node('span', label + ' · ещё ссылка', 'campaign-social-channel'), inputLabel);
          row.after(extra);
          row = extra;
          saved.field = input;
        }
        const {href, target} = saved.reference;
        saved.original = target || href;
        saved.field.value = saved.original;
        if (target && href !== target) {
          const source = node('small', 'Исходная ссылка ', 'campaign-imported-source');
          const link = node('a', href, 'marketing-text-link');
          link.href = href;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          source.append(link);
          saved.field.after(source);
          saved.field.oninput = () => { source.hidden = saved.field.value.trim() !== saved.original; };
        }
      });
    }
    return savedReferences;
  }

  function drawLinkedEditor(item) {
    const block = $('campaign-linked-editor');
    const attached = item ? linkedAds(item) : [];
    block.hidden = !attached.length;
    block.replaceChildren(...(attached.length ? [node('strong', 'Привязанная реклама'), ...attached.map(ad => node('p', [
      ad.title, ad.paidMode === 'utm' && ad.paid ? 'UTM ' + ad.paid : '',
      ad.group ? 'Группа ' + ad.group : '', ad.ad ? 'Объявление ' + ad.ad : '',
      ad.goal ? 'Цель Метрики ' + ad.goal : '',
    ].filter(Boolean).join(' · ')))] : []));
  }

  function openEditor(item) {
    const isNews = !item || item.kind === 'news';
    form.reset();
    editing = {id:item?.id || crypto.randomUUID(), revision:item?.revision, kind:isNews ? 'news' : '', references:fillSavedLinks(item), relatedId:item?.relatedId};
    form.elements.namedItem('venue').value = item?.venue || venue;
    for (const key of ['title','from','to','saleFrom','landing','paid','goal','group','ad']) {
      form.elements.namedItem(key).value = item?.[key] ?? '';
    }
    paidMode.value = item?.paidMode || 'utm';
    syncPaidFields();
    drawLinkedEditor(item);
    form.elements.namedItem('landing').required = isNews;
    form.querySelector('.campaign-form-dates').open = Boolean(item?.from || item?.to || item?.saleFrom);
    $('campaign-editor-title').textContent = !item ? 'Добавление новости' : isNews ? 'Редактирование новости' : 'Редактирование акции';
    $('campaign-title-label').textContent = isNews ? 'Название новости' : 'Название акции';
    $('campaign-landing-field-label').textContent = isNews ? 'Ссылка на новость' : 'Ссылка на страницу акции';
    $('campaign-save').textContent = isNews ? 'Сохранить новость' : 'Сохранить акцию';
    editorStatus.textContent = '';
    form.hidden = false;
    form.elements.namedItem('title').focus();
  }

  function closeEditor() {
    form.hidden = true;
    editing = null;
  }

  function syncPaidFields() {
    const mode = paidMode.value;
    const paid = form.elements.namedItem('paid');
    const group = form.elements.namedItem('group');
    const ad = form.elements.namedItem('ad');
    paid.closest('label').hidden = mode !== 'utm';
    group.closest('label').hidden = mode === 'utm';
    ad.closest('label').hidden = mode !== 'direct-ad';
    group.required = mode === 'direct-group';
    ad.required = mode === 'direct-ad';
  }

  paidMode.addEventListener('change', syncPaidFields);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!editing) return;
    const draft = editing;
    const data = new FormData(form);
    const values = Object.fromEntries(['venue','title','from','to','saleFrom','landing','paid','paidMode','goal','group','ad'].map(key => [key, data.get(key)]));
    const importedFields = new Set(draft.references.map(saved => saved.field));
    values.links = Object.fromEntries(Object.keys(platforms)
      .filter(platform => !importedFields.has(form.elements.namedItem(platform)))
      .map(platform => [platform, data.get(platform)]));
    values.publicationLinks = Object.fromEntries(Object.keys(platforms).map(platform => [platform, data.get(platform + '-publication')]));
    if (draft.kind) values.kind = draft.kind;
    if (draft.references.length) values.references = draft.references.flatMap(({reference, field, original}) => {
      const edited = field.value.trim();
      if (!edited) return [];
      return [edited === original ? reference : {platform:reference.platform, href:edited, target:''}];
    });
    if (draft.relatedId) values.relatedId = draft.relatedId;
    if (draft.revision) values.revision = draft.revision;
    $('campaign-save').disabled = true;
    $('campaign-cancel').disabled = true;
    editorStatus.textContent = 'Сохраняем…';
    try {
      const {campaign:item} = await api('/api/campaigns?id=' + encodeURIComponent(draft.id), {method:draft.revision ? 'PATCH' : 'POST', body:values});
      writeGeneration++;
      campaigns = [item, ...campaigns.filter(entry => entry.id !== item.id)].sort((a,b) => b.createdAt.localeCompare(a.createdAt));
      closeEditor();
      if (!draft.revision || !hasPaidTraffic(item)) catalogView = 'all';
      if (item.venue === venue) drawList();
      selectCampaign(item.id, item.venue);
      $('campaign-list-status').textContent = draft.kind === 'news' ? 'Новость сохранена.' : 'Акция сохранена.';
      management.open = false;
      list.querySelector('[data-campaign-id="' + CSS.escape(item.id) + '"]')?.focus();
    } catch (error) {
      editorStatus.textContent = error.message;
    } finally {
      $('campaign-save').disabled = false;
      $('campaign-cancel').disabled = false;
    }
  });

  for (const control of venueButtons) control.addEventListener('click', () => selectCampaign(null, control.dataset.venue));
  for (const control of catalogButtons) control.addEventListener('click', () => {
    if (catalogView === control.dataset.catalogView) return;
    catalogView = control.dataset.catalogView;
    drawList();
    selectCampaign(selected);
  });
  list.addEventListener('click', event => {
    const control = event.target.closest('button[data-campaign-id]');
    if (!control) return;
    const id = control.dataset.campaignId;
    selectCampaign(id === selected ? null : id);
    control.scrollIntoView({block:'nearest'});
  });
  function selectScope(value) {
    scope = value;
    syncScope();
    void loadReport();
  }
  scopes.addEventListener('change', () => selectScope(scopes.value));
  for (const control of shortcutButtons) control.addEventListener('click', () => selectScope(control.dataset.quickScope));
  $('campaign-add').addEventListener('click', () => {
    if (!form.hidden && !editing?.revision) {
      form.elements.namedItem('title').focus();
      return;
    }
    selectCampaign(null);
    openEditor();
  });
  $('campaign-list-retry').addEventListener('click', () => void loadList({preserve:true}));
  $('campaign-edit').addEventListener('click', async () => {
    await loadList({preserve:true, reportOnLoad:false});
    if (current()) openEditor(current());
  });
  $('campaign-cancel').addEventListener('click', () => {
    const wasEditing = Boolean(editing?.revision);
    closeEditor();
    (wasEditing ? $('campaign-edit') : $('campaign-add')).focus({preventScroll:true});
  });
  remove.addEventListener('click', async () => {
    const item = current();
    if (!item || deleting || !window.confirm('Удалить карточку «' + item.title + '» из общего списка?')) return;
    deleting = true;
    remove.disabled = true;
    try {
      await api('/api/campaigns?id=' + encodeURIComponent(item.id), {method:'DELETE', body:{revision:item.revision}});
      writeGeneration++;
      campaigns = campaigns.filter(entry => entry.id !== item.id);
      if (editing?.id === item.id) closeEditor();
      if (selected === item.id) {
        selectCampaign(null, item.venue);
        $('campaign-add').focus({preventScroll:true});
      }
      drawList();
      $('campaign-list-status').textContent = item.kind === 'news' ? 'Новость удалена.' : 'Акция удалена.';
    } catch (error) {
      $('campaign-list-status').textContent = error.message;
    } finally {
      deleting = false;
      remove.disabled = false;
    }
  });
  refresh.addEventListener('click', () => void loadReport({preserve:true}));

  function autoRefresh() {
    if (initialized && !document.hidden && form.hidden && !activeRequest && Date.now() - checkedAt >= refreshAfter) {
      void loadList({preserve:true});
    }
  }

  function start() {
    initialized = true;
    void loadList();
    setInterval(autoRefresh, refreshAfter);
    document.addEventListener('visibilitychange', autoRefresh);
  }
  if (sessionStorage.getItem(passwordKey)) start();
  else document.addEventListener('access-unlocked', start, {once:true});
})();
