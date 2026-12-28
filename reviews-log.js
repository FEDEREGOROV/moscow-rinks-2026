(() => {
  const repository = 'FEDEREGOROV/moscow-rinks-2026';
  const workflow = 'update-rink-reviews.yml';
  const actions = `https://github.com/${repository}/actions/workflows/${workflow}`;
  const api = `https://api.github.com/repos/${repository}/actions/workflows/${workflow}/runs?branch=main&per_page=8`;
  const storage = 'luzhniki-review-refresh-history';
  const dates = new Intl.DateTimeFormat('ru-RU', {
    timeZone:'Europe/Moscow', dateStyle:'short', timeStyle:'short'
  });
  const numbers = new Intl.NumberFormat('ru-RU');
  const sources = {
    yandex:'Яндекс Карты · тексты отзывов', '2gis':'2ГИС · тексты отзывов',
    afisha:'Яндекс Афиша', otzovik:'Отзовик',
    yandexCounter:'Яндекс Карты · счётчик', yandexBackfill:'Яндекс Карты · дополнительная выборка'
  };
  const labels = {
    ok:'Успешно', partial:'Загружена часть архива', error:'Ошибка проверки', not_configured:'Источник не подключён',
    success:'Успешно', failure:'Завершён с ошибкой', cancelled:'Отменён', timed_out:'Истекло время',
    queued:'В очереди', requested:'В очереди', waiting:'Ожидает', pending:'Ожидает',
    in_progress:'Выполняется', completed:'Завершён'
  };

  function element(tag, value) {
    const node = document.createElement(tag);
    if (value) node.textContent = value;
    return node;
  }

  function item(title, timestamp, detail = '', error = false) {
    const row = element('li');
    if (error) row.classList.add('is-error');
    row.append(element('strong', title));
    const time = Date.parse(timestamp);
    if (Number.isFinite(time)) row.append(element('time', dates.format(time) + ' МСК'));
    if (detail) row.append(element('span', detail));
    return row;
  }

  function manualHistory() {
    try { return JSON.parse(localStorage.getItem(storage) || sessionStorage.getItem(storage)) || []; }
    catch { return []; }
  }

  window.createReviewLogs = (refresh, selection) => {
    const snapshots = new Map();
    const button = element('button', 'Логи');
    button.type = 'button';
    button.className = 'news-button';
    button.setAttribute('aria-haspopup','dialog');
    button.setAttribute('aria-controls','reviews-logs');
    refresh.after(button);
    const dialog = element('dialog');
    dialog.id = 'reviews-logs';
    dialog.className = 'news-logs';
    dialog.setAttribute('aria-labelledby','reviews-logs-title');
    dialog.innerHTML = `
      <header class="news-logs-header">
        <h2 id="reviews-logs-title">Логи обновления отзывов</h2>
        <form method="dialog"><button class="news-button" autofocus>Закрыть</button></form>
      </header>
      <section class="news-log-section"><h3>Последние успешные проверки</h3><ul class="news-log-list"></ul></section>
      <section class="news-log-section"><h3>История проверок по объектам</h3><p></p><ul class="news-log-list"></ul></section>
      <section class="news-log-section">
        <div class="news-log-section-heading"><h3>Запуски сборщика</h3><a href="${actions}" target="_blank" rel="noopener noreferrer">Все запуски</a></div>
        <p>Запуски для всех объектов. Автосбор запланирован на 19:00 МСК.</p><p role="status"></p><ul class="news-log-list"></ul>
      </section>
      <section class="news-log-section"><h3>Ручные проверки в этом браузере</h3><p></p><ul class="news-log-list"></ul></section>`;
    refresh.closest('.reviews-hub').append(dialog);
    const [latest, history, runs, manual] = dialog.querySelectorAll('ul');
    const [historyStatus, runsStatus, manualStatus] = [
      history.previousElementSibling, runs.previousElementSibling, manual.previousElementSibling
    ];

    function render() {
      const targets = selection();
      const last = [];
      const events = [];
      for (const {id, label} of targets) {
        const snapshot = snapshots.get(id);
        const checks = {
          yandex:snapshot?.sources?.yandex?.checkedAt, '2gis':snapshot?.sources?.['2gis']?.checkedAt,
          yandexCounter:snapshot?.yandexWidget?.checkedAt
        };
        for (const source of ['afisha', 'otzovik']) {
          if (snapshot?.sources?.[source]) checks[source] = snapshot.sources[source].checkedAt;
        }
        for (const [source, checkedAt] of Object.entries(checks)) {
          last.push(item(`${label} · ${sources[source]}`, checkedAt, checkedAt ? '' : 'Данных пока нет'));
        }
        for (const check of (snapshot?.updateHistory || []).flat()) {
          if (!Object.hasOwn(sources, check.source) || !Number.isFinite(Date.parse(check.checkedAt))) continue;
          events.push({...check, label});
        }
      }
      latest.replaceChildren(...last);
      const ordered = events.sort((a,b) => Date.parse(b.checkedAt) - Date.parse(a.checkedAt)).slice(0,30);
      historyStatus.textContent = ordered.length ? '' : 'Подробные записи появятся после следующего сбора.';
      history.replaceChildren(...ordered.map(row => {
        const trigger = {schedule:'По расписанию', manual:'Вручную', recovery:'Резервная проверка'}[row.trigger];
        let detail = [trigger, labels[row.status] || 'Статус неизвестен'].filter(Boolean).join(' · ');
        if (Number.isInteger(row.received)) detail += ' · получено отзывов: ' + numbers.format(row.received);
        if (Number.isInteger(row.added)) detail += ' · добавлено: ' + numbers.format(row.added);
        if (Number.isInteger(row.total)) detail += ' · всего отзывов в источнике: ' + numbers.format(row.total);
        return item(`${row.label} · ${sources[row.source]}`, row.checkedAt, detail, row.status === 'error');
      }));
      const ids = new Set(targets.map(({id}) => id));
      const attempts = manualHistory().filter(entry => entry.ids.some(id => ids.has(id)));
      manualStatus.textContent = attempts.length ? '' : 'Ручных действий пока нет.';
      manual.replaceChildren(...attempts.map(row => item(row.title, row.at, row.detail, row.error)));
    }

    async function showRuns() {
      runsStatus.textContent = 'Загружаем историю запусков…';
      try {
        const response = await fetch(api, {cache:'no-store', signal:AbortSignal.timeout(8000)});
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!Array.isArray(data.workflow_runs)) throw new Error();
        runs.replaceChildren(...data.workflow_runs.map(run => {
          const label = run.display_title === 'Recovery review scan' ? 'Резервная проверка'
            : run.event === 'schedule' ? 'По расписанию' : run.event === 'workflow_dispatch' ? 'Вручную' : 'Запуск';
          const status = run.conclusion || run.status;
          const row = item(`${label} · ${labels[status] || 'Статус неизвестен'}`, run.run_started_at || run.created_at,
            run.status === 'completed' && run.updated_at ? 'Завершён: ' + dates.format(new Date(run.updated_at)) + ' МСК' : '',
            ['failure','timed_out'].includes(status));
          if (/^https:\/\/github\.com\/FEDEREGOROV\/moscow-rinks-2026\/actions\/runs\/\d+$/.test(run.html_url || '')) {
            const link = element('a', 'Детали запуска');
            link.href = run.html_url;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            row.append(link);
          }
          return row;
        }));
        runsStatus.textContent = data.workflow_runs.length ? '' : 'История запусков пока пуста.';
      } catch {
        runsStatus.textContent = 'Не удалось загрузить список запусков. История доступна по ссылке «Все запуски».';
      }
    }

    button.addEventListener('click', () => {
      render();
      dialog.showModal();
      void showRuns();
    });
    return {
      save(id, snapshot) {
        snapshots.set(id, {
          sources: snapshot.sources,
          yandexWidget: snapshot.yandexWidget,
          updateHistory: snapshot.updateHistory
        });
        if (dialog.open) render();
      },
      record(ids, title, detail, error) {
        try {
          localStorage.setItem(storage, JSON.stringify([{ids,title,detail,error,at:new Date().toISOString()}, ...manualHistory()].slice(0,12)));
        } catch { /* The saved review checks remain available. */ }
        if (dialog.open) render();
      }
    };
  };
})();
