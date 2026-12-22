(() => {
  const overview = document.getElementById('reviews-overview');
  const object = document.getElementById('reviews-overview-object');
  const rinkTabs = document.getElementById('review-rink-tabs');
  const requestedRink = rinkSections.selectedRink();
  const requestedObject = new URLSearchParams(location.search).get('object');
  if (requestedRink) object.value = 'rink';
  else if ([...object.options].some(option => option.value === requestedObject)) object.value = requestedObject;
  const rink = object.value === 'rink' ? requestedRink || 'luzhniki' : '';

  if (location.hash === '#instagram-mentions') {
    const url = new URL(rink ? rinkSections.pageUrl('news', rink) : 'news.html', location.href);
    const topic = object.selectedOptions[0].dataset.topic;
    if (topic && !rink) url.searchParams.set('object', topic);
    url.hash = 'sources-instagram';
    location.replace(url);
    return;
  }

  object.dataset.rink = rink;
  if (rink) {
    rinkTabs.hidden = false;
    rinkSections.showTabs(rinkTabs, 'reviews', rink);
    const title = 'Отзывы · ' + rinkSections.venues[rink].name;
    overview.querySelector('h1').textContent = title;
    document.title = title;
  }

  object.addEventListener('change', () => {
    if (!rink && object.value !== 'rink') return;
    const url = new URL(location.href);
    url.searchParams.delete('rink');
    url.searchParams.delete('object');
    if (object.value === 'rink') url.searchParams.set('rink', 'luzhniki');
    else if (object.value !== 'all') url.searchParams.set('object', object.value);
    location.assign(url);
  });
})();
