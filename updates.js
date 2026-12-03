(() => {
  const $ = id => document.getElementById(id);
  const formatDate = value => value ? new Date(value).toLocaleString('ru-RU', {timeZone:'Europe/Moscow', day:'numeric', month:'long', year:'numeric', hour:'2-digit', minute:'2-digit'}) + ' МСК' : '—';
  const plural = (count, one, few, many) => count % 10 === 1 && count % 100 !== 11 ? one : [2,3,4].includes(count % 10) && ![12,13,14].includes(count % 100) ? few : many;
  const text = (tag, value, className) => {const element = document.createElement(tag); element.textContent = value; if (className) element.className = className; return element;};
  const link = (url, label) => {const element = text('a', label); element.href = url; element.target = '_blank'; element.rel = 'noopener noreferrer'; return element;};
  const repositorySnapshot = 'https://raw.githubusercontent.com/FEDEREGOROV/moscow-rinks-2026/main/updates-data.json';
  let data = null;

  function diffRow(diff) {
    const row = text('div', '', 'change-diff');
    for (const [kind, label, value] of [['change-before','Было',diff.before],['change-after','Стало',diff.after]]) {
      const cell = text('div', '', kind);
      cell.append(text('small', label), text('p', value || '—'));
      row.append(cell);
    }
    return row;
  }

  function renderChanges() {
    const term = $('updates-search').value.trim().toLocaleLowerCase('ru');
    const section = $('updates-section').value;
    const type = $('updates-type').value;
    const matches = (data.changes || []).filter(change => {
      if (section !== 'all' && !change.sections.includes(section)) return false;
      if (type !== 'all' && !change.differences.some(diff => diff.type === type)) return false;
      return !term || [change.venues.join(' '), change.url, change.differences.map(diff => `${diff.before || ''} ${diff.after || ''}`).join(' ')].join(' ').toLocaleLowerCase('ru').includes(term);
    });
    const list = $('changes-list');
    list.replaceChildren();
    for (const change of matches) {
      const visible = type === 'all' ? change.differences : change.differences.filter(diff => diff.type === type);
      const card = text('article', '', 'change-card');
      const head = text('div', '', 'change-head');
      const intro = text('div', '');
      intro.append(text('h3', change.venues.join(', ')), text('div', `${change.sections.join(' · ')} · ${change.roles.join(', ')}`, 'change-meta'));
      head.append(intro, text('time', formatDate(change.detectedAt)));
      card.append(head);
      for (const diff of visible.slice(0, 3)) {
        card.append(text('span', diff.type, 'change-type'), diffRow(diff));
      }
      if (visible.length > 3) {
        const more = text('details', '', 'change-more');
        more.append(text('summary', `Ещё ${visible.length - 3} изменений`));
        for (const diff of visible.slice(3)) more.append(text('span', diff.type, 'change-type'), diffRow(diff));
        card.append(more);
      }
      card.append(link(change.url, 'Открыть официальный источник ↗'));
      list.append(card);
    }
    $('changes-count').textContent = `${matches.length} ${plural(matches.length, 'запись', 'записи', 'записей')}`;
    $('changes-empty').hidden = matches.length > 0;
  }

  function renderSources() {
    const filter = $('source-status').value;
    const sources = Object.values(data.sources || {}).sort((a,b) => ({error:0,no_data:1,ok:2}[a.status] ?? 3) - ({error:0,no_data:1,ok:2}[b.status] ?? 3) || a.venues[0].localeCompare(b.venues[0], 'ru'));
    const matches = sources.filter(source => filter === 'all' || source.status === filter);
    const list = $('sources-list');
    list.replaceChildren();
    const labels = {ok:'Прочитано', no_data:'Нет извлекаемых данных', error:'Ошибка доступа'};
    for (const source of matches) {
      const row = text('div', '', 'source-row');
      const venue = text('div', '');
      venue.append(text('strong', source.venues.join(', ')), text('small', `${source.sections.join(' · ')} · ${source.roles.join(', ')}`));
      const status = text('div', '', `source-state ${source.status}`);
      status.append(text('strong', labels[source.status] || source.status));
      if (source.error) status.append(text('small', source.error));
      row.append(venue, link(source.url, source.url), status);
      list.append(row);
    }
    $('sources-count').textContent = `${matches.length} из ${sources.length}`;
    const missing = (data.venues || []).filter(venue => !venue.monitored);
    $('sources-missing').hidden = missing.length === 0;
    $('sources-missing-title').textContent = `Без актуального официального источника: ${missing.length} ${plural(missing.length, 'объект', 'объекта', 'объектов')}`;
    $('sources-missing-list').replaceChildren(...missing.map(venue => text('li', `${venue.name} · ${venue.section}`)));
  }

  async function getLatestSnapshot() {
    const version = Date.now();
    const urls = [`updates-data.json?t=${version}`];
    if (location.hostname === 'federegorov.github.io') urls.push(`${repositorySnapshot}?t=${version}`);
    const results = await Promise.allSettled(urls.map(async url => {
      const response = await fetch(url, {cache:'no-store', signal:AbortSignal.timeout(6000)});
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const snapshot = await response.json();
      if (!Number.isFinite(Date.parse(snapshot?.generatedAt))) throw new Error('Invalid snapshot date');
      return snapshot;
    }));
    const candidates = results.filter(result => result.status === 'fulfilled').map(result => result.value);
    if (!candidates.length) throw new Error('No updates snapshot');
    return candidates.reduce((latest, candidate) => Date.parse(candidate.generatedAt) > Date.parse(latest.generatedAt) ? candidate : latest);
  }

  async function load() {
    try {
      const snapshot = await getLatestSnapshot();
      if (!data || Date.parse(snapshot.generatedAt) >= Date.parse(data.generatedAt)) data = snapshot;
      const sources = Object.values(data.sources || {});
      const delayed = Date.now() - new Date(data.generatedAt).getTime() > 7 * 60 * 60 * 1000;
      $('updates-checked').textContent = `Последняя проверка: ${formatDate(data.generatedAt)} · первые снимки: ${formatDate(data.firstRunAt)}. Изменение публикуется после повторной проверки.${delayed ? ' Плановая проверка задерживается.' : ''}`;
      $('updates-checked').classList.toggle('is-delayed', delayed);
      $('stat-venues').textContent = (data.venues || []).length;
      $('stat-sources').textContent = sources.length;
      $('stat-ok').textContent = sources.filter(source => source.status === 'ok').length;
      $('stat-changes').textContent = (data.changes || []).length;
      renderChanges();
      renderSources();
      localStorage.setItem('luzhniki-updates-seen', data.generatedAt);
      document.querySelector('.primary-nav a[href="updates.html"] .nav-badge')?.remove();
    } catch {
      if (data) {
        $('updates-checked').textContent = `Не удалось загрузить свежую выгрузку. Последняя доступная проверка: ${formatDate(data.generatedAt)}.`;
        return;
      }
      $('updates-checked').textContent = 'Данные проверки пока недоступны. Откройте страницу позже.';
      $('changes-empty').hidden = false;
      $('changes-empty').textContent = 'История изменений появится после первой автоматической проверки.';
    }
  }
  for (const id of ['updates-search','updates-section','updates-type']) $(id).addEventListener('input', () => data && renderChanges());
  $('source-status').addEventListener('input', () => data && renderSources());
  load();
  setInterval(load, 5 * 60 * 1000);
})();
