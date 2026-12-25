const namespace = 'http://www.w3.org/2000/svg';
const timezone = 'Europe/Moscow';
const dayLabel = new Intl.DateTimeFormat('ru-RU', {timeZone:timezone, day:'2-digit', month:'2-digit'});
const timeLabel = new Intl.DateTimeFormat('ru-RU', {timeZone:timezone, hour:'2-digit', minute:'2-digit'});
const timestamp = new Intl.DateTimeFormat('ru-RU', {timeZone:timezone, dateStyle:'short', timeStyle:'short'});
const chartLimit = 24;

function svg(name, attributes = {}, text = '') {
  const node = document.createElementNS(namespace, name);
  for (const [attribute, value] of Object.entries(attributes)) node.setAttribute(attribute, value);
  node.textContent = text;
  return node;
}

function placeLabel(sample) {
  return sample.position === null ? 'Вне первых ' + sample.checkedResults : String(sample.position);
}

function mountChart(card, engines) {
  const plot = card.querySelector('[data-rank-history-plot]');
  const readout = card.querySelector('[data-rank-history-readout]');
  const rows = card.querySelector('[data-rank-history-rows]');
  const details = card.querySelector('.rink-rank-history-details');
  let samples = [];
  let active;
  let width = 0;
  let max = 10;
  let renderedSamples;

  const names = Object.fromEntries(engines);

  function showReading(point) {
    active = point;
    for (const marker of plot.querySelectorAll('[data-rank-sample]')) {
      marker.classList.toggle('is-selected', marker.dataset.rankSample === point?.id);
    }
    if (point) {
      readout.textContent = names[point.engine] + ' · ' + timestamp.format(point.at) + ' · ' + placeLabel(point);
    } else {
      readout.textContent = engines.flatMap(([engine, name]) => {
        const latest = samples.findLast(sample => sample.engine === engine);
        return latest ? [name + ' · ' + placeLabel(latest)] : [];
      }).join('   /   ');
    }
  }

  function draw() {
    width = Math.floor(plot.clientWidth);
    if (!width) return;
    plot.replaceChildren();
    if (!samples.length) {
      readout.textContent = 'По этому запросу пока нет сохранённых замеров.';
      return;
    }

    const points = samples.slice(-chartLimit);
    const chart = svg('svg', {
      viewBox:`0 0 ${width} 225`,
      role:'group',
      'aria-label':'Позиции по порядку замеров. Первая позиция вверху.'
    });
    const left = 31, right = width - 18, top = 19, bottom = 145, outside = 178;
    const step = max > 10 ? 10 : 5;
    const levels = [1];
    for (let rank = step; rank <= max; rank += step) levels.push(rank);

    const y = rank => top + (rank - 1) / (max - 1) * (bottom - top);
    const x = index => points.length === 1 ? (left + right) / 2
      : left + 6 + index * (right - left - 12) / (points.length - 1);
    for (const rank of levels) {
      chart.append(svg('line', {x1:left, x2:right, y1:y(rank), y2:y(rank), class:'rank-history-grid'}));
      chart.append(svg('text', {x:left - 7, y:y(rank) + 4, 'text-anchor':'end', class:'rank-history-axis'}, rank));
    }
    chart.append(
      svg('rect', {x:left, y:outside - 10, width:right - left, height:20, rx:4, class:'rank-history-outside'}),
      svg('text', {x:left, y:outside - 15, class:'rank-history-axis'}, 'Вне проверенных результатов')
    );

    for (const [engine] of engines) {
      let path = '', connects = false;
      points.forEach((point, index) => {
        if (point.engine !== engine) return;
        if (point.position === null) {
          connects = false;
          return;
        }
        path += (connects ? ' L ' : ' M ') + x(index) + ' ' + y(point.position);
        connects = true;
      });
      if (path) chart.append(svg('path', {d:path, 'data-rank-engine':engine, class:'rank-history-line'}));
    }

    const labels = Math.min(points.length, Math.max(2, Math.floor((right - left) / 58)));
    let previousDay;
    let previousLabel;
    for (let i = 0; i < labels; i++) {
      const index = labels === 1 ? 0 : Math.round(i * (points.length - 1) / (labels - 1));
      const {at} = points[index];
      const day = dayLabel.format(at);
      const label = previousDay === day ? timeLabel.format(at) : day;
      if (previousDay === day && previousLabel === label) continue;
      const align = i === 0 && labels > 1 ? 'start' : i === labels - 1 && labels > 1 ? 'end' : 'middle';
      chart.append(svg('text', {x:x(index), y:212, class:'rank-history-axis', 'text-anchor':align}, label));
      previousDay = day;
      previousLabel = label;
    }

    points.forEach((point, index) => {
      const label = names[point.engine] + ' · ' + timestamp.format(point.at) + ' · ' + placeLabel(point);
      const marker = svg('g', {
        transform:`translate(${x(index)} ${point.position === null ? outside : y(point.position)})`,
        tabindex:0, role:'button', 'aria-label':label, 'data-rank-sample':point.id, 'data-rank-engine':point.engine,
        class:'rank-history-point' + (point.position === null ? ' rank-history-point-outside' : '')
      });
      const shape = point.engine === 'google' ? svg('rect', {x:-4, y:-4, width:8, height:8, rx:1}) : svg('circle', {r:4.5});
      shape.setAttribute('class', 'rank-history-marker');
      marker.append(svg('title', {}, label), svg('circle', {r:9, class:'rank-history-hit'}), shape);
      marker.addEventListener('click', () => showReading(point));
      marker.addEventListener('focus', () => showReading(point));
      marker.addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        showReading(point);
      });
      chart.append(marker);
    });
    plot.append(chart);
    showReading(active);
  }

  new ResizeObserver(() => {
    if (Math.floor(plot.clientWidth) !== width) draw();
  }).observe(plot);

  return function update(incoming, scale) {
    const signature = JSON.stringify(incoming);
    if (signature === renderedSamples && scale === max) return;
    active = incoming.find(point => point.id === active?.id);
    samples = incoming;
    max = scale;
    renderedSamples = signature;
    rows.replaceChildren(...[...samples].reverse().map(point => {
      const row = document.createElement('tr');
      for (const value of [timestamp.format(point.at), names[point.engine], placeLabel(point)]) {
        row.insertCell().textContent = value;
      }
      return row;
    }));
    details.hidden = !samples.length;
    draw();
  };
}

export function mountRankHistory(panel, queries, engines) {
  const grid = panel.querySelector('[data-rank-history-grid]');
  const template = panel.querySelector('[data-rank-history-template]');
  const charts = queries.map((query, index) => {
    const card = template.content.firstElementChild.cloneNode(true);
    const heading = card.querySelector('h4');
    heading.textContent = '«' + query + '»';
    heading.id = panel.id + '-query-' + (index + 1);
    card.setAttribute('aria-labelledby', heading.id);
    card.querySelector('.report-table-scroll').setAttribute('aria-label', 'Замеры по запросу ' + heading.textContent);
    grid.append(card);
    return mountChart(card, engines);
  });

  return function setHistory(records) {
    const highest = Math.max(10, ...queries.flatMap(query =>
      (records[query] ?? []).slice(-chartLimit).map(point => point.position ?? 0)));
    const scale = Math.ceil(highest / 10) * 10;
    queries.forEach((query, index) => charts[index](records[query] ?? [], scale));
  };
}
