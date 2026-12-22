(() => {
  const button = document.getElementById('instagram-log-open');
  if (!button) return;

  button.insertAdjacentHTML('afterend', `
  <dialog id="instagram-search-logs" class="news-logs" aria-labelledby="instagram-search-logs-title">
    <header class="news-logs-header">
      <h2 id="instagram-search-logs-title">Логи поиска Instagram</h2>
      <form method="dialog"><button class="news-button" autofocus>Закрыть</button></form>
    </header>
    <section class="news-log-section">
      <h3>Последний поиск по всем объектам</h3>
      <p id="instagram-log-summary" role="status"></p>
      <p id="instagram-log-coverage" hidden></p>
      <p id="instagram-log-feed-status"></p>
    </section>
    <section class="news-log-section">
      <h3>Предыдущие поиски</h3>
      <p id="instagram-log-history-status"></p>
      <ul class="news-log-list" id="instagram-log-history"></ul>
    </section>
    <section class="news-log-section">
      <div class="news-log-section-heading">
        <h3>Запуски сборщика</h3>
        <a href="https://github.com/FEDEREGOROV/moscow-rinks-2026/actions/workflows/discover-instagram-news.yml" target="_blank" rel="noopener noreferrer">Все запуски</a>
      </div>
      <p>Плановый поиск в 20:30 МСК. Время фактических запусков указано ниже.</p>
      <p id="instagram-log-runs-status" role="status"></p>
      <ul class="news-log-list" id="instagram-log-runs"></ul>
    </section>
  </dialog>`);
  const dialog = document.getElementById('instagram-search-logs');

  const repository = 'FEDEREGOROV/moscow-rinks-2026';
  const actions = `https://github.com/${repository}/actions/runs/`;
  const workflowRuns = `https://api.github.com/repos/${repository}/actions/workflows/discover-instagram-news.yml/runs?branch=main&per_page=8`;
  const filename = 'instagram-search-log.json';
  const raw = `https://raw.githubusercontent.com/${repository}/main/${filename}`;
  const byId = id => document.getElementById(id);
  const summary = byId('instagram-log-summary');
  const coverage = byId('instagram-log-coverage');
  const history = byId('instagram-log-history');
  const historyStatus = byId('instagram-log-history-status');
  const runs = byId('instagram-log-runs');
  const runsStatus = byId('instagram-log-runs-status');
  const feedStatus = byId('instagram-log-feed-status');
  const dateTime = new Intl.DateTimeFormat('ru-RU', {
    timeZone:'Europe/Moscow', dateStyle:'short', timeStyle:'short'
  });
  const calendar = new Intl.DateTimeFormat('ru-RU', {timeZone:'UTC', dateStyle:'short'});
  const number = new Intl.NumberFormat('ru-RU');
  const statuses = {
    success:'Успешно', failure:'С ошибкой', timed_out:'Истекло время', cancelled:'Отменён',
    in_progress:'Выполняется', queued:'В очереди', waiting:'Ожидает', pending:'Ожидает'
  };

  function timestamp(value) {
    return Number.isFinite(Date.parse(value)) ? dateTime.format(new Date(value)) + ' МСК' : '';
  }

  function result(search) {
    const methods = [search.keywordRunStatus, search.hashtagRunStatus, search.reelsRunStatus].filter(Boolean);
    const succeeded = methods.filter(value => value === 'SUCCEEDED').length;
    const status = !methods.length ? 'Статус поиска неизвестен'
      : succeeded === methods.length ? 'Завершён'
      : succeeded || search.profilesChecked ? 'Частично выполнен' : 'Ошибка поиска';
    const added = Number.isInteger(search.addedPosts) ? ` · добавлено публикаций: ${number.format(search.addedPosts)}` : '';
    return status + added;
  }

  function listItem(title, checkedAt) {
    const item = document.createElement('li');
    const heading = document.createElement('strong');
    heading.textContent = title;
    item.append(heading);
    const stamp = timestamp(checkedAt);
    if (stamp) {
      const time = document.createElement('time');
      time.dateTime = checkedAt;
      time.textContent = stamp;
      item.append(time);
    }
    return item;
  }

  async function getJson(url) {
    const response = await fetch(url, {cache:'no-store', signal:AbortSignal.timeout(8000)});
    if (!response.ok) throw new Error('Выгрузка недоступна.');
    return response.json();
  }

  async function showSearches() {
    const revision = '?v=' + Math.floor(Date.now() / 60_000);
    summary.textContent = 'Загружаем журнал поиска…';
    coverage.hidden = true;
    history.replaceChildren();
    historyStatus.textContent = '';
    try {
      const data = await (location.hostname === 'federegorov.github.io'
        ? getJson(raw + revision).catch(() => getJson(filename + revision))
        : getJson(filename + revision));
      const [latest, ...previous] = data.searches;
      if (!latest) {
        summary.textContent = 'Подтверждённых поисков пока нет.';
        return;
      }
      summary.textContent = `${timestamp(latest.checkedAt)} · ${result(latest)}`;
      const details = [];
      if (Number.isFinite(Date.parse(latest.from)) && Number.isFinite(Date.parse(latest.date))) {
        details.push(`Проверяли публикации за ${calendar.format(new Date(latest.from))} — ${calendar.format(new Date(latest.date))}`);
      }
      if (Number.isInteger(latest.keywords)) details.push(`ключевых слов: ${number.format(latest.keywords)}`);
      if (Number.isInteger(latest.profilesChecked) && Number.isInteger(latest.profilesSelected)) {
        details.push(`профилей проверено: ${number.format(latest.profilesChecked)} из ${number.format(latest.profilesSelected)}`);
      }
      coverage.textContent = details.join(' · ') + (latest.limitedCoverage ? '. По части запросов выдача была ограничена.' : '');
      coverage.hidden = !coverage.textContent;
      history.replaceChildren(...previous.map(entry => listItem(result(entry), entry.checkedAt)));
      if (!previous.length) historyStatus.textContent = 'Предыдущих записей пока нет.';
    } catch {
      summary.textContent = 'Не удалось загрузить журнал поиска.';
    }
  }

  async function showRuns() {
    runsStatus.textContent = 'Загружаем запуски сборщика…';
    runs.replaceChildren();
    try {
      const data = await getJson(workflowRuns);
      runs.replaceChildren(...data.workflow_runs.map(run => {
        const label = {schedule:'По расписанию', workflow_dispatch:'Вручную', push:'При изменении кода'}[run.event] || 'Запуск';
        const state = statuses[run.conclusion || run.status] || 'Статус неизвестен';
        const item = listItem(`${label} · ${state}`, run.run_started_at || run.created_at);
        if (['failure','timed_out'].includes(run.conclusion)) item.classList.add('is-error');
        if (Number.isInteger(run.id)) {
          const link = document.createElement('a');
          link.href = actions + run.id;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = 'Детали запуска';
          item.append(link);
        }
        return item;
      }));
      runsStatus.textContent = data.workflow_runs.length ? '' : 'Запусков пока нет.';
    } catch {
      runsStatus.textContent = 'Не удалось загрузить запуски. Они доступны по ссылке «Все запуски».';
    }
  }

  button.addEventListener('click', () => {
    const archived = timestamp(byId(button.dataset.snapshotStatus || 'instagram-mentions-status')?.dataset.snapshotAt);
    feedStatus.textContent = archived ? 'Выгрузка ленты · ' + archived : '';
    dialog.showModal();
    void showSearches();
    void showRuns();
  });
})();
