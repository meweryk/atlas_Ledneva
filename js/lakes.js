/* ============================================================
   lakes.js — «Световые озёра» внутри Атласа.
   Страница озёр открывается поверх Атласа и при уходе не закрывается,
   а прячется: звук продолжается, пока его не выключат. Пока он идёт,
   над нижним меню виден маленький плеер: вернуться или остановить.
   ============================================================ */
(function () {
    'use strict';

    const PAGE = 'LUXE METALLICS.html';
    const mini = document.getElementById('lakesMini');
    let frame = null, shown = false, timer = null;

    const app = () => { try { return frame && frame.contentWindow.LakesApp; } catch (e) { return null; } };

    function update() {
        const a = app();
        const playing = !!(a && a.playing());
        const on = playing && !shown;
        if (mini.hidden === on) {
            mini.hidden = !on;
            document.body.classList.toggle('lakes-on', on);
        }
        if (on) document.getElementById('lakesMiniTitle').textContent = a.title();
    }

    // start: { freqs, name } — сразу показать и озвучить частоты нозода
    function open(start) {
        if (window.Nozod) window.Nozod.stopAll();   // два звука одновременно не нужны
        if (!frame) {
            frame = document.createElement('iframe');
            frame.id = 'lakesFrame';
            frame.title = 'Световые озёра';
            frame.allow = 'autoplay; microphone; fullscreen';
            frame.src = PAGE + (start ? '?' + new URLSearchParams({ freqs: start.freqs, name: start.name || '', autoPlay: '1' }) : '');
            document.body.appendChild(frame);
            timer = setInterval(update, 700);
        } else {
            const a = app();
            if (a) start ? a.start(start.freqs) : a.enter();
        }
        shown = true;
        frame.hidden = false;
        document.body.classList.add('lakes-open');
        if (!history.state || !history.state.lakes) history.pushState({ lakes: true }, '');
        update();
        frame.focus();
    }

    function hide(page) {
        if (!shown) return;
        shown = false;
        const a = app();
        if (a) a.leave();
        frame.hidden = true;
        document.body.classList.remove('lakes-open');
        if (history.state && history.state.lakes) history.back();
        if (page) {
            const tab = document.getElementById('nav-' + page);
            if (tab) tab.click();
        }
        update();
    }

    window.addEventListener('popstate', () => hide());   // кнопка «Назад» телефона
    document.addEventListener('click', e => {
        const link = e.target.closest('a[href*="LUXE METALLICS"]');
        if (!link) return;
        e.preventDefault();
        open();
    });
    document.getElementById('lakesMiniOpen').addEventListener('click', () => open());
    document.getElementById('lakesMiniStop').addEventListener('click', () => { const a = app(); if (a) a.stop(); update(); });

    window.Lakes = { open, hide };
    if (location.hash === '#lakes') open();
})();
