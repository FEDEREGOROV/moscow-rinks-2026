import {mountSearchRanks} from './rink-search-ranks.js?v=6';
import {mountSeoExtras} from './rink-seo-extras.js?v=1';

const integer = new Intl.NumberFormat('ru-RU');
const change = new Intl.NumberFormat('ru-RU', {
  style:'percent', maximumFractionDigits:1, signDisplay:'exceptZero'
});
const shortDate = new Intl.DateTimeFormat('ru-RU', {
  timeZone:'UTC', day:'numeric', month:'long', year:'numeric'
});
const checkedDate = new Intl.DateTimeFormat('ru-RU', {
  timeZone:'Europe/Moscow', dateStyle:'short', timeStyle:'short'
});
const local = new URL('./rink-seo-demand.json', import.meta.url);
const remote = 'https://raw.githubusercontent.com/FEDEREGOROV/moscow-rinks-2026/main/rink-seo-demand.json';
const engines = [['yandex', 'Яндекс'], ['google', 'Google']];

function node(tag, text = '', className = '') {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = className;
  return element;
}

function address(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url;
  } catch {
    return undefined;
  }
}

function externalLink(url, label) {
  const link = node('a', label);
  link.href = url.href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function count(value) {
  return Number.isInteger(value) && value >= 0 ? integer.format(value) : '—';
}

function changeCell(current, previous) {
  if (!Number.isInteger(current) || !Number.isInteger(previous) || previous <= 0) return node('td', '—');
  const difference = (current - previous) / previous;
  const cell = node('td');
  const badge = node('span', change.format(difference), 'rink-seo-change');
  badge.dataset.direction = difference > 0 ? 'up' : difference < 0 ? 'down' : 'flat';
  cell.append(badge);
  return cell;
}

async function fetchDemand(url) {
  const response = await fetch(url, {cache:'no-store', signal:AbortSignal.timeout(6000)});
  if (!response.ok) throw new Error('Вордстат недоступен.');
  const data = await response.json();
  if (!data.themes || !data.queries || !Number.isFinite(Date.parse(data.weekStart))
      || !Number.isFinite(Date.parse(data.weekEnd))) throw new Error('Не удалось прочитать данные Вордстата.');
  return data;
}

export function mountSeo(panel) {
  const find = selector => panel.querySelector(selector);
  const demandRows = find('[data-seo-demand-rows]');
  const demandCaption = find('[data-seo-demand-caption]');
  const opportunityRows = find('[data-seo-opportunities-rows]');
  const opportunityCaption = find('[data-seo-opportunities-caption]');
  const querySelect = find('[data-seo-serp-query]');
  const engineSelect = find('[data-seo-serp-engine]');
  const serp = find('[data-seo-serp-results]');
  const serpCaption = find('[data-seo-serp-caption]');
  let ranks;
  let demand;
  let demandPending;

  function renderDemand() {
    if (!demand) {
      demandCaption.textContent = 'Данные Вордстата пока недоступны.';
      return;
    }
    const week = shortDate.formatRange(new Date(demand.weekStart), new Date(demand.weekEnd));
    demandCaption.textContent = 'Яндекс Вордстат · ' + week + ' · сравнение с предыдущей неделей и неделей год назад';
    demandRows.replaceChildren(...Object.entries(demand.themes).map(([theme, query]) => {
      const {current, previous, yearAgo} = demand.queries[query] ?? {};
      const row = node('tr');
      const label = node('th');
      label.scope = 'row';
      label.append(node('span', theme), node('small', '«' + query + '»', 'rink-seo-detail'));
      row.append(label, node('td', count(current)), changeCell(current, previous), changeCell(current, yearAgo));
      return row;
    }));
    demandRows.closest('.report-table-scroll').hidden = false;
  }

  function renderOpportunities() {
    const scroll = opportunityRows.closest('.report-table-scroll');
    scroll.hidden = true;
    if (!ranks) {
      opportunityCaption.textContent = 'Данные о позициях пока недоступны.';
      return;
    }
    const luzhniki = ranks.rows.find(row => row.id === 'luzhniki');
    const candidates = ranks.columns.flatMap((column, index) => {
      const {place, link} = luzhniki.positions[index];
      return place >= 11 && place <= 20
        ? [{...column, place, link, impressions:demand?.queries[column.query]?.current}] : [];
    });
    if (!candidates.length) {
      opportunityCaption.textContent = 'У «Лужников» нет позиций с 11-й по 20-ю среди проверенных запросов.';
      return;
    }
    candidates.sort((a, b) => (b.impressions ?? -1) - (a.impressions ?? -1) || a.place - b.place);
    opportunityCaption.textContent = demand
      ? 'Запросы на местах с 11-го по 20-е, сначала с наибольшим спросом за неделю.'
      : 'Запросы на местах с 11-го по 20-е, начиная с ближайших к топ-10.';
    opportunityRows.replaceChildren(...candidates.slice(0, 3).map(({query, name, place, link, impressions}) => {
      const row = node('tr');
      const label = node('th');
      label.scope = 'row';
      label.append(node('span', '«' + query + '»'), node('small', name, 'rink-seo-detail'));
      const url = address(link);
      const landing = node('td');
      landing.append(url ? externalLink(url, url.pathname === '/' ? url.hostname : url.pathname) : '—');
      const action = url?.pathname === '/'
        ? 'Сравнить с лидерами, насколько легко найти цену, расписание и покупку билетов.'
        : 'Сверить заголовок и содержание страницы с запросом и первыми результатами.';
      row.append(label, node('td', String(place)), node('td', count(impressions)), landing, node('td', action));
      return row;
    }));
    scroll.hidden = false;
  }

  function renderSerp() {
    const selected = ranks?.columns.find(column => column.query === querySelect.value
      && column.engine === engineSelect.value);
    const result = selected?.result;
    const items = (result?.topResults ?? []).slice(0, 10).flatMap(({url, title, snippet}) => {
      const link = address(url);
      if (!link) return [];
      const item = node('li');
      item.append(externalLink(link, title || link.hostname), node('small', link.hostname, 'rink-seo-detail'));
      if (snippet) item.append(node('p', snippet));
      return [item];
    });
    serp.replaceChildren(...items);
    serp.hidden = !items.length;
    serpCaption.textContent = items.length
      ? 'Москва · обычная выдача с компьютера · проверено ' + checkedDate.format(new Date(result.checkedAt))
      : 'По этому запросу список результатов пока недоступен.';
  }

  function updateRanks(model) {
    ranks = model;
    const visibility = find('.rink-seo-visibility');
    visibility.hidden = !model;
    if (model) {
      const luzhniki = model.rows.find(row => row.id === 'luzhniki');
      for (const [engine] of engines) {
        const checked = model.columns.flatMap(({engine: id, result}, i) =>
          id === engine && result?.checkedResults >= 10 ? [luzhniki.positions[i].place] : []);
        const top = checked.filter(place => place <= 10).length;
        find('[data-seo-visibility="' + engine + '"]').textContent = checked.length ? top + ' из ' + checked.length : '—';
      }
      if (!querySelect.options.length) {
        for (const query of new Set(model.columns.map(column => column.query))) {
          querySelect.add(new Option('«' + query + '»', query, false, query === 'каток москва'));
        }
      }
    }
    renderSerp();
    renderOpportunities();
  }

  async function refreshDemand() {
    if (demandPending) return;
    const production = location.hostname === 'federegorov.github.io';
    demandPending = true;
    try {
      demand = await (production ? fetchDemand(remote).catch(() => demand || fetchDemand(local)) : fetchDemand(local));
    } catch {
      // Keep the last published week visible after a transient failure.
    } finally {
      demandPending = false;
    }
    renderDemand();
    if (ranks) renderOpportunities();
  }

  for (const [id, label] of engines) engineSelect.add(new Option(label, id));
  querySelect.addEventListener('change', renderSerp);
  engineSelect.addEventListener('change', renderSerp);
  mountSearchRanks(find('#rink-search-positions'), updateRanks);
  const refreshExtras = mountSeoExtras(find('.rink-seo-extras'));
  function refresh() {
    void refreshDemand();
    void refreshExtras();
  }
  refresh();
  setInterval(() => { if (!document.hidden && !panel.hidden) refresh(); }, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !panel.hidden) refresh();
  });
  return refresh;
}
