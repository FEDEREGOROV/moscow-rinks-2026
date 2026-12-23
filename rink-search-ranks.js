const queries = ['катков', 'каток'];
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
    return {text:'Вне первых ' + result.checkedResults};
  }
  const link = /^https?:\/\//i.test(match.url) ? match.url : undefined;
  return {text:String(match.position), link};
}

function asModel() {
  const columns = queries.flatMap(query => engines.map(([engine, name]) => ({
    query, engine, name, result:latest?.[query]?.[engine]
  })));
  const available = columns.filter(column => measured(column.result));
  if (!available.length) return null;
  const labels = new Set(available.map(column => measurementLabel(column.result)));
  const sharedDate = labels.size === 1 && available.length === columns.length;
  return {
    caption: sharedDate ? scope + ' · ' + [...labels][0] : scope,
    headers: ['Каток', ...columns.map(column => column.name + ' · «' + column.query + '»')],
    columns: columns.map(({result, ...column}) => ({
      ...column,
      measurement: measured(result)
        ? [sharedDate ? '' : measurementLabel(result), 'Ссылок ' + result.checkedResults].filter(Boolean).join(' · ')
        : 'Нет замера',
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

export function mountSearchRanks(section) {
  const status = section.querySelector('[data-rank-caption]');
  const table = section.querySelector('table');
  const body = table.tBodies[0];

  async function refresh() {
    const model = await loadSearchRanks();
    if (!model) {
      status.textContent = 'Данные о позициях недоступны.';
      table.hidden = true;
      return;
    }
    status.textContent = model.caption;
    const metadata = table.querySelectorAll('[data-rank-measurement]');
    for (const [index, column] of model.columns.entries()) metadata[index].textContent = column.measurement;
    body.replaceChildren(...model.rows.map(({name, positions}) => {
      const row = document.createElement('tr');
      const heading = document.createElement('th');
      heading.scope = 'row';
      heading.textContent = name;
      row.append(heading);
      for (const {text, link} of positions) {
        const cell = row.insertCell();
        if (link) {
          const anchor = document.createElement('a');
          anchor.href = link;
          anchor.target = '_blank';
          anchor.rel = 'noopener noreferrer';
          anchor.textContent = text;
          anchor.setAttribute('aria-label', name + ', место ' + text);
          cell.append(anchor);
        } else {
          cell.textContent = text;
        }
      }
      return row;
    }));
    table.hidden = false;
  }

  void refresh();
  setInterval(() => { if (!document.hidden) void refresh(); }, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
}
