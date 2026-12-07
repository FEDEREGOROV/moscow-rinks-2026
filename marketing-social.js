(() => {
  const $ = id => document.getElementById(id);
  const brands = {luzhniki:'Лужники', aqua:'Аквакомплекс', tennis:'Дворец тенниса', padel:'Академия падела'};
  const format = new Intl.NumberFormat('ru-RU');
  const signed = new Intl.NumberFormat('ru-RU', {signDisplay:'exceptZero'});
  const moscow = 'Europe/Moscow';
  const dayFormat = new Intl.DateTimeFormat('sv-SE', {timeZone:moscow});
  const visibleDate = new Intl.DateTimeFormat('ru-RU', {day:'numeric', month:'long', year:'numeric', timeZone:moscow});
  const shortDate = new Intl.DateTimeFormat('ru-RU', {day:'numeric', month:'long', timeZone:moscow});
  const dateAndTime = new Intl.DateTimeFormat('ru-RU', {day:'numeric', month:'long', hour:'2-digit', minute:'2-digit', timeZone:moscow});
  const periods = [...document.querySelectorAll('[data-social-period]')];
  const filters = [...document.querySelectorAll('[data-social-brand]')];
  const rows = $('social-rows');
  const content = $('social-content');
  const platforms = $('social-platforms');
  const overview = $('social-overview');
  const objectView = $('social-object');
  const overviewCards = new Map();
  const picker = $('social-day-picker');
  const rawSnapshot = 'https://raw.githubusercontent.com/FEDEREGOROV/moscow-rinks-2026/main/social-data.json';
  let snapshot;
  let selectedPeriod = 'week';
  let selectedBrand = 'all';
  let selectedAccount;
  let selectedDate;
  let points = [];
  let chartUnit = 'подписчиков';
  const chart = createSocialChart($('social-plot'), {onHover:renderDayCaption, onSelect:selectDate});

  function node(tag, value = '', className = '') {
    const element = document.createElement(tag);
    element.textContent = value;
    if (className) element.className = className;
    return element;
  }

  function day(value) {
    return dayFormat.format(new Date(value));
  }

  function dateLabel(value) {
    return visibleDate.format(new Date(value));
  }

  function shiftDate(value, days = 0, months = 0) {
    const date = new Date(value);
    const originalDay = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + months);
    const daysInMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    date.setUTCDate(Math.min(originalDay, daysInMonth) + days);
    return date.toISOString().slice(0, 10);
  }

  function reportPeriod() {
    const today = day(Date.now());
    const baseline = {
      day:shiftDate(today, -1), week:shiftDate(today, -7), month:shiftDate(today, 0, -1),
      half:shiftDate(today, 0, -6), year:shiftDate(today, 0, -12)
    }[selectedPeriod];
    return {start:shiftDate(baseline, 1), today, baseline};
  }

  function difference(current, baseline) {
    if (!current || !baseline || current.approximate !== baseline.approximate) return null;
    const amount = current.value - baseline.value;
    return amount || !current.approximate ? amount : null;
  }

  function chartStart(range) {
    return selectedPeriod === 'day' ? range.baseline : range.start;
  }

  function summarize(account, range, historical = false) {
    const current = historical ? account.history.findLast(row => day(row.at) <= range.today) : account.history.at(-1);
    const baseline = historical ? account.history.findLast(row => day(row.at) < range.today) :
      account.history.find(row => day(row.at) >= chartStart(range) && day(row.at) <= range.today);
    const comparable = current && baseline && current.at > baseline.at && (!historical || day(current.at) === range.today);
    const change = comparable ? difference(current, baseline) : null;

    const active = account.postsCheckedAt && day(account.postsCheckedAt) >= range.start;
    const coverageComplete = active && day(account.postCoverageSince) < range.start && day(account.postsCheckedAt) >= range.today;
    const posts = account.posts.filter(post => {
      const date = day(post.at);
      return date >= range.start && date <= range.today;
    });
    const metricsFor = key => {
      const values = posts.map(post => post[key]).filter(Number.isFinite);
      return {total:values.length ? values.reduce((sum, value) => sum + value, 0) : null, count:values.length};
    };
    return {account, current, baseline, change, count:posts.length || (coverageComplete ? 0 : null),
      coverageComplete, views:metricsFor('views'), reactions:metricsFor('reactions')};
  }

  function audienceLabel(current) {
    return current ? `${current.approximate ? '≈ ' : ''}${format.format(current.value)}` : '—';
  }

  function colorChange(value, element) {
    element.classList.toggle('social-plus', value > 0);
    element.classList.toggle('social-minus', value < 0);
  }

  function renderPlatforms(entries) {
    const focused = platforms.contains(document.activeElement) ? document.activeElement.dataset.platformAccount : null;
    platforms.replaceChildren(...entries.map(({account, current, baseline, change}) => {
      const card = node('button', '', 'social-platform-card');
      card.type = 'button';
      card.dataset.platformAccount = account.id;
      card.dataset.platform = account.platform;
      card.setAttribute('aria-controls', 'social-plot');
      card.setAttribute('aria-pressed', String(account.id === selectedAccount));

      const top = node('span', '', 'social-platform-heading');
      top.append(node('span', account.platform, 'social-platform-name'), node('span', `@${account.handle}`, 'social-platform-handle'));
      const audience = node('span', '', 'social-platform-audience');
      audience.append(node('strong', audienceLabel(current)), node('span', account.isGroup ? 'участников' : 'подписчиков'));
      const comparison = change === null ? 'Нет сравнения за период' :
        `${changeLabel(change, current.approximate)} с ${shortDate.format(new Date(baseline.at))}`;
      const note = current && account.status !== 'ok' ? `Замер ${dateLabel(day(current.at))}` : comparison;
      const footer = node('span', note, 'social-platform-note');
      if (note === comparison) colorChange(change, footer);
      card.append(top, audience, footer);
      return card;
    }));
    if (focused) platforms.querySelector(`[data-platform-account="${focused}"]`)?.focus({preventScroll:true});
  }

  function cell(label, value, note = '') {
    const td = node('td');
    td.dataset.label = label;
    td.append(node('span', value, 'social-value'));
    if (note) td.append(node('span', note, 'social-cell-note'));
    return td;
  }

  function renderRow(entry, selected) {
    const {account, current, change, baseline, count, coverageComplete, views, reactions} = entry;
    const row = node('tr');
    row.classList.toggle('is-selected', selected);
    const header = node('th');
    header.scope = 'row';
    const button = node('button', '', 'social-account-button');
    button.type = 'button';
    button.dataset.account = account.id;
    button.setAttribute('aria-controls', 'social-plot');
    button.setAttribute('aria-pressed', String(selected));
    button.title = 'Показать динамику канала';
    const chip = node('span', account.platform, 'social-chip');
    chip.dataset.platform = account.platform;
    button.append(chip, node('span', `@${account.handle}`, 'social-handle'));
    header.append(button);
    const audienceNotes = [];
    if (account.isGroup) audienceNotes.push('участники');
    if (!current) audienceNotes.push('недоступно');
    else if (account.status !== 'ok' || (selectedDate && day(current.at) !== selectedDate)) audienceNotes.push(`снимок ${dateLabel(day(current.at))}`);
    const difference = cell('Изменение', change === null ? '—' : `${current.approximate ? '≈ ' : ''}${signed.format(change)}`);
    if (change !== null) difference.title = `Сравнение с ${dateLabel(day(baseline.at))}`;
    colorChange(change, difference);
    const linkCell = node('td', '', 'social-link-slot');
    const link = node('a', 'Открыть ↗', 'social-open');
    link.href = account.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.setAttribute('aria-label', `Открыть ${account.platform} @${account.handle}`);
    linkCell.append(link);
    const metric = (name, value) => cell(name, value.total === null ? '—' : format.format(value.total),
      value.total === null ? '' : `${value.count} из ${count} постов`);
    const postNote = count === null && Number.isFinite(current?.totalPosts) ? `${format.format(current.totalPosts)} всего` : '';
    row.append(header, cell('Аудитория', audienceLabel(current), audienceNotes.join(' · ')), difference,
      cell('Публикации', count === null ? '—' : (coverageComplete ? '' : '≥ ') + format.format(count), postNote),
      metric('Просмотры', views), metric('Реакции', reactions), linkCell);
    return row;
  }

  function dailyPoints(channel, range) {
    const history = new Map(channel?.history.map(row => [day(row.at), row]));
    const first = chartStart(range);
    let previousDate = [...history.keys()].findLast(date => date < first);
    let previous = history.get(previousDate);
    const result = [];
    for (let date = first; date <= range.today; date = shiftDate(date, 1)) {
      const current = history.get(date);
      result.push({
        date, value:current?.value ?? null, approximate:current?.approximate,
        change:difference(current, previous), previousDate,
      });
      if (current) {
        previous = current;
        previousDate = date;
      }
    }
    return result;
  }

  function changeLabel(value, approximate) {
    return value === null ? '—' : `${approximate ? '≈ ' : ''}${signed.format(value)}`;
  }

  function measuredRange(series) {
    const first = series.findIndex(point => point.value !== null);
    return first < 0 ? [] : series.slice(first, series.findLastIndex(point => point.value !== null) + 1);
  }

  function overviewCard(account, range) {
    let view = overviewCards.get(account.id);
    if (!view) {
      const card = node('button', '', 'social-overview-card');
      card.type = 'button';
      card.dataset.overviewAccount = account.id;
      const title = node('span', '', 'social-overview-channel');
      const platform = node('strong', account.platform, 'social-overview-platform');
      platform.dataset.platform = account.platform;
      title.append(platform, node('span', `@${account.handle}`));
      const stats = node('span', '', 'social-overview-stats');
      const count = node('strong', '', 'social-overview-count');
      const unit = account.isGroup ? 'участников' : 'подписчиков';
      stats.append(count, node('span', unit));
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.classList.add('social-overview-plot');
      svg.setAttribute('aria-hidden', 'true');
      const note = node('span', '', 'social-overview-note');
      card.append(title, stats, svg, note);
      view = {card, count, note, unit, chart:createSocialChart(svg, {compact:true})};
      overviewCards.set(account.id, view);
    }

    const series = measuredRange(dailyPoints(account, range));
    const first = series[0];
    const last = series.at(-1);
    const change = series.length > 1 ? difference(last, first) : null;
    view.count.textContent = audienceLabel(last);
    view.note.textContent = !last ? 'Нет замеров' : series.length === 1 ? 'Один замер' :
      change === null ? 'Нет сопоставимых замеров' : `${changeLabel(change, last.approximate)} с ${shortDate.format(new Date(first.date))}`;
    colorChange(change, view.note);
    view.chart.render(series, view.unit);
    return view.card;
  }

  function renderOverview(range) {
    const focused = overview.contains(document.activeElement) ? document.activeElement.dataset.overviewAccount : null;
    const groups = [];
    for (const [brand, label] of Object.entries(brands)) {
      const accounts = snapshot.accounts.filter(account => account.brand === brand);
      if (!accounts.length) continue;
      const group = node('section', '', 'social-overview-group');
      const title = node('h3', label);
      const grid = node('div', '', 'social-overview-grid');
      grid.append(...accounts.map(account => overviewCard(account, range)));
      group.append(title, grid);
      groups.push(group);
    }
    overview.replaceChildren(...groups);
    if (focused) overviewCards.get(focused)?.card.focus({preventScroll:true});
  }

  function renderChartSummary(measurements) {
    const last = measurements.at(-1);
    const first = measurements.length > 1 ? measurements[0] : null;
    const change = difference(last, first);
    $('social-first-value').textContent = audienceLabel(first);
    $('social-first-date').textContent = first ? dateLabel(first.date) : '';
    $('social-last-value').textContent = audienceLabel(last);
    $('social-last-date').textContent = last ? dateLabel(last.date) : 'Нет замеров за период';
    const changeValue = $('social-period-change');
    changeValue.textContent = changeLabel(change, last?.approximate);
    colorChange(change, changeValue);
    $('social-period-note').textContent = measurements.length === 1 ? 'Есть только один замер' :
      first && change === null ? 'Замеры разной точности или округлены' : '';
  }

  function renderHistory(measurements) {
    $('social-history').hidden = !measurements.length;
    $('social-history-rows').replaceChildren(...measurements.slice().reverse().map(point => {
      const row = node('tr');
      const dateCell = node('th');
      dateCell.scope = 'row';
      const button = node('button', dateLabel(point.date));
      button.type = 'button';
      button.dataset.historyDate = point.date;
      button.setAttribute('aria-pressed', String(point.date === selectedDate));
      dateCell.append(button);
      const change = node('td', changeLabel(point.change, point.approximate));
      if (point.change !== null) change.title = `К замеру ${dateLabel(point.previousDate)}`;
      colorChange(point.change, change);
      row.append(dateCell, node('td', audienceLabel(point)), change);
      return row;
    }));
  }

  function renderDayCaption(hovered) {
    const point = hovered ?? points.find(item => item.date === selectedDate) ?? points.findLast(item => item.value !== null) ?? points.at(-1);
    if (!point) return;
    const date = dateLabel(point.date);
    const change = point.change === null ? '' :
      ` · ${changeLabel(point.change, point.approximate)} к замеру ${shortDate.format(new Date(point.previousDate))}`;
    const text = point.value === null ? `${date} · замера нет` : `${date} · ${audienceLabel(point)} ${chartUnit}${change}`;
    const status = $('social-day-status');
    if (status.textContent !== text) status.textContent = text;
  }

  function selectDate(date) {
    selectedDate = date || null;
    render();
  }

  function renderTable(entries) {
    const header = node('tr', '', 'social-group');
    const name = node('th', brands[selectedBrand]);
    name.colSpan = 7;
    header.append(name);
    rows.replaceChildren(header, ...entries.map(entry => renderRow(entry, entry.account.id === selectedAccount)));
  }

  function render() {
    if (!snapshot) return;
    const range = reportPeriod();
    $('social-range').textContent = range.start === range.today ? dateLabel(range.today) : `${dateLabel(range.start)} — ${dateLabel(range.today)}`;
    overview.hidden = selectedBrand !== 'all';
    objectView.hidden = selectedBrand === 'all';
    if (selectedBrand === 'all') {
      renderOverview(range);
      return;
    }
    const accounts = snapshot.accounts.filter(account => account.brand === selectedBrand);
    const channel = accounts.find(account => account.id === selectedAccount) ??
      accounts.reduce((longest, account) => !longest || account.history.length > longest.history.length ? account : longest, null);
    selectedAccount = channel?.id;
    const entries = accounts.map(account => summarize(account, range));
    renderPlatforms(entries);

    points = dailyPoints(channel, range);
    const measurements = points.filter(point => point.value !== null);
    const scope = channel ? `${brands[channel.brand]} · ${channel.platform} @${channel.handle}` : brands[selectedBrand];
    chartUnit = channel?.isGroup ? 'участников' : 'подписчиков';
    $('social-chart-title').textContent = `Динамика ${chartUnit}`;
    $('social-chart-caption').textContent = scope;
    $('social-history-unit').textContent = channel?.isGroup ? 'Участники' : 'Подписчики';
    renderChartSummary(measurements);
    renderHistory(measurements);
    $('social-reset-day').hidden = !selectedDate;
    const option = (value, label) => {
      const item = node('option', label);
      item.value = value;
      return item;
    };
    picker.replaceChildren(option('', 'Весь период'), ...points.map(point => option(point.date, dateLabel(point.date))));
    picker.value = selectedDate || '';
    $('social-day-prev').disabled = selectedDate === points[0]?.date;
    $('social-day-next').disabled = !selectedDate || selectedDate === points.at(-1)?.date;
    chart.render(measuredRange(points), chartUnit, selectedDate ?? measurements.at(-1)?.date);
    renderDayCaption();

    const tableRange = selectedDate ? {start:selectedDate, today:selectedDate, baseline:shiftDate(selectedDate, -1)} : range;
    $('social-metrics-note').textContent = selectedDate
      ? `${dateLabel(selectedDate)} · публикации и их показатели за день`
      : 'Публикации и их показатели за выбранный период';
    renderTable(selectedDate ? accounts.map(account => summarize(account, tableRange, true)) : entries);
  }

  function wireButtons(buttons, key, setValue) {
    for (const button of buttons) button.addEventListener('click', () => {
      setValue(button.dataset[key]);
      for (const candidate of buttons) candidate.setAttribute('aria-pressed', String(candidate === button));
      render();
    });
  }

  async function load(url) {
    try {
      const response = await fetch(url, {cache:'no-cache', signal:AbortSignal.timeout(6000)});
      if (!response.ok) return;
      const data = await response.json();
      if (Number.isNaN(Date.parse(data.generatedAt)) || !Array.isArray(data.accounts) || !data.accounts.length
        || data.accounts.some(account => !Array.isArray(account.history) || !Array.isArray(account.posts))) return;
      if (snapshot && snapshot.generatedAt >= data.generatedAt) return;
      snapshot = data;
      $('social-freshness').textContent = `Проверка ${dateAndTime.format(new Date(data.generatedAt))} МСК`;
      content.hidden = false;
      render();
    } catch {
      // The bundled snapshot is available if the repository origin times out.
    }
  }

  async function start() {
    const sources = ['social-data.json'];
    if (location.hostname === 'federegorov.github.io') sources.push(rawSnapshot);
    await Promise.all(sources.map(load));
    if (!snapshot) $('social-freshness').textContent = 'Данные каналов сейчас недоступны.';
  }

  wireButtons(periods, 'socialPeriod', value => {selectedPeriod = value; selectedDate = null;});
  wireButtons(filters, 'socialBrand', value => {selectedBrand = value; selectedAccount = null; selectedDate = null;});
  overview.addEventListener('click', event => {
    const button = event.target.closest('button[data-overview-account]');
    if (!button) return;
    const account = snapshot.accounts.find(item => item.id === button.dataset.overviewAccount);
    if (!account) return;
    selectedBrand = account.brand;
    selectedAccount = account.id;
    selectedDate = null;
    for (const filter of filters) filter.setAttribute('aria-pressed', String(filter.dataset.socialBrand === selectedBrand));
    render();
    const title = $('social-chart-title');
    title.tabIndex = -1;
    title.focus();
  });
  platforms.addEventListener('click', event => {
    const card = event.target.closest('button[data-platform-account]');
    if (!card) return;
    selectedAccount = card.dataset.platformAccount;
    render();
  });
  $('social-history-rows').addEventListener('click', event => {
    const button = event.target.closest('button[data-history-date]');
    if (!button) return;
    selectDate(button.dataset.historyDate);
    $('social-history-rows').querySelector(`button[data-history-date="${button.dataset.historyDate}"]`)?.focus({preventScroll:true});
  });
  picker.addEventListener('change', () => selectDate(picker.value));
  $('social-reset-day').addEventListener('click', () => {
    selectDate(null);
    picker.focus();
  });
  $('social-day-prev').addEventListener('click', () => selectDate(selectedDate ? shiftDate(selectedDate, -1) : points.at(-1)?.date));
  $('social-day-next').addEventListener('click', () => {
    if (selectedDate) selectDate(shiftDate(selectedDate, 1));
  });
  rows.addEventListener('click', event => {
    const button = event.target.closest('button[data-account]');
    if (!button) return;
    selectedAccount = button.dataset.account;
    render();
    $('social-chart-title').tabIndex = -1;
    $('social-chart-title').focus();
  });
  if (document.documentElement.classList.contains('access-locked')) document.addEventListener('access-unlocked', start, {once:true});
  else void start();
})();
