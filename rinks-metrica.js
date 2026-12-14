(() => {
  const legacySite = location.hostname === 'federegorov.github.io';
  const endpoint = legacySite ? 'https://luzhniki-feedback-api.darkvxdbxn.chatgpt.site/api/metrica' : '/api/metrica';
  const analytics = document.getElementById('metrica');
  const {venue = 'rink', counterId = '114182652'} = analytics.dataset;
  const passwordKey = 'luzhniki-market-password-v1';
  const cachePrefix = `luzhniki-metrica-cache-v1-${venue === 'rink' ? '' : `${venue}-`}`;
  const period = document.getElementById('metrica-period');
  const dateRange = document.getElementById('metrica-date-range');
  const dateFrom = document.getElementById('metrica-date-from');
  const dateTo = document.getElementById('metrica-date-to');
  const refresh = document.getElementById('metrica-refresh');
  const status = document.getElementById('metrica-status');
  const results = document.getElementById('metrica-results');
  const details = document.getElementById('metrica-details');
  const updated = document.getElementById('metrica-updated');
  const sampling = document.getElementById('metrica-sampling');
  const rows = document.getElementById('metrica-rows');
  const metric = document.getElementById('metrica-metric');
  const chart = document.getElementById('metrica-chart');
  const utmStatus = document.getElementById('metrica-utm-status');
  const utmSection = document.getElementById('metrica-utm');
  const utmReport = document.getElementById('metrica-utm-report');
  const utmSourceList = document.getElementById('utm-source-list');
  const format = value => new Intl.NumberFormat('ru-RU').format(Number(value) || 0);
  const formatDecimal = value => new Intl.NumberFormat('ru-RU', {minimumFractionDigits:1,maximumFractionDigits:1}).format(Number(value) || 0);
  const formatPercent = value => `${formatDecimal(value)} %`;
  const formatDuration = value => {const seconds=Math.max(0,Math.round(Number(value)||0));return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`};
  const metricNames = {visits:'Визиты', users:'Посетители', pageviews:'Просмотры', avgDuration:'Время на сайте', bounceRate:'Отказы', pageDepth:'Глубина просмотра'};
  const formatMetric = (key,value) => key === 'avgDuration' ? formatDuration(value) : key === 'bounceRate' ? formatPercent(value) : key === 'pageDepth' ? formatDecimal(value) : format(value);
  const svgNamespace = 'http://www.w3.org/2000/svg';
  let dailyRows = [];
  let requestId = 0;
  let visiblePeriod = null;
  let selectedRange = null;
  let utmRequest;

  const dateFormatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone:'Europe/Moscow', year:'numeric', month:'2-digit', day:'2-digit'
  });
  const dayMilliseconds = 86400000;
  const dateLabel = value => value.split('-').reverse().join('.');
  function rangeReport(data, range) {
    const days = (Date.parse(range.to) - Date.parse(range.from)) / dayMilliseconds + 1;
    const rows = data.rows.filter(row => row.date >= range.from && row.date <= range.to);
    if (new Set(rows.map(row => row.date)).size !== days || rows.length !== days) return null;
    let visits = 0;
    let pageviews = 0;
    let duration = 0;
    for (const row of rows) {
      if (![row.visits, row.pageviews, row.avgDuration].every(Number.isFinite)) return null;
      visits += row.visits;
      pageviews += row.pageviews;
      duration += row.avgDuration * row.visits;
    }
    return {...data, rows, totals:{visits, pageviews, avgDuration:visits ? duration / visits : null}};
  }

  const utmSourceLabels = new Map([
    ['telegram', 'Telegram'], ['tg', 'Telegram'], ['vk', 'ВКонтакте'], ['vkontakte', 'ВКонтакте'],
    ['yandex', 'Яндекс'], ['google', 'Google'], ['email', 'Email'], ['2gis', '2ГИС']
  ]);
  const utmChannelLabels = new Map([
    ['cpc', 'Реклама за клик'], ['social', 'Соцсети'], ['referral', 'Переход с сайта'],
    ['email', 'Рассылка'], ['organic', 'Поиск'], ['qr', 'QR-код'], ['banner', 'Баннер']
  ]);

  const accessHeaders = () => legacySite ? {'X-Luzhniki-Password':sessionStorage.getItem(passwordKey) || ''} : {};
  const reportUrl = (days, options = {}) => {
    const params = new URLSearchParams({days, ...options});
    if (venue !== 'rink') params.set('venue', venue);
    return `${endpoint}?${params}`;
  };

  function showReports(visible) {
    results.hidden = !visible;
    details.hidden = !visible;
  }

  const toBase64 = bytes => btoa(String.fromCharCode(...bytes));
  const fromBase64 = value => Uint8Array.from(atob(value), char => char.charCodeAt(0));

  async function cacheKey(password, salt) {
    const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:210000,hash:'SHA-256'}, material, {name:'AES-GCM',length:256}, false, ['encrypt','decrypt']);
  }

  async function saveCache(days, data) {
    const password = sessionStorage.getItem(passwordKey);
    if (!password) return;
    try {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const key = await cacheKey(password, salt);
      const ciphertext = new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv}, key, new TextEncoder().encode(JSON.stringify(data))));
      localStorage.setItem(`${cachePrefix}${days}`, JSON.stringify({salt:toBase64(salt),iv:toBase64(iv),data:toBase64(ciphertext)}));
    } catch { /* Storage may be disabled or full; the live report still works. */ }
  }

  async function loadCache(days) {
    const password = sessionStorage.getItem(passwordKey);
    if (!password) return null;
    try {
      const cache = JSON.parse(localStorage.getItem(`${cachePrefix}${days}`));
      if (!cache) return null;
      const iv = fromBase64(cache.iv);
      const key = await cacheKey(password, fromBase64(cache.salt));
      const plaintext = await crypto.subtle.decrypt({name:'AES-GCM',iv}, key, fromBase64(cache.data));
      const data = JSON.parse(new TextDecoder().decode(plaintext));
      return data.counterId === counterId && Number(data.days) === Number(days) && Array.isArray(data.rows) && data.totals ? data : null;
    } catch { return null; }
  }

  function renderReport(name, data, cells) {
    const body = document.getElementById(`metrica-${name}-rows`);
    const table = document.getElementById(`metrica-${name}-table`);
    const empty = document.getElementById(`metrica-${name}-empty`);
    body.replaceChildren();
    table.hidden = !Array.isArray(data) || data.length === 0;
    empty.hidden = !table.hidden;
    if (table.hidden) {empty.textContent = data === null ? 'Отчёт Яндекс Метрики сейчас недоступен.' : 'За выбранный период данных нет.';return}
    for (const item of data) {
      const row = document.createElement('tr');
      for (const value of cells(item)) {
        const cell = document.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      body.append(row);
    }
  }

  function svgElement(name, attributes = {}, label) {
    const element = document.createElementNS(svgNamespace, name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    if (label !== undefined) element.textContent = label;
    return element;
  }

  function renderChart() {
    chart.replaceChildren();
    const key = metric.value;
    chart.setAttribute('aria-label', `${metricNames[key]} по дням за выбранный период`);
    if (!dailyRows.length) {
      chart.append(svgElement('text', {x:450, y:130, 'text-anchor':'middle', class:'chart-empty'}, 'Нет данных за выбранный период'));
      return;
    }

    const left = 58, right = 882, top = 18, bottom = 218;
    const highest = Math.max(...dailyRows.map(day => Number(day[key]) || 0), 1);
    const magnitude = 10 ** Math.floor(Math.log10(highest / 4));
    const interval = Math.max(1, [1, 2, 5, 10].map(number => number * magnitude).find(value => value >= highest / 4));
    const maximum = interval * 4;
    const x = index => dailyRows.length === 1 ? (left + right) / 2 : left + index * (right - left) / (dailyRows.length - 1);
    const y = value => bottom - (Number(value) || 0) / maximum * (bottom - top);

    for (let tick = 0; tick <= 4; tick++) {
      const value = maximum * tick / 4;
      const position = y(value);
      chart.append(svgElement('line', {x1:left, x2:right, y1:position, y2:position, class:'chart-grid'}));
      chart.append(svgElement('text', {x:left - 9, y:position + 5, 'text-anchor':'end', class:'chart-label'}, formatMetric(key,value)));
    }

    const labelCount = Math.min(5, dailyRows.length);
    const labelIndexes = new Set(Array.from({length:labelCount}, (_, index) => Math.round(index * (dailyRows.length - 1) / Math.max(labelCount - 1, 1))));
    for (const index of labelIndexes) {
      const date = dailyRows[index].date;
      const label = /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date.slice(8,10)}.${date.slice(5,7)}` : date;
      chart.append(svgElement('text', {x:x(index), y:247, 'text-anchor':'middle', class:'chart-label'}, label));
    }

    const points = dailyRows.map((day, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)} ${y(day[key]).toFixed(1)}`).join(' ');
    chart.append(svgElement('path', {d:points, class:'chart-line'}));
    if (dailyRows.length <= 31) {
      for (const [index, day] of dailyRows.entries()) {
        const point = svgElement('circle', {cx:x(index), cy:y(day[key]), r:4, class:'chart-point'});
        point.append(svgElement('title', {}, `${day.date}: ${formatMetric(key,day[key])}`));
        chart.append(point);
      }
    }
  }

  function renderData(data, range, periodKey) {
      analytics.classList.toggle('metrica-custom', Boolean(range));
      document.getElementById('metrica-visits').textContent = format(data.totals.visits);
      document.getElementById('metrica-users').textContent = format(data.totals.users);
      document.getElementById('metrica-pageviews').textContent = format(data.totals.pageviews);
      document.getElementById('metrica-duration').textContent = data.totals.avgDuration === null ? '—' : formatDuration(data.totals.avgDuration);
      document.getElementById('metrica-bounce').textContent = formatPercent(data.totals.bounceRate);
      document.getElementById('metrica-depth').textContent = formatDecimal(data.totals.pageDepth);
      dailyRows = [...data.rows].sort((a,b) => a.date.localeCompare(b.date));
      renderChart();
      const organic = Array.isArray(data.sources) ? data.sources.find(item => item.id === 'organic' || /поисков/i.test(item.name)) : null;
      document.getElementById('metrica-organic').textContent = organic ? format(organic.visits) : '—';
      document.getElementById('metrica-organic-share').textContent = organic && data.totals.visits ? `${formatPercent(100*organic.visits/data.totals.visits)} всех визитов` : '';
      renderReport('sources', data.sources, item => [item.name,format(item.visits),data.totals.visits ? formatPercent(100*item.visits/data.totals.visits) : '—',formatPercent(item.bounceRate),formatDuration(item.avgDuration)]);
      renderReport('engines', data.searchEngines, item => [item.name,format(item.visits)]);
      renderReport('phrases', data.searchPhrases, item => [item.name,format(item.visits)]);
      renderReport('entrances', data.organicEntrances, item => [item.name,format(item.visits),formatPercent(item.bounceRate),formatDuration(item.avgDuration)]);
      rows.replaceChildren();
      for (const day of [...dailyRows].reverse()) {
        const row = document.createElement('tr');
        const date = document.createElement('td');
        date.textContent = /^\d{4}-\d{2}-\d{2}$/.test(day.date) ? new Intl.DateTimeFormat('ru-RU', {day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(`${day.date}T12:00:00`)) : day.date;
        row.append(date);
        for (const key of ['visits','users','pageviews','avgDuration','bounceRate','pageDepth']) {
          const cell = document.createElement('td');
          cell.textContent = formatMetric(key,day[key]);
          row.append(cell);
        }
        rows.append(row);
      }
      sampling.hidden = !data.sampled;
      if (data.sampled) sampling.textContent = `Данные рассчитаны по выборке${data.sampleShare ? ` (${Math.round(data.sampleShare * 100)} %)` : ''}.`;
      const updatedAt = new Intl.DateTimeFormat('ru-RU', {day:'numeric',month:'long',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Moscow'}).format(new Date(data.updatedAt));
      updated.textContent = range ? `${dateLabel(range.from)} — ${dateLabel(range.to)} · Обновлено ${updatedAt}` : `Обновлено ${updatedAt}`;
      showReports(true);
      visiblePeriod = periodKey;
  }

  function utmElement(tag, className = '', value = '') {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value) node.textContent = value;
    return node;
  }

  function utmChevron() {
    const icon = utmElement('span', 'utm-chevron', '›');
    icon.setAttribute('aria-hidden', 'true');
    return icon;
  }

  function renderUtmCampaign(campaign) {
    const details = utmElement('details', 'utm-campaign');
    const summary = utmElement('summary');
    const identity = utmElement('span', 'utm-campaign-name');
    const channelLabel = utmChannelLabels.get(campaign.medium.toLowerCase());
    const channel = channelLabel ? `${channelLabel} · ${campaign.medium}` : campaign.medium || 'Канал не указан';
    identity.append(utmElement('span', 'utm-channel', channel), utmElement('strong', '', campaign.name || 'Кампания не указана'));
    summary.append(identity, utmElement('span', 'utm-campaign-visits', `${format(campaign.visits)} виз.`), utmChevron());
    details.append(summary);
    for (const row of campaign.rows) {
      const combination = utmElement('dl', 'utm-combination');
      const metrics = [
        ['Объявление', row.tags[3] || '—'], ['Ключевое слово', row.tags[4] || '—'],
        ['Визиты', format(row.visits)], ['Посетители', format(row.users)],
        ['Отказы', formatPercent(row.bounceRate)], ['Время на сайте', formatDuration(row.avgDuration)]
      ];
      for (const [label, value] of metrics) {
        const field = utmElement('div');
        field.append(utmElement('dt', '', label), utmElement('dd', '', value));
        combination.append(field);
      }
      details.append(combination);
    }
    return details;
  }

  function renderUtm(data, rows) {
    const sources = new Map();
    for (const row of rows) {
      const [source, medium, name] = row.tags;
      if (!sources.has(source)) sources.set(source, {source, visits:0, campaigns:new Map()});
      const group = sources.get(source);
      group.visits += row.visits;
      const key = JSON.stringify([medium, name]);
      if (!group.campaigns.has(key)) group.campaigns.set(key, {medium, name, visits:0, rows:[]});
      const campaign = group.campaigns.get(key);
      campaign.visits += row.visits;
      campaign.rows.push(row);
    }

    document.getElementById('utm-total-visits').textContent = format(data.visits);
    document.getElementById('utm-total-sources').textContent = format(sources.size - Number(sources.has('')));
    document.getElementById('utm-total-tags').textContent = format(rows.length);
    const byVisits = (a, b) => b.visits - a.visits;
    utmSourceList.replaceChildren(...[...sources.values()].sort(byVisits).map(group => {
      const details = utmElement('details', 'utm-source');
      const summary = utmElement('summary');
      const identity = utmElement('span', 'utm-source-identity');
      const name = utmSourceLabels.get(group.source.toLowerCase()) || group.source || 'Источник не указан';
      identity.append(utmElement('strong', '', name));
      if (group.source && name !== group.source) identity.append(utmElement('small', '', group.source));
      const share = data.visits > 0 ? 100 * group.visits / data.visits : 0;
      const bar = utmElement('span', 'utm-source-bar');
      bar.setAttribute('aria-hidden', 'true');
      const fill = utmElement('span');
      fill.style.width = `${Math.max(0, Math.min(100, share))}%`;
      bar.append(fill);
      const value = utmElement('span', 'utm-source-value');
      value.append(utmElement('strong', '', format(group.visits)), utmElement('small', '', `${formatPercent(share)} визитов`));
      summary.append(identity, bar, value, utmChevron());
      const campaigns = utmElement('div', 'utm-campaigns');
      campaigns.append(...[...group.campaigns.values()].sort(byVisits).map(renderUtmCampaign));
      details.append(summary, campaigns);
      return details;
    }));
    utmReport.hidden = rows.length === 0;
  }

  async function loadUtm() {
    utmRequest?.abort();
    const request = new AbortController();
    utmRequest = request;
    const days = period.value;
    utmSection.hidden = false;
    utmReport.hidden = true;
    utmStatus.textContent = 'Загрузка меток…';
    try {
      let offset = 1;
      let firstPage;
      const combinations = new Map();
      while (offset) {
        const response = await fetch(reportUrl(days, {report:'utm', offset}), {
          headers:accessHeaders(), cache:'no-store', signal:AbortSignal.any([request.signal, AbortSignal.timeout(22000)])
        });
        if (!response.ok) throw Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (request.signal.aborted) return;
        if (data.counterId !== counterId || String(data.days) !== days || !Array.isArray(data.rows) || !Number.isSafeInteger(data.totalRows)
          || (data.nextOffset !== null && (!Number.isSafeInteger(data.nextOffset) || data.nextOffset <= offset))) throw Error('Неполный отчёт');
        firstPage ??= data;
        for (const row of data.rows) combinations.set(JSON.stringify(row.tags), row);
        offset = data.nextOffset;
      }
      renderUtm(firstPage, [...combinations.values()]);
      utmStatus.textContent = !combinations.size ? 'За выбранный период Метрика не зафиксировала переходов по UTM-ссылкам.'
        : firstPage.sampled ? `Данные по выборке${firstPage.sampleShare > 0 ? ` (${formatPercent(100 * firstPage.sampleShare)})` : ''}` : '';
    } catch {
      if (!request.signal.aborted) utmStatus.textContent = 'Отчёт по UTM сейчас недоступен. Попробуйте обновить данные.';
    }
  }

  async function load() {
    const range = period.value === 'custom' ? selectedRange : null;
    if (period.value === 'custom' && !range) return;
    const currentRequest = ++requestId;
    const days = range ? '90' : period.value;
    const periodKey = range ? `${range.from}/${range.to}` : days;
    if (range) {
      utmRequest?.abort();
      utmSection.hidden = true;
    } else {
      void loadUtm();
    }
    refresh.disabled = true;
    if (visiblePeriod !== periodKey) {
      showReports(false);
      updated.textContent = '';
    }
    status.hidden = false;
    status.textContent = 'Загрузка данных…';
    let cached = null;
    try {
      const snapshot = await loadCache(days);
      if (currentRequest !== requestId) return;
      cached = snapshot && range ? rangeReport(snapshot, range) : snapshot;
      if (cached) {
        renderData(cached, range, periodKey);
        status.textContent = 'Показан сохранённый отчёт. Проверяем новые данные…';
      }
      const response = await fetch(reportUrl(days), {
        headers:accessHeaders(),
        cache:'no-store',
        signal:AbortSignal.timeout(18500)
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        if (response.status === 503) throw new Error('Доступ к данным Яндекс Метрики ещё не подключён.');
        if (response.status === 401) throw new Error('Сессия истекла. Обновите страницу и войдите снова.');
        if (error.error === 'No access to Yandex Metrica counter') throw new Error('Нет доступа к счётчику Яндекс Метрики.');
        throw new Error('Не удалось загрузить общую сводку Яндекс Метрики.');
      }
      const data = await response.json();
      if (currentRequest !== requestId) return;
      if (data.counterId !== counterId || Number(data.days) !== Number(days) || !Array.isArray(data.rows) || !data.totals) throw new Error('Сервер вернул неполный отчёт.');
      const report = range ? rangeReport(data, range) : data;
      if (!report) throw new Error('В выгрузке Метрики отсутствуют данные за часть выбранных дней.');
      renderData(report, range, periodKey);
      status.hidden = true;
      await saveCache(days, data);
    } catch (error) {
      if (currentRequest !== requestId) return;
      if (cached || (visiblePeriod === periodKey && !results.hidden)) {
        status.textContent = 'Нет связи с сервером аналитики. Показан последний сохранённый отчёт; дата обновления указана выше.';
      } else {
        showReports(false);
        status.textContent = error.name === 'TimeoutError' || error.name === 'TypeError' ? 'Нет связи с сервером аналитики. Для первого открытия отчёта подключитесь к VPN.' : error.message;
      }
    } finally {
      if (currentRequest === requestId) refresh.disabled = false;
    }
  }
  function updateRangeUrl(range) {
    const url = new URL(location.href);
    if (range) {
      url.searchParams.set('from', range.from);
      url.searchParams.set('to', range.to);
    } else {
      url.searchParams.delete('from');
      url.searchParams.delete('to');
    }
    if (url.href !== location.href) history.replaceState(null, '', url);
  }

  if (dateRange) {
    const today = dateFormatter.format(new Date());
    const todayAsUtc = Date.parse(today);
    const isoDay = delta => new Date(todayAsUtc + delta * dayMilliseconds).toISOString().slice(0, 10);
    dateFrom.min = dateTo.min = isoDay(-89);
    dateFrom.max = dateTo.max = today;
    const params = new URLSearchParams(location.search);
    dateFrom.value = params.get('from') || isoDay(-2);
    dateTo.value = params.get('to') || isoDay(-1);
    if (dateFrom.validity.valid && dateTo.validity.valid && dateFrom.value <= dateTo.value
      && params.has('from') && params.has('to')) {
      selectedRange = {from:dateFrom.value, to:dateTo.value};
      dateRange.hidden = false;
      period.value = 'custom';
    } else {
      dateFrom.value = isoDay(-2);
      dateTo.value = isoDay(-1);
    }
    dateRange.addEventListener('input', () => dateTo.setCustomValidity(''));
    dateRange.addEventListener('submit', event => {
      event.preventDefault();
      if (dateFrom.value > dateTo.value) {
        dateTo.setCustomValidity('Конечная дата должна быть не раньше начальной.');
        dateTo.reportValidity();
        return;
      }
      selectedRange = {from:dateFrom.value, to:dateTo.value};
      updateRangeUrl(selectedRange);
      void load();
    });
  }
  period.addEventListener('change', () => {
    if (dateRange) {
      dateRange.hidden = period.value !== 'custom';
      if (!dateRange.hidden) {
        ++requestId;
        utmRequest?.abort();
        showReports(false);
        utmSection.hidden = true;
        updated.textContent = '';
        status.hidden = true;
        refresh.disabled = true;
        selectedRange = null;
        dateFrom.focus();
        return;
      }
      updateRangeUrl(null);
    }
    void load();
  });
  metric.addEventListener('change', renderChart);
  refresh.addEventListener('click', load);
  if (sessionStorage.getItem(passwordKey)) load();
  else document.addEventListener('access-unlocked', load, {once:true});
})();
