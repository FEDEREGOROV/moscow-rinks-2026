import {loadReportEmblem, pdfHeadingContent} from './report-emblem.js?v=3';
import {loadSearchRanks} from './rink-search-ranks.js?v=2';

const ink = '#17364b';
const muted = '#4d6979';
const grid = '#dce8ee';
const accent = '#127f88';
const organicColor = '#277860';
const pale = '#eaf3f7';
const pdfWidth = 756;
const chartWidth = 1008;
const chartHeight = 114;
const integers = new Intl.NumberFormat('ru-RU');
const decimal = new Intl.NumberFormat('ru-RU', {minimumFractionDigits:1, maximumFractionDigits:1});
const fullDate = new Intl.DateTimeFormat('ru-RU', {timeZone:'UTC', dateStyle:'long'});
const stamp = new Intl.DateTimeFormat('ru-RU', {timeZone:'Europe/Moscow', dateStyle:'short', timeStyle:'short'});

let libraries;
function loadScript(path) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL(path, import.meta.url);
    script.onload = resolve;
    script.onerror = () => { script.remove(); reject(Error('Не удалось загрузить экспорт PDF.')); };
    document.head.append(script);
  });
}

const number = value => Number.isFinite(value) ? integers.format(value) : '—';
const percent = value => Number.isFinite(value) ? decimal.format(value) + ' %' : '—';
const shareRatio = (value, total) => Number.isFinite(value) && total > 0 ? Math.max(0, value / total) : null;
const shareText = ratio => ratio === null ? '—' : ratio > 0 && ratio < .0005 ? '< 0,1 %' : percent(100 * ratio);

function share(value, total) {
  const ratio = shareRatio(value, total);
  const barWidth = 94;
  return {columns:[
    {width:barWidth, margin:[0,3,0,0], canvas:[
      {type:'rect', x:0, y:0, w:barWidth, h:5, color:'#e4eef0'},
      {type:'rect', x:0, y:0, w:Math.min(1, ratio ?? 0) * barWidth, h:5, color:organicColor}
    ]},
    {width:'*',text:shareText(ratio),alignment:'right'}
  ], columnGap:5};
}
const duration = value => {
  if (!Number.isFinite(value)) return '—';
  const seconds = Math.round(value);
  return `${Math.floor(seconds / 60)} мин ${String(seconds % 60).padStart(2, '0')} с`;
};

const section = text => ({text, color:ink, bold:true, fontSize:14, margin:[0, 9, 0, 5]});
const compactSection = text => ({...section(text), margin:[0,6,0,4], fontSize:12});
const note = text => ({text, color:muted, fontSize:9, margin:[0, 2, 0, 4]});
const tableLayout = {
  hLineWidth: () => 0.5, vLineWidth: () => 0, hLineColor: () => grid,
  paddingTop: () => 3, paddingBottom: () => 3, paddingLeft: () => 8, paddingRight: () => 8
};

const compactLayout = {...tableLayout,paddingTop:() => 1,paddingBottom:() => 1};

const emptyTableText = rows => rows === null ? 'Данные за период недоступны.' : 'Визитов за период нет.';

function tableCell(cell, column) {
  if (typeof cell === 'string') return {text:cell, alignment:column ? 'right' : 'left'};
  if (!cell.description) return cell;
  return {stack:[
    {text:cell.text, bold:true},
    {text:cell.description, color:muted, fontSize:8.5, margin:[0,1,0,0]}
  ]};
}

function table(headers, rows, widths, layout = tableLayout) {
  if (!rows?.length) return note(emptyTableText(rows));
  return {
    layout,
    table:{
      headerRows:1, dontBreakRows:true, widths,
      body:[headers.map((text, index) => ({text, bold:true, fillColor:pale, color:muted, alignment:index ? 'right' : 'left'})),
        ...rows.map(row => row.map(tableCell))]
    }
  };
}

function hero(title, period, subtitle, emblem) {
  const stack = [
    {text:title,bold:true,fontSize:17,color:'#ffffff'},
    {text:period,color:'#e2eff1',fontSize:10,margin:[0,2,0,0]},
    {text:subtitle,color:'#cff0ef',fontSize:9,margin:[0,1,0,0]}
  ];
  return {
    layout:{
      hLineWidth:() => 0, vLineWidth:() => 0, paddingLeft:() => 14, paddingRight:() => 14,
      paddingTop:() => 6, paddingBottom:() => 6
    },
    table:{widths:['*'], body:[[{fillColor:'#123d50', ...pdfHeadingContent(stack, emblem, 36)}]]}
  };
}

function lineChart(rows, metric, color) {
  if (!rows.length || !rows.some(row => Number.isFinite(row[metric]))) return note('Динамика за период недоступна.');
  const width = chartWidth, height = chartHeight;
  const left = 73, right = width - 24, top = 17, bottom = height - 20;
  const canvas = document.createElement('canvas');
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext('2d');
  ctx.scale(2, 2);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  const max = Math.max(1, ...rows.map(row => row[metric] || 0));
  const rough = max / 4;
  const unit = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].map(v => v * unit).find(v => v >= rough));
  const x = index => rows.length === 1 ? (left + right) / 2 : left + (right - left) * index / (rows.length - 1);
  const y = value => bottom - value * (bottom - top) / (4 * step);
  ctx.font = '12px Arial';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let tick = 0; tick <= 4; tick++) {
    const value = tick * step;
    ctx.fillStyle = grid;
    ctx.fillRect(left, y(value), right - left, 1);
    ctx.fillStyle = muted;
    ctx.fillText(number(value), left - 23, y(value));
  }

  const points = rows.map((row, index) => [x(index), y(row[metric] || 0)]);
  if (points.length > 1) {
    ctx.beginPath();
    points.forEach(([px, py], index) => index ? ctx.lineTo(px, py) : ctx.moveTo(px, py));
    ctx.lineTo(right, bottom);
    ctx.lineTo(left, bottom);
    ctx.closePath();
    ctx.fillStyle = '#e2f2ef';
    ctx.fill();
    ctx.beginPath();
    points.forEach(([px, py], index) => index ? ctx.lineTo(px, py) : ctx.moveTo(px, py));
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.font = 'bold 10px Arial';
  const widest = Math.max(26, ...rows.map(row => ctx.measureText(number(row[metric])).width));
  const capacity = Math.floor((right - left) / (widest + 4)) + 1;
  const count = rows.length <= 31 ? rows.length : Math.min(rows.length, capacity);
  const labeledDays = Array.from({length:count}, (_, index) =>
    Math.round(index * (rows.length - 1) / Math.max(1, count - 1)));
  for (const [index, offset] of labeledDays.entries()) {
    const [px, py] = points[offset];
    const gapBefore = index > 0 ? px - x(labeledDays[index - 1]) : right - left;
    const gapAfter = index + 1 < count ? x(labeledDays[index + 1]) - px : right - left;
    const labelWidth = Math.min(gapBefore, gapAfter) - 3;
    const {date} = rows[offset];
    if (Number.isFinite(rows[offset][metric])) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(px, py, 2.5, 0, 2 * Math.PI);
      ctx.fill();
      ctx.font = 'bold 10px Arial';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffffff';
      const label = number(rows[offset][metric]);
      ctx.strokeText(label, px, py - 8, labelWidth);
      ctx.fillStyle = ink;
      ctx.fillText(label, px, py - 8, labelWidth);
    }
    const weekend = [0,6].includes(new Date(date + 'T12:00:00Z').getUTCDay());
    ctx.font = weekend ? 'bold 10px Arial' : '10px Arial';
    ctx.fillStyle = weekend ? '#a53337' : muted;
    ctx.fillText(date.slice(8, 10) + '.' + date.slice(5, 7), px, bottom + 12, labelWidth);
  }
  return {image:canvas.toDataURL('image/png'), width:pdfWidth};
}

function totalCards(report, help) {
  const {totals} = report;
  return [
    [
      {label:'Посетители', value:number(totals.users), description:help.users},
      {label:'Визиты', value:number(totals.visits), description:help.visits},
      {label:'Визиты из поиска', value:number(report.organicVisits), description:help.organic, highlighted:true}
    ],
    [
      {label:'Среднее время на сайте', value:duration(totals.avgDuration), description:help.avgDuration},
      {label:'Просмотры страниц', value:number(totals.pageviews), description:help.pageviews},
      {label:'Доля отказов', value:percent(totals.bounceRate), description:help.bounceRate}
    ]
  ];
}

function metricsGrid(rows) {
  const layout = {
    hLineWidth:() => .6, vLineWidth:() => .6,
    hLineColor:() => grid, vLineColor:() => grid,
    paddingTop:() => 5, paddingBottom:() => 5,
    paddingLeft:index => index % 2 ? 0 : 8,
    paddingRight:index => index % 2 ? 0 : 8
  };
  return {
    margin:[0,7,0,3], stack:rows.map((row, index) => ({
      layout, margin:index ? [0,6,0,0] : [0,0,0,0],
      table:{
        widths:['*',7,'*',7,'*'], dontBreakRows:true,
        body:[row.flatMap(({label, value, description, highlighted}, column) => {
          const card = {fillColor:highlighted ? '#eaf3f7' : '#f7fafb', stack:[
            {text:label, fontSize:10.5, bold:true, color:ink},
            {text:value, fontSize:18, bold:true, color:ink, margin:[0,1,0,1]},
            {text:description, fontSize:9, color:muted}
          ]};
          return column ? [{text:'', border:[false,false,false,false]}, card] : [card];
        })]
      }
    }))
  };
}

const channelLabels = new Map([
  ['Переходы из поисковых систем', 'Поиск (обычная выдача Яндекса, Google и др.)'],
  ['Переходы по рекламе', 'Реклама (платные объявления)'],
  ['Прямые заходы', {
    text:'Прямые заходы',
    description:'Ввели адрес сайта или открыли его из закладок.'
  }],
  ['Переходы по ссылкам на сайтах', 'Ссылки на других сайтах'],
  ['Внутренние переходы', {
    text:'Внутренние переходы',
    description:'Вернулись к открытой вкладке после долгой паузы.'
  }]
]);

function reportTables(report, formatShare) {
  return {
    sources: {
      headers:['Источник визита','Визиты','Доля всех визитов','Доля отказов','Среднее время'],
      rows:report.sources?.slice(0,7).map(row => [
        channelLabels.get(row.name) ?? row.name, number(row.visits), formatShare(row.visits, report.totals.visits),
        percent(row.bounceRate), duration(row.avgDuration)
      ]) ?? null
    },
    engines: {
      headers:['Система','Визиты','Доля визитов из поиска'],
      rows:report.searchEngines?.slice(0,5).map(row => [
        row.name, number(row.visits), formatShare(row.visits, report.organicVisits)
      ]) ?? null
    },
    phrases: {
      headers:['Фраза','Визиты'],
      rows:report.searchPhrases?.slice(0,5).map(row => [row.name, number(row.visits)]) ?? null
    }
  };
}

const title = 'Аналитика сайта катка «Лужники»';
const searchSubtitle = 'Визиты из обычной выдачи Яндекса, Google и других поисковиков.';
const metricExample = 'Пример. Один человек зашёл утром, открыл три страницы, вечером вернулся и открыл ещё одну. Это 1 посетитель, 2 визита и 4 просмотра.';
const sampledNote = 'Часть показателей рассчитана по выборке Метрики.';

function rankingsTable(model) {
  if (!model) return null;
  const queries = model.queries.map(query => {
    const columns = model.columns.map((column, index) => ({...column, index}))
      .filter(column => column.query === query);
    const dates = new Set(columns.map(column => column.date).filter(Boolean));
    const date = dates.size === 1 ? [...dates][0] : '';
    return {query, columns, date};
  });
  const separateDates = queries.flatMap(({query, columns, date}) => date ? [] : columns
    .filter(column => column.date)
    .map(column => '«' + query + '» · ' + column.name + ' · ' + column.date));
  return {
    caption:[model.caption, 'Знак > показывает глубину проверки для ненайденных сайтов.', ...separateDates].join(' · '),
    headers:['Каток', ...queries.map(({query, date}) => '«' + query + '»' + (date ? ' · ' + date : ''))],
    rows:model.rows.map(row => [row.name, ...queries.map(({columns}) => columns.map(({name, index}) => {
      const position = row.positions[index];
      return name + ' ' + (position.short || (position.place ? '№ ' + position.text : position.text));
    }).join(' · '))])
  };
}

async function wordReport(report, cards, {period, source, visitors, organic, emblem, rankings}) {
  const {exportWordBlocks} = await import('./dashboard-export.js?v=12');
  const {sources, engines, phrases} = reportTables(report, (value, total) => shareText(shareRatio(value, total)));
  const heading = text => ({type:'section', text, compact:true});
  const chart = plot => plot.image ? {type:'chart', dataUrl:plot.image, width:chartWidth, height:chartHeight, compact:true}
    : {type:'note', text:plot.text};
  const dataTable = (tableData, weights) => tableData.rows?.length
    ? {type:'table', compact:true, weights, ...tableData}
    : {type:'note', text:emptyTableText(tableData.rows)};
  return exportWordBlocks([
    {type:'hero', text:title, period, generated:source, emblem, compact:true},
    ...(rankings ? [
      heading('Позиции катков в поиске'),
      {type:'note', text:rankings.caption, compact:true},
      dataTable(rankings, [22,19,19,20,20])
    ] : []),
    {type:'metrics', rows:cards},
    {type:'note', text:metricExample},
    heading('Посетители по дням'), chart(visitors),
    {type:'hero', text:'Переходы из поиска', period, generated:searchSubtitle, compact:true, pageBreakBefore:true},
    heading('Визиты из поиска по дням'), chart(organic),
    heading('Поисковые системы'), dataTable(engines, [50,20,30]),
    heading('Поисковые фразы'), dataTable(phrases, [70,30]),
    heading('Откуда приходят на сайт'), dataTable(sources, [46,11,14,14,15]),
    ...(report.sampled ? [{type:'note', text:sampledNote}] : [])
  ], title);
}

export async function downloadAnalytics(report, metricHelp, format) {
  const period = fullDate.formatRange(new Date(report.from + 'T12:00:00Z'), new Date(report.to + 'T12:00:00Z'));
  const source = `katok.luzhniki.ru · Яндекс Метрика · данные обновлены ${stamp.format(new Date(report.updatedAt))} МСК`;
  const cards = totalCards(report, metricHelp);
  const visitors = lineChart(report.rows, 'users', accent);
  const organic = lineChart(report.rows, 'organic', organicColor);
  const [emblem, positions] = await Promise.all([loadReportEmblem(), loadSearchRanks()]);
  const rankings = rankingsTable(positions);
  if (format === 'docx') return wordReport(report, cards, {period, source, visitors, organic, emblem, rankings});

  libraries ||= loadScript('vendor/report/pdfmake-0.2.20.min.js')
    .then(() => loadScript('vendor/report/roboto-vfs.js'))
    .catch(error => { libraries = null; throw error; });
  await libraries;
  const {pdfMake} = globalThis;
  pdfMake.addFonts({Roboto:{
    normal:'Roboto-Regular.ttf', bold:'Roboto-Medium.ttf',
    italics:'Roboto-Regular.ttf', bolditalics:'Roboto-Medium.ttf'
  }});
  const {sources, engines, phrases} = reportTables(report, share);
  const content = [
    hero(title, period, source, emblem),
    ...(rankings ? [
      compactSection('Позиции катков в поиске'), note(rankings.caption),
      table(rankings.headers, rankings.rows, ['*',115,115,115,115], compactLayout)
    ] : []),
    metricsGrid(cards),
    note(metricExample),
    compactSection('Посетители по дням'), visitors,
    {pageBreak:'before', stack:[hero('Переходы из поиска', period, searchSubtitle)]},
    compactSection('Визиты из поиска по дням'), organic,
    {columns:[
      {width:'50%', stack:[
        compactSection('Поисковые системы'),
        table(engines.headers, engines.rows, ['*',61,156], compactLayout)
      ]},
      {width:'*', stack:[
        compactSection('Поисковые фразы'),
        table(phrases.headers, phrases.rows, ['*',61], compactLayout)
      ]}
    ], columnGap:14},
    compactSection('Откуда приходят на сайт'),
    table(sources.headers, sources.rows, ['*',75,145,78,94], compactLayout),
    ...(report.sampled ? [note(sampledNote)] : [])
  ];
  const document = pdfMake.createPdf({
    info:{title}, pageSize:'A4', pageOrientation:'landscape',
    pageMargins:[43,30,43,30], defaultStyle:{font:'Roboto',fontSize:9.5,color:ink},
    footer: page => ({text:String(page),alignment:'right',fontSize:8,color:muted,margin:[43,6,43,0]}),
    content
  });
  return new Promise(resolve => document.getBlob(resolve));
}
