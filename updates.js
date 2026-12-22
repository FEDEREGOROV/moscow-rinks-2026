(() => {
  const $ = id => document.getElementById(id);
  const formatDate = value => value ? new Date(value).toLocaleString('ru-RU', {timeZone:'Europe/Moscow', day:'numeric', month:'long', year:'numeric', hour:'2-digit', minute:'2-digit'}) + ' МСК' : '—';
  const plural = (count, one, few, many) => count % 10 === 1 && count % 100 !== 11 ? one : [2,3,4].includes(count % 10) && ![12,13,14].includes(count % 100) ? few : many;
  const text = (tag, value, className) => {const element = document.createElement(tag); element.textContent = value; if (className) element.className = className; return element;};
  const link = (url, label) => {const element = text('a', label); element.href = url; element.target = '_blank'; element.rel = 'noopener noreferrer'; return element;};
  const repositorySnapshot = 'https://raw.githubusercontent.com/FEDEREGOROV/moscow-rinks-2026/main/updates-data.json';
  const categories = ['Цена', 'Расписание', 'Акция', 'Условия', 'Статус', 'Содержимое'];
  const topicSections = new Map([['rinks', 'Катки'], ['aquaparks', 'Аквакомплексы'], ['bsa', 'Арены'], ['tennis', 'Теннис']]);
  const sectionTitles = new Map([['Аквакомплексы', 'Аквапарки'], ['Арены', 'Арены и стадионы']]);
  const sectionTitle = section => sectionTitles.get(section) ?? section;
  const requestedTopic = new URLSearchParams(location.search).get('object');
  const topic = requestedTopic === 'luzhniki' || topicSections.has(requestedTopic) ? requestedTopic : 'all';
  const venueSelect = $('updates-venue');
  let data = null;
  let changes = [];

  for (const item of document.querySelectorAll('[data-updates-topic]')) {
    if (item.dataset.updatesTopic === topic) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  }

  function matchesTopic(sections, venues) {
    if (topic === 'all') return true;
    if (topic === 'luzhniki') return venues.some(name => /«Лужники»\s*$/iu.test(name));
    return sections.includes(topicSections.get(topic));
  }

  function scopeVenues(selected = '') {
    return (data.venues || []).filter(venue => matchesTopic([venue.section], [venue.name]) && (!selected || venue.name === selected));
  }

  function wording(value) {
    return (value || '').normalize('NFKC').toLocaleLowerCase('ru').replace(/[‑–—−]/g, '-')
      .replace(/\s*([:;,!?«»-])\s*/g, '$1').replace(/\s+/g, ' ').trim();
  }

  function readableDifferences(differences) {
    const seen = new Set();
    return differences.flatMap(diff => {
      const before = wording(diff.before);
      const after = wording(diff.after);
      if (before === after) return [];
      const type = diff.type === 'Акция' && /(?:^|\s)возврат\S*/iu.test(`${diff.before || ''} ${diff.after || ''}`) ? 'Условия' : diff.type;
      const key = JSON.stringify([type, before, after, diff.beforeLocation || '', diff.afterLocation || '']);
      if (seen.has(key)) return [];
      seen.add(key);
      return [{...diff, type}];
    });
  }

  function compareWords(before, after) {
    const words = [before.split(' '), after.split(' ')];
    const shortest = Math.min(words[0].length, words[1].length);
    let start = 0;
    let end = 0;
    while (start < shortest && words[0][start] === words[1][start]) start++;
    while (end < shortest - start && words[0].at(-1 - end) === words[1].at(-1 - end)) end++;
    return words.map(side => ({
      prefix: side.slice(0, start).join(' '),
      changed: side.slice(start, side.length - end).join(' '),
      suffix: side.slice(side.length - end).join(' ')
    }));
  }

  function diffCell(className, label, value, location, comparison) {
    const cell = text('div', '', className);
    cell.append(text('small', label, 'change-value-label'));
    if (location) cell.append(text('span', `Раздел страницы · ${location}`, 'change-location'));
    const paragraph = text('p', '');
    if (comparison?.changed) {
      if (comparison.prefix) paragraph.append(`${comparison.prefix} `);
      paragraph.append(text('mark', comparison.changed));
      if (comparison.suffix) paragraph.append(` ${comparison.suffix}`);
    } else paragraph.textContent = value;
    cell.append(paragraph);
    return cell;
  }

  function diffRow(diff) {
    const row = text('div', '', 'change-diff');
    const paired = diff.before && diff.after;
    if (paired) {
      const [before, after] = compareWords(diff.before, diff.after);
      row.append(diffCell('change-before', 'Было', diff.before, diff.beforeLocation, before),
        diffCell('change-after', 'Стало', diff.after, diff.afterLocation, after));
    } else {
      row.classList.add('change-diff-single');
      row.append(diff.after ? diffCell('change-after', 'Появилось на странице', diff.after, diff.afterLocation)
        : diffCell('change-before', 'Убрано со страницы', diff.before, diff.beforeLocation));
    }
    return row;
  }

  function changeGroup(type, group) {
    const section = text('div', '', 'change-group');
    const paired = group.filter(diff => diff.before && diff.after);
    const remaining = group.filter(diff => !diff.before || !diff.after);
    const ordered = [...paired, ...remaining];
    section.append(text('h4', type, 'change-type'));
    section.append(...ordered.slice(0, 3).map(diffRow));
    if (ordered.length > 3) {
      const more = text('details', '', 'change-more');
      more.append(text('summary', `Ещё ${ordered.length - 3} ${plural(ordered.length - 3, 'фрагмент', 'фрагмента', 'фрагментов')}`));
      more.append(...ordered.slice(3).map(diffRow));
      section.append(more);
    }
    return section;
  }

  function sourceCard(change, visible) {
    const card = text('article', '', 'change-card');
    const head = text('div', '', 'change-head');
    const intro = text('div', '');
    intro.append(text('h3', change.venues.join(', ')), text('div', change.sections.map(sectionTitle).join(' · '), 'change-meta'));
    const confirmed = text('time', `Подтверждено ${formatDate(change.detectedAt)}`);
    confirmed.dateTime = change.detectedAt;
    head.append(intro, confirmed);
    const source = text('div', '', 'change-source');
    const page = new URL(change.url);
    source.append(text('span', 'Где на сайте', 'change-source-label'), link(change.url, change.roles.join(' / ') || 'Страница источника'),
      text('span', `${page.hostname}${page.pathname}${page.search}`, 'change-address'));
    card.append(head, source);
    for (const type of categories) {
      const group = visible.filter(diff => diff.type === type);
      if (group.length) card.append(changeGroup(type, group));
    }
    return card;
  }

  function renderChanges(scopedChanges) {
    const term = wording($('updates-search').value);
    const type = $('updates-type').value;
    const list = $('changes-list');
    const cards = [];
    for (const change of scopedChanges) {
      const matchPage = !term || wording([...change.venues, ...change.roles, change.url].join(' ')).includes(term);
      const visible = change.differences.filter(diff => (type === 'all' || diff.type === type)
        && (matchPage || [diff.before, diff.after, diff.beforeLocation, diff.afterLocation].some(value => wording(value).includes(term))));
      if (visible.length) cards.push(sourceCard(change, visible));
    }
    list.replaceChildren(...cards);
    $('changes-count').textContent = `${cards.length} ${plural(cards.length, 'запись', 'записи', 'записей')}`;
    $('changes-empty').hidden = cards.length > 0;
  }

  function updateVenueOptions() {
    const previous = venueSelect.value;
    const names = [...new Set(scopeVenues().map(venue => venue.name))].sort((a, b) => a.localeCompare(b, 'ru'));
    venueSelect.replaceChildren(new Option('Все площадки', ''), ...names.map(name => new Option(name, name)));
    venueSelect.disabled = names.length === 0;
    if (names.includes(previous)) venueSelect.value = previous;
  }

  function renderSources(scopedSources, venues) {
    const filter = $('source-status').value;
    const matches = scopedSources.filter(source => filter === 'all' || source.status === filter)
      .sort((a,b) => ({error:0,no_data:1,ok:2}[a.status] ?? 3) - ({error:0,no_data:1,ok:2}[b.status] ?? 3) || a.venues[0].localeCompare(b.venues[0], 'ru'));
    const list = $('sources-list');
    list.replaceChildren();
    const labels = {ok:'Прочитано', no_data:'Нет извлекаемых данных', error:'Ошибка доступа'};
    for (const source of matches) {
      const row = text('div', '', 'source-row');
      const venue = text('div', '');
      venue.append(text('strong', source.venues.join(', ')), text('small', `${source.sections.map(sectionTitle).join(' · ')} · ${source.roles.join(', ')}`));
      const status = text('div', '', `source-state ${source.status}`);
      status.append(text('strong', labels[source.status] || source.status));
      if (source.error) status.append(text('small', source.error));
      row.append(venue, link(source.url, source.url), status);
      list.append(row);
    }
    list.hidden = matches.length === 0;
    $('sources-empty').hidden = matches.length > 0;
    $('sources-count').textContent = `${matches.length} из ${scopedSources.length}`;
    const missing = venues.filter(venue => !venue.monitored);
    $('sources-missing').hidden = missing.length === 0;
    $('sources-missing-title').textContent = `Без актуального официального источника: ${missing.length} ${plural(missing.length, 'объект', 'объекта', 'объектов')}`;
    $('sources-missing-list').replaceChildren(...missing.map(venue => text('li', `${venue.name} · ${sectionTitle(venue.section)}`)));
  }

  function matchesSelection(record) {
    const selected = venueSelect.value;
    return matchesTopic(record.sections, record.venues) && (!selected || record.venues.includes(selected));
  }

  function renderOverview() {
    const venues = scopeVenues(venueSelect.value);
    const sources = Object.values(data.sources || {}).filter(matchesSelection);
    const scopedChanges = changes.filter(matchesSelection);
    $('stat-venues').textContent = venues.length;
    $('stat-sources').textContent = sources.length;
    $('stat-ok').textContent = sources.filter(source => source.status === 'ok').length;
    $('stat-changes').textContent = scopedChanges.length;
    renderChanges(scopedChanges);
    renderSources(sources, venues);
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
      changes = (data.changes || []).map(change => ({...change, differences: readableDifferences(change.differences)}))
        .filter(change => change.differences.length);
      const delayed = Date.now() - new Date(data.generatedAt).getTime() > 7 * 60 * 60 * 1000;
      $('updates-checked').textContent = `Последняя проверка: ${formatDate(data.generatedAt)} · первые снимки: ${formatDate(data.firstRunAt)}. Изменение публикуется после повторной проверки.${delayed ? ' Плановая проверка задерживается.' : ''}`;
      $('updates-checked').classList.toggle('is-delayed', delayed);
      $('changes-empty').textContent = 'Подтверждённых изменений по выбранным условиям пока нет.';
      updateVenueOptions();
      renderOverview();
      if (topic === 'all') localStorage.setItem('luzhniki-updates-seen', data.generatedAt);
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
  venueSelect.addEventListener('change', () => data && renderOverview());
  $('updates-search').addEventListener('input', () => data && renderChanges(changes.filter(matchesSelection)));
  $('updates-type').addEventListener('change', () => data && renderChanges(changes.filter(matchesSelection)));
  $('source-status').addEventListener('change', () => data && renderSources(Object.values(data.sources || {}).filter(matchesSelection), scopeVenues(venueSelect.value)));
  load();
  setInterval(load, 5 * 60 * 1000);
})();
