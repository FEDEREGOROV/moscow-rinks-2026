import {loadReportEmblem, pdfHeadingContent} from './report-emblem.js?v=3';

const number = new Intl.NumberFormat('ru-RU');
const monthName = new Intl.DateTimeFormat('ru-RU', {timeZone: 'UTC', month: 'short'});
const stamp = new Intl.DateTimeFormat('ru-RU', {timeZone: 'Europe/Moscow', dateStyle: 'short', timeStyle: 'short'});
const bundles = new Map();
const title = 'Сводка по каткам';
const blank = '—';
const theme = {
  hero: '123D50', heading: '17364B', subtext: '516A79', line: 'DCE5EB', pale: 'E7F0F4', table: 'EEF5F8', section: 'DCEAF1', accent: '567E94', totalHeader: 'C9DDE7',
  negative: 'B94D48', neutral: '6A879D', positive: '238267'
};

const ratingTones = [
  ['negative', 'Негативные'], ['neutral', 'Нейтральные'], ['positive', 'Позитивные']
];
const platformColors = {
  Telegram: ['E5F4FA', '145875'], VK: ['E9EFFF', '274C89'],
  Instagram: ['FAEAF3', '863760'], MAX: ['ECEBFB', '423C85']
};
const barWidth = 212;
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

function compactSeries(days, step) {
  if (step === 1) return days;
  const buckets = [];
  let previous;
  for (const {date, row, known} of days) {
    if (!previous || previous.length === step || previous.date.slice(0, 7) !== date.slice(0, 7)) {
      previous = {date, row: {total: 0, negative: 0, neutral: 0, positive: 0}, length: 0, known: false};
      buckets.push(previous);
    }
    for (const field of Object.keys(previous.row)) previous.row[field] += row[field];
    previous.known ||= known;
    previous.length++;
  }
  return buckets;
}

function asChart(series, compact) {
  const width = 1013;
  const height = compact ? 97 : 139;
  const scaleFactor = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scaleFactor;
  canvas.height = height * scaleFactor;
  const ctx = canvas.getContext('2d');
  ctx.scale(scaleFactor, scaleFactor);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  const monthChanges = series.map(({date}, index) => index > 0 && date.slice(0, 7) !== series[index - 1].date.slice(0, 7));
  const top = monthChanges.includes(true) ? 26 : 15;
  const bottom = height - 17;
  const axis = 37;
  const plotWidth = width - axis - 3;
  const slot = plotWidth / series.length;
  const tickCount = compact ? 3 : 4;
  const peak = Math.max(0, ...series.map(({row}) => row.total));
  const step = Math.max(1, Math.ceil(peak / tickCount));
  const maximum = step * tickCount;
  const barHeight = (bottom - top) / maximum;
  ctx.font = '12px Arial';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let tick = 0; tick <= tickCount; tick++) {
    const y = bottom - tick * (bottom - top) / tickCount;
    ctx.fillStyle = '#dce5eb';
    ctx.fillRect(axis, y, plotWidth, 1);
    ctx.fillStyle = '#' + theme.subtext;
    ctx.fillText(number.format(tick * step), axis - 6, y);
  }
  ctx.font = 'bold 11px Arial';
  ctx.textAlign = 'left';
  ctx.strokeStyle = '#6b8da0';
  ctx.setLineDash([3, 3]);
  monthChanges.forEach((start, index) => {
    if (!start) return;
    const x = axis + slot * index;
    ctx.beginPath();
    ctx.moveTo(x, 14);
    ctx.lineTo(x, bottom + 2);
    ctx.stroke();
    ctx.fillStyle = '#35566a';
    const name = monthName.format(new Date(series[index].date + 'T12:00:00Z'));
    const labelWidth = ctx.measureText(name).width;
    ctx.fillText(name, Math.min(x + 4, width - labelWidth - 3), 8);
  });
  ctx.setLineDash([]);

  ctx.textAlign = 'center';
  series.forEach(({date, row, known}, index) => {
    const center = axis + slot * (index + 0.5);
    const barWidth = Math.min(42, slot * 0.85);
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
    ctx.font = monthChanges[index] ? 'bold 11px Arial' : '11px Arial';
    ctx.fillStyle = '#' + theme.subtext;
    const [, month, day] = date.split('-');
    if (slot >= 30 || monthChanges[index] || index % 2 === 0 || index === series.length - 1) {
      ctx.fillText(day + '.' + month, center, bottom + 10);
    }
  });
  return {type: 'chart', dataUrl: canvas.toDataURL('image/png'), width, height};
}

function addReport(blocks, heading, period, headers, fields, summary, days, {fallbackSources, compact} = {}) {
  blocks.push({type: 'section', text: heading, period});
  const step = compact ? Math.ceil(days.length / 31) : 1;
  const caption = [
    summary?.sources || fallbackSources, step > 1 ? 'До ' + step + ' дн. в столбце' : ''
  ].filter(Boolean).join(' · ');
  if (caption) blocks.push({type: 'note', text: caption});
  if (compact && days.length) {
    blocks.push(asChart(compactSeries(days, step), true));
  } else {
    for (let index = 0; index < days.length; index += 30) {
      blocks.push(asChart(days.slice(index, index + 30), false));
    }
  }
  blocks.push({
    type: 'table', headers, totals: true,
    rows: [fields.map(field => metric(summary, field))]
  });
}

function makeReport({period, createdAt, traffic, rinks, comparisonSources}, emblem) {
  const blocks = [
    {type: 'hero', text: title, period, generated: 'Сформировано ' + stamp.format(new Date(createdAt)), emblem, compact: true},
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
    const start = blocks.length;
    const compact = scope === 'luzhniki';
    blocks.push({type: 'rink', text: name});
    addReport(blocks, 'Новости', period, ['Публикации', 'Просмотры', 'Позитивные', 'Негативные', 'Нейтральные'],
      ['total', 'views', 'positive', 'negative', 'neutral'], news, newsDays, {compact});
    if (compact && news?.ranking.length) {
      const peak = news.ranking[0].total;
      blocks.push({
        type: 'ranking', text: 'Лидеры среди внешних источников',
        rows: news.ranking.map(publisher => ({...publisher, bar: ratingBar(publisher, peak)}))
      });
    }
    addReport(blocks, 'Отзывы', period, ['Отзывы', 'Положительные · 4–5 звёзд', 'Негативные · 1–3 звезды', 'Без оценки'],
      ['total', 'positive', 'negative', 'neutral'], reviews, reviewDays, {fallbackSources: comparisonSources.reviews, compact});
    if (compact) {
      blocks.push({type: 'section', text: 'Посетители сайта катка «Лужники»', period}, {
        type: 'table', totals: true,
        headers: ['Уникальные посетители', 'Среднее время на сайте'],
        rows: [[traffic ? (traffic.sampled ? '≈ ' : '') + number.format(traffic.visitors) : blank, siteTime(traffic)]]
      });
      for (const block of blocks.slice(start)) block.compact = true;
    }
  }
  return blocks;
}

export async function exportWordBlocks(blocks, documentTitle = title) {
  await loadScript('vendor/report/docx-9.5.1.js');
  const {Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, ImageRun, WidthType, AlignmentType,
    BorderStyle, Footer, PageNumber, HeadingLevel, PageOrientation, VerticalAlign, TableLayoutType, HeightRule} = globalThis.docx;
  const fullWidth = 15200;
  const line = {style: BorderStyle.SINGLE, size: 4, color: theme.line};
  const noLine = {style: BorderStyle.NONE, size: 0};
  const run = (text, {size = 19, bold = false, color = theme.heading, shading} = {}) =>
    new TextRun({text, size, bold, color, shading, font: 'Arial'});
  const paragraph = (children, options = {}) => new Paragraph({children, ...options});
  const borders = border => ({
    top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border
  });

  function png(dataUrl, width, height, altText) {
    const data = Uint8Array.from(atob(dataUrl.split(',')[1]), char => char.charCodeAt(0));
    return new ImageRun({data, type: 'png', transformation: {width, height}, altText});
  }

  function banner(block) {
    const hero = block.type === 'hero';
    const compactHero = hero && block.compact;
    const verticalPadding = block.compact ? 65 : 135;
    const titleSize = hero ? (compactHero ? 32 : 38) : (block.compact ? 25 : 28);
    const children = [paragraph([run(block.text, {size: titleSize, bold: true, color: hero ? 'FFFFFF' : theme.heading})], {
      heading: hero ? HeadingLevel.TITLE : HeadingLevel.HEADING_1, keepNext: true, spacing: {after: compactHero ? 16 : 30}
    })];
    if (hero) children.push(
      paragraph([run(block.period, {size: compactHero ? 19 : 22, color: 'E2EDF2'})], {
        spacing: {after: compactHero ? 20 : 35}, keepNext: true
      }),
      paragraph([run(block.generated, {size: 18, color: 'C1D9E3'})], {spacing: {after: 0}})
    );
    const fill = hero ? theme.hero : theme.pale;
    const emblemSize = compactHero ? 48 : 60;
    const emblemColumn = emblemSize * 15 + 240;
    const widths = block.emblem ? [emblemColumn, fullWidth - emblemColumn] : [fullWidth];
    const cells = [new TableCell({
      width: {size: widths.at(-1), type: WidthType.DXA}, shading: {fill}, children
    })];
    if (block.emblem) {
      const title = 'Эмблема сайта';
      cells.unshift(new TableCell({
        width: {size: emblemColumn, type: WidthType.DXA}, shading: {fill},
        verticalAlign: VerticalAlign.TOP, margins: {left:180, right:0, top:verticalPadding, bottom:verticalPadding},
        children: [paragraph([png(block.emblem, emblemSize, emblemSize, {name:title, title, description:title})], {spacing: {after: 0}})]
      }));
    }
    return new Table({
      width: {size: fullWidth, type: WidthType.DXA}, columnWidths: widths, borders: borders(noLine),
      margins: {top: verticalPadding, bottom: verticalPadding, left: 180, right: 180},
      rows: [new TableRow({cantSplit: true, children: cells})]
    });
  }

  function table(block) {
    const verticalPadding = block.compact ? 25 : 50;
    const headerSize = block.compact ? 16 : 18;
    const totalSize = block.compact ? 21 : 25;
    const widths = (block.weights || block.headers.map(() => 100 / block.headers.length))
      .map(weight => Math.round(weight * fullWidth / 100));
    const rows = [block.headers, ...block.rows].map((row, index) => new TableRow({
      tableHeader: index === 0, cantSplit: true,
      children: row.map((cell, column) => {
        const {text, description} = typeof cell === 'string' ? {text:cell} : cell;
        const children = [paragraph([run(text, {
          size: block.totals && index ? totalSize : headerSize, bold: index === 0 || block.totals || column === 0,
          color: index ? theme.heading : theme.subtext
        })], {
          alignment: !block.totals && column > 0 ? AlignmentType.RIGHT : AlignmentType.LEFT,
          keepNext: index === 0, spacing: {after: 0}
        })];
        if (description) {
          children.push(paragraph([run(description, {size:17, color:theme.subtext})], {spacing: {before:20, after:0}}));
        }
        return new TableCell({
          width: {size: widths[column], type: WidthType.DXA},
          shading: {fill: block.totals ? theme.table : block.comparison && index === 1 ? theme.table : 'FFFFFF'},
          children
        });
      })
    }));
    return new Table({
      width: {size: fullWidth, type: WidthType.DXA}, columnWidths: widths, rows,
      margins: {top: verticalPadding, bottom: verticalPadding, left: 115, right: 115},
      borders: borders(line)
    });
  }

  function metricsTable(rows) {
    const gap = 160;
    const count = rows[0].length;
    const cardWidth = (fullWidth - (count - 1) * gap) / count;
    const columnWidths = rows[0].flatMap((_, index) => index ? [gap, cardWidth] : [cardWidth]);
    const gapRow = () => new TableRow({
      height: {value: 105, rule: HeightRule.EXACT},
      children: [new TableCell({
        columnSpan: columnWidths.length, children: [paragraph([])]
      })]
    });
    const dataRows = rows.flatMap((metrics, rowIndex) => {
      const cells = metrics.flatMap(({label, value, description, highlighted}, index) => {
        const card = new TableCell({
          width: {size: cardWidth, type: WidthType.DXA},
          margins: {top: 95, bottom: 95, left: 165, right: 165},
          shading: {fill: highlighted ? 'EAF3F7' : 'F7FAFB'},
          verticalAlign: VerticalAlign.TOP, borders: borders(line),
          children: [
            paragraph([run(label, {size: 21, bold: true})], {spacing: {after: 30}}),
            paragraph([run(value, {size: 36, bold: true})], {spacing: {after: 35}}),
            paragraph([run(description, {size: 18, color: theme.subtext})], {spacing: {after: 0}})
          ]
        });
        if (!index) return [card];
        return [new TableCell({width: {size: gap, type: WidthType.DXA}, children: [paragraph([])]}), card];
      });
      const row = new TableRow({cantSplit: true, children: cells});
      return rowIndex ? [gapRow(), row] : [row];
    });
    return new Table({
      width: {size: fullWidth, type: WidthType.DXA}, columnWidths, layout: TableLayoutType.FIXED,
      margins: {left: 0, right: 0}, borders: borders(noLine), rows: dataRows
    });
  }

  const spacer = () => paragraph([], {keepNext: true, spacing: {line: 55, lineRule: 'exact', before: 0, after: 0}});
  const accent = {style: BorderStyle.SINGLE, size: 15, color: theme.accent};

  function compactHeading(children) {
    return new Table({
      width: {size: fullWidth, type: WidthType.DXA}, columnWidths: [fullWidth], borders: borders(noLine),
      margins: {top: 17, bottom: 17, left: 100, right: 100},
      rows: [new TableRow({cantSplit: true, children: [new TableCell({
        children, shading: {fill: theme.section}, borders: {left: accent}
      })]})]
    });
  }

  function ranking(block) {
    const widths = [6460, 3420, 1460, 1460, 1460, 940];
    const totalColumn = widths.length - 1;
    const heading = new TableCell({
      columnSpan: 2, width: {size: widths[0] + widths[1], type: WidthType.DXA},
      shading: {fill: theme.section}, verticalAlign: VerticalAlign.CENTER, borders: {left: accent},
      children: [paragraph([run(block.text, {bold: true, size: 22})], {
        heading: HeadingLevel.HEADING_2, keepNext: true, spacing: {after: 0}
      })]
    });
    const labels = [
      ...ratingTones.map(([tone, name]) => [run('•\u00a0', {color: theme[tone], size: 16}), run(name, {bold: true, size: 16})]),
      [run('Всего', {bold: true, size: 16})]
    ];
    const header = new TableRow({
      tableHeader: true, cantSplit: true, children: [heading, ...labels.map((runs, index) => {
        const column = index + 2;
        return new TableCell({
          width: {size: widths[column], type: WidthType.DXA}, verticalAlign: VerticalAlign.CENTER,
          shading: {fill: column === totalColumn ? theme.totalHeader : theme.section},
          children: [paragraph(runs, {alignment: AlignmentType.CENTER, keepNext: true, spacing: {after: 0}})]
        });
      })]
    });
    const rows = block.rows.map(publisher => {
      const [fill, color] = badgeColors(publisher.platform);
      const values = [
        [run(publisher.name, {bold: true, size: 17}), run('  '),
          run(' ' + publisher.platform + ' ', {color, shading: {fill}, bold: true, size: 16})],
        [png(publisher.bar, barWidth, 7)],
        ...ratingTones.map(([tone]) => [run(number.format(publisher[tone]), {size: 17})]),
        [run(number.format(publisher.total), {bold: true, size: 19})]
      ];
      return new TableRow({cantSplit: true, children: values.map((runs, index) => new TableCell({
        width: {size: widths[index], type: WidthType.DXA}, verticalAlign: VerticalAlign.CENTER,
        ...(index === totalColumn ? {shading: {fill: theme.table}} : {}),
        children: [paragraph(runs, {
          alignment: index >= 2 ? AlignmentType.CENTER : AlignmentType.LEFT, spacing: {after: 0}
        })]
      }))});
    });
    return new Table({
      width: {size: fullWidth, type: WidthType.DXA}, columnWidths: widths, rows: [header, ...rows], layout: TableLayoutType.FIXED,
      margins: {top: 27, bottom: 27, left: 100, right: 100},
      borders: {...borders(noLine), insideHorizontal: line}
    });
  }

  const children = [];
  for (const block of blocks) {
    switch (block.type) {
      case 'hero':
      case 'rink':
        if (block.type === 'rink' || block.pageBreakBefore) {
          children.push(paragraph([], {pageBreakBefore: true, spacing: {line: 22, after: 0}, keepNext: true}));
        }
        children.push(banner(block));
        break;
      case 'section': {
        const heading = paragraph([
          run(block.text, {size: block.compact ? 22 : 25, bold: true}),
          ...(block.period ? [run('   ' + block.period, {size: block.compact ? 16 : 18, color: theme.subtext})] : [])
        ], {
          heading: HeadingLevel.HEADING_2, keepNext: true,
          spacing: block.compact ? {before: 0, after: 0} : {before: 115, after: 35}
        });
        if (block.compact) children.push(spacer(), compactHeading([heading]));
        else children.push(heading);
        break;
      }
      case 'metrics':
        children.push(spacer(), metricsTable(block.rows));
        break;
      case 'chart':
        children.push(paragraph([png(block.dataUrl, block.width, block.height)], {spacing: {after: block.compact ? 12 : 30}}));
        break;
      case 'ranking':
        children.push(spacer(), ranking(block));
        break;
      case 'table':
        children.push(table(block));
        break;
      case 'note':
        children.push(paragraph([run(block.text, {size: block.compact ? 16 : 18, color: theme.subtext})], {
          spacing: block.compact ? {before: 24, after: 13} : {before: 50, after: 25}
        }));
        break;
    }
  }
  const doc = new Document({
    title: documentTitle, creator: 'Лужники',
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
    const compactHero = hero && block.compact;
    const verticalPadding = compactHero ? 6 : block.compact ? 5 : 9;
    const titleSize = hero ? (compactHero ? 17 : 23) : (block.compact ? 15 : 17);
    const stack = [{text: block.text, fontSize: titleSize, bold: true, color: hero ? '#fff' : '#' + theme.heading}];
    if (hero) stack.push(
      {text: block.period, fontSize: compactHero ? 10 : 12, color: '#E2EDF2', margin: [0, compactHero ? 2 : 4, 0, 0]},
      {text: block.generated, color: '#C1D9E3', fontSize: 9, margin: [0, compactHero ? 1 : 3, 0, 0]}
    );
    return {
      layout: {hLineWidth: () => 0, vLineWidth: () => 0, paddingTop: () => verticalPadding, paddingBottom: () => verticalPadding,
        paddingLeft: () => 11, paddingRight: () => 11},
      table: {widths: ['*'], body: [[{...pdfHeadingContent(stack, block.emblem, compactHero ? 36 : 48), fillColor: '#' + (hero ? theme.hero : theme.pale)}]]},
      ...(hero ? {} : {pageBreak: 'before'})
    };
  }

  function compactHeading(text) {
    return {
      layout: {
        hLineWidth: () => 0, vLineWidth: index => index === 0 ? 2 : 0, vLineColor: () => '#' + theme.accent,
        paddingLeft: () => 5, paddingRight: () => 5, paddingTop: () => 1.15, paddingBottom: () => 1.15
      },
      table: {widths: ['*'], body: [[{text, fillColor: '#' + theme.section}]]},
      headlineLevel: 1, margin: [0, 4, 0, 1]
    };
  }

  function ranking(block) {
    const header = [
      {text: block.text, colSpan: 2, bold: true, fontSize: 12, fillColor: '#' + theme.section},
      {},
      ...ratingTones.map(([tone, name]) => ({
        text: [{text: '•\u00a0', color: '#' + theme[tone]}, {text: name}], bold: true,
        fontSize: 8.5, alignment: 'center', margin: [0, 2, 0, 0], fillColor: '#' + theme.section
      })),
      {
        text: 'Всего', bold: true, fontSize: 8.5, alignment: 'center',
        margin: [0, 2, 0, 0], fillColor: '#' + theme.totalHeader
      }
    ];
    const body = [header, ...block.rows.map(publisher => {
      const [fill, color] = badgeColors(publisher.platform);
      return [
        {text: [
          {text: publisher.name, bold: true}, {text: '  '},
          {text: ' ' + publisher.platform + ' ', background: '#' + fill, color: '#' + color, fontSize: 8, bold: true}
        ]},
        {image: publisher.bar, width: barWidth * 0.75, height: 5.25, margin: [0, 3, 0, 0]},
        ...ratingTones.map(([tone]) => ({text: number.format(publisher[tone]), alignment: 'center'})),
        {text: number.format(publisher.total), bold: true, fontSize: 10, alignment: 'center', fillColor: '#' + theme.table}
      ];
    })];
    return {
      margin: [0, 4, 0, 0],
      layout: {
        ...tableLayout, hLineWidth: index => index > 0 && index < body.length ? 0.5 : 0, vLineWidth: () => 0,
        paddingLeft: () => 5, paddingRight: () => 5, paddingTop: () => 0.9, paddingBottom: () => 0.9
      },
      table: {widths: ['*', 176, 62, 62, 62, 44], body, headerRows: 1, keepWithHeaderRows: 1, dontBreakRows: true}
    };
  }

  const content = blocks.map(block => {
    switch (block.type) {
      case 'hero':
      case 'rink':
        return banner(block);
      case 'section': {
        const text = [
          {text: block.text, fontSize: block.compact ? 12 : 14, bold: true},
          ...(block.period ? [{text: '   ' + block.period, fontSize: block.compact ? 8.5 : 9, color: '#' + theme.subtext}] : [])
        ];
        return block.compact ? compactHeading(text) : {text, headlineLevel: 1, margin: [0, 8, 0, 4]};
      }
      case 'chart':
        return {image: block.dataUrl, width: 760, margin: [0, 0, 0, block.compact ? 1 : 3]};
      case 'ranking':
        return ranking(block);
      case 'table': {
        const padding = block.compact ? 2 : 4;
        const body = [block.headers, ...block.rows].map((row, index) => row.map((text, column) => ({
          text, bold: index === 0 || block.totals || column === 0,
          fontSize: block.totals && index ? (block.compact ? 11 : 14) : (block.compact ? 8.5 : 9.5),
          color: '#' + (index ? theme.heading : theme.subtext),
          alignment: !block.totals && column > 0 ? 'right' : 'left',
          fillColor: block.totals || block.comparison && index === 1 ? '#' + theme.table : '#fff'
        })));
        return {layout: {...tableLayout, paddingTop: () => padding, paddingBottom: () => padding}, table: {
          headerRows: 1, keepWithHeaderRows: 1, dontBreakRows: true,
          widths: block.weights ? block.weights.map(weight => weight + '%') : block.headers.map(() => '*'), body
        }};
      }
      case 'note':
        return {
          text: block.text, color: '#' + theme.subtext, fontSize: block.compact ? 8.5 : 9,
          margin: block.compact ? [0, 2, 0, 1] : [0, 4, 0, 1]
        };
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

export async function exportReport(data, format) {
  const report = makeReport(data, await loadReportEmblem());
  return format === 'docx' ? exportWordBlocks(report) : pdf(report);
}
