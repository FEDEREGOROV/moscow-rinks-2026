(() => {
  const host = document.getElementById('rink-voices-report');
  const error = document.getElementById('rink-voices-error');

  fetch('rink-voices-report.html')
    .then(response => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.text();
    })
    .then(html => {
      const report = new DOMParser().parseFromString(html, 'text/html');
      const sourceStyle = report.querySelector('style');
      if (!sourceStyle || !report.querySelector('main')) throw new Error('Invalid report');

      const root = host.attachShadow({mode: 'open'});
      const style = document.createElement('style');
      style.textContent = sourceStyle.textContent
        .replace(':root {', ':host {')
        .replaceAll('body{', ':host{')
        .replace('html{scroll-behavior:smooth}', ':host{display:block;scroll-behavior:smooth}');
      root.append(style);
      for (const element of report.body.children) root.append(document.importNode(element, true));

      for (const link of root.querySelectorAll('a[href^="#"]')) {
        link.addEventListener('click', event => {
          const target = root.getElementById(link.getAttribute('href').slice(1));
          if (!target) return;
          event.preventDefault();
          target.scrollIntoView({behavior: 'smooth', block: 'start'});
        });
      }
      for (const link of root.querySelectorAll('a[href^="https://"]')) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      }
    })
    .catch(() => {
      host.hidden = true;
      error.hidden = false;
    });
})();
