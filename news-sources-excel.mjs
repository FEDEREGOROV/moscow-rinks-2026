import {Zip, ZipDeflate, ZipPassThrough, strToU8} from './vendor/spreadsheet/fflate-0.8.2.mjs';

const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const sheetNamespace = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const documentRelations = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRelations = 'http://schemas.openxmlformats.org/package/2006/relationships';
const columns = [
  ['Источник', 46],
  ['Площадка', 21],
  ['Адрес', 62],
  ['Статус', 25],
  ['Прочитано записей', 22],
  ['Последняя проверка (МСК)', 29],
  ['Последняя публикация (МСК)', 32],
  ['Причина', 38]
];

const files = [
  ['[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/>
    <Override PartName="/xl/workbook.xml" ContentType="${mime}.main+xml"/>
    <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
    <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  </Types>`],
  ['_rels/.rels', `<Relationships xmlns="${packageRelations}">
    <Relationship Id="rId1" Type="${documentRelations}/officeDocument" Target="xl/workbook.xml"/>
  </Relationships>`],
  ['xl/workbook.xml', `<workbook xmlns="${sheetNamespace}" xmlns:r="${documentRelations}">
    <sheets><sheet name="Источники" sheetId="1" r:id="rId1"/></sheets>
  </workbook>`],
  ['xl/_rels/workbook.xml.rels', `<Relationships xmlns="${packageRelations}">
    <Relationship Id="rId1" Type="${documentRelations}/worksheet" Target="worksheets/sheet1.xml"/>
    <Relationship Id="rId2" Type="${documentRelations}/styles" Target="styles.xml"/>
  </Relationships>`],
  ['xl/styles.xml', `<styleSheet xmlns="${sheetNamespace}">
    <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
    <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
      <fill><patternFill patternType="solid"><fgColor rgb="FFEAF1F5"/><bgColor indexed="64"/></patternFill></fill></fills>
    <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
    <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
    <cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
      <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>
    <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
  </styleSheet>`]
];

function cellText(value) {
  return String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/_(?=x[0-9a-f]{4}_)/gi, '_x005F_')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function sheetRow(index, values) {
  const cells = values.map((value, column) => {
    if (value == null || value === '') return '';
    const ref = String.fromCharCode(65 + column) + index;
    if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${ref}"><v>${value}</v></c>`;
    const style = index === 1 ? ' s="1"' : '';
    return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${cellText(value)}</t></is></c>`;
  });
  return `<row r="${index}">${cells.join('')}</row>`;
}

export async function makeSourcesWorkbook(sources, valuesForSource) {
  const range = `A1:H${sources.length + 1}`;
  const chunks = [];
  let zipError;
  const archive = new Zip((error, chunk) => {
    if (error) zipError = error;
    else chunks.push(chunk);
  });
  for (const [path, content] of files) {
    const entry = new ZipPassThrough(path);
    archive.add(entry);
    entry.push(strToU8(xml + content), true);
  }
  const sheet = new ZipDeflate('xl/worksheets/sheet1.xml', {level: 4});
  archive.add(sheet);
  const widths = columns.map(([, width], index) =>
    `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`
  ).join('');
  sheet.push(strToU8(`${xml}<worksheet xmlns="${sheetNamespace}">
    <dimension ref="${range}"/>
    <sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
    <cols>${widths}</cols><sheetData>${sheetRow(1, columns.map(([title]) => title))}`));
  const batchSize = 1000;
  for (let start = 0; start < sources.length; start += batchSize) {
    const rows = sources.slice(start, start + batchSize);
    sheet.push(strToU8(rows.map((source, offset) => sheetRow(start + offset + 2, valuesForSource(source))).join('')));
    await new Promise(resolve => setTimeout(resolve, 0));
    if (zipError) throw zipError;
  }
  sheet.push(strToU8(`</sheetData><autoFilter ref="${range}"/></worksheet>`), true);
  archive.end();
  if (zipError) throw zipError;
  return new Blob(chunks, {type: mime});
}
