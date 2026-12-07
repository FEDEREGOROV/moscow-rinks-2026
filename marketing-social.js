(() => {
  const $ = id => document.getElementById(id);
  const brands = {luzhniki:'Лужники', aqua:'Аквакомплекс', tennis:'Дворец тенниса', padel:'Академия падела'};
  const format = new Intl.NumberFormat('ru-RU');
  const signed = new Intl.NumberFormat('ru-RU', {signDisplay:'exceptZero'});
  const moscow = 'Europe/Moscow';
  const dayFormat = new Intl.DateTimeFormat('sv-SE', {timeZone:moscow});
  const visibleDate = new Intl.DateTimeFormat('ru-RU', {day:'numeric', month:'long', year:'numeric', timeZone:moscow});
  const dateAndTime = new Intl.DateTimeFormat('ru-RU', {day:'numeric', month:'long', hour:'2-digit', minute:'2-digit', timeZone:moscow});
  const periods = [...document.querySelectorAll('[data-social-period]')];
  const filters = [...document.querySelectorAll('[data-social-brand]')];
  const metrics = [...document.querySelectorAll('[data-social-metric]')];
  const rows = $('social-rows');
  const content = $('social-content');
  const platforms = $('social-platforms');
  const picker = $('social-day-picker');
  const chartNames = {audience:'Подписчики и участники', change:'Изменение аудитории', posts:'Публикации', views:'Просмотры публикаций'};
  const rawSnapshot = 'https://raw.githubusercontent.com/FEDEREGOROV/moscow-rinks-2026/main/social-data.json';
  let snapshot;
  let selectedPeriod = 'week';
  let selectedBrand = 'all';
  let selectedMetric = 'change';
  let selectedAccount;
  let selectedDate;
  let points = [];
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

  function summarize(account, range, historical = false) {
    const current = historical ? account.history.findLast(row => day(row.at) <= range.today) : account.history.at(-1);
    const baseline = account.history.find(row => day(row.at) === range.baseline);
    const change = current && day(current.at) === range.today ? difference(current, baseline) : null;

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

  function kpi(id, value, note) {
    $(id).textContent = value;
    $(`${id}-note`).textContent = note;
  }

  function renderTotals(entries) {
    const audience = entries.filter(entry => entry.current);
    const change = entries.filter(entry => entry.change !== null);
    const posts = entries.filter(entry => entry.count !== null);
    const views = entries.filter(entry => entry.views.count);
    const total = (list, getter) => list.reduce((sum, entry) => sum + getter(entry), 0);
    const audienceTotal = total(audience, entry => entry.current.value);
    const isApproximate = audience.some(entry => entry.current.approximate);
    const changeTotal = total(change, entry => entry.change);
    const postTotal = total(posts, entry => entry.count);
    kpi('social-audience', audience.length ? audienceLabel({value:audienceTotal, approximate:isApproximate}) : '—', `Последний замер · ${audience.length} из ${entries.length} каналов`);
    const prefix = change.some(entry => entry.current.approximate) ? '≈ ' : '';
    kpi('social-change', change.length ? prefix + signed.format(changeTotal) : '—', change.length ? `По ${change.length} из ${entries.length} аккаунтов` : 'Нет пары замеров на границах периода');
    colorChange(change.length ? changeTotal : 0, $('social-change'));
    const complete = posts.length && posts.every(entry => entry.coverageComplete) && posts.length === entries.length;
    kpi('social-posts', posts.length ? (complete ? '' : '≥ ') + format.format(postTotal) : '—', posts.length ? `По ${posts.length} из ${entries.length} аккаунтов` : 'Нет данных за период');
    kpi('social-views', views.length ? format.format(total(views, entry => entry.views.total)) : '—', views.length ? `${format.format(total(views, entry => entry.views.count))} публикаций со счётчиком` : 'Нет открытых счётчиков за период');
  }

  function renderPlatforms(entries) {
    const show = selectedBrand !== 'all';
    content.dataset.scope = show ? 'object' : 'overview';
    platforms.hidden = !show;
    if (!show) return;
    const focused = platforms.contains(document.activeElement) ? document.activeElement.dataset.platformAccount : null;
    platforms.replaceChildren(...entries.map(({account, current, change}) => {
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
      const changeLabel = change === null ? 'Нет сравнения за период' : `${current.approximate ? '≈ ' : ''}${signed.format(change)} за период`;
      const note = current && account.status !== 'ok' ? `Замер ${dateLabel(day(current.at))}` : changeLabel;
      const footer = node('span', note, 'social-platform-note');
      if (note === changeLabel) colorChange(change, footer);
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

  function accountSeries(account) {
    const history = new Map(account.history.map(row => [day(row.at), row]));
    const posts = new Map();
    for (const post of account.posts) {
      const date = day(post.at);
      if (!posts.has(date)) posts.set(date, {count:0, views:null});
      const metrics = posts.get(date);
      metrics.count++;
      if (Number.isFinite(post.views)) metrics.views = (metrics.views ?? 0) + post.views;
    }
    return {
      id:account.id, history, posts,
      since:account.postCoverageSince ? day(account.postCoverageSince) : null,
      through:account.postsCheckedAt ? day(account.postsCheckedAt) : null,
    };
  }

  function dailyValue(series, date, previousDate) {
    const current = series.history.get(date);
    if (selectedMetric === 'audience') return current ? {value:current.value, approximate:current.approximate} : null;
    if (selectedMetric === 'change') {
      const value = difference(current, series.history.get(previousDate));
      return value === null ? null : {value, approximate:current.approximate};
    }
    const live = series.posts.get(date);
    if (selectedMetric === 'views') return live?.views == null ? null : {value:live.views};
    const complete = series.since && series.since < date && series.through >= date;
    return live || complete ? {value:live?.count ?? 0, partial:!complete} : null;
  }

  function dailyPoints(accounts, range) {
    const series = accounts.map(accountSeries);
    const first = range.start;
    const repeated = selectedMetric === 'audience' ? series.filter(item =>
      [...item.history.keys()].filter(date => date >= first && date <= range.today).length >= 2
    ) : [];
    const consistent = repeated.length > 0;
    const pool = consistent ? repeated : series;
    const result = [];
    for (let date = first; date <= range.today; date = shiftDate(date, 1)) {
      const previous = shiftDate(date, -1);
      const values = pool.map(item => ({id:item.id, ...dailyValue(item, date, previous)})).filter(item => item.value !== undefined);
      const comparable = !consistent || values.length === pool.length;
      result.push({
        date, count:values.length, accounts:accounts.length,
        value:values.length && comparable ? values.reduce((sum, item) => sum + item.value, 0) : null,
        approximate:values.some(item => item.approximate),
        partial:values.some(item => item.partial),
        cohort:values.map(item => `${item.id}:${item.approximate ? 'approx' : 'exact'}`).join(','),
      });
    }
    return result;
  }

  function renderDayCaption(hovered) {
    const point = hovered ?? points.find(item => item.date === selectedDate) ?? points.findLast(item => item.value !== null) ?? points.at(-1);
    if (!point) return;
    const date = dateLabel(point.date);
    const mark = point.approximate ? '≈ ' : point.partial ? '≥ ' : '';
    const value = selectedMetric === 'change' ? signed.format(point.value) : format.format(point.value);
    const text = point.value === null ? `${date} · нет данных для графика` :
      `${date} · ${mark}${value} · данные по ${point.count} из ${point.accounts} каналов`;
    const status = $('social-day-status');
    if (status.textContent !== text) status.textContent = text;
  }

  function selectDate(date) {
    selectedDate = date || null;
    render();
  }

  function renderTable(entries) {
    const fragment = document.createDocumentFragment();
    for (const [brand, label] of Object.entries(brands)) {
      const group = entries.filter(entry => entry.account.brand === brand);
      if (!group.length) continue;
      const header = node('tr', '', 'social-group');
      const name = node('th', label);
      name.colSpan = 7;
      header.append(name);
      fragment.append(header, ...group.map(entry => renderRow(entry, entry.account.id === selectedAccount)));
    }
    rows.replaceChildren(fragment);
  }

  function render() {
    if (!snapshot) return;
    const range = reportPeriod();
    const accounts = snapshot.accounts.filter(account => selectedBrand === 'all' || account.brand === selectedBrand);
    const channel = accounts.find(account => account.id === selectedAccount);
    const entries = accounts.map(account => summarize(account, range));
    $('social-range').textContent = range.start === range.today ? dateLabel(range.today) : `${dateLabel(range.start)} — ${dateLabel(range.today)}`;
    renderPlatforms(entries);
    renderTotals(channel ? entries.filter(entry => entry.account === channel) : entries);

    points = dailyPoints(channel ? [channel] : accounts, range);
    const captions = {
      audience:'По замерам аудитории с сопоставимым составом каналов',
      change:'Разница с предыдущим днём по сопоставимым замерам',
      posts:'По дате публикации',
      views:'Текущие счётчики просмотров по дате публикации',
    };
    const scope = channel ? `${brands[channel.brand]} · ${channel.platform} @${channel.handle}` : selectedBrand === 'all' ? 'Все каналы' : brands[selectedBrand];
    $('social-chart-title').textContent = `${chartNames[selectedMetric]} по дням`;
    $('social-chart-caption').textContent = `${scope} · ${captions[selectedMetric]}`;
    const clearChannel = $('social-detail-close');
    clearChannel.hidden = !channel;
    clearChannel.textContent = selectedBrand === 'all' ? 'Все каналы' : 'Все каналы объекта';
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
    chart.render(points, selectedMetric, selectedDate);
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
      $('social-freshness').textContent = `Проверка ${dateAndTime.format(new Date(data.generatedAt))} МСК · ${data.accounts.length} аккаунтов`;
      $('social-content').hidden = false;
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
  wireButtons(filters, 'socialBrand', value => {selectedBrand = value; selectedAccount = null;});
  wireButtons(metrics, 'socialMetric', value => {selectedMetric = value;});
  platforms.addEventListener('click', event => {
    const card = event.target.closest('button[data-platform-account]');
    if (!card) return;
    const account = card.dataset.platformAccount;
    selectedAccount = selectedAccount === account ? null : account;
    render();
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
    selectedAccount = selectedAccount === button.dataset.account ? null : button.dataset.account;
    render();
    if (selectedAccount) {
      $('social-chart-title').tabIndex = -1;
      $('social-chart-title').focus();
    }
    else rows.querySelector(`button[data-account="${button.dataset.account}"]`)?.focus();
  });
  $('social-detail-close').addEventListener('click', () => {
    const account = selectedAccount;
    selectedAccount = null;
    render();
    const card = !platforms.hidden && platforms.querySelector(`button[data-platform-account="${account}"]`);
    (card || rows.querySelector(`button[data-account="${account}"]`))?.focus();
  });
  if (document.documentElement.classList.contains('access-locked')) document.addEventListener('access-unlocked', start, {once:true});
  else void start();
})();
