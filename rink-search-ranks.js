const queries = ['катков', 'каток', 'каток катков', 'катков парк'];
const engines = [['yandex', 'Яндекс'], ['google', 'Google']];
const rinks = [
  ['luzhniki', 'Каток «Лужники»'],
  ['gorky', 'Каток Парка Горького'],
  ['vdnh', 'Каток на ВДНХ'],
  ['gum', 'ГУМ-каток']
];
const timestamp = new Intl.DateTimeFormat('ru-RU', {
  timeZone:'Europe/Moscow', dateStyle:'short', timeStyle:'short'
});
const compactTimestamp = new Intl.DateTimeFormat('ru-RU', {
  timeZone:'Europe/Moscow', day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit'
});
const scope = 'Москва · обычная выдача с компьютера';
const local = new URL('./rink-search-ranks.json', import.meta.url);
const remote = 'https://raw.githubusercontent.com/FEDEREGOROV/moscow-rinks-2026/main/rink-search-ranks.json';

let latest;
let pending;

async function read(url) {
  const response = await fetch(url, {cache:'no-store', signal:AbortSignal.timeout(6000)});
  if (!response.ok) throw new Error('Данные о позициях недоступны.');
  const data = await response.json();
  if (!data.queryResults || typeof data.queryResults !== 'object') {
    throw new Error('Не удалось прочитать замер.');
  }
  return data.queryResults;
}

function measured(result) {
  return result && Number.isInteger(result.checkedResults) && result.checkedResults > 0
    && Number.isFinite(Date.parse(result.checkedAt));
}

function measurementLabel(result) {
  if (!measured(result)) return 'Нет замера';
  const date = timestamp.format(new Date(result.checkedAt));
  return (result.method === 'manual' ? 'Ручной замер ' : 'Замер ') + date;
}

function position(result, venue) {
  if (!measured(result)) return {text:'Нет данных'};
  const match = result.positions?.[venue];
  if (!Number.isInteger(match?.position) || match.position < 1 || match.position > result.checkedResults) {
    return {text:'Вне первых ' + result.checkedResults, short:'>' + result.checkedResults};
  }
  const link = /^https?:\/\//i.test(match.url) ? match.url : undefined;
  return {text:String(match.position), place:match.position, link};
}

function asModel() {
  const columns = queries.flatMap(query => engines.map(([engine, name]) => ({
    query, engine, name, result:latest?.[query]?.[engine]
  })));
  const available = columns.filter(column => measured(column.result));
  if (!available.length) return null;
  const labels = new Set(available.map(column => measurementLabel(column.result)));
  const sharedDate = labels.size === 1 && available.length === columns.length;
  const manual = available.every(column => column.result.method === 'manual');
  const caption = sharedDate ? scope + ' · ' + [...labels][0] : scope + (manual ? ' · ручные замеры' : '');
  return {
    caption,
    queries,
    columns: columns.map(({result, ...column}) => ({
      ...column,
      depth: measured(result) ? 'Проверено ' + result.checkedResults : 'Нет замера',
      date: !sharedDate && measured(result) ? compactTimestamp.format(new Date(result.checkedAt)) : '',
      note: !sharedDate && measured(result) ? measurementLabel(result) : ''
    })),
    rows: rinks.map(([id, name]) => ({
      name, positions: columns.map(({result}) => position(result, id))
    }))
  };
}

export async function loadSearchRanks() {
  if (!pending) {
    pending = (location.hostname === 'federegorov.github.io' ? read(remote) : read(local))
      .catch(() => latest || read(local))
      .then(data => { latest = data; })
      .catch(() => {})
      .finally(() => { pending = null; });
  }
  await pending;
  return asModel();
}

function element(tag, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

export function mountSearchRanks(section) {
  const status = section.querySelector('[data-rank-caption]');
  const filters = section.querySelector('[data-rank-filter]');
  const table = section.querySelector('table');
  const body = table.tBodies[0];
  const narrow = matchMedia('(max-width: 760px)');
  let selected = narrow.matches ? queries[0] : '';
  let selectedManually = false;
  let model;

  for (const [value, label] of [['', 'Все запросы'], ...queries.map(query => [query, '«' + query + '»'])]) {
    const button = element('button', label);
    button.type = 'button';
    button.value = value;
    button.addEventListener('click', () => {
      selectedManually = true;
      selected = value;
      render();
    });
    filters.append(button);
  }

  function render() {
    if (!model) {
      status.textContent = 'Данные о позициях недоступны.';
      table.hidden = filters.hidden = true;
      return;
    }
    const columns = model.columns
      .map((column, index) => ({...column, index, grouped: column.engine === 'yandex'}))
      .filter(column => !selected || column.query === selected);
    const groups = selected ? [selected] : queries;
    status.textContent = model.caption;
    for (const button of filters.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.value === selected));
    }
    table.classList.toggle('rink-ranks-all', !selected);
    const venue = element('th', 'Каток', 'rink-ranks-venue');
    venue.scope = 'col';
    venue.rowSpan = 2;
    const groupRow = element('tr');
    groupRow.append(venue, ...groups.map(query => {
      const header = element('th', '«' + query + '»', 'rink-ranks-group rink-ranks-divider');
      header.colSpan = engines.length;
      header.scope = 'colgroup';
      return header;
    }));
    const engineRow = element('tr');
    for (const {name, depth, date, note, grouped} of columns) {
      const header = element('th', name, grouped ? 'rink-ranks-divider' : '');
      header.scope = 'col';
      const detail = element('small', depth);
      if (date) {
        const time = element('small', date);
        time.title = note;
        header.append(time);
      }
      header.append(detail);
      engineRow.append(header);
    }
    table.tHead.replaceChildren(groupRow, engineRow);
    body.replaceChildren(...model.rows.map(({name, positions}) => {
      const row = element('tr');
      const heading = element('th', name);
      heading.scope = 'row';
      row.append(heading);
      for (const column of columns) {
        const {text, place, link} = positions[column.index];
        const cell = row.insertCell();
        if (column.grouped) cell.classList.add('rink-ranks-divider');
        const badge = element(link ? 'a' : 'span', place ? '№ ' + text : text,
          place ? 'rink-rank-value' : 'rink-rank-missing');
        if (place <= 10) badge.classList.add('rink-rank-top');
        if (link) {
          badge.href = link;
          badge.target = '_blank';
          badge.rel = 'noopener noreferrer';
          badge.setAttribute('aria-label', name + ', ' + column.name + ', «' + column.query + '», место ' + text);
        }
        cell.append(badge);
      }
      return row;
    }));
    table.hidden = filters.hidden = false;
  }

  async function refresh() {
    model = await loadSearchRanks();
    render();
  }

  narrow.addEventListener('change', () => {
    if (selectedManually || !model) return;
    selected = narrow.matches ? queries[0] : '';
    render();
  });
  void refresh();
  setInterval(() => { if (!document.hidden) void refresh(); }, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
}
