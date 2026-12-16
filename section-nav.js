(() => {
  document.addEventListener('DOMContentLoaded', () => {
    const page = location.pathname.split('/').pop() || 'index.html';
    const aqua = page.startsWith('aquaparks');
    const bsa = page.startsWith('bsa');
    const tennis = page.startsWith('tennis');
    const news = page.startsWith('news');
    const marketing = page === 'marketing.html';
    const updates = page === 'updates.html';
    const feedback = page === 'feedback.html';
    const reviews = page === 'reviews-overview.html';
    document.documentElement.dataset.section = aqua ? 'aquaparks' : bsa ? 'bsa' : tennis ? 'tennis' : marketing ? 'marketing' : news ? 'news' : updates ? 'updates' : feedback ? 'feedback' : reviews ? 'reviews' : 'rinks';
    const header = document.querySelector('.topbar');
    const anchor = reviews ? document.getElementById('reviews-overview') : header;
    if (!anchor) return;
    const primary = document.createElement('nav');
    primary.className = 'primary-nav has-sections wrap';
    primary.setAttribute('aria-label', 'Главные разделы');
    const sections = document.createElement('div');
    sections.className = 'primary-sections';
    for (const [label, href, active] of [
      ['Катки', 'index.html', !aqua && !bsa && !tennis && !marketing && !news && !updates && !feedback && !reviews],
      ['Аквакомплексы', 'aquaparks.html', aqua],
      ['БСА', 'bsa.html', bsa],
      ['Дворец тенниса', 'tennis.html', tennis],
      ['Маркетинг', 'marketing.html', marketing],
      ['Новости', 'news.html', news],
      ['Отзывы', 'reviews-overview.html', reviews],
      ['Обновления', 'updates.html', updates]
    ]) {
      const item = document.createElement('a');
      item.href = href;
      item.textContent = label;
      if (active) item.setAttribute('aria-current', 'page');
      sections.append(item);
    }
    primary.append(sections);
    const feedbackLink = document.createElement('a');
    feedbackLink.href = 'feedback.html';
    feedbackLink.className = 'feedback-link';
    feedbackLink.setAttribute('aria-label', 'Вопросы и предложения');
    feedbackLink.innerHTML = '<span class="feedback-full">Вопросы и предложения</span><span class="feedback-short" aria-hidden="true">Предложения</span>';
    if (feedback) feedbackLink.setAttribute('aria-current', 'page');
    primary.append(feedbackLink);
    anchor.before(primary);
    const updatesLink = primary.querySelector('a[href="updates.html"]');
    if (!updates) {
      fetch('updates-data.json', {cache:'no-store'}).then(response => response.ok ? response.json() : null).then(data => {
        if (!data) return;
        const seen = localStorage.getItem('luzhniki-updates-seen') || '';
        const count = (data.changes || []).filter(change => change.detectedAt > seen).length;
        if (count) {
          const badge = document.createElement('span');
          badge.className = 'nav-badge';
          badge.textContent = count > 99 ? '99+' : String(count);
          badge.setAttribute('aria-label', `${count} новых изменений`);
          updatesLink.append(badge);
        }
      }).catch(() => {});
    }
    for (const nav of [sections, header?.querySelector('nav')]) {
      const current = nav?.querySelector('[aria-current="page"]');
      if (!current || nav.scrollWidth <= nav.clientWidth) continue;
      nav.scrollLeft += current.getBoundingClientRect().left - nav.getBoundingClientRect().left - (nav.clientWidth - current.clientWidth) / 2;
    }
  });
})();
