(() => {
  const panel = document.querySelector('[data-review-venue], [data-reviews-overview]');
  if (!panel) return;
  const overview = panel.hasAttribute('data-reviews-overview');
  const yandexId = panel.dataset.yandexId;
  if (!overview && !/^\d+$/.test(yandexId || '')) return;
  panel.innerHTML = `
    <div class="news-toolbar">
      <div class="news-views" id="reviews-providers" role="group" aria-label="Источник отзывов">
        <button type="button" data-provider="all" aria-pressed="true">Все</button>
        <button type="button" data-provider="yandex" aria-pressed="false">Яндекс Карты</button>
        <button type="button" data-provider="2gis" aria-pressed="false">2ГИС</button>
        ${overview ? `<button type="button" data-provider="afisha" aria-pressed="false">Яндекс Афиша</button>
        <button type="button" data-provider="otzovik" aria-pressed="false">Отзовик</button>` : ''}
      </div>
      <div class="news-update-actions">
        <button type="button" id="reviews-refresh" class="news-button news-button-primary">${overview ? 'Проверить отзывы' : 'Обновить'}</button>
      </div>
    </div>
    ${overview ? '' : '<p class="news-updated reviews-update-note">Яндекс Карты обновляются ежедневно в 19:00 по Москве. В 2ГИС загружен архив.</p>'}
    <p id="reviews-sync" class="news-updated reviews-update-note" role="status"></p>
    ${overview ? '<div id="reviews-yandex-badges" class="reviews-yandex-badges" role="group" aria-label="Количество отзывов в Яндекс Картах"></div>' : `<div class="reviews-yandex-badge">
      <iframe title="Рейтинг объекта в Яндекс Картах" src="https://yandex.ru/sprav/widget/rating-badge/${yandexId}?type=rating" width="150" height="50" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>
      <div>
        <a id="reviews-yandex-total" href="https://yandex.ru/maps/org/${yandexId}/reviews/" target="_blank" rel="noopener noreferrer">Отзывы в Яндекс Картах</a>
        <p id="reviews-yandex-counter" class="reviews-note" hidden></p>
        <p id="reviews-yandex-archive-count" class="reviews-note" hidden></p>
      </div>
    </div>`}
    <p id="reviews-empty" class="news-empty" hidden>В списке пока нет отзывов из этого источника.</p>
    <div id="reviews-data-view" hidden>
      <section class="news-stats" aria-labelledby="reviews-chart-title">
        <div class="news-stats-header">
          <div>
            <h2 id="reviews-chart-title">Отзывы по дням</h2>
            <div class="news-stats-range">
              <p id="reviews-chart-range"></p>
              <button id="reviews-chart-reset" type="button" class="news-link-button" hidden>Все даты</button>
            </div>
          </div>
          <div class="news-stats-period">
            <span id="reviews-chart-period-label">Период</span>
            <div id="reviews-chart-period" class="news-stats-period-buttons" role="group" aria-labelledby="reviews-chart-period-label">
              <button type="button" value="7" aria-pressed="true">7 дней</button>
              <button type="button" value="14" aria-pressed="false">14 дней</button>
              <button type="button" value="30" aria-pressed="false">30 дней</button>
              <button type="button" value="90" aria-pressed="false">90 дней</button>
            </div>
          </div>
        </div>
        <div id="reviews-chart-totals" class="news-stats-totals" role="group" aria-label="Фильтр по оценке">
          <button type="button" class="news-stats-tile" data-review-category="total" aria-pressed="true" aria-controls="reviews-list">
            <span class="news-stats-tile-label">Всего отзывов</span>
            <span id="reviews-chart-total" class="news-stats-tile-count">0</span>
          </button>
          <button type="button" class="news-stats-tile" data-review-category="positive" aria-pressed="false" aria-controls="reviews-list">
            <span class="news-stats-tile-label"><span class="news-stats-key is-positive" aria-hidden="true"></span>Положительные · 4‑5&nbsp;★</span>
            <span id="reviews-chart-positive" class="news-stats-tile-count">0</span>
          </button>
          <button type="button" class="news-stats-tile" data-review-category="negative" aria-pressed="false" aria-controls="reviews-list">
            <span class="news-stats-tile-label"><span class="news-stats-key is-negative" aria-hidden="true"></span>Негативные · 1‑3&nbsp;★</span>
            <span id="reviews-chart-negative" class="news-stats-tile-count">0</span>
          </button>
          <button type="button" class="news-stats-tile" data-review-category="unrated" aria-pressed="false" aria-controls="reviews-list">
            <span class="news-stats-tile-label"><span class="news-stats-key is-neutral" aria-hidden="true"></span>Без оценки</span>
            <span id="reviews-chart-unrated" class="news-stats-tile-count">0</span>
          </button>
        </div>
        <div class="news-stats-viewport" role="region" aria-label="График количества отзывов по дням" tabindex="0">
          <div id="reviews-chart" class="news-stats-chart"></div>
        </div>
        <p id="reviews-chart-day" class="news-stats-detail" role="status"></p>
      </section>
      <div class="news-filter-panel news-filters reviews-feed-controls">
        <label for="reviews-sort">Сортировка
          <select id="reviews-sort">
            <option value="newest">Сначала новые</option>
            <option value="oldest">Сначала старые</option>
            <option value="highest">Сначала положительные</option>
            <option value="lowest">Сначала отрицательные</option>
          </select>
        </label>
      </div>
      <div class="news-results-bar">
        <p id="reviews-count" role="status"></p>
        <button id="reviews-category-reset" type="button" class="news-link-button" hidden>Сбросить фильтр по оценке</button>
      </div>
      <p id="reviews-filtered-empty" class="news-empty" hidden></p>
      <div id="reviews-list" aria-label="Отзывы посетителей"></div>
      <div id="reviews-pagination" class="reviews-toolbar" role="group" aria-label="Страницы архива отзывов" hidden>
        <button type="button" id="reviews-prev" class="news-button" aria-controls="reviews-list">Назад</button>
        <span id="reviews-page" role="status"></span>
        <button type="button" id="reviews-next" class="news-button" aria-controls="reviews-list">Дальше</button>
      </div>
    </div>
    ${overview ? '' : `<div id="reviews-widget-view"><p class="reviews-note">Последние отзывы в виджете Яндекс Карт</p><iframe class="reviews-widget" title="Отзывы об объекте в Яндекс Картах" src="https://yandex.ru/maps-reviews-widget/${yandexId}?comments" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`}
  `;
})();
