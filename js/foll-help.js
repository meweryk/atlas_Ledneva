/* ============================================================
   foll-help.js — окно «Метод Фолля: как измерять» (кнопка «i»).
   Сразу раскрыт способ, который подходит этому устройству.
   ============================================================ */
(function () {
    'use strict';
    const dlg = document.getElementById('helpDialog');
    if (!dlg) return;
    const items = [...dlg.querySelectorAll('[data-help-item]')];
    const phone = /Android|iPhone|iPad/i.test(navigator.userAgent), app = !!window.Capacitor?.isNativePlatform?.();
    function open(name) {
        const pick = name || (app ? 'phone' : phone ? 'manual' : 'pc');
        items.forEach(d => { d.open = d.dataset.helpItem === pick; });
        dlg.showModal();
        const body = dlg.querySelector('.help-body');
        body.scrollTop = 0;
        if (name) items.find(d => d.open)?.scrollIntoView({ block: 'start' });
    }
    document.addEventListener('click', e => { const b = e.target.closest('[data-help]'); if (b) open(b.dataset.help); });
    document.getElementById('helpClose').addEventListener('click', () => dlg.close());
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
})();
