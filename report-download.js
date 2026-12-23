(() => {
  window.createReportDownload = () => {
    const dialog = document.createElement('dialog');
    dialog.id = 'dashboard-export';
    dialog.className = 'dashboard-export';
    dialog.setAttribute('aria-labelledby', 'dashboard-export-title');
    dialog.innerHTML = `
    <header class="dashboard-export-header">
      <h2 id="dashboard-export-title">Скачать отчёт</h2>
      <button type="button" id="dashboard-export-close" aria-label="Закрыть">×</button>
    </header>
    <form id="dashboard-export-form">
      <fieldset>
        <legend>Период отчёта</legend>
        <div class="dashboard-export-periods">
          <label><input type="radio" name="report-days" value="7" checked><span>7 дней</span></label>
          <label><input type="radio" name="report-days" value="14"><span>14 дней</span></label>
          <label><input type="radio" name="report-days" value="30"><span>30 дней</span></label>
          <label><input type="radio" name="report-days" value="season"><span>С 25 ноября</span></label>
          <label><input type="radio" name="report-days" value="custom"><span>Выбрать даты</span></label>
        </div>
      </fieldset>
      <div class="dashboard-export-dates" id="dashboard-export-dates" hidden>
        <label>С <input type="date" id="dashboard-export-from" aria-label="Начальная дата отчёта" required disabled></label>
        <label>По <input type="date" id="dashboard-export-to" aria-label="Конечная дата отчёта" required disabled></label>
      </div>
      <footer class="dashboard-export-footer">
        <p class="dashboard-export-status" id="dashboard-export-status" role="status"></p>
        <div class="dashboard-export-actions">
          <button type="submit" class="dashboard-export-apply" id="dashboard-export-apply">Применить</button>
          <div class="dashboard-export-downloads">
            <button type="button" data-report-format="docx" disabled>Скачать Word</button>
            <button type="button" data-report-format="pdf" disabled>Скачать PDF</button>
          </div>
        </div>
      </footer>
    </form>
    `;
    document.body.append(dialog);

    const find = id => dialog.querySelector('#' + id);
    const form = find('dashboard-export-form');
    const apply = find('dashboard-export-apply');
    const status = find('dashboard-export-status');
    const dates = find('dashboard-export-dates');
    const from = find('dashboard-export-from');
    const to = find('dashboard-export-to');
    const buttons = [...dialog.querySelectorAll('[data-report-format]')];
    const periodInputs = [...dialog.querySelectorAll('[name="report-days"]')];
    let options;
    let request;
    let prepared;

    const disableDownloads = disabled => buttons.forEach(button => { button.disabled = disabled; });
    const selection = () => periodInputs.find(input => input.checked).value;

    function reset() {
      request?.abort();
      request = null;
      prepared = null;
      apply.disabled = false;
      disableDownloads(true);
      status.textContent = '';
      from.setCustomValidity('');
    }

    function showDateInputs() {
      const custom = selection() === 'custom';
      dates.hidden = !custom;
      from.disabled = to.disabled = !custom;
    }

    function open(config) {
      if (dialog.open) return;
      options = config;
      reset();
      for (const input of periodInputs) input.checked = input.value === options.preset;
      from.max = to.max = options.maximumDate;
      from.min = to.min = options.minimumDate || '';
      from.value = options.range.from;
      to.value = options.range.to;
      showDateInputs();
      dialog.showModal();
    }

    find('dashboard-export-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
      reset();
      options.restoreFocus?.();
    });
    for (const input of periodInputs) input.addEventListener('change', () => {
      reset();
      showDateInputs();
    });
    for (const input of [from, to]) input.addEventListener('input', reset);

    form.addEventListener('submit', async event => {
      event.preventDefault();
      const preset = selection();
      const range = preset === 'custom' ? {from:from.value, to:to.value} : options.presetRange(preset);
      const days = (Date.parse(range.to) - Date.parse(range.from)) / 86400000 + 1;
      if (preset === 'custom' && days < 1) {
        from.setCustomValidity('Начальная дата должна быть раньше конечной или совпадать с ней.');
        from.reportValidity();
        return;
      }
      if (options.maxDays && days > options.maxDays) {
        const message = 'Выберите период не длиннее ' + options.maxDays + ' дней.';
        if (preset === 'custom') {
          from.setCustomValidity(message);
          from.reportValidity();
        } else {
          status.textContent = message;
        }
        return;
      }

      reset();
      apply.disabled = true;
      status.textContent = 'Готовим отчёт…';
      const controller = new AbortController();
      request = controller;
      try {
        const data = await options.prepare({...range, days}, controller.signal);
        if (request !== controller) return;
        if (!data) {
          status.textContent = 'За выбранный период нет данных для отчёта.';
          return;
        }
        prepared = {data, range};
        status.textContent = options.rangeLabel(range);
        disableDownloads(false);
      } catch {
        if (request === controller) status.textContent = 'Не удалось подготовить отчёт. Попробуйте ещё раз.';
      } finally {
        if (request === controller) {
          request = null;
          apply.disabled = false;
        }
      }
    });

    for (const button of buttons) button.addEventListener('click', async () => {
      const report = prepared;
      if (!report) return;
      disableDownloads(true);
      const format = button.dataset.reportFormat;
      status.textContent = format === 'docx' ? 'Готовим Word…' : 'Готовим PDF…';
      try {
        const {file, filename} = await options.download(report.data, format);
        if (prepared !== report) return;
        const url = URL.createObjectURL(file);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 20000);
        status.textContent = options.rangeLabel(report.range);
      } catch {
        if (prepared === report) status.textContent = 'Не удалось создать файл. Попробуйте ещё раз.';
      } finally {
        if (prepared === report) disableDownloads(false);
      }
    });
    return open;
  };
})();
