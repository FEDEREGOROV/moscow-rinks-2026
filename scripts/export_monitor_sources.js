// The catalog remains the source of truth for monitored official URLs.
const fs = require('node:fs');
const vm = require('node:vm');

const sections = [
  ['rinks-data.js', 'rinks', 'Катки'],
  ['aquaparks-data.js', 'window.AQUAPARKS', 'Аквакомплексы'],
  ['bsa-data.js', 'window.MOSCOW_ARENAS', 'Арены'],
  ['tennis-data.js', 'window.MOSCOW_TENNIS', 'Теннис']
];
const sources = new Map();
const venues = [];
const archived = url => /prilozhenie-katok-led-2025\.pdf/i.test(url)
  || /\/upload\/shared\/projects\/.*\.pdf/i.test(url)
  || url === 'https://t.me/mskseasons/7485';

function add(url, section, venue, role) {
  if (!url || !/^https:\/\//.test(url) || archived(url)) return false;
  if (!sources.has(url)) sources.set(url, {url, sections: [], venues: [], roles: []});
  const source = sources.get(url);
  if (!source.sections.includes(section)) source.sections.push(section);
  if (!source.venues.includes(venue)) source.venues.push(venue);
  if (!source.roles.includes(role)) source.roles.push(role);
  return true;
}

for (const [file, expression, section] of sections) {
  const context = {window: {}};
  vm.runInNewContext(`${fs.readFileSync(file, 'utf8')}\n;globalThis.monitorItems=${expression}`, context, {filename: file});
  for (const item of context.monitorItems) {
    let count = 0;
    for (const [field, role] of [['source', 'Основной источник'], ['site', 'Сайт'], ['prices', 'Тарифы'], ['price', 'Прайс'], ['service', 'Услуги']]) {
      if (add(item[field], section, item.name, role)) count++;
    }
    for (const [role, url] of item.moreSources || []) {
      if (add(url, section, item.name, role)) count++;
    }
    venues.push({name: item.name, section, monitored: count > 0});
  }
}

// These are official promotion indexes, not individual expired offers.
for (const [url, section, venue] of [
  ['https://more-on.ru/promotions/', 'Аквакомплексы', 'Аквапарк «Мореон»'],
  ['https://fpark.ru/sales/', 'Аквакомплексы', 'Аквапарк «Фэнтази»'],
  ['https://kva-kva.ru/actions/', 'Аквакомплексы', '«Ква-Ква парк»'],
  ['https://aqua.luzhniki.ru/news/promo/', 'Аквакомплексы', 'Аквакомплекс «Лужники»']
]) add(url, section, venue, 'Акции');

process.stdout.write(JSON.stringify({venues, sources: [...sources.values()]}, null, 2));
