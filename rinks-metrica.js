(() => {
  const legacySite = location.hostname === 'federegorov.github.io';
  const endpoint = legacySite ? 'https://luzhniki-feedback-api.darkvxdbxn.chatgpt.site/api/metrica' : '/api/metrica';
  const analytics = document.getElementById('metrica');
  const {venue = 'rink', counterId = '114182652'} = analytics.dataset;
  const passwordKey = 'luzhniki-market-password-v1';
  const cachePrefix = `luzhniki-metrica-cache-v1-${venue === 'rink' ? '' : `${venue}-`}`;
  const period = document.getElementById('metrica-period');
  const presets = [...document.querySelectorAll('[name="metrica-days"]')];
  const customButton = document.getElementById('metrica-custom');
  const dateRange = document.getElementById('metrica-date-range');
  const dateFrom = document.getElementById('metrica-date-from');
  const dateTo = document.getElementById('metrica-date-to');
  const refresh = document.getElementById('metrica-refresh');
  const exportButton = document.getElementById('metrica-export');
  const organicChart = document.getElementById('metrica-organic-trend');
  const executive = Boolean(exportButton);
  const seoPanel = document.getElementById('rink-view-seo');
  const seasonStart = '2026-11-25';
  let activeReport;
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
  const metricNames = {visits:'Визиты', users:'Посетители', pageviews:'Просмотры страниц', avgDuration:'Среднее время на сайте', bounceRate:'Доля отказов', pageDepth:'Страниц за визит', organic:'Визиты из поиска'};
  const metricHelp = {
    users:'Сколько разных посетителей было на сайте.',
    visits:'Сколько раз заходили на сайт, включая повторные визиты.',
    organic:'Визиты из обычной выдачи Яндекса, Google и других поисковиков.',
    avgDuration:'Сколько в среднем длился один визит.',
    pageviews:'Сколько раз открывали страницы, включая повторные просмотры.',
    bounceRate:'Доля коротких визитов без перехода на вторую страницу.',
    pageDepth:'Сколько страниц в среднем просмотрели за один визит.'
  };
  const formatMetric = (key,value) => key === 'avgDuration' ? formatDuration(value) : key === 'bounceRate' ? formatPercent(value) : key === 'pageDepth' ? formatDecimal(value) : format(value);
  const describeMetric = (key, value) => {
    if (!Number.isFinite(value)) return 'Нет данных';
    if (key !== 'avgDuration') return formatMetric(key,value);
    const seconds = Math.max(0, Math.round(value));
    const minutes = Math.floor(seconds / 60);
    return (minutes ? minutes + ' мин ' : '') + seconds % 60 + ' с';
  };
  const svgNamespace = 'http://www.w3.org/2000/svg';
  const daySelections = new WeakMap();
  let dailyRows = [];
  let requestId = 0;
  let visiblePeriod = null;
  let selectedRange = null;
  let utmRequest;

  const dateFormatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone:'Europe/Moscow', year:'numeric', month:'2-digit', day:'2-digit'
  });
  const dayMilliseconds = 86400000;
  const shortDate = new Intl.DateTimeFormat('ru-RU', {timeZone:'UTC', day:'numeric', month:'short'});
  const longDate = new Intl.DateTimeFormat('ru-RU', {timeZone:'UTC', day:'numeric', month:'long', year:'numeric'});
  const chartDate = new Intl.DateTimeFormat('ru-RU', {timeZone:'UTC', dateStyle:'long'});
  const moscowDate = delta => new Date(Date.parse(dateFormatter.format(new Date())) + delta * dayMilliseconds).toISOString().slice(0, 10);
  const selectedPreset = () => period?.value || presets.find(input => input.checked)?.value || 'season';
  function presetRange(preset) {
    const from = preset === 'season' ? seasonStart : moscowDate(-Number(preset));
    return {from, to:moscowDate(-1)};
  }

  function selectedDates() {
    return executive ? selectedRange || presetRange(selectedPreset()) : null;
  }

  function rangeLabel({from, to}) {
    const last = longDate.format(new Date(to + 'T12:00:00Z'));
    if (from === to) return last;
    const firstFormat = from.slice(0,4) === to.slice(0,4) ? shortDate : longDate;
    return firstFormat.format(new Date(from + 'T12:00:00Z')) + ' — ' + last;
  }

  function exactReport(data, range) {
    const count = (Date.parse(range.to) - Date.parse(range.from)) / dayMilliseconds + 1;
    const valid = new Map(data.rows.filter(row => row.date >= range.from && row.date <= range.to).map(row => [row.date, row]));
    const hasOrganicTrend = Number.isFinite(data.organicVisits) && data.rows.some(row => Number.isFinite(row.organic));
    const allDays = Array.from({length:count}, (_, index) => {
      const date = new Date(Date.parse(range.from) + index * dayMilliseconds).toISOString().slice(0, 10);
      return valid.get(date) ?? {date, visits:0, users:0, pageviews:0, avgDuration:null, bounceRate:null, pageDepth:null,
        ...(hasOrganicTrend ? {organic:0} : {})};
    });
    return {...data, rows:allDays};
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

  async function saveCache(key, data) {
    const password = sessionStorage.getItem(passwordKey);
    if (!password) return;
    try {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const key = await cacheKey(password, salt);
      const ciphertext = new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv}, key, new TextEncoder().encode(JSON.stringify(data))));
      localStorage.setItem(`${cachePrefix}${key}`, JSON.stringify({salt:toBase64(salt),iv:toBase64(iv),data:toBase64(ciphertext)}));
    } catch { /* Storage may be disabled or full; the live report still works. */ }
  }

  async function loadCache(key) {
    const password = sessionStorage.getItem(passwordKey);
    if (!password) return null;
    try {
      const cache = JSON.parse(localStorage.getItem(`${cachePrefix}${key}`));
      if (!cache) return null;
      const iv = fromBase64(cache.iv);
      const key = await cacheKey(password, fromBase64(cache.salt));
      const plaintext = await crypto.subtle.decrypt({name:'AES-GCM',iv}, key, fromBase64(cache.data));
      return JSON.parse(new TextDecoder().decode(plaintext));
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
        cell.append(value);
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

  function inspectChartDays(target, key, plot) {
    const viewport = target.parentElement;
    const panel = target.closest('.metrica-chart-panel');
    const announcement = panel.querySelector('[data-chart-announcement]');
    panel.querySelector('[data-metrica-chart-help]').textContent = metricHelp[key];
    panel.querySelector('[data-chart-scroll-hint]').hidden = plot.width <= viewport.clientWidth;

    const lastIndex = dailyRows.length - 1;
    const periodKey = dailyRows[0].date + '/' + dailyRows[lastIndex].date;
    const saved = daySelections.get(target);
    const selection = saved?.periodKey === periodKey ? saved : {periodKey, index:null};
    if (selection !== saved) viewport.scrollLeft = 0;
    daySelections.set(target, selection);

    const marker = svgElement('g', {'aria-hidden':'true', class:'metrica-chart-marker'});
    const line = svgElement('line', {y1:plot.top, y2:plot.bottom, class:'metrica-chart-crosshair'});
    const dot = svgElement('circle', {r:5, class:'metrica-chart-selected-point'});
    marker.append(line, dot);
    target.insertBefore(marker, target.querySelector('.metrica-chart-values'));

    let displayedIndex;
    function showDay(index) {
      if (displayedIndex === index) return;
      target.querySelectorAll('.is-active').forEach(element => element.classList.remove('is-active'));
      displayedIndex = index;
      marker.setAttribute('visibility', index === null ? 'hidden' : 'visible');
      if (index === null) return;
      target.querySelectorAll('[data-day-index="' + index + '"]').forEach(element => element.classList.add('is-active'));
      const day = dailyRows[index];
      const px = plot.x(index);
      line.setAttribute('x1', px);
      line.setAttribute('x2', px);
      dot.setAttribute('visibility', Number.isFinite(day[key]) ? 'inherit' : 'hidden');
      dot.setAttribute('cx', px);
      dot.setAttribute('cy', plot.y(day[key]));
    }

    function selectDay(index) {
      selection.index = Math.min(lastIndex, Math.max(0, index));
      showDay(selection.index);
      const day = dailyRows[selection.index];
      const date = chartDate.format(new Date(day.date + 'T12:00:00Z'));
      announcement.textContent = [date, metricNames[key], describeMetric(key,day[key])].join(' · ');
    }

    function indexAt(x) {
      return Math.min(lastIndex, Math.max(0, Math.round((x - plot.left) * lastIndex / (plot.right - plot.left))));
    }

    target.onpointermove = event => {
      if (event.pointerType === 'mouse') showDay(indexAt(event.clientX - target.getBoundingClientRect().left));
    };
    target.onpointerleave = () => showDay(selection.index);
    target.onclick = event => selectDay(indexAt(event.clientX - target.getBoundingClientRect().left));
    target.onkeydown = event => {
      const current = selection.index ?? indexAt(viewport.scrollLeft + plot.left);
      const choices = {ArrowLeft:current - 1, ArrowRight:current + 1, Home:0, End:lastIndex};
      if (!Object.hasOwn(choices, event.key)) return;
      event.preventDefault();
      selectDay(choices[event.key]);
      const px = plot.x(selection.index);
      if (selection.index === 0) viewport.scrollLeft = 0;
      else if (selection.index === lastIndex) viewport.scrollLeft = viewport.scrollWidth;
      else if (px < viewport.scrollLeft + 25) viewport.scrollLeft = px - 25;
      else if (px > viewport.scrollLeft + viewport.clientWidth - 25) viewport.scrollLeft = px - viewport.clientWidth + 25;
    };
    showDay(selection.index);
  }

  function renderChart(target = chart, key = metric.value) {
    target.replaceChildren();
    target.setAttribute('aria-label', `${metricNames[key]} по дням за выбранный период`);
    if (!dailyRows.length) {
      target.append(svgElement('text', {x:450, y:130, 'text-anchor':'middle', class:'chart-empty'}, 'Нет данных за выбранный период'));
      return;
    }

    const viewportWidth = executive ? target.parentElement.clientWidth || 900 : 900;
    const dayValues = dailyRows.map(day => Number.isFinite(day[key]) ? formatMetric(key,day[key]) : '');
    const widestLabel = Math.max(...dayValues.map(value => value.length), 5);
    const axisGap = executive ? Math.max(19, Math.ceil(widestLabel * 3.5 + 2)) : 9;
    const left = executive ? Math.max(viewportWidth < 500 ? 49 : 62, Math.ceil(widestLabel * 6.6 + axisGap + 2)) : 58;
    const rightMargin = executive ? Math.max(30, Math.ceil(widestLabel * 3.5 + 6)) : 18;
    const dayWidth = Math.max(42, Math.ceil(widestLabel * 6 + 7));
    const width = executive ? Math.max(viewportWidth, left + rightMargin + (dailyRows.length - 1) * dayWidth) : 900;
    const right = width - rightMargin, top = 28, bottom = viewportWidth < 500 ? 160 : 211;
    if (executive) target.style.width = width + 'px';
    target.setAttribute('viewBox', `0 0 ${width} ${bottom + 34}`);
    const highest = Math.max(...dailyRows.map(day => Number(day[key]) || 0), 1);
    const magnitude = 10 ** Math.floor(Math.log10(highest / 4));
    const interval = Math.max(1, [1, 2, 5, 10].map(number => number * magnitude).find(value => value >= highest / 4));
    const maximum = interval * 4;
    const x = index => dailyRows.length === 1 ? (left + right) / 2 : left + index * (right - left) / (dailyRows.length - 1);
    const y = value => bottom - (Number(value) || 0) / maximum * (bottom - top);

    for (let tick = 0; tick <= 4; tick++) {
      const value = maximum * tick / 4;
      const position = y(value);
      target.append(svgElement('line', {x1:left, x2:right, y1:position, y2:position, class:'chart-grid'}));
      target.append(svgElement('text', {x:left - axisGap, y:position + 5, 'text-anchor':'end', class:'chart-label'}, formatMetric(key,value)));
    }

    const labelCount = executive ? dailyRows.length : Math.min(7, dailyRows.length);
    const labelIndexes = new Set(Array.from({length:labelCount}, (_, index) => Math.round(index * (dailyRows.length - 1) / Math.max(labelCount - 1, 1))));
    for (const index of labelIndexes) {
      const date = dailyRows[index].date;
      const label = /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date.slice(8,10)}.${date.slice(5,7)}` : date;
      const weekend = executive && [0,6].includes(new Date(date + 'T12:00:00Z').getUTCDay());
      target.append(svgElement('text', {
        x:x(index), y:bottom + 22, 'text-anchor':'middle',
        class:weekend ? 'chart-label metrica-chart-date is-weekend' : 'chart-label metrica-chart-date',
        'data-day-index':index
      }, label));
    }

    const segments = [];
    let segment = [];
    for (const [index, day] of dailyRows.entries()) {
      if (executive && !Number.isFinite(day[key])) {
        segment = [];
        continue;
      }
      if (!segment.length) segments.push(segment);
      segment.push({x:x(index), y:y(day[key]), day});
    }
    for (const points of segments) {
      const path = points.map((point,index) => `${index ? 'L' : 'M'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ');
      if (executive && points.length > 1) {
        target.append(svgElement('path', {d:`${path} L${points.at(-1).x} ${bottom} L${points[0].x} ${bottom} Z`, class:'rink-analytics-area'}));
      }
      target.append(svgElement('path', {d:path, class:'chart-line'}));
      if (executive || dailyRows.length <= 31 || points.length === 1) {
        for (const point of points) {
          const dot = svgElement('circle', {cx:point.x, cy:point.y, r:executive ? 3 : 4, class:'chart-point'});
          if (!executive) dot.append(svgElement('title', {}, `${point.day.date}: ${formatMetric(key,point.day[key])}`));
          target.append(dot);
        }
      }
    }
    if (executive) {
      const values = svgElement('g', {class:'metrica-chart-values'});
      dayValues.forEach((value,index) => {
        if (value) values.append(svgElement('text', {
          x:x(index), y:y(dailyRows[index][key]) - 9, 'text-anchor':'middle',
          class:'metrica-chart-value', 'data-day-index':index
        }, value));
      });
      target.append(values);
      inspectChartDays(target, key, {width, left, right, top, bottom, x, y});
    }
  }

  function shareCell(visits, total) {
    const share = total > 0 && Number.isFinite(visits) ? 100 * visits / total : null;
    const cell = utmElement('span', 'metrica-share-cell');
    const track = utmElement('span', 'metrica-share-track');
    track.setAttribute('aria-hidden', 'true');
    const fill = utmElement('span', 'metrica-share-fill');
    fill.style.width = Math.max(0, Math.min(100, share ?? 0)) + '%';
    track.append(fill);
    const value = share === null ? '—' : share > 0 && share < 0.05 ? '< 0,1 %' : formatPercent(share);
    cell.append(track, utmElement('span', 'metrica-share-value', value));
    return cell;
  }

  function renderData(data, range, periodKey) {
      document.getElementById('metrica-visits').textContent = format(data.totals.visits);
      document.getElementById('metrica-users').textContent = format(data.totals.users);
      document.getElementById('metrica-pageviews').textContent = format(data.totals.pageviews);
      document.getElementById('metrica-duration').textContent = executive
        ? describeMetric('avgDuration', data.totals.avgDuration)
        : data.totals.avgDuration === null ? '—' : formatDuration(data.totals.avgDuration);
      document.getElementById('metrica-bounce').textContent = formatPercent(data.totals.bounceRate);
      document.getElementById('metrica-depth').textContent = formatDecimal(data.totals.pageDepth);
      dailyRows = [...data.rows].sort((a,b) => a.date.localeCompare(b.date));
      showReports(true);
      renderChart();
      const organic = data.organicVisits ?? data.sources?.find(item => item.id === 'organic')?.visits;
      document.getElementById('metrica-organic').textContent = Number.isFinite(organic) ? format(organic) : '—';
      document.getElementById('metrica-organic-share').textContent = Number.isFinite(organic) && data.totals.visits
        ? `${formatPercent(100 * organic / data.totals.visits)} всех визитов` : '';
      if (executive) {
        document.getElementById('metrica-report-range').textContent = rangeLabel(range);
        const organicPanel = document.getElementById('metrica-organic-panel');
        organicPanel.hidden = !dailyRows.some(row => Number.isFinite(row.organic));
        if (!organicPanel.hidden) renderChart(organicChart, 'organic');
        activeReport = {...data, ...range, organicVisits:organic, rows:dailyRows};
        renderSeoTraffic(activeReport, range);
      }
      renderReport('sources', data.sources, item => [
        item.name, format(item.visits),
        executive ? shareCell(item.visits,data.totals.visits) : data.totals.visits ? formatPercent(100*item.visits/data.totals.visits) : '—',
        formatPercent(item.bounceRate), formatDuration(item.avgDuration)
      ]);
      renderReport('engines', data.searchEngines, item => executive
        ? [item.name,format(item.visits),shareCell(item.visits,organic)]
        : [item.name,format(item.visits)]);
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
          cell.textContent = Number.isFinite(day[key]) ? formatMetric(key,day[key]) : '—';
          row.append(cell);
        }
        rows.append(row);
      }
      sampling.hidden = !data.sampled;
      if (data.sampled) sampling.textContent = `Данные рассчитаны по выборке${data.sampleShare ? ` (${Math.round(data.sampleShare * 100)} %)` : ''}.`;
      const updatedAt = new Intl.DateTimeFormat('ru-RU', {day:'numeric',month:executive ? 'short' : 'long',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Moscow'}).format(new Date(data.updatedAt));
      updated.textContent = `Обновлено ${updatedAt}`;
      visiblePeriod = periodKey;
  }

  function renderSeoTraffic(report, range, loading = false) {
    if (!seoPanel) return;
    const show = (name, value) => {
      seoPanel.querySelector('[data-seo-' + name + ']').textContent = value;
    };
    const visits = report?.organicVisits;
    const total = report?.totals.visits;
    const purchases = report?.organicPurchases;
    const period = rangeLabel(range);
    show('traffic-caption', loading ? 'Загрузка данных Метрики · ' + period
      : report ? 'Яндекс Метрика · ' + period : 'Данные Метрики недоступны · ' + period);
    show('visits', Number.isFinite(visits) ? format(visits) : '—');
    show('visit-share', Number.isFinite(visits) && total > 0 ? formatPercent(100 * visits / total) + ' всех визитов' : '');
    show('purchases', Number.isInteger(purchases) && purchases >= 0 ? format(purchases) : '—');
    show('purchase-note', report && !Number.isInteger(purchases) ? 'Нет данных о покупках из поиска за этот период.' : '');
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

  async function loadUtm(days = selectedPreset(), range) {
    utmRequest?.abort();
    const request = new AbortController();
    utmRequest = request;
    utmSection.hidden = false;
    utmReport.hidden = true;
    utmStatus.textContent = 'Загрузка меток…';
    try {
      let offset = 1;
      let firstPage;
      const combinations = new Map();
      while (offset) {
        const response = await fetch(reportUrl(days, {report:'utm', offset, ...range}), {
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

  function ready(data, range) {
    return data?.counterId === counterId && Array.isArray(data.rows) && data.totals
      && (!range || (data.from === range.from && data.to === range.to));
  }

  async function fetchReport(days, range, signal) {
    const timeout = AbortSignal.timeout(24000);
    const response = await fetch(reportUrl(days, range), {
      headers:accessHeaders(),
      cache:'no-store',
      signal:signal ? AbortSignal.any([signal, timeout]) : timeout
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      if (response.status === 503) throw new Error('Доступ к данным Яндекс Метрики ещё не подключён.');
      if (response.status === 401) throw new Error('Сессия истекла. Обновите страницу и войдите снова.');
      if (error.error === 'No access to Yandex Metrica counter') throw new Error('Нет доступа к счётчику Яндекс Метрики.');
      throw new Error('Не удалось загрузить отчёт Яндекс Метрики.');
    }
    const data = await response.json();
    if (!ready(data, range)) throw new Error('Сервер вернул неполный отчёт за выбранный период.');
    return data;
  }

  async function load() {
    const range = selectedDates();
    const currentRequest = ++requestId;
    const days = range ? '30' : selectedPreset();
    const periodKey = range ? `${range.from}/${range.to}` : days;
    if (executive) {
      utmRequest?.abort();
      utmSection.hidden = true;
      utmSection.open = false;
    } else {
      void loadUtm();
    }
    if (refresh) refresh.disabled = true;
    if (visiblePeriod !== periodKey) {
      showReports(false);
      updated.textContent = '';
      if (exportButton) {
        activeReport = null;
        document.getElementById('metrica-report-range').textContent = '';
        renderSeoTraffic(null, range, true);
      }
    }
    status.hidden = false;
    status.textContent = 'Загрузка данных…';
    let cached = false;
    try {
      const snapshot = await loadCache(periodKey);
      if (currentRequest !== requestId) return;
      if (ready(snapshot, range)) {
        renderData(range ? exactReport(snapshot, range) : snapshot, range, periodKey);
        cached = true;
        status.textContent = 'Показан сохранённый отчёт. Проверяем новые данные…';
      }
      const data = await fetchReport(days, range);
      if (currentRequest !== requestId) return;
      renderData(range ? exactReport(data, range) : data, range, periodKey);
      if (executive) utmSection.hidden = false;
      status.hidden = true;
      await saveCache(periodKey, data);
    } catch (error) {
      if (currentRequest !== requestId) return;
      if (cached || (visiblePeriod === periodKey && !results.hidden)) {
        status.textContent = 'Нет связи с сервером аналитики. Показан последний сохранённый отчёт.';
      } else {
        showReports(false);
        renderSeoTraffic(null, range);
        status.textContent = error.name === 'TimeoutError' || error.name === 'TypeError'
          ? 'Нет связи с сервером аналитики. Попробуйте обновить данные.' : error.message;
      }
    } finally {
      if (refresh && currentRequest === requestId) refresh.disabled = false;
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

  function setupAnalyticsTabs() {
    const tabs = [...analytics.querySelectorAll('.rink-analytics-tabs [role="tab"]')];
    const panels = tabs.map(tab => document.getElementById(tab.getAttribute('aria-controls')));
    let loadingSeo;
    function select(index, focus = false) {
      tabs.forEach((tab, position) => {
        tab.setAttribute('aria-selected', String(position === index));
        tab.tabIndex = position === index ? 0 : -1;
        panels[position].hidden = position !== index;
      });
      if (focus) tabs[index].focus();
      if (panels[index] === seoPanel) {
        if (!loadingSeo) {
          loadingSeo = import('./rink-seo.js?v=2')
            .then(({mountSeo}) => mountSeo(seoPanel))
            .catch(() => {
              loadingSeo = null;
              seoPanel.querySelector('[data-rank-caption]').textContent = 'Данные о позициях недоступны.';
              for (const selector of ['demand', 'opportunities', 'serp']) {
                seoPanel.querySelector('[data-seo-' + selector + '-caption]').textContent = 'Данные пока недоступны.';
              }
              seoPanel.querySelector('[data-seo-extras-status]').textContent = 'Данные JSON SEO пока недоступны.';
            });
        } else {
          void loadingSeo.then(refreshSeo => refreshSeo?.());
        }
      } else if (!results.hidden) {
        renderChart();
        if (!document.getElementById('metrica-organic-panel').hidden) renderChart(organicChart, 'organic');
      }
    }

    function activate(index, focus) {
      const url = new URL(location.href);
      if (panels[index] === seoPanel) {
        url.searchParams.set('view', 'seo');
      } else {
        url.searchParams.delete('view');
        if (url.hash === '#rink-search-positions') url.hash = '';
      }
      history.replaceState(null, '', url);
      select(index, focus);
    }

    tabs.forEach((tab, index) => {
      tab.addEventListener('click', () => activate(index, false));
      tab.addEventListener('keydown', event => {
        const next = {ArrowLeft:1 - index, ArrowRight:1 - index, Home:0, End:1}[event.key];
        if (next === undefined) return;
        event.preventDefault();
        activate(next, true);
      });
    });
    const params = new URLSearchParams(location.search);
    select(Number(params.get('view') === 'seo' || location.hash === '#rink-search-positions'));
  }

  if (dateRange) {
    dateFrom.min = dateTo.min = '2013-06-19';
    dateFrom.max = dateTo.max = moscowDate(-1);

    function showDateForm(open, focus = false) {
      dateRange.hidden = !open;
      customButton.setAttribute('aria-expanded', String(open));
      if (open) {
        const {from, to} = selectedDates();
        dateFrom.value = from;
        dateTo.value = to;
        dateTo.setCustomValidity('');
        if (focus) dateFrom.focus();
      }
    }

    function chooseCustomRange() {
      selectedRange = {from:dateFrom.value, to:dateTo.value};
      for (const input of presets) input.checked = false;
      customButton.classList.add('is-current');
    }

    const params = new URLSearchParams(location.search);
    if (params.has('from') && params.has('to')) {
      dateFrom.value = params.get('from');
      dateTo.value = params.get('to');
      if (dateFrom.validity.valid && dateTo.validity.valid && dateFrom.value <= dateTo.value
          && Date.parse(dateTo.value) - Date.parse(dateFrom.value) < 366 * dayMilliseconds) {
        chooseCustomRange();
        showDateForm(true);
      }
    }

    customButton.addEventListener('click', () => showDateForm(dateRange.hidden, true));
    dateRange.addEventListener('input', () => dateTo.setCustomValidity(''));
    dateRange.addEventListener('submit', event => {
      event.preventDefault();
      if (dateFrom.value > dateTo.value) {
        dateTo.setCustomValidity('Конечная дата должна быть не раньше начальной.');
        dateTo.reportValidity();
        return;
      }
      if (Date.parse(dateTo.value) - Date.parse(dateFrom.value) >= 366 * dayMilliseconds) {
        dateTo.setCustomValidity('Выберите период не длиннее 366 дней.');
        dateTo.reportValidity();
        return;
      }
      chooseCustomRange();
      showDateForm(false);
      customButton.focus();
      updateRangeUrl(selectedRange);
      void load();
    });

    for (const input of presets) {
      input.addEventListener('change', () => {
        selectedRange = null;
        customButton.classList.remove('is-current');
        showDateForm(false);
        updateRangeUrl(null);
        void load();
      });
    }
  } else {
    period.addEventListener('change', load);
  }
  metric.addEventListener('change', () => renderChart());
  if (executive) {
    if (seoPanel) setupAnalyticsTabs();
    for (const explanation of analytics.querySelectorAll('[data-metrica-explains]')) {
      explanation.textContent = metricHelp[explanation.dataset.metricaExplains];
    }
    utmSection.addEventListener('toggle', () => {
      if (utmSection.open && activeReport) void loadUtm('30', {from:activeReport.from, to:activeReport.to});
      else utmRequest?.abort();
    });
    window.addEventListener('resize', () => {
      if (results.hidden) return;
      renderChart();
      if (!document.getElementById('metrica-organic-panel').hidden) renderChart(organicChart, 'organic');
    });
    const useParentDialog = window.frameElement?.id === 'dashboard-analytics-frame';
    const openReport = (useParentDialog && window.parent.openDashboardAnalyticsReport) || window.createReportDownload();
    exportButton.addEventListener('click', () => openReport({
      range: selectedDates(),
      preset: selectedRange ? 'custom' : selectedPreset(),
      minimumDate: dateFrom.min,
      maximumDate: moscowDate(-1),
      maxDays: 366,
      presetRange,
      rangeLabel,
      restoreFocus: () => exportButton.focus(),
      async prepare(range, signal) {
        if (ready(activeReport, range)) return activeReport;
        const data = await fetchReport('30', range, signal);
        const organicVisits = data.organicVisits ?? data.sources?.find(item => item.id === 'organic')?.visits;
        return exactReport({...data, organicVisits}, range);
      },
      async download(report, format) {
        const {downloadAnalytics} = await import('./rinks-analytics-pdf.js?v=16');
        return {
          file: await downloadAnalytics(report, metricHelp, format),
          filename: `Аналитика катка Лужники ${report.from} — ${report.to}.${format}`
        };
      }
    }));
  }
  refresh?.addEventListener('click', load);
  if (sessionStorage.getItem(passwordKey)) load();
  else document.addEventListener('access-unlocked', load, {once:true});
})();
