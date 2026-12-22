const number = new Intl.NumberFormat('ru-RU');
const stamp = new Intl.DateTimeFormat('ru-RU', {timeZone: 'Europe/Moscow', dateStyle: 'short', timeStyle: 'short'});
const bundles = new Map();
const title = 'Сводка по каткам';
const blank = '—';
const theme = {
  hero: '123D50', heading: '17364B', subtext: '516A79', line: 'DCE5EB', pale: 'E7F0F4', table: 'EEF5F8',
  negative: 'B94D48', neutral: '6A879D', positive: '238267'
};

const ratingTones = [
  ['negative', 'Негативные'], ['neutral', 'Нейтральные'], ['positive', 'Позитивные']
];
const platformColors = {
  Telegram: ['E5F4FA', '145875'], VK: ['E9EFFF', '274C89'],
  Instagram: ['FAEAF3', '863760'], MAX: ['ECEBFB', '423C85']
};
const barWidth = 396;
const barHeight = 9;

function badgeColors(platform) {
  return Object.hasOwn(platformColors, platform) ? platformColors[platform] : ['EDF2F5', '416071'];
}

function ratingBar(publisher, peak) {
  const scale = 3;
  const canvas = document.createElement('canvas');
  canvas.width = barWidth * scale;
  canvas.height = barHeight * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.beginPath();
  ctx.roundRect(0, 0, barWidth, barHeight, barHeight / 2);
  ctx.clip();
  ctx.fillStyle = '#edf2f5';
  ctx.fillRect(0, 0, barWidth, barHeight);
  let start = 0;
  for (const [tone] of ratingTones) {
    const width = barWidth * publisher[tone] / peak;
    ctx.fillStyle = '#' + theme[tone];
    ctx.fillRect(start, 0, width, barHeight);
    start += width;
  }
  return canvas.toDataURL('image/png');
}

function loadScript(path) {
  if (bundles.has(path)) return bundles.get(path);
  const loaded = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL(path, import.meta.url);
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      bundles.delete(path);
      reject(new Error('Не удалось загрузить модуль экспорта.'));
    };
    document.head.append(script);
  });
  bundles.set(path, loaded);
  return loaded;
}

function metric(summary, field) {
  return summary && (field !== 'views' || summary.withViews) && Number.isFinite(summary[field])
    ? number.format(summary[field]) : blank;
}

function siteTime(traffic) {
  if (!Number.isFinite(traffic?.avgDuration)) return blank;
  const seconds = Math.round(traffic.avgDuration);
  return `${traffic.sampled ? '≈ ' : ''}${Math.floor(seconds / 60)} мин ${String(seconds % 60).padStart(2, '0')} с`;
}

function asChart(series) {
  const width = 1013;
  const height = 139;
  const scaleFactor = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scaleFactor;
  canvas.height = height * scaleFactor;
  const ctx = canvas.getContext('2d');
  ctx.scale(scaleFactor, scaleFactor);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  const top = 14;
  const bottom = height - 19;
  const axis = 37;
  const plotWidth = width - axis - 3;
  const peak = Math.max(0, ...series.map(({row}) => row.total));
  const step = Math.max(1, Math.ceil(peak / 4));
  const maximum = step * 4;
  const barHeight = (bottom - top) / maximum;
  ctx.font = '12px Arial';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let tick = 0; tick <= 4; tick++) {
    const y = bottom - tick * (bottom - top) / 4;
    ctx.fillStyle = '#dce5eb';
    ctx.fillRect(axis, y, plotWidth, 1);
    ctx.fillStyle = '#' + theme.subtext;
    ctx.fillText(number.format(tick * step), axis - 6, y);
  }
  ctx.textAlign = 'center';
  series.forEach(({date, row, known}, index) => {
    const slot = plotWidth / series.length;
    const center = axis + slot * (index + 0.5);
    const barWidth = Math.min(42, slot - 5);
    let y = bottom;
    for (const tone of ['negative', 'neutral', 'positive']) {
      const segment = row[tone] * barHeight;
      if (!segment) continue;
      ctx.fillStyle = '#' + theme[tone];
      y -= segment;
      ctx.fillRect(center - barWidth / 2, y, barWidth, segment);
    }
    ctx.font = 'bold 12px Arial';
    ctx.fillStyle = '#315569';
    ctx.fillText(known ? number.format(row.total) : blank, center, y - 7);
    ctx.font = '11px Arial';
    ctx.fillStyle = '#' + theme.subtext;
    const [,month,day] = date.split('-');
    ctx.fillText(day + '.' + month, center, bottom + 12);
  });
  return {type: 'chart', dataUrl: canvas.toDataURL('image/png'), width, height};
}

function addReport(blocks, heading, period, headers, fields, summary, days, note, fallbackSources) {
  blocks.push({type: 'section', text: heading, period});
  const sources = summary?.sources || fallbackSources;
  if (sources) blocks.push({type: 'note', text: sources});
  for (let index = 0; index < days.length; index += 30) {
    blocks.push(asChart(days.slice(index, index + 30)));
  }
  blocks.push({
    type: 'table', headers, totals: true,
    rows: [fields.map(field => metric(summary, field))]
  });
  if (note) blocks.push({type: 'note', text: note});
}

function makeReport({period, createdAt, traffic, rinks, comparisonSources}) {
  const blocks = [
    {type: 'hero', text: title, period, generated: 'Сформировано ' + stamp.format(new Date(createdAt))},
    {type: 'section', text: 'Сравнение катков'},
    {type: 'section', text: 'Новости', period},
    {type: 'note', text: comparisonSources.news},
    {
      type: 'table',
      headers: ['Каток', 'Публикации', 'Просмотры', 'Позитивные', 'Негативные', 'Нейтральные'],
      rows: rinks.map(({name, news}) => [name, ...['total', 'views', 'positive', 'negative', 'neutral'].map(field => metric(news, field))]),
      weights: [27, 14, 16, 14, 14, 15], comparison: true
    },
    {type: 'section', text: 'Отзывы', period},
    {type: 'note', text: comparisonSources.reviews},
    {
      type: 'table',
      headers: ['Каток', 'Всего отзывов', 'Положительные · 4–5 звёзд', 'Негативные · 1–3 звезды'],
      rows: rinks.map(({name, reviews}) => [name, ...['total', 'positive', 'negative'].map(field => metric(reviews, field))]),
      weights: [36, 16, 24, 24], comparison: true
    }
  ];
  for (const {scope, name, news, reviews, newsDays, reviewDays} of rinks) {
    const notes = news?.withViews
      ? 'Просмотры доступны у ' + number.format(news.withViews) + ' из ' + number.format(news.total) + ' публикаций.'
      : '';
    blocks.push({type: 'rink', text: name});
    addReport(blocks, 'Новости', period, ['Публикации', 'Просмотры', 'Позитивные', 'Негативные', 'Нейтральные'],
      ['total', 'views', 'positive', 'negative', 'neutral'], news, newsDays, notes);
    if (scope === 'luzhniki' && news?.ranking.length) {
      const peak = news.ranking[0].total;
      blocks.push({type: 'section', text: 'Лидеры среди внешних источников'}, {
        type: 'ranking',
        rows: news.ranking.map(publisher => ({...publisher, bar: ratingBar(publisher, peak)}))
      }, {type: 'rink', text: name});
    }
    addReport(blocks, 'Отзывы', period, ['Отзывы', 'Положительные · 4–5 звёзд', 'Негативные · 1–3 звезды', 'Без оценки'],
      ['total', 'positive', 'negative', 'neutral'], reviews, reviewDays, '', comparisonSources.reviews);
    if (scope === 'luzhniki') {
      blocks.push({type: 'section', text: 'Посетители сайта катка «Лужники»', period}, {
        type: 'table', totals: true,
        headers: ['Уникальные посетители', 'Среднее время на сайте'],
        rows: [[traffic ? (traffic.sampled ? '≈ ' : '') + number.format(traffic.visitors) : blank, siteTime(traffic)]]
      });
    }
  }
  return blocks;
}

async function word(blocks) {
  await loadScript('vendor/report/docx-9.5.1.js');
  const {Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, ImageRun, WidthType, AlignmentType,
    BorderStyle, Footer, PageNumber, HeadingLevel, PageOrientation, VerticalAlign} = globalThis.docx;
  const fullWidth = 15200;
  const line = {style: BorderStyle.SINGLE, size: 4, color: theme.line};
  const noLine = {style: BorderStyle.NONE, size: 0};
  const run = (text, {size = 19, bold = false, color = theme.heading, shading} = {}) =>
    new TextRun({text, size, bold, color, shading, font: 'Arial'});
  const paragraph = (children, options = {}) => new Paragraph({children, ...options});
  const borders = border => ({
    top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border
  });

  function png(dataUrl, width, height) {
    const data = Uint8Array.from(atob(dataUrl.split(',')[1]), char => char.charCodeAt(0));
    return new ImageRun({data, type: 'png', transformation: {width, height}});
  }

  function banner(block) {
    const hero = block.type === 'hero';
    const children = [paragraph([run(block.text, {size: hero ? 38 : 28, bold: true, color: hero ? 'FFFFFF' : theme.heading})], {
      heading: hero ? HeadingLevel.TITLE : HeadingLevel.HEADING_1, keepNext: true, spacing: {after: 30}
    })];
    if (hero) children.push(
      paragraph([run(block.period, {size: 22, color: 'E2EDF2'})], {spacing: {after: 35}, keepNext: true}),
      paragraph([run(block.generated, {size: 18, color: 'C1D9E3'})], {spacing: {after: 0}})
    );
    return new Table({
      width: {size: fullWidth, type: WidthType.DXA}, columnWidths: [fullWidth], borders: borders(noLine),
      margins: {top: 135, bottom: 135, left: 180, right: 180},
      rows: [new TableRow({cantSplit: true, children: [new TableCell({
        shading: {fill: hero ? theme.hero : theme.pale}, children
      })]})]
    });
  }

  function table(block) {
    const widths = (block.weights || block.headers.map(() => 100 / block.headers.length))
      .map(weight => Math.round(weight * fullWidth / 100));
    const rows = [block.headers, ...block.rows].map((row, index) => new TableRow({
      tableHeader: index === 0, cantSplit: true,
      children: row.map((text, column) => new TableCell({
        width: {size: widths[column], type: WidthType.DXA},
        shading: {fill: block.totals ? theme.table : block.comparison && index === 1 ? theme.table : 'FFFFFF'},
        children: [paragraph([run(text, {
          size: block.totals && index ? 25 : 18, bold: index === 0 || block.totals || column === 0,
          color: index ? theme.heading : theme.subtext
        })], {
          alignment: !block.totals && column > 0 ? AlignmentType.RIGHT : AlignmentType.LEFT,
          keepNext: index === 0, spacing: {after: 0}
        })]
      }))
    }));
    return new Table({
      width: {size: fullWidth, type: WidthType.DXA}, columnWidths: widths, rows,
      margins: {top: 50, bottom: 50, left: 115, right: 115},
      borders: borders(line)
    });
  }

  function ranking(block) {
    const legend = paragraph(ratingTones.flatMap(([tone, name]) => [
      run('   • ', {color: theme[tone], size: 19}),
      run(name, {color: theme.subtext, size: 16})
    ]), {alignment: AlignmentType.RIGHT, keepNext: true, spacing: {after: 70}});
    const widths = [5440, 6200, 760, 760, 760, 1280];
    const rows = block.rows.map(publisher => {
      const [fill, color] = badgeColors(publisher.platform);
      const values = [
        [run(publisher.name, {bold: true, size: 18}), run('  '),
          run(' ' + publisher.platform + ' ', {color, shading: {fill}, bold: true, size: 16})],
        [png(publisher.bar, barWidth, barHeight)],
        ...ratingTones.map(([tone]) => [
          run('• ', {color: theme[tone]}), run(number.format(publisher[tone]), {size: 17})
        ]),
        [run(number.format(publisher.total), {bold: true, size: 22})]
      ];
      return new TableRow({cantSplit: true, children: values.map((runs, index) => new TableCell({
        width: {size: widths[index], type: WidthType.DXA}, verticalAlign: VerticalAlign.CENTER,
        children: [paragraph(runs, {
          alignment: index === widths.length - 1 ? AlignmentType.RIGHT : AlignmentType.LEFT, spacing: {after: 0}
        })]
      }))});
    });
    return [legend, new Table({
      width: {size: fullWidth, type: WidthType.DXA}, columnWidths: widths, rows,
      margins: {top: 65, bottom: 65, left: 100, right: 100},
      borders: {...borders(noLine), insideHorizontal: line}
    })];
  }

  const children = [];
  for (const block of blocks) {
    switch (block.type) {
      case 'hero':
        children.push(banner(block));
        break;
      case 'rink':
        children.push(paragraph([], {pageBreakBefore: true, spacing: {line: 22, after: 0}, keepNext: true}), banner(block));
        break;
      case 'section':
        children.push(paragraph([
          run(block.text, {size: 25, bold: true}), ...(block.period ? [run('   ' + block.period, {size: 18, color: theme.subtext})] : [])
        ], {heading: HeadingLevel.HEADING_2, keepNext: true, spacing: {before: 115, after: 35}}));
        break;
      case 'chart':
        children.push(paragraph([png(block.dataUrl, block.width, block.height)], {spacing: {after: 30}}));
        break;
      case 'ranking':
        children.push(...ranking(block));
        break;
      case 'table':
        children.push(table(block));
        break;
      case 'note':
        children.push(paragraph([run(block.text, {size: 18, color: theme.subtext})], {spacing: {before: 50, after: 25}}));
        break;
    }
  }
  const doc = new Document({
    title, creator: 'Лужники',
    sections: [{
      properties: {page: {
        size: {width: 11906, height: 16838, orientation: PageOrientation.LANDSCAPE},
        margin: {top: 620, bottom: 620, left: 805, right: 805, footer: 325}
      }},
      footers: {default: new Footer({children: [paragraph([
        new TextRun({font: 'Arial', size: 17, children: [PageNumber.CURRENT]})
      ], {alignment: AlignmentType.RIGHT})]})},
      children
    }]
  });
  return Packer.toBlob(doc);
}

async function pdf(blocks) {
  await loadScript('vendor/report/pdfmake-0.2.20.min.js');
  await loadScript('vendor/report/roboto-vfs.js');
  const {pdfMake} = globalThis;
  pdfMake.addFonts({Roboto: {
    normal: 'Roboto-Regular.ttf', bold: 'Roboto-Medium.ttf',
    italics: 'Roboto-Regular.ttf', bolditalics: 'Roboto-Medium.ttf'
  }});
  const line = '#' + theme.line;
  const tableLayout = {
    hLineWidth: () => 0.5, vLineWidth: () => 0.5, hLineColor: () => line, vLineColor: () => line,
    paddingTop: () => 4, paddingBottom: () => 4, paddingLeft: () => 7, paddingRight: () => 7
  };

  function banner(block) {
    const hero = block.type === 'hero';
    const stack = [{text: block.text, fontSize: hero ? 23 : 17, bold: true, color: hero ? '#fff' : '#' + theme.heading}];
    if (hero) stack.push(
      {text: block.period, fontSize: 12, color: '#E2EDF2', margin: [0, 4, 0, 0]},
      {text: block.generated, color: '#C1D9E3', fontSize: 9, margin: [0, 3, 0, 0]}
    );
    return {
      layout: {hLineWidth: () => 0, vLineWidth: () => 0, paddingTop: () => 9, paddingBottom: () => 9,
        paddingLeft: () => 11, paddingRight: () => 11},
      table: {widths: ['*'], body: [[{stack, fillColor: '#' + (hero ? theme.hero : theme.pale)}]]},
      ...(hero ? {} : {pageBreak: 'before'})
    };
  }

  function ranking(block) {
    const toneDot = tone => ({text: '•  ', color: '#' + theme[tone]});
    const legend = {
      text: ratingTones.flatMap(([tone, name]) => [{text: '   '}, toneDot(tone), {text: name}]),
      color: '#' + theme.subtext, fontSize: 8.5, alignment: 'right', margin: [0, 0, 0, 4]
    };
    const body = block.rows.map(publisher => {
      const [fill, color] = badgeColors(publisher.platform);
      return [
        {text: [
          {text: publisher.name, bold: true}, {text: '  '},
          {text: ' ' + publisher.platform + ' ', background: '#' + fill, color: '#' + color, fontSize: 8, bold: true}
        ]},
        {image: publisher.bar, width: barWidth * 0.75, margin: [0, 3, 0, 0]},
        ...ratingTones.map(([tone]) => ({text: [toneDot(tone), {text: number.format(publisher[tone])}]})),
        {text: number.format(publisher.total), bold: true, fontSize: 11, alignment: 'right'}
      ];
    });
    return {stack: [
      legend,
      {
        layout: {
          ...tableLayout, hLineWidth: index => index > 0 && index < body.length ? 0.5 : 0, vLineWidth: () => 0,
          paddingLeft: () => 5, paddingRight: () => 5
        },
        table: {widths: ['*', 303, 35, 35, 35, 46], body, dontBreakRows: true}
      }
    ]};
  }

  const content = blocks.map(block => {
    switch (block.type) {
      case 'hero':
      case 'rink':
        return banner(block);
      case 'section':
        return {
          text: [
            {text: block.text, fontSize: 14, bold: true},
            ...(block.period ? [{text: '   ' + block.period, fontSize: 9, color: '#' + theme.subtext}] : [])
          ],
          headlineLevel: 1, margin: [0, 8, 0, 4]
        };
      case 'chart':
        return {image: block.dataUrl, width: 760, margin: [0, 0, 0, 3]};
      case 'ranking':
        return ranking(block);
      case 'table': {
        const body = [block.headers, ...block.rows].map((row, index) => row.map((text, column) => ({
          text, bold: index === 0 || block.totals || column === 0,
          fontSize: block.totals && index ? 14 : 9.5,
          color: '#' + (index ? theme.heading : theme.subtext),
          alignment: !block.totals && column > 0 ? 'right' : 'left',
          fillColor: block.totals || block.comparison && index === 1 ? '#' + theme.table : '#fff'
        })));
        return {layout: tableLayout, table: {
          headerRows: 1, keepWithHeaderRows: 1, dontBreakRows: true,
          widths: block.weights ? block.weights.map(weight => weight + '%') : block.headers.map(() => '*'), body
        }};
      }
      case 'note':
        return {text: block.text, color: '#' + theme.subtext, fontSize: 9, margin: [0, 4, 0, 1]};
    }
  });
  const doc = pdfMake.createPdf({
    info: {title, author: 'Лужники'}, pageSize: 'A4', pageOrientation: 'landscape', pageMargins: [41, 31, 41, 31],
    defaultStyle: {font: 'Roboto', fontSize: 9.5, color: '#' + theme.heading},
    footer: page => ({text: String(page), alignment: 'right', fontSize: 8, margin: [41, 4, 41, 0]}),
    pageBreakBefore: (node, nextOnPage) => node.headlineLevel === 1 && !nextOnPage.length,
    content
  });
  return new Promise(resolve => doc.getBlob(resolve));
}

export function exportReport(data, format) {
  const report = makeReport(data);
  return format === 'docx' ? word(report) : pdf(report);
}
