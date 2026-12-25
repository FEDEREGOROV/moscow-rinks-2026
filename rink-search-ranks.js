import {mountRankHistory} from './rink-rank-history.js?v=1';

const queries = ['катков', 'каток', 'каток катков', 'катков парк', 'каток москва'];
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
  return data;
}

function measured(result) {
  return result && Number.isInteger(result.checkedResults) && result.checkedResults > 0
    && Number.isFinite(Date.parse(result.checkedAt));
}

function measurementCaption(columns) {
  const results = columns.map(column => column.result).filter(measured);
  if (!results.length) return scope;
  const times = results.map(result => Date.parse(result.checkedAt));
  const when = timestamp.formatRange(new Date(Math.min(...times)), new Date(Math.max(...times)));
  const label = results.every(result => result.method === 'manual') ? 'Проверено вручную' : 'Проверено';
  return scope + ' · ' + label + ' ' + when;
}

function rankAt(result, venue) {
  const rank = result.positions?.[venue]?.position;
  return Number.isInteger(rank) && rank >= 1 && rank <= result.checkedResults ? rank : undefined;
}

function positionTrend(result, venue, rank) {
  const previous = result.previous;
  if (!measured(previous) || Date.parse(previous.checkedAt) >= Date.parse(result.checkedAt)) return;
  const previousRank = rankAt(previous, venue);
  const when = timestamp.format(new Date(previous.checkedAt));
  if (rank && previousRank && rank !== previousRank) {
    const difference = previousRank - rank;
    const up = difference > 0;
    return {
      direction:up ? 'up' : 'down',
      text:(up ? '↑ ' : '↓ ') + Math.abs(difference),
      description:(up ? 'Рост' : 'Падение') + ' на ' + Math.abs(difference)
        + ' · предыдущее место ' + previousRank + ' · ' + when
    };
  }
  if (rank && !previousRank && rank <= previous.checkedResults) {
    return {
      direction:'up',
      text:'↑ Вошёл',
      description:'Вошёл в первые ' + previous.checkedResults + ' · предыдущий замер ' + when
    };
  }
  if (!rank && previousRank && previousRank <= result.checkedResults) {
    return {
      direction:'down',
      text:'↓ Выбыл',
      description:'Выбыл из первых ' + result.checkedResults
        + ' · предыдущее место ' + previousRank + ' · ' + when
    };
  }
}

function position(result, venue) {
  if (!measured(result)) return {text:'Нет данных'};
  const place = rankAt(result, venue);
  const trend = positionTrend(result, venue, place);
  if (!place) return {text:'Вне первых ' + result.checkedResults, trend};
  const url = result.positions[venue].url;
  const link = /^https?:\/\//i.test(url) ? url : undefined;
  return {text:String(place), place, link, trend};
}

function asModel() {
  const columns = queries.flatMap(query => engines.map(([engine, name]) => ({
    query, engine, name, result:latest?.queryResults?.[query]?.[engine]
  })));
  if (!columns.some(column => measured(column.result))) return null;
  return {
    columns,
    rows: rinks.map(([id, name]) => ({
      id, name, positions: columns.map(({result}) => position(result, id))
    })),
    history: Object.fromEntries(queries.map(query => {
      const points = columns.filter(column => column.query === query).flatMap(({engine, result}) => {
        const archive = latest.history?.[query]?.[engine] ?? [];
        const previous = [result?.previous, result].filter(measured).map(scan => ({
          checkedAt:scan.checkedAt, checkedResults:scan.checkedResults, position:rankAt(scan, 'luzhniki') ?? null
        }));
        const unique = new Map();
        for (const scan of [...archive, ...previous].filter(measured)) {
          const at = Date.parse(scan.checkedAt);
          const position = Number.isInteger(scan.position) && scan.position >= 1 && scan.position <= scan.checkedResults
            ? scan.position : null;
          unique.set(at, {id:engine + '-' + at, engine, at, checkedResults:scan.checkedResults, position});
        }
        return [...unique.values()];
      });
      return [query, points.sort((a, b) => a.at - b.at)];
    }))
  };
}

async function loadSearchRanks() {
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
  const historyPanel = section.querySelector('#rink-rank-history');
  const setHistory = mountRankHistory(historyPanel, queries, engines);
  const narrow = matchMedia('(max-width: 760px)');
  let selected = narrow.matches ? queries[0] : '';
  let selectedManually = false;
  let historyButton;
  let model;

  for (const [value, label] of [['', 'Все запросы'], ...queries.map(query => [query, '«' + query + '»'])]) {
    const button = element('button', label);
    button.type = 'button';
    button.value = value;
    button.addEventListener('click', () => {
      selectedManually = true;
      selected = value;
      render(value || undefined);
    });
    filters.append(button);
  }

  function toggleHistory() {
    historyPanel.hidden = !historyPanel.hidden;
    historyButton.setAttribute('aria-expanded', String(!historyPanel.hidden));
    if (!historyPanel.hidden) setHistory(model.history, selectedManually ? selected : undefined);
  }

  function render(preferredQuery) {
    if (!model) {
      status.textContent = 'Данные о позициях недоступны.';
      table.hidden = filters.hidden = true;
      return;
    }
    const columns = model.columns
      .map((column, index) => ({...column, index, grouped: column.engine === 'yandex'}))
      .filter(column => !selected || column.query === selected);
    const groups = selected ? [selected] : queries;
    status.textContent = measurementCaption(columns);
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
    for (const {name, grouped} of columns) {
      const header = element('th', name, grouped ? 'rink-ranks-divider' : '');
      header.scope = 'col';
      engineRow.append(header);
    }
    table.tHead.replaceChildren(groupRow, engineRow);
    const restoreFocus = document.activeElement === historyButton;
    body.replaceChildren(...model.rows.map(({id, name, positions}) => {
      const row = element('tr');
      const heading = element('th');
      heading.scope = 'row';
      if (id === 'luzhniki') {
        historyButton = element('button', name, 'rink-rank-history-toggle');
        historyButton.type = 'button';
        historyButton.setAttribute('aria-controls', historyPanel.id);
        historyButton.setAttribute('aria-expanded', String(!historyPanel.hidden));
        historyButton.addEventListener('click', toggleHistory);
        heading.append(historyButton);
        row.classList.add('rink-rank-history-trigger');
        row.addEventListener('click', event => {
          if (!event.target.closest('button, a')) toggleHistory();
        });
      } else {
        heading.textContent = name;
      }
      row.append(heading);
      for (const column of columns) {
        const {text, place, link, trend} = positions[column.index];
        const cell = row.insertCell();
        if (column.grouped) cell.classList.add('rink-ranks-divider');
        const badge = element(link ? 'a' : 'span', text,
          place ? 'rink-rank-value' : 'rink-rank-missing');
        if (place <= 10) badge.classList.add('rink-rank-top');
        if (link) {
          badge.href = link;
          badge.target = '_blank';
          badge.rel = 'noopener noreferrer';
          badge.setAttribute('aria-label', name + ', ' + column.name + ', «' + column.query + '», место ' + text);
        }
        const content = element('div', '', 'rink-rank-cell');
        content.append(badge);
        if (trend) {
          const marker = element('span', trend.text, 'rink-rank-trend');
          marker.dataset.direction = trend.direction;
          marker.title = trend.description;
          marker.setAttribute('role', 'img');
          marker.setAttribute('aria-label', trend.description);
          content.append(marker);
        }
        cell.append(content);
      }
      return row;
    }));
    table.hidden = filters.hidden = false;
    if (restoreFocus) historyButton.focus({preventScroll:true});
    if (!historyPanel.hidden) setHistory(model.history, preferredQuery);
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
