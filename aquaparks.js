(() => {
  const parks = window.AQUAPARKS || [];
  const page = location.pathname.split('/').pop();
  const root = document.getElementById('aqua-content');
  if (!root) return;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const link = (url,label) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
  const heading = (title,subtitle) => `<div class="page-heading"><div><h1>${title}</h1><p>${subtitle} · 27 ноября 2026</p></div><span>4 в Москве + 1 в Мытищах</span></div>`;
  const links = p => `<div class="aqua-links">${link(p.site,'Сайт')} · ${link(p.prices,'Тарифы')}${p.socials.length ? ' · ' + p.socials.map(([name,url])=>link(url,name)).join(' · ') : ''}</div>`;
  const tariffTable = p => `<div class="table-scroll"><table class="aqua-tariffs"><thead><tr><th>День / покупка</th><th>Длительность</th><th>Взрослый</th><th>Детский</th></tr></thead><tbody>${p.tariffs.map(t=>`<tr>${t.map(x=>`<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const details = p => `<div class="aqua-details"><img class="dialog-photo" src="${esc(p.photo)}" alt="${esc(p.name)}"><p class="photo-source">Фото: ${link(p.site,'официальный сайт')}</p><p class="dialog-kicker">${esc(p.region)}</p><h2 class="dialog-title">${esc(p.name)}</h2><div class="facts-list"><div><dt>Статус</dt><dd>${esc(p.status)}</dd></div><div><dt>Адрес</dt><dd>${esc(p.address)}</dd></div><div><dt>Часы</dt><dd>${esc(p.hours)}</dd></div><div><dt>Состав</dt><dd>${esc(p.features)}</dd></div><div><dt>Детский тариф</dt><dd>${esc(p.childRule)}</dd></div></div><section class="dialog-detail"><h4>Все тарифы</h4>${tariffTable(p)}</section><section class="dialog-detail"><h4>Официальные ссылки</h4><div class="dialog-actions">${link(p.site,'Сайт')}${link(p.prices,'Тарифы')}${p.socials.map(([name,url])=>link(url,name)).join('')}</div></section></div>`;
  function setupCatalog() {
    root.innerHTML = heading('Каталог аквакомплексов','Москва и ближайший конкурент · официальные данные') + `<section class="catalog" aria-label="Список аквакомплексов"><div class="filters"><label class="searchbox"><span class="sr-only">Поиск</span><input type="search" id="aqua-search" placeholder="Название или адрес"></label><label class="sort-label">Порядок <select id="aqua-sort"><option value="catalog">По каталогу</option><option value="name">По названию</option></select></label></div><div class="catalog-meta"><span id="aqua-result-count" aria-live="polite"></span><span>Данные операторов · 27 ноября 2026</span></div><div class="cards" id="aqua-cards"></div><p class="empty" id="aqua-empty" hidden>Ничего не найдено.</p></section><dialog id="aqua-dialog"><button class="close" type="button" aria-label="Закрыть">×</button><div id="aqua-dialog-content"></div></dialog>`;
    const cards = document.getElementById('aqua-cards'), dialog = document.getElementById('aqua-dialog');
    const render = () => {
      const q = document.getElementById('aqua-search').value.trim().toLocaleLowerCase('ru');
      const items=parks.filter(p=>`${p.name} ${p.address} ${p.region}`.toLocaleLowerCase('ru').includes(q));
      if(document.getElementById('aqua-sort').value==='name')items.sort((a,b)=>a.name.localeCompare(b.name,'ru'));
      cards.innerHTML = items.map(p=>`<article class="card"><div class="card-visual"><img src="${esc(p.photo)}" alt="${esc(p.name)}" loading="lazy"><span class="photo-credit">Фото организатора</span></div><div class="card-body"><span class="card-location">${esc(p.region)} · ${esc(p.address)}</span><h2>${esc(p.name)}</h2><p class="card-status-text">${esc(p.status)}</p><p class="card-desc">${esc(p.features)}</p><div class="card-bottom"><div class="price"><small>${p.id==='fantasy' ? 'На сайте (закрыт)' : 'Взрослый'} · ${esc(p.tariffs[0][1].toLowerCase())}</small><strong>${esc(p.tariffs[0][2])}</strong></div><div class="date"><small>Часы</small>${esc(p.hours)}</div></div><button class="card-link" type="button" data-id="${esc(p.id)}">Все сведения и источники</button></div></article>`).join('');
      cards.querySelectorAll('img').forEach(img=>img.addEventListener('error',()=>{const box=img.closest('.card-visual');box.classList.add('missing-photo');box.textContent='Фото недоступно'}));
      document.getElementById('aqua-result-count').textContent=`Показано: ${items.length} из ${parks.length}`;
      document.getElementById('aqua-empty').hidden=items.length!==0;
    };
    document.getElementById('aqua-search').addEventListener('input',render);document.getElementById('aqua-sort').addEventListener('change',render);render();
    cards.addEventListener('click',e=>{const btn=e.target.closest('[data-id]'); if(!btn)return; const p=parks.find(x=>x.id===btn.dataset.id);document.getElementById('aqua-dialog-content').innerHTML=details(p);document.querySelector('#aqua-dialog-content .dialog-photo')?.addEventListener('error',e=>{e.target.hidden=true});dialog.showModal()});
    dialog.querySelector('.close').onclick=()=>dialog.close(); dialog.onclick=e=>{if(e.target===dialog)dialog.close()};
  }
  function setupAnalysis() {
    root.innerHTML = heading('Сравнение аквакомплексов','Тарифы и условия · официальные сайты') + `<label class="searchbox aqua-search"><span class="sr-only">Поиск</span><input type="search" id="aqua-search" placeholder="Найти аквапарк"></label><div class="table-scroll"><table class="market-table aqua-compare"><thead><tr><th>Аквапарк</th><th>Статус</th><th>Будни · взрослый</th><th>Выходные · взрослый</th><th>Детский тариф</th><th>Часы</th><th>Состав / особенности</th><th>Источники</th></tr></thead><tbody id="aqua-rows"></tbody></table></div><p class="table-note">Тарифы разных парков имеют разную продолжительность. Полный перечень тарифов раскрывается в строке каждого парка.</p>`;
    const rows=document.getElementById('aqua-rows');
    const render=()=>{const q=document.getElementById('aqua-search').value.trim().toLocaleLowerCase('ru');rows.innerHTML=parks.filter(p=>`${p.name} ${p.region}`.toLocaleLowerCase('ru').includes(q)).map(p=>{const wd=p.tariffs[p.compare[0]],we=p.tariffs[p.compare[1]];return `<tr><th><strong>${esc(p.name)}</strong><small>${esc(p.region)} · ${esc(p.address)}</small></th><td>${esc(p.status)}</td><td>${esc(wd[2])}<small>${esc(wd[1])} · ${esc(wd[0])}</small></td><td>${esc(we[2])}<small>${esc(we[1])} · ${esc(we[0])}</small></td><td>${esc(p.childRule)}</td><td>${esc(p.hours)}</td><td>${esc(p.features)}</td><td>${link(p.prices,'Тарифы')}<br>${link(p.site,'Официальный сайт')}</td></tr><tr class="aqua-full-row"><td colspan="8"><details><summary>Все тарифы · ${esc(p.name)}</summary>${tariffTable(p)}</details></td></tr>`}).join('')};document.getElementById('aqua-search').addEventListener('input',render);render();
  }
  function setupMap() {
    root.innerHTML=heading('Аквакомплексы на карте','Адреса площадок · официальные сайты')+`<div class="aqua-map-layout"><div id="aqua-map" role="region" aria-label="Карта аквапарков Москвы"></div><div class="aqua-map-list">${parks.map(p=>`<button type="button" data-id="${p.id}"><strong>${esc(p.name)}</strong><span>${esc(p.region)} · ${esc(p.address)}</span></button>`).join('')}</div></div><p class="table-note">Карта — ${link('https://evamaps.ru/','EvaMaps')} (серверы в России); данные карты — ${link('https://www.openstreetmap.org/copyright','OpenStreetMap')}. Координаты обозначают площадки приблизительно.</p>`;
    const map=VenueMap.create('aqua-map',[55.72,37.63],10);
    if(!map)return;
    const markers=new Map();
    for(const p of parks)markers.set(p.id,VenueMap.addPoint(map,p.coords,{title:p.name,lines:[p.address],href:p.site,color:'#355fb8'}));
    document.querySelector('.aqua-map-list').onclick=e=>{const btn=e.target.closest('[data-id]');if(!btn)return;const p=parks.find(x=>x.id===btn.dataset.id);VenueMap.focus(map,markers.get(p.id))};
  }
  function setupPromotions() {
    const promos=window.AQUAPARK_PROMOTIONS||[];
    root.innerHTML=heading('Акции аквакомплексов','Опубликованные предложения · официальные сайты')+`<div class="table-scroll"><table class="promo-table"><thead><tr><th>Аквапарк</th><th>Акция</th><th>Период</th><th>Статус</th><th>Условия</th><th>Источник</th></tr></thead><tbody>${promos.map(x=>`<tr><th>${esc(x.park)}</th><td>${esc(x.name)}</td><td>${esc(x.period)}</td><td>${esc(x.status)}</td><td>${esc(x.details)}</td><td>${link(x.url,'Официальная страница')}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function setupReviews() {
    const directory = document.getElementById('aqua-review-directory');
    if (!directory) return;
    directory.innerHTML = `<h2 class="aqua-section-title">Другие аквакомплексы</h2><div class="rink-reviews-list">${parks.slice(1).map(p=>`<div class="aqua-review-row"><div><strong>${esc(p.name)}</strong><small>${esc(p.region)} · ${esc(p.address)}</small></div><button type="button" data-id="${p.id}">Открыть</button></div>`).join('')}</div><dialog id="aqua-dialog" class="aqua-dialog"><button class="close" type="button" aria-label="Закрыть">×</button><div id="aqua-dialog-content"></div></dialog>`;
    const dialog=document.getElementById('aqua-dialog');document.querySelector('.rink-reviews-list').onclick=e=>{const btn=e.target.closest('[data-id]');if(!btn)return;const p=parks.find(x=>x.id===btn.dataset.id);document.getElementById('aqua-dialog-content').innerHTML=`<h2>${esc(p.name)}</h2><p>${esc(p.address)}</p><iframe class="reviews-widget" title="Отзывы: ${esc(p.name)}" src="https://yandex.ru/maps-reviews-widget/${p.yandex}?comments" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>`;dialog.showModal()};dialog.querySelector('.close').onclick=()=>dialog.close();dialog.onclick=e=>{if(e.target===dialog)dialog.close()};
  }
  ({'aquaparks.html':setupCatalog,'aquaparks-analysis.html':setupAnalysis,'aquaparks-map.html':setupMap,'aquaparks-promotions.html':setupPromotions,'aquaparks-reviews.html':setupReviews})[page]?.();
})();
