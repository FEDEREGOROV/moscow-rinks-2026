const engines = {yandex:'Яндекс', google:'Google', bing:'Bing'};
const assistants = {yandex:'Алиса AI', google:'AI Overview', bing:'Copilot'};
const rinks = {luzhniki:'Лужники', gorky:'Парк Горького', vdnh:'ВДНХ', gum:'ГУМ-каток'};
const devices = {phone:'Смартфоны', desktop:'Компьютеры', tablet:'Планшеты'};
const numeric = new Intl.NumberFormat('ru-RU', {maximumFractionDigits:2});
const timestamp = new Intl.DateTimeFormat('ru-RU', {
  dateStyle:'short', timeStyle:'short', timeZone:'Europe/Moscow'
});
const date = new Intl.DateTimeFormat('ru-RU', {day:'2-digit', month:'2-digit', year:'numeric', timeZone:'UTC'});
const noReport = 'Данные пока недоступны.';
const local = new URL('./rink-seo-extras.json', import.meta.url);
const remote = 'https://raw.githubusercontent.com/FEDEREGOROV/moscow-rinks-2026/main/rink-seo-extras.json';

function node(tag, value = '', className = '') {
  const element = document.createElement(tag);
  element.textContent = value;
  element.className = className;
  return element;
}

function number(value, suffix = '') {
  return Number.isFinite(value) ? numeric.format(value) + suffix : '—';
}

function link(url, label) {
  try {
    const address = new URL(url);
    if (address.protocol === 'https:' || address.protocol === 'http:') {
      const anchor = node('a', label || address.hostname);
      anchor.href = address.href;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      return anchor;
    }
  } catch {
    // Missing URLs may accompany otherwise useful results.
  }
  return node('span', label || '—');
}

function note(value) {
  return node('p', value, 'rink-seo-caption');
}

function checked(report) {
  const when = timestamp.format(new Date(report.checkedAt));
  const query = report.query ? '«' + report.query + '» · ' : '';
  return query + 'проверено ' + when;
}

function rowsTable(label, headers, rows) {
  const scroll = node('div', '', 'report-table-scroll rink-seo-extra-scroll');
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', label);
  const table = node('table', '', 'report-table rink-seo-extra-table');
  const heading = table.createTHead().insertRow();
  for (const name of headers) {
    const header = node('th', name);
    header.scope = 'col';
    heading.append(header);
  }
  const body = table.createTBody();
  for (const cells of rows) {
    const row = body.insertRow();
    for (const [index, value] of cells.entries()) {
      const cell = node(index ? 'td' : 'th');
      if (!index) cell.scope = 'row';
      cell.append(value instanceof Node ? value : String(value ?? '—'));
      row.append(cell);
    }
  }
  scroll.append(table);
  return scroll;
}

function title(text) {
  return node('h3', text, 'rink-seo-extra-title');
}

function choose(container, reports, labels, draw) {
  if (!reports.length) {
    container.replaceChildren(note(noReport));
    return;
  }
  const keyOf = report => [report.group, report.engine, report.query].join('/');
  const previous = container.querySelector('select')?.value;
  const control = node('label', labels[0]);
  const select = node('select');
  for (const report of reports) {
    const key = keyOf(report);
    select.add(new Option(labels[1](report), key, false, key === previous));
  }
  control.append(select);
  const filters = node('div', '', 'rink-seo-filters');
  filters.append(control);
  const panel = node('div');
  const render = () => {
    const active = reports.find(report => keyOf(report) === select.value) ?? reports[0];
    panel.replaceChildren(...draw(active));
  };
  select.addEventListener('change', render);
  container.replaceChildren(filters, panel);
  render();
}

function answerGroups(container, reports) {
  const queries = [...new Set(reports.map(({query}) => query))].map(query => ({
    group:'ai', engine:'', query, reports:reports.filter(report => report.query === query)
  }));
  choose(container, queries, ['Запрос', report => '«' + report.query + '»'], selection => {
    const group = node('div', '', 'rink-seo-ai-grid');
    for (const [engine, label] of Object.entries(assistants)) {
      const report = selection.reports.find(item => item.engine === engine);
      const card = node('article', '', 'rink-seo-ai-card');
      card.append(title(label), note(report ? checked(report) : 'Нет замера по этому запросу.'));
      if (report && !report.data.ai) card.append(node('p', 'ИИ-ответ не появился в этом замере.'));
      const answer = report?.data.ai;
      if (answer) {
        const mentioned = answer.mentions.map(id => rinks[id]);
        const linked = answer.sources.some(source => source.rink === 'luzhniki');
        const cited = answer.sources.some(source => source.rink === 'luzhniki' && source.citations > 0);
        const stats = node('dl', '', 'rink-seo-ai-stats');
        for (const [name, value] of [
          ['Катки в тексте', mentioned.join(', ') || 'Нет упоминаний сравниваемых катков'],
          ['Сайт «Лужников»', cited ? 'Есть ссылка в тексте' : linked ? 'Есть в списке источников' : 'Ссылки нет']
        ]) {
          stats.append(node('dt', name), node('dd', value));
        }
        card.append(stats);
        const details = node('details', '', 'rink-seo-extra-detail');
        details.append(node('summary', 'Ответ и источники'));
        if (answer.excerpt) details.append(node('p', answer.excerpt + (answer.truncated ? '…' : ''), 'rink-seo-ai-text'));
        if (answer.sources.length) {
          const sources = node('ul', '', 'rink-seo-linked-list');
          for (const source of answer.sources) {
            const item = node('li');
            item.append(link(source.url, source.title || source.domain));
            if (source.rink === 'luzhniki') item.append(node('small', ' · «Лужники»'));
            if (source.citations > 0) item.append(node('small', ' · ссылок в тексте ' + source.citations));
            sources.append(item);
          }
          details.append(title('Источники'), sources);
        }
        if (answer.followUps.length) details.append(title('Уточняющие вопросы'), note(answer.followUps.join(' · ')));
        card.append(details);
      }
      group.append(card);
    }
    return [group];
  });
}

function searchFeatures(result) {
  const price = result.price;
  const rating = result.rating;
  const money = price?.currency === 'RUB' ? ' ₽' : price?.currency ? ' ' + price.currency : '';
  const exact = Number(price?.value);
  const from = Number(price?.from);
  const to = Number(price?.to);
  const priceText = price?.value != null && Number.isFinite(exact) ? number(exact, money)
    : price?.from != null && price?.to != null ? number(from) + '–' + number(to, money)
    : price?.from != null ? 'от ' + number(from, money) : '';
  const ratingText = rating?.value == null ? '' : 'Оценка ' + rating.value
    + (rating.reviews == null ? '' : ' · отзывов ' + rating.reviews);
  const facts = (Array.isArray(result.facts) ? result.facts : []).map(fact => fact.value).filter(Boolean);
  return [priceText, ratingText, ...facts].filter(Boolean).join(' · ');
}

function resultLabel(row) {
  const label = node('div');
  label.append(link(row.url, row.title || row.domain));
  if (row.snippet) label.append(node('small', row.snippet, 'rink-seo-detail'));
  return label;
}

function webReport(report) {
  const {organic, layout, ads, displayedQuery} = report.data;
  const types = {organic:'Обычный результат', ai:'ИИ-ответ', ad:'Реклама', block:'Блок поиска'};
  const nodes = [note('Первая страница · компьютер · ' + checked(report))];
  if (displayedQuery && displayedQuery.toLowerCase() !== report.query.toLowerCase()) {
    nodes.push(note('Поисковик показал выдачу по запросу «' + displayedQuery + '».'));
  }
  if (organic.length) {
    nodes.push(title('Обычные результаты'), rowsTable('Обычные результаты', ['Место', 'Результат', 'Домен', 'Что показано'],
      organic.map((row, i) => [i + 1, resultLabel(row), row.domain, searchFeatures(row) || '—'])));
  }
  nodes.push(title('Порядок блоков на странице'));
  if (layout.length) {
    const list = node('ol', '', 'rink-seo-layout');
    for (const entry of layout) {
      const item = node('li', (types[entry.type] || 'Другой блок') + (entry.name ? ' · ' + entry.name : ''));
      item.dataset.type = entry.type || 'other';
      list.append(item);
    }
    nodes.push(list);
  } else {
    nodes.push(note('Блоки выдачи не получены.'));
  }
  nodes.push(title('Реклама'));
  nodes.push(ads.length
    ? rowsTable('Рекламные объявления', ['Домен', 'Объявление', 'Метка'], ads.map(row => [row.domain || '—', resultLabel(row), row.label || '—']))
    : note(layout.some(row => row.type === 'ad') ? 'Есть рекламный блок. Список объявлений недоступен.' : 'Рекламных блоков в этом замере нет.'));
  return nodes;
}

function trendReport(report) {
  const weeks = report.data;
  const shown = weeks.slice(-52);
  const max = Math.max(...shown.map(row => row.impressions), 1);
  const chart = node('div', '', 'rink-seo-trend');
  chart.setAttribute('role', 'img');
  chart.setAttribute('aria-label', 'Показы по неделям. Значения доступны в таблице под графиком.');
  for (const row of shown) {
    const bar = node('span', '', 'rink-seo-trend-bar');
    bar.style.height = (row.impressions / max * 100) + '%';
    bar.title = date.format(new Date(row.week)) + ' · ' + number(row.impressions) + ' показов';
    chart.append(bar);
  }
  const range = node('div', '', 'rink-seo-trend-axis');
  if (shown.length) range.append(node('span', date.format(new Date(shown[0].week))),
    node('span', date.format(new Date(shown[shown.length - 1].week))));
  const details = node('details', '', 'rink-seo-extra-detail');
  details.append(node('summary', 'Показы по неделям'), rowsTable('Показы по неделям',
    ['Начало недели', 'Показы'], [...shown].reverse().map(row => [date.format(new Date(row.week)), number(row.impressions)])));
  return weeks.length ? [note('Яндекс Вордстат · Москва · ' + checked(report)), chart, range, details] : [note(noReport)];
}

function relatedReport(report) {
  const sections = [['Популярные запросы', 'popular'], ['Похожие запросы', 'associations']];
  const grid = node('div', '', 'rink-seo-extra-grid');
  for (const [label, key] of sections) {
    const group = node('section');
    const rows = report.data[key];
    group.append(title(label), rows.length
      ? rowsTable(label, ['Запрос', 'Показы'], rows.map(row => [row.text, number(row.value)])) : note('Нет запросов.'));
    grid.append(group);
  }
  return [note('Яндекс Вордстат · Москва · ' + checked(report)), grid];
}

function geographyAndDevices(container, records) {
  const map = records.find(report => report.group === 'regions');
  const frequency = records.filter(report => report.group === 'frequency');
  const grid = node('div', '', 'rink-seo-extra-grid');
  const regions = node('section');
  regions.append(title('Где ищут «Лужники»'), map ? note('Яндекс Вордстат · ' + checked(map)) : note(noReport));
  if (map?.data.length) {
    regions.append(rowsTable('Спрос по регионам', ['Регион', 'Показы', 'Интерес к запросу¹'],
      map.data.map(row => [row.text, number(row.absolute), number(row.popularity, ' %')])));
    regions.append(note('¹ 100 % — средний интерес к запросу по стране. Данные страны, округов и регионов пересекаются.'));
  }
  const byDevice = node('section');
  byDevice.append(title('С каких устройств ищут'));
  if (frequency.length) {
    byDevice.append(note('Яндекс Вордстат · Москва · точная фраза «' + frequency[0].query + '»'));
    byDevice.append(rowsTable('Спрос по устройствам', ['Устройство', 'Показы', 'Проверено'],
      frequency.map(report => [devices[report.engine], number(report.data), timestamp.format(new Date(report.checkedAt))])));
  } else {
    byDevice.append(note(noReport));
  }
  grid.append(regions, byDevice);
  container.replaceChildren(grid);
}

function mediaReport(report) {
  const label = report.group === 'images' ? 'Картинки' : 'Видео';
  return [note(engines[report.engine] + ' · ' + checked(report)), report.data.length
    ? rowsTable(label, ['Место', 'Материал', 'Источник', 'Размер или длительность'], report.data.map((row, i) => [
      i + 1, resultLabel(row), row.domain || '—', [row.size, row.duration, row.published].filter(Boolean).join(' · ') || '—'
    ])) : note('Поисковик не вернул результатов.')];
}

function directReport(report) {
  const intro = note('Модельный прогноз на 30 дней · Москва · ' + checked(report));
  const rows = report.data.map(row => {
    const first = row.positions?.first_place;
    return [row.phrase, number(row.shows), number(first?.clicks), number(first?.bid, ' ₽'), number(first?.budget, ' ₽')];
  });
  return [intro, rows.length
    ? rowsTable('Прогноз Яндекс Директа для первого места',
      ['Запрос', 'Прогноз показов', 'Клики на 1-м месте', 'Ставка на 1-м месте', 'Бюджет на 1-м месте'], rows)
    : note('По этим фразам прогноз пока недоступен.')];
}

async function load(url) {
  const response = await fetch(url, {cache:'no-store', signal:AbortSignal.timeout(6000)});
  if (!response.ok) throw new Error('Расширенные данные недоступны.');
  const snapshot = await response.json();
  if (!Array.isArray(snapshot.reports)) throw new Error('Некорректный формат отчёта.');
  return snapshot.reports.filter(report => Number.isFinite(Date.parse(report.checkedAt)));
}

export function mountSeoExtras(container) {
  const status = container.querySelector('[data-seo-extras-status]');
  const panel = group => container.querySelector('[data-seo-report="' + group + '"]');
  let latest;
  let pending;
  function render(records) {
    const group = id => records.filter(report => report.group === id);
    const web = group('web');
    const times = records.map(report => report.checkedAt).sort();
    status.textContent = times.length
      ? 'JSON SEO · дополнительные замеры · последнее обновление ' + timestamp.format(new Date(times[times.length - 1]))
      : 'Дополнительные данные JSON SEO пока недоступны.';
    answerGroups(panel('ai'), web);
    choose(panel('web'), web, ['Выдача', report => engines[report.engine] + ' · «' + report.query + '»'], webReport);
    const trend = group('trend')[0];
    panel('trend').replaceChildren(...(trend ? trendReport(trend) : [note(noReport)]));
    choose(panel('related'), group('related'), ['Запрос', report => '«' + report.query + '»'], relatedReport);
    choose(panel('suggest'), group('suggest'), ['Поисковик', report => engines[report.engine]], report => {
      const list = node('ol', '', 'rink-seo-linked-list');
      list.append(...report.data.map(term => node('li', term)));
      return [note(checked(report)), report.data.length ? list : note('Подсказок по запросу нет.')];
    });
    geographyAndDevices(panel('devices-regions'), records);
    choose(panel('media'), [...group('images'), ...group('video')],
      ['Раздел', report => (report.group === 'images' ? 'Картинки' : 'Видео') + ' · ' + engines[report.engine]], mediaReport);
    const direct = group('direct')[0];
    panel('direct').replaceChildren(...(direct ? directReport(direct) : [note(noReport)]));
  }
  return function refresh() {
    if (!pending) {
      pending = (location.hostname === 'federegorov.github.io' ? load(remote) : load(local))
        .catch(() => latest || load(local))
        .then(records => {
          if (JSON.stringify(records) !== JSON.stringify(latest)) {
            render(records);
            latest = records;
          }
        })
        .catch(() => { if (!latest) render([]); })
        .finally(() => { pending = null; });
    }
    return pending;
  };
}
