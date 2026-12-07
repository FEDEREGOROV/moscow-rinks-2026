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
  const rows = $('social-rows');
  const detail = $('social-detail');
  const rawSnapshot = 'https://raw.githubusercontent.com/FEDEREGOROV/moscow-rinks-2026/main/social-data.json';
  let snapshot;
  let selectedPeriod = 'week';
  let selectedBrand = 'all';
  let selectedAccount;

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

  function summarize(account, range) {
    const current = account.history.at(-1);
    const baseline = account.history.find(row => day(row.at) === range.baseline);
    let change = null;
    if (current && day(current.at) === range.today && baseline && current.approximate === baseline.approximate) {
      const difference = current.value - baseline.value;
      if (difference || !current.approximate) change = difference;
    }

    const active = account.postsCheckedAt && day(account.postsCheckedAt) >= range.start;
    const coverageComplete = active && day(account.postCoverageSince) < range.start && day(account.postsCheckedAt) === range.today;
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
    kpi('social-audience', audience.length ? audienceLabel({value:audienceTotal, approximate:isApproximate}) : '—', `${audience.length} из ${entries.length} аккаунтов с данными`);
    const prefix = change.some(entry => entry.current.approximate) ? '≈ ' : '';
    kpi('social-change', change.length ? prefix + signed.format(changeTotal) : '—', change.length ? `По ${change.length} из ${entries.length} аккаунтов` : 'Нет снимков для сравнения');
    colorChange(change.length ? changeTotal : 0, $('social-change'));
    const complete = posts.length && posts.every(entry => entry.coverageComplete) && posts.length === entries.length;
    kpi('social-posts', posts.length ? (complete ? '' : '≥ ') + format.format(postTotal) : '—', posts.length ? `По ${posts.length} из ${entries.length} аккаунтов` : 'Нет данных за период');
    kpi('social-views', views.length ? format.format(total(views, entry => entry.views.total)) : '—', views.length ? `${format.format(total(views, entry => entry.views.count))} публикаций со счётчиком` : 'Нет открытых счётчиков за период');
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
    button.setAttribute('aria-controls', 'social-detail');
    button.setAttribute('aria-expanded', String(selected));
    const chip = node('span', account.platform, 'social-chip');
    chip.dataset.platform = account.platform;
    button.append(chip, node('span', `@${account.handle}`, 'social-handle'));
    header.append(button);
    const audienceNotes = [];
    if (account.isGroup) audienceNotes.push('участники');
    if (!current) audienceNotes.push('недоступно');
    else if (account.status !== 'ok') audienceNotes.push(`снимок ${dateLabel(day(current.at))}`);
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

  function renderHistory(entry, range) {
    detail.hidden = !entry;
    if (!entry) return;
    const {account, current} = entry;
    const relevant = account.history.filter(row => day(row.at) >= range.baseline && day(row.at) <= range.today).reverse();
    $('social-detail-title').textContent = `${brands[account.brand]} · ${account.platform}`;
    const last = current ? `Последний снимок ${dateAndTime.format(new Date(current.at))} МСК.` : 'Счётчик сейчас недоступен.';
    $('social-detail-status').textContent = relevant.length > 1 ? last : `${last} Для динамики нужны снимки на разные даты.`;
    renderTrend(relevant.slice().reverse());
    $('social-snapshots').replaceChildren(...relevant.map(row => {
      const li = node('li');
      const time = node('time', dateLabel(day(row.at)));
      time.dateTime = row.at;
      li.append(time, node('strong', audienceLabel(row)));
      return li;
    }));
  }

  function renderTrend(samples) {
    const canvas = $('social-trend-chart');
    canvas.hidden = samples.length < 2;
    if (canvas.hidden) return;
    const width = Math.max(240, canvas.clientWidth);
    const height = 132;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    const values = samples.map(point => point.value);
    const low = Math.min(...values);
    const high = Math.max(...values);
    const span = Math.max(1, high - low);
    const first = Date.parse(day(samples[0].at));
    const elapsed = Date.parse(day(samples.at(-1).at)) - first;
    const points = samples.map(point => [
      13 + (Date.parse(day(point.at)) - first) / elapsed * (width - 26),
      high === low ? height / 2 : 17 + (high - point.value) / span * (height - 34),
    ]);
    ctx.strokeStyle = '#ede7f3';
    for (const y of [17, height / 2, height - 17]) {
      ctx.beginPath();
      ctx.moveTo(13, y);
      ctx.lineTo(width - 13, y);
      ctx.stroke();
    }
    ctx.beginPath();
    points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.strokeStyle = '#7451a3';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#674694';
    for (const [x, y] of points) {
      ctx.beginPath();
      ctx.arc(x, y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function render() {
    const range = reportPeriod();
    const entries = snapshot.accounts.filter(account => selectedBrand === 'all' || account.brand === selectedBrand)
      .map(account => summarize(account, range));
    $('social-range').textContent = range.start === range.today ? dateLabel(range.today) : `${dateLabel(range.start)} — ${dateLabel(range.today)}`;
    renderTotals(entries);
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
    renderHistory(entries.find(entry => entry.account.id === selectedAccount), range);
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

  wireButtons(periods, 'socialPeriod', value => {selectedPeriod = value;});
  wireButtons(filters, 'socialBrand', value => {selectedBrand = value; selectedAccount = null;});
  rows.addEventListener('click', event => {
    const button = event.target.closest('button[data-account]');
    if (!button) return;
    selectedAccount = selectedAccount === button.dataset.account ? null : button.dataset.account;
    render();
    if (selectedAccount) $('social-detail-title').focus();
    else rows.querySelector(`button[data-account="${button.dataset.account}"]`)?.focus();
  });
  window.addEventListener('resize', () => {
    if (selectedAccount) renderHistory(snapshot.accounts.find(account => account.id === selectedAccount), reportPeriod());
  });
  $('social-detail-close').addEventListener('click', () => {
    const account = selectedAccount;
    selectedAccount = null;
    render();
    rows.querySelector(`button[data-account="${account}"]`)?.focus();
  });
  if (document.documentElement.classList.contains('access-locked')) document.addEventListener('access-unlocked', start, {once:true});
  else void start();
})();
