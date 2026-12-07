(() => {
  const $ = id => document.getElementById(id);
  const form = $('campaign-form');
  const submit = $('campaign-submit');
  const venue = $('campaign-venue');
  const campaign = $('campaign-key');
  const from = $('campaign-from');
  const to = $('campaign-to');
  const status = $('campaign-status');
  const report = $('campaign-report');
  const periodButtons = [...document.querySelectorAll('[data-campaign-from]')];
  const passwordKey = 'luzhniki-market-password-v1';
  const legacySite = location.hostname === 'federegorov.github.io';
  const endpoint = legacySite ? 'https://luzhniki-feedback-api.darkvxdbxn.chatgpt.site/api/metrica' : '/api/metrica';
  const counters = {aqua:'56127103', rink:'114182652'};
  const blackFriday = {venue:'aqua', campaign:'blackfriday', from:'2026-11-20', to:'2026-11-27'};
  const landing = 'https://aqua.luzhniki.ru/news/news/chyornaya-pyatnica-otdyhajte-so-skidkoj-do-50/';
  const links = [['IG', 'tg'], ['TG', 'ig'], ['VK', 'vk'], ['MAX', 'max']];
  const format = new Intl.NumberFormat('ru-RU');
  const percentage = new Intl.NumberFormat('ru-RU', {style:'percent', maximumFractionDigits:1});
  const calendar = new Intl.DateTimeFormat('ru-RU', {day:'numeric', month:'long', year:'numeric', timeZone:'Europe/Moscow'});
  let activeRequest;

  function node(tag, value = '', className = '') {
    const element = document.createElement(tag);
    if (value) element.textContent = value;
    if (className) element.className = className;
    return element;
  }

  function periodDate(value) {
    return calendar.format(new Date(`${value}T00:00:00Z`));
  }

  function duration(value) {
    const seconds = Math.max(0, Math.round(value));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }

  function renderCampaignLinks() {
    for (const [label, source] of links) {
      const url = new URL(landing);
      url.search = new URLSearchParams({utm_source:source, utm_medium:'banner', utm_campaign:blackFriday.campaign, utm_content:'link', utm_term:'20.11'});
      const row = node('tr');
      const actions = node('td');
      const button = node('button', 'Скопировать', 'marketing-button');
      button.type = 'button';
      button.setAttribute('aria-label', `Скопировать ссылку с подписью ${label}`);
      const field = node('input', '', 'campaign-copy-field');
      field.value = url.href;
      field.readOnly = true;
      field.hidden = true;
      field.setAttribute('aria-label', `Ссылка с подписью ${label}`);
      button.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(url.href);
          $('campaign-copy-status').textContent = `Ссылка с подписью ${label} скопирована.`;
        } catch {
          field.hidden = false;
          field.focus();
          field.select();
          $('campaign-copy-status').textContent = 'Ссылка выделена для копирования.';
        }
      });
      actions.append(button, field);
      row.append(node('td', label), node('td', source), actions);
      $('campaign-links-rows').append(row);
    }
  }

  function renderReport(data, sources) {
    $('campaign-report-range').textContent = `${data.campaign} · ${periodDate(data.from)} — ${periodDate(data.to)}`;
    $('campaign-visits').textContent = format.format(data.totals.visits);
    $('campaign-users').textContent = format.format(data.totals.users);
    $('campaign-sources').textContent = format.format(sources.filter(row => row.source && row.visits > 0).length);
    $('campaign-sampling').hidden = !data.sampled;
    if (data.sampled) $('campaign-sampling').textContent = `Данные по выборке${data.sampleShare > 0 ? ` (${percentage.format(data.sampleShare)})` : ''}.`;
    $('campaign-source-table').hidden = sources.length === 0;
    $('campaign-source-rows').replaceChildren(...sources.map(source => {
      const row = node('tr');
      const name = node('th', source.source || 'Метка источника не заполнена');
      name.scope = 'row';
      row.append(name);
      const share = data.totals.visits > 0 ? source.visits / data.totals.visits : 0;
      const shareView = node('span', '', 'campaign-share');
      const track = node('span', '', 'campaign-share-bar');
      track.setAttribute('aria-hidden', 'true');
      const fill = node('span');
      fill.style.width = `${100 * Math.max(0, Math.min(1, share))}%`;
      track.append(fill);
      shareView.append(track, node('span', percentage.format(share)));
      for (const [label, value] of [
        ['Визиты', format.format(source.visits)], ['Доля визитов', shareView], ['Посетители', format.format(source.users)],
        ['Отказы', percentage.format(source.bounceRate / 100)], ['Время на сайте', duration(source.avgDuration)]
      ]) {
        const cell = node('td');
        cell.dataset.label = label;
        cell.append(value);
        row.append(cell);
      }
      return row;
    }));
    report.hidden = false;
  }

  async function loadCampaign() {
    activeRequest?.abort();
    const request = new AbortController();
    activeRequest = request;
    const selection = {venue:venue.value, campaign:campaign.value.trim(), from:from.value, to:to.value};
    const isBlackFriday = selection.venue === blackFriday.venue && selection.campaign === blackFriday.campaign;
    $('campaign-case').hidden = !isBlackFriday;
    for (const button of periodButtons) {
      button.setAttribute('aria-pressed', String(isBlackFriday && selection.from === button.dataset.campaignFrom && selection.to === blackFriday.to));
    }
    report.hidden = true;
    if (!selection.campaign || !selection.from || !selection.to || selection.from > selection.to) {
      status.textContent = 'Укажите UTM-кампанию и корректный период.';
      submit.disabled = false;
      return;
    }
    submit.disabled = true;
    status.textContent = 'Загрузка данных Метрики…';
    try {
      let offset = 1;
      let firstPage;
      const sources = new Map();
      while (offset) {
        const query = new URLSearchParams({report:'campaign', ...selection, offset});
        const response = await fetch(`${endpoint}?${query}`, {
          headers:legacySite ? {'X-Luzhniki-Password':sessionStorage.getItem(passwordKey) || ''} : {},
          cache:'no-store', signal:AbortSignal.any([request.signal, AbortSignal.timeout(22000)])
        });
        if (response.status === 401) throw Error('Войдите на сайт снова, чтобы загрузить отчёт.');
        if (!response.ok) throw Error('Метрика сейчас недоступна. Попробуйте загрузить отчёт ещё раз.');
        const data = await response.json();
        if (request.signal.aborted) return;
        if (data.counterId !== counters[selection.venue] || data.campaign !== selection.campaign || data.from !== selection.from || data.to !== selection.to
          || !Array.isArray(data.rows) || !data.totals || (data.nextOffset !== null && (!Number.isSafeInteger(data.nextOffset) || data.nextOffset <= offset))) {
          throw Error('Метрика вернула неполный отчёт. Попробуйте загрузить его ещё раз.');
        }
        firstPage ??= data;
        for (const row of data.rows) sources.set(row.source, row);
        offset = data.nextOffset;
      }
      renderReport(firstPage, [...sources.values()]);
      status.textContent = firstPage.totals.visits ? '' : 'За выбранный период визитов с этой меткой кампании нет.';
    } catch (error) {
      if (!request.signal.aborted) status.textContent = error.name === 'TimeoutError' || error.name === 'TypeError'
        ? 'Нет связи с сервером аналитики. Попробуйте загрузить отчёт ещё раз.' : error.message;
    } finally {
      if (activeRequest === request) submit.disabled = false;
    }
  }

  function showBlackFriday(date = blackFriday.from) {
    venue.value = blackFriday.venue;
    campaign.value = blackFriday.campaign;
    from.value = date;
    to.value = blackFriday.to;
    void loadCampaign();
  }

  renderCampaignLinks();
  form.addEventListener('submit', event => {event.preventDefault(); void loadCampaign()});
  $('campaign-preset').addEventListener('click', () => showBlackFriday());
  for (const button of periodButtons) button.addEventListener('click', () => showBlackFriday(button.dataset.campaignFrom));
  if (sessionStorage.getItem(passwordKey)) void loadCampaign();
  else document.addEventListener('access-unlocked', loadCampaign, {once:true});
})();
