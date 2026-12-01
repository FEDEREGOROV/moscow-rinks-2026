(() => {
  const page = location.pathname.split('/').pop();
  const section = page === 'promotions.html' ? 'rinks'
    : page === 'aquaparks-promotions.html' ? 'aquaparks'
    : page === 'bsa-promotions.html' ? 'bsa'
    : page === 'tennis-promotions.html' ? 'tennis' : null;
  if (!section) return;

  const root = document.querySelector('main');
  const escape = value => String(value ?? '').replace(/[&<>"']/g, character =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
  const labels = {
    'on-page': 'На официальной странице',
    expired: 'Указанный срок истёк',
    unconfirmed: 'Ожидает повторной проверки',
    unavailable: 'Источник временно недоступен',
    removed: 'Снято с опубликованной страницы'
  };

  function render(snapshot) {
    const items = (snapshot.items || []).filter(entry => entry.section === section);
    const priority = (a, b) => Number(!a.venue.includes('Лужники')) - Number(!b.venue.includes('Лужники'))
      || a.venue.localeCompare(b.venue, 'ru') || a.title.localeCompare(b.title, 'ru');
    const current = items.filter(entry => entry.state === 'on-page' || entry.state === 'unconfirmed' || entry.state === 'unavailable').sort(priority);
    const history = items.filter(entry => entry.state === 'expired' || entry.state === 'removed').sort(priority);
    const sources = (snapshot.sources || []).filter(source => source.section === section);
    const checkedSources = sources.filter(source => source.status === 'checked').length;
    const unavailable = sources.filter(source => source.status !== 'checked');
    const checked = snapshot.checkedAt ? new Date(snapshot.checkedAt).toLocaleString('ru-RU', {
      timeZone: 'Europe/Moscow', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit'
    }) : 'неизвестно';
    const block = document.createElement('section');
    block.className = 'promo-auto';
    block.setAttribute('aria-label', 'Автоматически проверенные акции');
    const row = entry => `<tr><th scope="row">${escape(entry.venue)}</th><td><strong>${escape(entry.title)}</strong></td><td>${escape(entry.details)}</td><td>${escape(labels[entry.state] || entry.state)}${entry.expiresOn ? `<small>До ${escape(entry.expiresOn)}</small>` : '<small>Срок уточняйте в источнике</small>'}</td><td><a href="${escape(entry.source)}" target="_blank" rel="noopener noreferrer">Официальный источник</a></td></tr>`;
    const table = entries => `<div class="table-scroll"><table class="promo-table"><thead><tr><th>Объект</th><th>Предложение</th><th>Опубликованные условия</th><th>Статус проверки</th><th>Источник</th></tr></thead><tbody>${entries.map(row).join('')}</tbody></table></div>`;
    block.innerHTML = `<div class="promo-auto-heading"><div><h2>Публикации с официальных сайтов</h2><p>Автоматическая проверка: ${escape(checked)} · источники: ${checkedSources} из ${sources.length} · ${current.length} записей. Условия без даты окончания требуют проверки перед использованием.</p>${unavailable.length ? `<p>Временно недоступны: ${unavailable.map(source => escape(source.venue)).join(', ')}.</p>` : ''}</div></div>${current.length ? table(current) : '<p class="table-note">Новых опубликованных предложений пока не найдено.</p>'}${history.length ? `<details class="promo-auto-history"><summary>Завершённые и снятые предложения · ${history.length}</summary>${table(history)}</details>` : ''}`;
    const heading = root.querySelector('.page-heading');
    const subtitle = heading?.querySelector('p');
    if (subtitle) subtitle.textContent = 'Официальные публикации и история условий';
    const count = document.getElementById('promo-total');
    if (count) count.textContent = `${current.length} публикаций`;
    heading?.after(block);
    const original = block.nextElementSibling;
    if (original) {
      const archive = document.createElement('details');
      archive.className = 'promo-original-archive';
      archive.innerHTML = '<summary>Исходная подборка акций и льгот (на дату ручной сверки)</summary>';
      while (block.nextElementSibling) archive.append(block.nextElementSibling);
      block.after(archive);
      archive.open = current.length === 0;
    }
  }

  fetch('promotions-live.json', {cache: 'no-store'})
    .then(response => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json(); })
    .then(render)
    .catch(() => {
      const note = document.createElement('p');
      note.className = 'table-note';
      note.textContent = 'Автоматическая проверка акций сейчас недоступна. Ниже — последняя сохранённая подборка.';
      root.querySelector('.page-heading')?.after(note);
    });
})();
