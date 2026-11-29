(() => {
  let snapshot = null;
  let loadFailed = false;
  const date = value => value ? new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  }).format(new Date(value)) + ' МСК' : '—';
  const sourceFor = name => Object.values(snapshot?.sources || {}).find(source =>
    Array.isArray(source.venues) && source.venues.includes(name));
  const presentation = source => {
    if (!snapshot && !loadFailed) return null;
    if (!snapshot) return {kind: 'unknown', label: 'Статус проверки недоступен'};
    if (!source) return {kind: 'unmonitored', label: 'Автопроверка не настроена'};
    const label = {ok: 'Источник прочитан', no_data: 'Нет извлекаемых данных', error: 'Ошибка доступа к источнику'}[source.status] || 'Статус неизвестен';
    return {kind: source.status, label, source};
  };
  const add = (name, anchor, detail = false) => {
    if (!name || !anchor) return;
    const info = presentation(sourceFor(name));
    if (!info) return;
    const marker = `source-health-${detail ? 'detail' : 'summary'}`;
    const host = anchor.tagName === 'TH' ? anchor : anchor.parentElement;
    let element = host.querySelector(`:scope > .${marker}`);
    if (!element) {
      element = document.createElement(detail ? 'section' : 'p');
      element.className = marker;
      if (anchor.tagName === 'TH') anchor.append(element);
      else anchor.after(element);
    }
    const version = `${snapshot?.generatedAt || 'failed'}:${info.kind}:${name}`;
    if (element.dataset.version === version) return;
    element.dataset.version = version;
    element.dataset.status = info.kind;
    element.replaceChildren();
    if (detail) {
      const heading = document.createElement('h4');
      heading.textContent = 'Проверка официального источника';
      element.append(heading);
    }
    const state = document.createElement('strong');
    state.textContent = info.label;
    element.append(state);
    if (info.source) {
      const checked = document.createElement('span');
      checked.textContent = ` · проверен ${date(info.source.checkedAt)}`;
      element.append(checked);
      if (detail) {
        const lastSuccess = document.createElement('p');
        lastSuccess.textContent = `Последнее успешное чтение: ${date(info.source.lastSuccessAt)}`;
        element.append(lastSuccess);
        if (info.source.error) {
          const error = document.createElement('p');
          error.textContent = `Причина: ${info.source.error}`;
          element.append(error);
        }
      }
    }
    if (detail) {
      const note = document.createElement('p');
      note.textContent = 'Статус чтения источника не подтверждает, что тарифы каталога уже обновлены.';
      element.append(note);
    }
  };
  const enhance = () => {
    document.querySelectorAll('#cards article.card, #aqua-cards article.card, #bsa-cards article.card, #tennis-cards article.card').forEach(card => {
      const heading = card.querySelector('h2');
      add(heading?.textContent.trim(), heading);
    });
    document.querySelectorAll('#market-rows > tr.market-row, #aqua-rows > tr:not(.aqua-full-row), .bsa-compare tbody > tr, .tennis-compare tbody > tr').forEach(row => {
      const heading = row.querySelector(':scope > th');
      const name = heading?.querySelector(':scope > strong')?.textContent.trim() || heading?.firstChild?.textContent.trim();
      add(name, heading);
    });
    document.querySelectorAll('#details-content, #aqua-dialog-content, #bsa-catalog-content, #tennis-catalog-content').forEach(container => {
      const heading = container.querySelector('h2.dialog-title');
      add(heading?.textContent.trim(), heading, true);
    });
  };
  document.addEventListener('DOMContentLoaded', async () => {
    const roots = ['cards', 'market-rows', 'aqua-content', 'bsa-content', 'tennis-content', 'details-content', 'comparison']
      .map(id => document.getElementById(id)).filter(Boolean);
    if (!roots.length) return;
    const observer = new MutationObserver(enhance);
    roots.forEach(root => observer.observe(root, {childList: true, subtree: true}));
    try {
      const response = await fetch(`updates-data.json?t=${Date.now()}`, {cache: 'no-store'});
      if (!response.ok) throw Error(`HTTP ${response.status}`);
      snapshot = await response.json();
    } catch {
      loadFailed = true;
    }
    enhance();
  });
})();
