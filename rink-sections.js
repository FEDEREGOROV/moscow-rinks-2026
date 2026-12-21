(() => {
  const venues = {
    luzhniki: {name: 'Каток «Лужники»', archive: 'reviews-data.json', yandexId: '213700526687', twoGisId: '70000001109847197'},
    gorky: {name: 'Каток Парка Горького', archive: 'gorky-rink-reviews.json', yandexId: '43294988865', twoGisId: '70000001109947939'},
    vdnh: {name: 'Каток на ВДНХ', archive: 'vdnh-rink-reviews.json', yandexId: '28838459376', twoGisId: '70000001094764351'},
    gum: {name: 'ГУМ-каток', archive: 'gum-rink-reviews.json', yandexId: '1008627065', twoGisId: '70000001066727003'}
  };
  const raw = 'https://raw.githubusercontent.com/FEDEREGOROV/moscow-rinks-2026/main/';
  const minutes = 60_000;

  function selectedRink() {
    const key = new URLSearchParams(location.search).get('rink');
    return Object.hasOwn(venues, key) ? key : '';
  }

  function pageUrl(section, rink = '') {
    const news = section === 'news';
    const params = new URLSearchParams(news ? {object: 'rinks'} : {});
    if (rink) params.set('rink', rink);
    const url = news ? 'news.html' : 'reviews-overview.html';
    return params.size ? url + '?' + params : url;
  }

  function showTabs(nav, section, selected, includeAll = false) {
    const tabs = Object.entries(venues).map(([key, {name}]) => [key, name]);
    if (includeAll) tabs.unshift(['', 'Все катки']);
    nav.replaceChildren(...tabs.map(([key, label]) => {
      const link = document.createElement('a');
      link.textContent = label;
      link.href = pageUrl(section, key);
      link.dataset.rink = key;
      if (key === selected) link.setAttribute('aria-current', 'page');
      return link;
    }));
  }

  async function loadMentions(minimumDate) {
    const revision = minimumDate || Math.floor(Date.now() / minutes);
    const file = 'rink-mentions.json?archive=2&v=' + encodeURIComponent(revision);
    const minimum = Date.parse(minimumDate);
    const read = async url => {
      const response = await fetch(url, {cache: 'no-store', signal: AbortSignal.timeout(8000)});
      if (!response.ok) throw new Error('Выгрузка катков недоступна.');
      const snapshot = await response.json();
      const timestamp = Date.parse(snapshot.updatedAt);
      if (!snapshot.rinks || !Number.isFinite(timestamp) || (Number.isFinite(minimum) && timestamp < minimum)) {
        throw new Error('Выгрузка катков ещё публикуется.');
      }
      return snapshot;
    };
    return location.hostname === 'federegorov.github.io'
      ? read(raw + file).catch(() => read(file))
      : read(file).catch(() => read(raw + file));
  }

  const embedded = window !== window.parent && selectedRink()
    && new URLSearchParams(location.search).get('embed') === 'rink';
  if (embedded) document.documentElement.classList.add('rink-section-embedded');
  window.rinkSections = {venues, pageUrl, selectedRink, showTabs, loadMentions, embedded};
})();
