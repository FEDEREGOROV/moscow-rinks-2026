(() => {
  const root = document.querySelector('[data-regional-catalog]');
  if (!root) return;

  const kind = root.dataset.regionalCatalog;
  const titles = {
    rinks: 'Катки и ледовые арены России',
    aquaparks: 'Аквапарки России',
    arenas: 'Стадионы и арены России',
    tennis: 'Теннисные центры и корты России'
  };
  const pageSize = 24;
  const collator = new Intl.Collator('ru');
  const format = new Intl.NumberFormat('ru');
  const fold = value => String(value || '').toLocaleLowerCase('ru').replaceAll('ё', 'е');
  let rows = [];
  let page = 0;
  let loading = false;
  let loaded = false;

  const local = document.createElement('div');
  local.append(...root.childNodes);

  const scope = document.createElement('nav');
  scope.className = 'regional-scope';
  scope.setAttribute('aria-label', 'География каталога');
  scope.innerHTML = '<a href="#moscow">Москва и область</a><a href="#russia">Вся Россия</a>';
  const [moscowLink, russiaLink] = scope.querySelectorAll('a');

  const national = document.createElement('section');
  national.className = 'regional-catalog';
  national.setAttribute('aria-labelledby', 'regional-title');
  national.innerHTML = `
    <div class="page-heading">
      <div><h1 id="regional-title"></h1></div>
    </div>
    <div class="regional-controls">
      <label>Поиск<input type="search" data-regional-search placeholder="Название, город или адрес"></label>
      <label>Регион<select data-regional-region><option value="">Все регионы</option></select></label>
      <label>Город или посёлок<select data-regional-city><option value="">Все населённые пункты</option></select></label>
    </div>
    <p class="regional-status" role="status"></p>
    <button class="regional-button" type="button" data-regional-retry hidden>Повторить загрузку</button>
    <ul class="regional-cards" aria-label="Объекты"></ul>
    <nav class="regional-pagination" aria-label="Страницы каталога" hidden>
      <button class="regional-button" type="button" data-regional-prev>Назад</button>
      <span></span>
      <button class="regional-button" type="button" data-regional-next>Дальше</button>
    </nav>
    <p class="regional-credits"></p>
  `;
  root.append(scope, local, national);

  const heading = national.querySelector('h1');
  heading.textContent = titles[kind];
  heading.tabIndex = -1;
  const search = national.querySelector('[data-regional-search]');
  const region = national.querySelector('[data-regional-region]');
  const city = national.querySelector('[data-regional-city]');
  const retry = national.querySelector('[data-regional-retry]');
  const status = national.querySelector('.regional-status');
  const cards = national.querySelector('.regional-cards');
  const pagination = national.querySelector('.regional-pagination');
  const pageLabel = pagination.querySelector('span');
  const previous = pagination.querySelector('[data-regional-prev]');
  const next = pagination.querySelector('[data-regional-next]');
  const credits = national.querySelector('.regional-credits');

  function optionList(select, values) {
    const saved = select.value;
    const choices = [...new Set(values.filter(Boolean))].sort(collator.compare);
    select.replaceChildren(select.options[0], ...choices.map(value => new Option(value, value)));
    select.value = choices.includes(saved) ? saved : '';
  }

  function updateCities() {
    const relevant = region.value ? rows.filter(row => row.region === region.value) : rows;
    optionList(city, relevant.map(row => row.city));
  }

  function link(label, url) {
    const element = document.createElement('a');
    element.textContent = label;
    element.href = url;
    element.target = '_blank';
    element.rel = 'noopener noreferrer';
    return element;
  }

  function card(row, sources) {
    const item = document.createElement('li');
    const name = document.createElement('h2');
    name.textContent = row.name;
    const place = document.createElement('p');
    place.className = 'regional-place';
    place.textContent = [...new Set([row.city, row.region].filter(Boolean))].join(' · ');
    item.append(name, place);
    if (row.address) {
      const address = document.createElement('p');
      address.className = 'regional-address';
      address.textContent = row.address;
      item.append(address);
    }

    const actions = document.createElement('div');
    actions.className = 'regional-links';
    const query = [...new Set([row.region, row.city, row.address || row.name].filter(Boolean))].join(', ');
    actions.append(link('Найти на карте', `https://yandex.ru/maps/?text=${encodeURIComponent(query)}`));
    if (row.url) {
      actions.append(link(row.source === 'operator' ? 'Сайт аквапарка' : 'Источник', row.url));
    } else if (sources[row.source]) {
      actions.append(link(sources[row.source].label, sources[row.source].url));
    }
    item.append(actions);
    return item;
  }

  let sources = {};
  function render() {
    const tokens = fold(search.value).trim().split(/\s+/).filter(Boolean);
    const matches = rows.filter(row =>
      (!region.value || row.region === region.value) &&
      (!city.value || row.city === city.value) &&
      tokens.every(token => row.searchText.includes(token))
    );
    const pages = Math.ceil(matches.length / pageSize);
    page = Math.max(0, Math.min(page, pages - 1));
    const offset = page * pageSize;
    cards.replaceChildren(...matches.slice(offset, offset + pageSize).map(row => card(row, sources)));
    status.textContent = matches.length
      ? `Найдено ${format.format(matches.length)} из ${format.format(rows.length)}`
      : 'По этим условиям ничего не найдено.';
    pagination.hidden = pages <= 1;
    pageLabel.textContent = `Страница ${page + 1} из ${pages}`;
    previous.disabled = page === 0;
    next.disabled = page + 1 >= pages;
  }

  async function load() {
    if (loaded || loading) return;
    loading = true;
    retry.hidden = true;
    status.textContent = 'Загружаем каталог…';
    try {
      const response = await fetch('regional-catalog-data.json', { cache: 'no-cache' });
      if (!response.ok) throw new Error('Regional catalogue unavailable');
      const dataset = await response.json();
      sources = dataset.sources;
      rows = dataset.listings[kind].map(row => ({
        ...row,
        searchText: fold([row.name, row.city, row.region, row.address].join(' '))
      }));
      optionList(region, rows.map(row => row.region));
      updateCities();
      const activeSources = [...new Set(rows.map(row => row.source))]
        .filter(key => key !== 'operator' && sources[key]);
      const sourceLabels = activeSources.map(key => link(sources[key].label, sources[key].url));
      if (rows.some(row => row.url)) sourceLabels.push('сайты площадок и местные источники');
      credits.append('Данные · ', ...sourceLabels.flatMap((item, index) => index ? [', ', item] : [item]));
      if (sources.geography) {
        credits.append(' · География ', link(sources.geography.label, sources.geography.url));
      }
      if (dataset.assembledOn) {
        const checkedAt = new Date(`${dataset.assembledOn}T12:00:00Z`);
        credits.append(` · Собрано ${new Intl.DateTimeFormat('ru', { dateStyle: 'long', timeZone: 'Europe/Moscow' }).format(checkedAt)}`);
      }
      credits.append(' · Условия посещения уточняйте у площадки.');
      loaded = true;
      render();
    } catch {
      status.textContent = 'Каталог временно недоступен.';
      retry.hidden = false;
    } finally {
      loading = false;
    }
  }

  function switchScope() {
    const showRussia = location.hash === '#russia';
    local.hidden = showRussia;
    national.hidden = !showRussia;
    const active = showRussia ? russiaLink : moscowLink;
    const inactive = showRussia ? moscowLink : russiaLink;
    active.setAttribute('aria-current', 'location');
    inactive.removeAttribute('aria-current');
    for (const section of document.querySelectorAll('.primary-sections a')) {
      if (/^(rinks|aquaparks|bsa|tennis)\.html(?:#russia)?$/.test(section.getAttribute('href'))) {
        section.hash = showRussia ? 'russia' : '';
      }
    }
    if (showRussia) load();
  }

  function resetPage() {
    if (!loaded) return;
    page = 0;
    render();
  }
  function turnPage(amount) {
    page += amount;
    render();
    status.scrollIntoView({ block: 'nearest' });
  }
  search.addEventListener('input', resetPage);
  region.addEventListener('change', () => { updateCities(); resetPage(); });
  city.addEventListener('change', resetPage);
  previous.addEventListener('click', () => turnPage(-1));
  next.addEventListener('click', () => turnPage(1));
  retry.addEventListener('click', load);
  document.querySelector('.skip')?.addEventListener('click', event => {
    if (national.hidden) return;
    event.preventDefault();
    heading.focus();
  });
  window.addEventListener('hashchange', switchScope);
  document.addEventListener('DOMContentLoaded', switchScope, { once: true });
  switchScope();
})();
