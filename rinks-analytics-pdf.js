const ink = '#17364b';
const muted = '#4d6979';
const grid = '#dce8ee';
const accent = '#127f88';
const organicColor = '#277860';
const pale = '#eaf3f7';
const pdfWidth = 756;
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
const share = (value, total) => Number.isFinite(value) && total > 0 ? percent(100 * value / total) : '—';
const duration = value => {
  if (!Number.isFinite(value)) return '—';
  const seconds = Math.round(value);
  return `${Math.floor(seconds / 60)} мин ${String(seconds % 60).padStart(2, '0')} с`;
};

const section = text => ({text, color:ink, bold:true, fontSize:14, margin:[0, 9, 0, 5]});
const note = text => ({text, color:muted, fontSize:9, margin:[0, 2, 0, 4]});
const tableLayout = {
  hLineWidth: () => 0.5, vLineWidth: () => 0, hLineColor: () => grid,
  paddingTop: () => 3, paddingBottom: () => 3, paddingLeft: () => 8, paddingRight: () => 8
};

function table(headers, rows, widths, layout = tableLayout) {
  if (!rows?.length) return note(rows === null ? 'Данные за период недоступны.' : 'Визитов за период нет.');
  return {
    layout,
    table:{
      headerRows:1, dontBreakRows:true, widths,
      body:[headers.map((text, index) => ({text, bold:true, fillColor:pale, color:muted, alignment:index ? 'right' : 'left'})),
        ...rows.map(row => row.map((text, index) => ({text, alignment:index ? 'right' : 'left'})))]
    }
  };
}

function hero(title, period, subtitle) {
  return {
    layout:{
      hLineWidth:() => 0, vLineWidth:() => 0, paddingLeft:() => 14, paddingRight:() => 14,
      paddingTop:() => 10, paddingBottom:() => 10
    },
    table:{widths:['*'], body:[[{fillColor:'#123d50', stack:[
      {text:title,bold:true,fontSize:21,color:'#ffffff'},
      {text:period,color:'#e2eff1',fontSize:11,margin:[0,4,0,0]},
      {text:subtitle,color:'#cff0ef',fontSize:9,margin:[0,3,0,0]}
    ]}]]}
  };
}

function lineChart(rows, metric, color, height = 146) {
  if (!rows.length || !rows.some(row => Number.isFinite(row[metric]))) return note('Динамика за период недоступна.');
  const width = 1008;
  const left = 63, right = width - 18, top = 13, bottom = height - 25;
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
    ctx.fillText(number(value), left - 8, y(value));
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
  ctx.fillStyle = color;
  for (const [px, py] of rows.length <= 31 ? points : []) {
    ctx.beginPath();
    ctx.arc(px, py, 2.8, 0, 2 * Math.PI);
    ctx.fill();
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = muted;
  const count = Math.min(rows.length, 7);
  for (let index = 0; index < count; index++) {
    const offset = Math.round(index * (rows.length - 1) / Math.max(1, count - 1));
    const date = rows[offset].date;
    ctx.fillText(date.slice(8, 10) + '.' + date.slice(5, 7), x(offset), bottom + 14);
  }
  return {image:canvas.toDataURL('image/png'), width:pdfWidth};
}

function totalsBand(report, help) {
  const t = report.totals;
  const cards = [
    ['Посетители', number(t.users), help.users],
    ['Визиты', number(t.visits), help.visits],
    ['Визиты из поиска', number(report.organicVisits), help.organic],
    ['Среднее время', duration(t.avgDuration), help.avgDuration],
    ['Просмотры страниц', number(t.pageviews), help.pageviews],
    ['Доля отказов', percent(t.bounceRate), help.bounceRate]
  ];
  return {
    margin:[0,8,0,2], layout:tableLayout, table:{widths:cards.map(() => '*'), body:[
      cards.map(([label, value, explanation]) => ({fillColor:pale, stack:[
        {text:label,fontSize:9,color:muted},
        {text:value,fontSize:16,bold:true,color:ink,margin:[0,2,0,0]},
        {text:explanation,fontSize:8.5,color:muted,margin:[0,3,0,2]}
      ]}))
    ]}
  };
}

export async function downloadAnalytics(report, metricHelp) {
  libraries ||= loadScript('vendor/report/pdfmake-0.2.20.min.js')
    .then(() => loadScript('vendor/report/roboto-vfs.js'))
    .catch(error => { libraries = null; throw error; });
  await libraries;
  const {pdfMake} = globalThis;
  pdfMake.addFonts({Roboto:{
    normal:'Roboto-Regular.ttf', bold:'Roboto-Medium.ttf',
    italics:'Roboto-Regular.ttf', bolditalics:'Roboto-Medium.ttf'
  }});
  const period = fullDate.formatRange(new Date(report.from + 'T12:00:00Z'), new Date(report.to + 'T12:00:00Z'));
  const source = `katok.luzhniki.ru · Яндекс Метрика · данные обновлены ${stamp.format(new Date(report.updatedAt))} МСК`;
  const totals = report.totals;
  const content = [
    hero('Аналитика сайта катка «Лужники»', period, source),
    totalsBand(report, metricHelp),
    note('Пример. Один человек зашёл утром, открыл три страницы, вечером вернулся и открыл ещё одну. Это 1 посетитель, 2 визита и 4 просмотра.'),
    ...(report.insights.length ? [
      section('Главное за период'),
      {columns:report.insights.map(({label,text}) => ({
        stack:[{text:label,color:muted,fontSize:9},{text,bold:true,fontSize:10,margin:[0,2,0,0]}]
      })), columnGap:12}
    ] : []),
    section('Посетители по дням'), lineChart(report.rows, 'users', accent, 114),
    section('Откуда приходят на сайт'),
    table(['Канал','Визиты','Доля визитов','Доля отказов','Среднее время'],
      report.sources?.slice(0,7).map(row => [row.name,number(row.visits),share(row.visits,totals.visits),percent(row.bounceRate),duration(row.avgDuration)]) ?? null,
      ['*',100,102,92,112], {...tableLayout,paddingTop:() => 2,paddingBottom:() => 2}),
    note('Посетители в сводке считаются за весь период. Доля источника показывает его вклад в общее число визитов.'
      + (report.sampled ? ' Часть показателей рассчитана по выборке Метрики.' : '')),
    {pageBreak:'before', stack:[hero('Переходы из поиска', period, 'Переходы по обычным результатам поиска. Поисковая реклама учитывается отдельно.')]},
    section('Визиты из поиска по дням'), lineChart(report.rows, 'organic', organicColor),
    {columns:[
      {width:'42%',stack:[section('Поисковые системы'),
        table(['Система','Визиты','Доля поиска'],report.searchEngines?.slice(0,5).map(row => [
          row.name, number(row.visits), share(row.visits,report.organicVisits)
        ]) ?? null,['*',57,77])]},
      {width:'*',stack:[section('Поисковые фразы'),
        table(['Фраза','Визиты'],report.searchPhrases?.slice(0,5).map(row => [row.name,number(row.visits)]) ?? null,['*',80]),
        note('Примеры запросов, по которым посетители нашли сайт. Метрика показывает доступные ей фразы.')]}
    ], columnGap:18},
    section('Страницы входа из поиска'),
    table(['Страница','Визиты','Доля отказов','Среднее время'],
      report.organicEntrances?.slice(0,5).map(row => [
        row.name === '/' ? 'Главная страница (/)' : row.name, number(row.visits), percent(row.bounceRate), duration(row.avgDuration)
      ]) ?? null, ['*',86,90,120])
  ];
  const document = pdfMake.createPdf({
    info:{title:'Аналитика сайта катка «Лужники»'}, pageSize:'A4', pageOrientation:'landscape',
    pageMargins:[43,30,43,30], defaultStyle:{font:'Roboto',fontSize:9.5,color:ink},
    footer: page => ({text:String(page),alignment:'right',fontSize:8,color:muted,margin:[43,6,43,0]}),
    content
  });
  return new Promise(resolve => document.getBlob(resolve));
}
