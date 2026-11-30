// Shared adapter for the Russian-hosted EvaMaps map on venue pages.
window.VenueMap = (() => {
  function create(id, center, zoom) {
    if (!window.EvaMaps) {
      document.getElementById(id).textContent = 'Не удалось загрузить карту.';
      return null;
    }
    return EvaMaps.create(id, {
      center: [center[1], center[0]],
      zoom,
      theme: 'light',
      cooperative: true
    });
  }

  function addPoint(map, coords, {title, lines = [], href, color = '#16789a'}) {
    const lngLat = Array.isArray(coords) ? [coords[1], coords[0]] : [coords.lon, coords.lat];
    const content = document.createElement('div');
    content.className = 'map-popup';
    const heading = document.createElement('strong');
    heading.textContent = title;
    content.append(heading);
    for (const line of lines) {
      const span = document.createElement('span');
      span.textContent = line;
      content.append(span);
    }
    if (href && /^https?:\/\//i.test(href)) {
      const anchor = document.createElement('a');
      anchor.href = href;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.textContent = 'Официальный источник';
      content.append(anchor);
    }
    const popup = EvaMaps.popup().setContent(content);
    const marker = EvaMaps.marker(lngLat, {appearance:'dot', color, hint:title})
      .setPopup(popup)
      .addTo(map);
    return {marker, popup, lngLat};
  }

  function focus(map, point, zoom = 14) {
    map.setView(point.lngLat, zoom);
    point.popup.setLngLat(point.lngLat).openOn(map);
  }

  return {create, addPoint, focus};
})();
