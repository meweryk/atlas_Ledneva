// Защита от подмены: чужой сайт не может показать Атлас внутри своей страницы
// и обманом заставить нажать кнопку («кликджекинг»).
(function () {
    'use strict';
    if (window.top === window.self) return;
    let same = false;
    try { same = window.top.location.origin === window.location.origin; } catch (e) { /* чужой сайт */ }
    if (same) return;
    document.documentElement.style.display = 'none';
    window.stop();
})();
