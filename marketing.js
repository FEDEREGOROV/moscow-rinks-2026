(() => {
  const $ = id => document.getElementById(id);
  const form = $('campaign-form');
  const report = $('campaign-report');
  const status = $('campaign-status');
  const refresh = $('campaign-refresh');
  const list = $('campaign-list');
  const editorStatus = $('campaign-form-status');
  const venueButtons = [...document.querySelectorAll('#campaigns [data-venue]')];
  const periodButtons = [...document.querySelectorAll('#campaigns [data-period]')];
  const passwordKey = 'luzhniki-market-password-v1';
  const base = location.hostname === 'federegorov.github.io' ? 'https://luzhniki-feedback-api.darkvxdbxn.chatgpt.site' : '';
  const counters = {aqua:'56127103', rink:'114182652'};
  const platforms = {telegram:'Telegram', max:'MAX', vk:'VK', instagram:'Instagram', other:'Другой канал'};
  const scopeNames = {all:'Все источники', smm:'Соцсети', paid:'Платная реклама', ...platforms};
  const format = new Intl.NumberFormat('ru-RU');
  const percentage = new Intl.NumberFormat('ru-RU', {style:'percent', maximumFractionDigits:1});
  const calendar = new Intl.DateTimeFormat('ru-RU', {day:'numeric', month:'long', year:'numeric', timeZone:'Europe/Moscow'});
  const shortTime = new Intl.DateTimeFormat('ru-RU', {day:'numeric', month:'short', hour:'2-digit', minute:'2-digit', timeZone:'Europe/Moscow'});
  const isoDay = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Moscow'});
  const refreshAfter = 5 * 60 * 1000;
  let campaigns = [];
  let venue = 'aqua';
  let selected = 'blackfriday-2026-aqua';
  let scope = 'all';
  let period = 'full';
  let editing;
  let activeRequest;
  let checkedAt = 0;
  let initialized = false;

  function node(tag, value = '', className = '') {
    const element = document.createElement(tag);
    if (value) element.textContent = value;
    if (className) element.className = className;
    return element;
  }

  function button(label, active = false) {
    const control = node('button', label, 'marketing-button');
    control.type = 'button';
    control.setAttribute('aria-pressed', String(active));
    return control;
  }

  function date(value) {
    return calendar.format(new Date(value + 'T09:00:00Z'));
  }

  function range(from, to) {
    return from === to ? date(from) : date(from) + ' — ' + date(to);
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

  function drawList() {
    const items = campaigns.filter(item => item.venue === venue);
    for (const control of venueButtons) control.setAttribute('aria-pressed', String(control.dataset.venue === venue));
    if (!items.some(item => item.id === selected)) selected = items[0]?.id;
    const focused = list.contains(document.activeElement) ? document.activeElement.dataset.campaign : null;
    list.replaceChildren(...items.map(item => {
      const control = button(item.title, item.id === selected);
      control.dataset.campaign = item.id;
      return control;
    }));
    if (focused) [...list.querySelectorAll('button')].find(item => item.dataset.campaign === focused)?.focus({preventScroll:true});
    $('campaign-list-status').textContent = items.length ? '' : 'Для этого объекта пока нет сохранённых акций.';
  }

  function copyCell(href, label) {
    const cell = node('td');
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
    $('campaign-case').hidden = !item;
    $('campaign-traffic').hidden = !item;
    if (!item) return;
    $('campaign-name').textContent = item.title;
    $('campaign-dates').textContent = 'Отслеживание ' + range(item.from, item.to) +
      (item.saleFrom ? ' · Дни акции ' + range(item.saleFrom, item.to) : '');
    const landing = $('campaign-landing');
    landing.hidden = !item.landing;
    if (item.landing) landing.href = item.landing;
    $('campaign-periods').hidden = !item.saleFrom;
    for (const control of periodButtons) control.setAttribute('aria-pressed', String(control.dataset.period === period));
    $('campaign-media-ids').textContent = [
      item.group ? 'Группа ' + item.group : '',
      item.ad ? 'Объявление ' + item.ad : '',
      item.goal ? 'Цель Метрики ' + item.goal : '',
    ].filter(Boolean).join(' · ');
    const channels = socialPlatforms(item);
    const rows = channels.map(platform => {
      const href = item.links[platform];
      const tags = new URL(href).searchParams;
      const row = node('tr');
      row.append(node('th', platforms[platform]), node('td', tags.get('utm_source')), node('td', tags.get('utm_campaign')), copyCell(href, platforms[platform]));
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
    const scopes = ['all', 'smm', 'paid', ...channels];
    if (!scopes.includes(scope)) scope = 'all';
    const scopeBox = $('campaign-scopes');
    const previousFocus = scopeBox.contains(document.activeElement) ? document.activeElement.dataset.scope : null;
    scopeBox.replaceChildren(...scopes.map(key => {
      const control = button(scopeNames[key], scope === key);
      control.dataset.scope = key;
      return control;
    }));
    if (previousFocus) scopeBox.querySelector('[data-scope="' + previousFocus + '"]')?.focus({preventScroll:true});
  }

  function renderReport(data, sources) {
    const updated = data.updatedAt ? ' · Обновлено ' + shortTime.format(new Date(data.updatedAt)) + ' МСК' : '';
    $('campaign-report-range').textContent = range(data.from, data.to) + ' · Счётчик № ' + data.counterId + updated;
    $('campaign-visits').textContent = format.format(data.totals.visits);
    $('campaign-users').textContent = format.format(data.totals.users);
    $('campaign-sources').textContent = format.format(sources.filter(row => row.source && row.visits > 0).length);
    const goal = Number.isFinite(data.totals.goalVisits);
    $('campaign-goal-total').hidden = !goal;
    $('campaign-goal-column').hidden = !goal;
    if (goal) {
      $('campaign-goal-visits').textContent = format.format(data.totals.goalVisits);
      $('campaign-goal-rate').textContent = data.totals.visits ? percentage.format(data.totals.goalVisits / data.totals.visits) + ' визитов' : '—';
    }
    const notes = [];
    if (data.sampled) notes.push('Данные по выборке' + (data.sampleShare > 0 ? ' (' + percentage.format(data.sampleShare) + ')' : ''));
    if (data.goalUnavailable) notes.push('Метрика не приняла ID цели. Проверьте его в настройках счётчика.');
    $('campaign-sampling').hidden = !notes.length;
    $('campaign-sampling').textContent = notes.join(' · ');
    $('campaign-source-table').hidden = !sources.length;
    $('campaign-source-rows').replaceChildren(...sources.map(source => {
      const row = node('tr');
      const name = node('th', source.source || 'Метка источника не заполнена');
      name.scope = 'row';
      row.append(name);
      const share = data.totals.visits > 0 ? source.visits / data.totals.visits : 0;
      const shareView = node('span', '', 'campaign-share');
      const track = node('span', '', 'campaign-share-bar');
      track.setAttribute('aria-hidden', 'true');
      const fill = node('span');
      fill.style.width = 100 * Math.max(0, Math.min(1, share)) + '%';
      track.append(fill);
      shareView.append(track, node('span', percentage.format(share)));
      const cells = [
        ['Визиты', format.format(source.visits)], ['Доля визитов', shareView], ['Посетители', format.format(source.users)],
        ['Отказы', percentage.format(source.bounceRate / 100)], ['Время на сайте', duration(source.avgDuration)],
      ];
      if (goal) cells.push(['Целевые визиты', format.format(source.goalVisits)]);
      for (const [label, value] of cells) {
        const cell = node('td');
        cell.dataset.label = label;
        cell.append(value);
        row.append(cell);
      }
      return row;
    }));
    report.hidden = false;
  }

  async function loadReport({preserve = false} = {}) {
    activeRequest?.abort();
    const item = current();
    if (!preserve) report.hidden = true;
    refresh.disabled = false;
    checkedAt = Date.now();
    if (!item) return;
    const start = period === 'sale' && item.saleFrom ? item.saleFrom : item.from;
    if (start > isoDay.format(new Date())) {
      status.textContent = 'Сбор начнётся ' + date(start) + '.';
      return;
    }
    const hasSocial = socialPlatforms(item).length > 0;
    const configured = scope === 'all' ? hasSocial || item.paid : scope === 'smm' ? hasSocial : scope === 'paid' ? item.paid : item.links[scope];
    if (!configured) {
      status.textContent = scope === 'paid' ? 'Добавьте метку или ссылку платной рекламы в карточке акции.' : 'Добавьте ссылки с UTM в карточке акции.';
      return;
    }
    const request = new AbortController();
    activeRequest = request;
    refresh.disabled = true;
    status.textContent = 'Загрузка данных Метрики…';
    try {
      let offset = 1;
      let firstPage;
      const sources = new Map();
      while (offset) {
        const query = new URLSearchParams({report:'campaign', venue:item.venue, campaignId:item.id, scope, period, offset});
        const data = await api('/api/metrica?' + query, {signal:request.signal});
        if (request.signal.aborted) return;
        if (data.campaignId !== item.id || data.counterId !== counters[item.venue] ||
          !Array.isArray(data.rows) || !data.totals || (data.nextOffset !== null && (!Number.isSafeInteger(data.nextOffset) || data.nextOffset <= offset))) {
          throw Error('Метрика вернула неполный отчёт.');
        }
        firstPage ??= data;
        for (const row of data.rows) sources.set(row.source, row);
        offset = data.nextOffset;
      }
      renderReport(firstPage, [...sources.values()]);
      status.textContent = firstPage.totals.visits ? '' : 'За этот период визитов по выбранным меткам нет.';
    } catch (error) {
      if (!request.signal.aborted) status.textContent = error.name === 'TimeoutError' || error.name === 'TypeError'
        ? 'Нет связи с сервером аналитики. Попробуйте обновить отчёт.' : error.message;
    } finally {
      if (activeRequest === request) {
        activeRequest = null;
        refresh.disabled = false;
      }
    }
  }

  function selectCampaign(id, nextVenue = venue) {
    selected = id;
    venue = nextVenue;
    scope = 'all';
    period = 'full';
    drawList();
    drawCase();
    void loadReport();
  }

  async function loadList({preserve = false, reportOnLoad = true} = {}) {
    if (!preserve) $('campaign-list-status').textContent = 'Загружаем акции…';
    try {
      const data = await api('/api/campaigns');
      if (!Array.isArray(data.campaigns)) throw Error('Не удалось загрузить список акций.');
      const previous = current();
      campaigns = data.campaigns;
      $('campaign-list-retry').hidden = true;
      $('campaign-add').disabled = false;
      drawList();
      const next = current();
      const changed = previous?.id !== next?.id || previous?.revision !== next?.revision;
      if (changed) {
        if (previous?.id !== next?.id) {scope = 'all'; period = 'full'}
        drawCase();
      }
      if (reportOnLoad) await loadReport({preserve:preserve && !changed});
    } catch (error) {
      $('campaign-list-retry').hidden = false;
      $('campaign-list-status').textContent = error.message;
    }
  }

  function openEditor(item) {
    editing = {id:item?.id || crypto.randomUUID(), revision:item?.revision};
    form.reset();
    form.elements.namedItem('venue').value = item?.venue || venue;
    for (const key of ['title','from','to','saleFrom','landing','paid','goal','group','ad']) {
      form.elements.namedItem(key).value = item?.[key] || (key === 'from' || key === 'to' ? isoDay.format(new Date()) : '');
    }
    for (const platform of Object.keys(platforms)) form.elements.namedItem(platform).value = item?.links[platform] || '';
    $('campaign-editor-title').textContent = item ? 'Редактирование акции' : 'Новая акция';
    editorStatus.textContent = '';
    form.hidden = false;
    form.elements.namedItem('title').focus();
  }

  function closeEditor() {
    form.hidden = true;
    editing = null;
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!editing) return;
    const draft = editing;
    const data = new FormData(form);
    const values = Object.fromEntries(['venue','title','from','to','saleFrom','landing','paid','goal','group','ad'].map(key => [key, data.get(key)]));
    values.links = Object.fromEntries(Object.keys(platforms).map(platform => [platform, data.get(platform)]));
    if (draft.revision) values.revision = draft.revision;
    $('campaign-save').disabled = true;
    $('campaign-cancel').disabled = true;
    editorStatus.textContent = 'Сохраняем…';
    try {
      const {campaign:item} = await api('/api/campaigns?id=' + encodeURIComponent(draft.id), {method:draft.revision ? 'PATCH' : 'POST', body:values});
      campaigns = [item, ...campaigns.filter(entry => entry.id !== item.id)].sort((a,b) => b.createdAt.localeCompare(a.createdAt));
      closeEditor();
      selectCampaign(item.id, item.venue);
      $('campaign-list-status').textContent = 'Акция сохранена.';
      $('campaign-edit').focus({preventScroll:true});
    } catch (error) {
      editorStatus.textContent = error.message;
    } finally {
      $('campaign-save').disabled = false;
      $('campaign-cancel').disabled = false;
    }
  });

  for (const control of venueButtons) control.addEventListener('click', () => selectCampaign(null, control.dataset.venue));
  for (const control of periodButtons) control.addEventListener('click', () => {
    period = control.dataset.period;
    for (const other of periodButtons) other.setAttribute('aria-pressed', String(other === control));
    void loadReport();
  });
  list.addEventListener('click', event => {
    const control = event.target.closest('button[data-campaign]');
    if (control) selectCampaign(control.dataset.campaign);
  });
  $('campaign-scopes').addEventListener('click', event => {
    const control = event.target.closest('button[data-scope]');
    if (!control) return;
    scope = control.dataset.scope;
    for (const other of $('campaign-scopes').querySelectorAll('button')) other.setAttribute('aria-pressed', String(other === control));
    void loadReport();
  });
  $('campaign-add').addEventListener('click', () => openEditor());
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
  refresh.addEventListener('click', () => void loadList({preserve:true}));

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
