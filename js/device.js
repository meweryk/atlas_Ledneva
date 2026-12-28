/* ============================================================
   device.js — прибор Фолля на вкладке «Фолль» (только компьютер).
   Показания даёт программа Pribor_Foll.exe, запущенная на этом же
   компьютере (127.0.0.1:47201). Атлас их только читает.
   Замер привязан к точке и стороне, выбранным в момент касания.
   ============================================================ */
(function () {
    'use strict';
    const $ = id => document.getElementById(id);
    const box = $('follDevice');
    // На телефоне такой программы нет: прибор там подключается иначе
    if (!box || !window.EventSource || window.Capacitor?.isNativePlatform?.() || /Android|iPhone|iPad/i.test(navigator.userAgent)) return;
    box.hidden = false;

    const URL_ = 'http://127.0.0.1:47201/stream';
    const get = k => { try { return localStorage.getItem('atlas_ledneva_dev_' + k); } catch (e) { return null; } };
    const put = (k, v) => { try { localStorage.setItem('atlas_ledneva_dev_' + k, v); } catch (e) { /* не запомнится */ } };
    const today = () => new Date().toDateString();

    let es = null, online = false, target = null, phase = '', drop = null, timer = 0;

    const visible = () => $('follPage').style.display !== 'none' && window.Foll.measuring();
    function say(text, kind) { $('devState').textContent = text; $('devState').className = 'dev-state' + (kind ? ' is-' + kind : ''); }
    function show(v) { $('devVal').textContent = v === null ? '–' : Math.round(v); $('devFill').style.width = (v || 0) + '%'; }

    let ac = null;
    function beep(f, n) {
        try {
            ac = ac || new AudioContext();
            const o = ac.createOscillator(), g = ac.createGain();
            o.frequency.value = f; g.gain.setValueAtTime(.15, ac.currentTime); g.gain.exponentialRampToValueAtTime(.001, ac.currentTime + n);
            o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + n + .02);
        } catch (e) { /* без звука */ }
    }

    const M = new window.VollMeter({
        onLive(e) {
            if (e.phase === 'калибровка') { say('Калибровка готова. Разомкните электроды.', 'ok'); return; }
            if (!target) { target = window.Foll.target(); phase = ''; drop = null; }
            show(e.value);
            if (e.phase !== phase) { if (e.phase === 'готово') beep(1175, .35); phase = e.phase; }
            const n = target ? target.text + ': ' : '', V = Math.round(e.plateau || 0);
            const t = {
                'устанавливается': ['держите щуп…'], 'слабо': ['слабое касание, не записываю'],
                'падает без плато': ['всё время падает, нажмите чуть сильнее', 'warn'], 'растёт': ['всё время растёт, ослабьте нажим', 'warn'],
                'плато': [V + ', проверяю падение…', 'ok'], 'готово': [V + ', можно убирать щуп', 'ok'],
                'падает': ['стрелка падает, ' + V + ' → ' + Math.round(e.value), 'warn'],
                'упала': [drop ? 'падение ' + drop.first + ' → ' + drop.value + ', можно убирать щуп' : '', 'warn']
            }[e.phase];
            if (t) say(n + t[0], t[1]);
        },
        onLock(r) {
            if (r.drop) { drop = r; if (r.final) beep(440, .4); } else { drop = null; beep(880, .18); }
            if (target) window.Foll.fill(target, r.value, r.drop);
        },
        onEnd(r) {
            $('devFill').style.width = '0';
            const tg = target; target = null;
            if (!r) { show(null); say(M.K ? 'Готов. Коснитесь точки щупом.' : ''); return; }
            show(r.value);
            if (!tg) return;
            const text = r.value + (r.drop ? ', падение на ' + r.drop + ' (было ' + r.first + ')' : ''), kind = r.drop ? 'warn' : 'ok';
            if (tg.blind) { const res = window.Foll.commit(tg, r.value, r.drop); say(res === true ? 'Принято: ' + r.value : res, res === true ? 'ok' : 'warn'); return; }
            if (!$('devNext').checked) {
                say(window.Foll.fill(tg, r.value, r.drop) ? tg.text + ': ' + text + '. Нажмите «Записать» или измерьте ещё раз.' : tg.text + ': ' + (tg.drug ? window.FollDrugs.why(tg) : 'выбрали другую точку, значение не сохранено'), kind);
                return;
            }
            const res = window.Foll.commit(tg, r.value, r.drop);
            if (res !== true) { say(res, 'warn'); return; }
            say(tg.text + ': записано ' + text, kind);
            window.Foll.next(tg);
        }
    });

    function paint() {
        box.classList.toggle('is-on', !!es);
        $('devConnect').textContent = es ? 'Отключить' : 'Подключить прибор';
        $('devDot').classList.toggle('is-ok', online);
        $('devLive').hidden = !es;
        $('devCal').disabled = !online;
    }
    function ready() {
        if (M.K) say('Готов. Коснитесь точки щупом.');
        else say('Замкните электроды и нажмите «Калибровка».');
    }
    // Chrome отдельно спрашивает, можно ли сайту обращаться к программе на этом компьютере
    async function access() {
        for (const name of ['loopback-network', 'local-network-access']) {
            try { return (await navigator.permissions.query({ name })).state; } catch (e) { /* другая версия браузера */ }
        }
        return '';
    }
    function connect() {
        if (es) return;
        es = new EventSource(URL_);
        say('Соединяюсь… Если браузер спросит про доступ к приложениям на устройстве, разрешите.');
        es.onmessage = e => {
            if (grab) { grab.push(+e.data); return; }
            if (visible() && !$('follDialog').open) M.push(+e.data, performance.now());
            else if (M.touch) { M.touch = null; target = null; }   // ушли со вкладки — замер отменён
        };
        es.addEventListener('state', e => {
            online = e.data === 'on'; target = null; M.touch = null; paint(); window.FollDrugs?.state(online);
            if (online) ready(); else { show(null); say('Прибор не найден. Проверьте кабель и закройте AlfaMain и AlfaVRT.', 'warn'); }
        });
        es.onerror = () => {
            if (online) window.FollDrugs?.state(false);
            online = false; target = null; M.touch = null; paint(); show(null);
            say('Нет связи. Запустите Pribor_Foll.exe на этом компьютере.', 'warn');
            access().then(a => {
                if (online || !box.classList.contains('is-on')) return;
                if (a === 'denied') say('Браузер запретил связь с прибором. Нажмите значок слева от адреса сайта и разрешите доступ к локальной сети или приложениям на устройстве.', 'warn');
                if (a === 'prompt') say('Нет связи. Запустите Pribor_Foll.exe на этом компьютере. Если браузер спросит про доступ к приложениям на устройстве, разрешите.', 'warn');
            });
            // после отказа браузер сам не переподключается
            if (es && es.readyState === 2) { es = null; clearTimeout(timer); timer = setTimeout(() => { if (get('on') === '1') connect(); }, 5000); $('devLive').hidden = false; $('devConnect').textContent = 'Отключить'; box.classList.add('is-on'); }
        };
        paint();
    }
    function disconnect() {
        clearTimeout(timer);
        if (es) es.close();
        es = null; online = false; target = null; M.touch = null; show(null); say(''); paint();
    }

    $('devConnect').addEventListener('click', () => {
        if (get('on') === '1' && box.classList.contains('is-on')) { put('on', '0'); disconnect(); } else { put('on', '1'); connect(); }
    });
    $('devCal').addEventListener('click', () => {
        if (M.calibrate()) { put('k', JSON.stringify([today(), M.K])); } else say('Нет сигнала. Замкните электроды плотнее и нажмите ещё раз.', 'warn');
    });
    $('devNext').checked = get('auto') === '1';
    $('devNext').addEventListener('change', e => put('auto', e.target.checked ? '1' : '0'));
    // Пробел во время касания фиксирует значение, как в AlfaMain
    document.addEventListener('keydown', e => {
        if (e.code !== 'Space' || !M.touch || !visible()) return;
        e.preventDefault(); e.stopPropagation(); M.manual(performance.now());
    }, true);

    // Калибровка действует до конца дня
    try { const [d, k] = JSON.parse(get('k')) || []; if (d === today() && k > 150) M.K = k; } catch (e) { /* калибровки нет */ }
    // Атлас открыт программой прибора — подключаемся без нажатий
    if (new URLSearchParams(location.search).has('pribor')) {
        put('on', '1');
        history.replaceState(null, '', location.pathname + location.hash);
    }
    // Среднее показание за отрезок времени, без захвата и падения (проверка влияния)
    let grab = null;
    const toScale = c => window.VollMeter.fix(Math.min(99, c / M.K * 99));
    async function samples(ms) {
        M.touch = null; target = null; grab = [];
        await new Promise(r => setTimeout(r, ms));
        const a = grab; grab = null;
        return a.length < 5 ? null : a.map(raw => toScale(100000 / raw));
    }
    async function sample(ms) { const a = await samples(ms); return a && window.VollMeter.mean(a); }
    // Команды ячейкам памяти (раздел «Препараты»)
    async function cmd(op, cells) {
        if (!online) return { ok: false, error: 'прибор не подключён' };
        M.touch = null; target = null;
        try {
            const r = await fetch('http://127.0.0.1:47201/cmd?op=' + op + '&cells=' + cells.join(','), { method: 'POST', headers: { 'X-Voll': '1' } });
            if (r.ok) return await r.json();
        } catch (e) { /* ниже */ }
        return { ok: false, error: 'программа прибора не выполнила команду. Нужна Pribor_Foll.exe версии 1.9 или новее' };
    }
    window.FollDevice = { cmd, sample, samples, calibrated: () => !!M.K, online: () => online, resume() { if (get('on') === '1' && !es) connect(); } };
    paint();
})();
