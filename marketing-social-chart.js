function createSocialChart(svg, {onHover, onSelect}) {
  const namespace = 'http://www.w3.org/2000/svg';
  const format = new Intl.NumberFormat('ru-RU');
  const height = 250;
  let chart = {points:[], unit:'подписчиков', selected:null};
  let width = 0;
  let plot;

  function element(tag, attributes = {}, value) {
    const shape = document.createElementNS(namespace, tag);
    for (const [name, content] of Object.entries(attributes)) shape.setAttribute(name, content);
    if (value !== undefined) shape.textContent = value;
    return shape;
  }

  function scale(values) {
    const low = Math.min(...values);
    const high = Math.max(...values);
    const padding = Math.max(1, Math.ceil((high - low) / 10));
    const minimum = Math.max(0, low - padding);
    const maximum = high + padding;
    const target = (maximum - minimum) / 4;
    const magnitude = 10 ** Math.floor(Math.log10(target));
    const step = Math.max(1, [1, 2, 5, 10].map(value => value * magnitude).find(value => value >= target));
    return {start:Math.floor(minimum / step) * step, stop:Math.ceil(maximum / step) * step, step};
  }

  function draw() {
    if (!width) return;
    const {points, unit, selected} = chart;
    svg.replaceChildren();
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    const values = points.filter(point => point.value !== null).map(point => point.value);
    if (!values.length) {
      plot = null;
      svg.append(element('text', {x:width / 2, y:height / 2, 'text-anchor':'middle', class:'social-chart-label'}, 'Нет замеров за период'));
      return;
    }

    const range = scale(values);
    const left = Math.max(47, format.format(range.stop).length * 7 + 13), right = width - 20, top = 33, bottom = 212;
    plot = {left, right};
    const x = index => points.length === 1 ? (left + right) / 2 : left + index / (points.length - 1) * (right - left);
    const y = value => bottom - (value - range.start) / (range.stop - range.start) * (bottom - top);
    svg.append(element('text', {x:left, y:15, class:'social-chart-label'}, `Количество ${unit}`));
    for (let tick = range.start; tick <= range.stop; tick += range.step) {
      svg.append(element('line', {x1:left, x2:right, y1:y(tick), y2:y(tick), class:'social-chart-grid'}));
      svg.append(element('text', {x:left - 8, y:y(tick) + 4, 'text-anchor':'end', class:'social-chart-label'}, format.format(tick)));
    }

    const labelCount = Math.min(Math.max(2, Math.floor((right - left) / 46) + 1), 12, points.length);
    for (let i = 0; i < labelCount; i++) {
      const index = Math.round(i * (points.length - 1) / Math.max(labelCount - 1, 1));
      const date = points[index].date;
      svg.append(element('text', {x:x(index), y:235, 'text-anchor':'middle', class:'social-chart-label'}, `${date.slice(8)}.${date.slice(5, 7)}`));
    }

    let path = '';
    let previous;
    const isolated = new Set();
    for (const [index, point] of points.entries()) {
      if (point.value === null) {
        previous = null;
        continue;
      }
      const connected = previous && previous.approximate === point.approximate;
      if (connected) isolated.delete(index - 1);
      else isolated.add(index);
      path += `${connected ? 'L' : 'M'}${x(index)} ${y(point.value)} `;
      previous = point;
    }
    svg.append(element('path', {d:path, class:'social-chart-line'}));

    const selectedIndex = points.findIndex(point => point.date === selected);
    const guide = element('line', {y1:top, y2:bottom, class:'social-chart-guide'});
    const focus = element('circle', {r:5, class:'social-chart-point is-focused'});
    const showValues = points.length <= 10 && (right - left) / Math.max(1, points.length - 1) >= 80;
    for (const [index, point] of points.entries()) {
      if (point.value !== null && (points.length <= 31 || isolated.has(index))) {
        svg.append(element('circle', {cx:x(index), cy:y(point.value), r:points.length <= 31 ? 3.5 : 2.7, class:'social-chart-point'}));
        if (showValues) {
          const anchor = points.length === 1 ? 'middle' : index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle';
          svg.append(element('text', {x:x(index), y:y(point.value) - 10, 'text-anchor':anchor, class:'social-chart-value'},
            `${point.approximate ? '≈ ' : ''}${format.format(point.value)}`));
        }
      }
    }
    svg.append(guide, focus);
    plot.highlight = index => {
      if (index < 0) {
        guide.setAttribute('visibility', 'hidden');
        focus.setAttribute('visibility', 'hidden');
        return;
      }
      guide.setAttribute('visibility', 'visible');
      guide.setAttribute('x1', x(index));
      guide.setAttribute('x2', x(index));
      const {value} = points[index];
      focus.setAttribute('visibility', value === null ? 'hidden' : 'visible');
      if (value !== null) {
        focus.setAttribute('cx', x(index));
        focus.setAttribute('cy', y(value));
      }
    };
    plot.highlight(selectedIndex);
  }

  function pointIndex(event) {
    const x = event.clientX - svg.getBoundingClientRect().left;
    const portion = (x - plot.left) / (plot.right - plot.left);
    return Math.max(0, Math.min(chart.points.length - 1, Math.round(portion * (chart.points.length - 1))));
  }

  svg.addEventListener('pointermove', event => {
    if (!plot || event.pointerType === 'touch') return;
    const index = pointIndex(event);
    plot.highlight(index);
    onHover(chart.points[index]);
  });
  svg.addEventListener('pointerleave', () => {
    plot?.highlight(chart.points.findIndex(point => point.date === chart.selected));
    onHover(null);
  });
  svg.addEventListener('click', event => {
    if (plot) onSelect(chart.points[pointIndex(event)].date);
  });
  new ResizeObserver(([entry]) => {
    width = Math.floor(entry.contentRect.width);
    draw();
  }).observe(svg);

  return {
    render(points, unit, selected) {
      chart = {points, unit, selected};
      draw();
    },
  };
}
