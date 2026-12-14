(() => {
  const fileInput = document.getElementById('reviews-file');
  const sortInput = document.getElementById('reviews-sort');
  const list = document.getElementById('reviews-list');
  const count = document.getElementById('reviews-count');
  const dataView = document.getElementById('reviews-data-view');
  const widgetView = document.getElementById('reviews-widget-view');
  const error = document.getElementById('reviews-error');
  const pagination = document.getElementById('reviews-pagination');
  const pageInfo = document.getElementById('reviews-page');
  const previous = document.getElementById('reviews-prev');
  const next = document.getElementById('reviews-next');
  const pageSize = 30;
  const rinkCardId = '213700526687';
  let reviews = [];
  let page = 0;
  let archiveLoaded = false;
  let fileRequest = 0;

  function csvRows(source) {
    const header = source.split(/\r?\n/, 1)[0] || '';
    const delimiter = (header.match(/;/g) || []).length > (header.match(/,/g) || []).length ? ';' : ',';
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < source.length; i += 1) {
      const char = source[i];
      if (char === '"') {
        if (quoted && source[i + 1] === '"') { cell += '"'; i += 1; }
        else quoted = !quoted;
      } else if (char === delimiter && !quoted) {
        row.push(cell); cell = '';
      } else if ((char === '\n' || char === '\r') && !quoted) {
        if (char === '\r' && source[i + 1] === '\n') i += 1;
        row.push(cell); cell = '';
        if (row.some(value => value.trim())) rows.push(row);
        row = [];
      } else cell += char;
    }
    if (quoted) throw new Error('В CSV не закрыты кавычки.');
    row.push(cell);
    if (row.some(value => value.trim())) rows.push(row);
    const names = (rows.shift() || []).map(value => value.trim().replace(/^\uFEFF/, '').toLowerCase());
    return rows.map(values => Object.fromEntries(names.map((name, index) => [name, values[index] || ''])));
  }

  function field(row, names) {
    for (const name of names) {
      const value = row[name];
      if (value !== undefined && value !== null && String(value).trim()) return String(value).trim();
    }
    return '';
  }

  function dateValue(raw) {
    const value = raw.trim();
    const russian = value.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    const normalized = russian ? `${russian[3]}-${russian[2]}-${russian[1]}` : value;
    const time = Date.parse(normalized);
    if (!Number.isFinite(time)) throw new Error(`Некорректная дата: ${value}`);
    return time;
  }

  function normalize(rows, provider = 'yandex') {
    if (!Array.isArray(rows)) throw new Error('Нужен массив отзывов или объект с полем reviews.');
    return rows.map((original, index) => {
      if (!original || typeof original !== 'object') throw new Error(`Отзыв ${index + 1}: неверный формат.`);
      const row = Object.fromEntries(Object.entries(original).map(([key, value]) => [key.toLowerCase(), value]));
      const author = field(row, ['author', 'автор', 'имя']);
      const text = field(row, ['text', 'текст', 'отзыв']);
      const date = field(row, ['date', 'дата']);
      const rating = Number(field(row, ['rating', 'оценка', 'звезды']).replace(',', '.'));
      const url = field(row, ['url', 'ссылка']);
      const id = field(row, ['review_id', 'id']);
      const reply = field(row, ['business_reply', 'reply', 'ответ организации']);
      if (!author || !text || !date || !Number.isInteger(rating) || rating < 1 || rating > 5) {
        throw new Error(`Отзыв ${index + 1}: нужны автор, текст, дата и оценка от 1 до 5.`);
      }
      let safeUrl = '';
      if (url) {
        const parsed = new URL(url);
        const allowed = provider === '2gis' ? ['2gis.ru', 'www.2gis.ru'] : ['yandex.ru', 'www.yandex.ru'];
        if (parsed.protocol !== 'https:' || !allowed.includes(parsed.hostname)) {
          throw new Error(`Отзыв ${index + 1}: ссылка не соответствует источнику.`);
        }
        safeUrl = parsed.href;
      }
      return { author, text, date: dateValue(date), rating, url: safeUrl, index, id, reply };
    });
  }

  function render() {
    const order = sortInput.value;
    const sorted = sortReviews(reviews, order);
    const total = sorted.length;
    count.textContent = reviewCount(total);
    const pages = Math.ceil(total / pageSize);
    pagination.hidden = pages <= 1;
    pageInfo.textContent = `Страница ${page + 1} из ${pages}`;
    previous.disabled = page === 0;
    next.disabled = page + 1 >= pages;
    renderList(list, sorted.slice(page * pageSize, (page + 1) * pageSize), 'Яндекс Картах');
  }

  function sortReviews(items, order) {
    return [...items].sort((a, b) => {
      if (order === 'oldest') return a.date - b.date || a.index - b.index;
      if (order === 'highest') return b.rating - a.rating || b.date - a.date || a.index - b.index;
      if (order === 'lowest') return a.rating - b.rating || b.date - a.date || a.index - b.index;
      return b.date - a.date || a.index - b.index;
    });
  }

  function reviewCount(total) {
    const ending = total % 10 === 1 && total % 100 !== 11 ? 'отзыв' : total % 10 >= 2 && total % 10 <= 4 && (total % 100 < 12 || total % 100 > 14) ? 'отзыва' : 'отзывов';
    return `${total} ${ending}`;
  }

  function renderList(target, items, sourceName) {
    const fragment = document.createDocumentFragment();
    items.forEach(review => {
      const item = document.createElement('article');
      item.className = 'review-item';
      const head = document.createElement('div');
      head.className = 'review-item-head';
      const author = document.createElement('span');
      author.className = 'review-item-author';
      author.textContent = review.author;
      const meta = document.createElement('span');
      meta.className = 'review-item-meta';
      meta.textContent = `${review.rating} из 5 · ${new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }).format(review.date)}`;
      head.append(author, meta);
      const body = document.createElement('p');
      body.className = 'review-item-text';
      body.textContent = review.text;
      item.append(head, body);
      if (review.reply) {
        const reply = document.createElement('div');
        reply.className = 'review-item-reply';
        const label = document.createElement('strong');
        label.textContent = 'Ответ организации';
        const replyText = document.createElement('p');
        replyText.textContent = review.reply;
        reply.append(label, replyText);
        item.append(reply);
      }
      if (review.url) {
        const link = document.createElement('a');
        link.className = 'review-item-link';
        link.href = review.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = `Источник в ${sourceName}`;
        item.append(link);
      }
      fragment.append(item);
    });
    target.replaceChildren(fragment);
  }

  function showArchive(rows) {
    if (!Array.isArray(rows)) throw new Error('В файле должен быть список отзывов.');
    const archive = rows
      .filter(row => row?._type !== 'info')
      .filter(row => !row?.place_id || String(row.place_id) === rinkCardId)
      .map(row => row?.review_id && !row.author
        ? {...row, author:row.author_name || 'Без имени'}
        : row);
    if (!archive.length) throw new Error('В файле нет отзывов о карточке катка «Лужники».');
    const indexed = new Map();
    for (const review of normalize(archive)) {
      const key = review.id || JSON.stringify([review.author, review.date, review.rating, review.text]);
      if (!indexed.has(key) || indexed.get(key).date <= review.date) indexed.set(key, review);
    }
    reviews = [...indexed.values()];
    page = 0;
    archiveLoaded = true;
    error.hidden = true;
    dataView.hidden = false;
    widgetView.hidden = true;
    render();
  }

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    const request = ++fileRequest;
    fileInput.value = '';
    try {
      const source = await file.text();
      if (request !== fileRequest) return;
      const parsed = file.name.toLowerCase().endsWith('.csv') ? csvRows(source) : JSON.parse(source);
      const rows = Array.isArray(parsed) ? parsed : parsed?.reviews;
      showArchive(rows);
    } catch (cause) {
      if (request !== fileRequest) return;
      error.textContent = `Не удалось открыть файл: ${cause.message}`;
      error.hidden = false;
    }
  });
  sortInput.addEventListener('change', () => {
    page = 0;
    render();
  });
  previous.addEventListener('click', () => {
    page -= 1;
    render();
  });
  next.addEventListener('click', () => {
    page += 1;
    render();
  });
  window.reviewToolkit = { csvRows, normalize, sortReviews, reviewCount, renderList };
  fetch('reviews-data.json').then(response => response.ok ? response.json() : null).then(data => {
    if (!archiveLoaded && data?.reviews?.length) showArchive(data.reviews);
  }).catch(() => {});
})();
