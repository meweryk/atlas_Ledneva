/* ============================================================
   device.js — прибор Фолля на вкладке «Фолль».
   • Компьютер: показания даёт программа Pribor_Foll.exe, запущенная
     на этом же компьютере (127.0.0.1:47201).
   • Приложение Android: прибор подключён к телефону кабелем через
     переходник OTG, его читает VollUsbPlugin.java.
   Замер привязан к точке и стороне, выбранным в момент касания.
   ============================================================ */
(function () {
    'use strict';
    const $ = id => document.getElementById(id);
    const box = $('follDevice');
    const cap = window.Capacitor, native = !!cap?.isNativePlatform?.();
    const usb = native ? cap.Plugins?.VollUsb : null;
    // В браузере телефона прибора нет: только в приложении
    if (!box || (native ? !usb : !window.EventSource || /Android|iPhone|iPad/i.test(navigator.userAgent))) return;
    // Клавиши «пробел» на телефоне нет: вместо неё кнопка
    if (native) $('devHold').hidden = false;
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

    // «Записывать сразу»: точка записывается и сменяется, только когда щупа нет WAIT мс.
    // Вернули щуп раньше — та же точка меряется заново, остаётся последнее показание.
    const WAIT = 3000;
    let held = null, tick = 0;   // held = { tg, r } — показание ждёт записи
    const about = r => r.value + (r.drop ? ', падение на ' + r.drop + ' (было ' + r.first + ')' : '');
    function unhold() { clearInterval(tick); held = null; }
    function arm() {
        clearInterval(tick);
        const until = performance.now() + WAIT, { tg, r } = held;
        const left = () => {
            const s = Math.ceil((until - performance.now()) / 1000);
            if (s <= 0) { flush(); return; }
            say(`${tg.text}: ${about(r)}. Запишу через ${s} с. Не попали в точку — коснитесь ещё раз.`, r.drop ? 'warn' : 'ok');
        };
        left(); tick = setInterval(left, 200);
    }
    function flush() {
        const { tg, r } = held;
        unhold();
        const res = window.Foll.commit(tg, r.value, r.drop);
        if (res !== true) { say(res, 'warn'); return; }
        beep(660, .15);
        say(tg.text + ': записано ' + about(r), r.drop ? 'warn' : 'ok');
        window.Foll.next(tg);
    }
    // Касание отменено (связь, вкладка): ждущее показание всё равно записываем
    function dropTouch() { const was = M.touch; M.touch = null; target = null; if (held && was) arm(); }

    const M = new window.VollMeter({
        onLive(e) {
            if (e.phase === 'калибровка') { say('Калибровка готова. Разомкните электроды.', 'ok'); return; }
            if (!target) {
                target = window.Foll.target(); phase = ''; drop = null;
                // другая точка — прежнюю записываем, не дожидаясь срока; та же — отсчёт останавливаем
                if (held) { if (target && target.p === held.tg.p && target.side === held.tg.side) clearInterval(tick); else { const t = target; flush(); target = t; } }
            }
            show(e.value);
            if (target && target.vrt) window.FollVrt.live(target, e.value);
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
            if (!r && held) { show(held.r.value); arm(); return; }   // щуп соскользнул, нового показания нет
            if (!r) { show(null); say(M.K ? 'Готов. Коснитесь точки щупом.' : ''); return; }
            show(r.value);
            if (!tg) return;
            const text = about(r), kind = r.drop ? 'warn' : 'ok';
            if (tg.blind) { const res = window.Foll.commit(tg, r.value, r.drop); say(res === true ? 'Принято: ' + r.value : res, res === true ? 'ok' : 'warn'); return; }
            if (!$('devNext').checked) {
                say(window.Foll.fill(tg, r.value, r.drop) ? tg.text + ': ' + text + '. ' + (tg.done || 'Нажмите «Записать» или измерьте ещё раз.') : tg.text + ': ' + window.Foll.why(tg), kind);
                return;
            }
            if (tg.p) { window.Foll.fill(tg, r.value, r.drop); held = { tg, r }; arm(); return; }
            const res = window.Foll.commit(tg, r.value, r.drop);
            say(res === true ? tg.text + ': записано ' + text : res, res === true ? kind : 'warn');
        }
    });

    function paint() {
        box.classList.toggle('is-on', !!es);
        $('devConnect').textContent = es ? 'Отключить' : 'Подключить прибор';
        $('devDot').classList.toggle('is-ok', online);
        $('devLive').hidden = !es;
        $('devCal').disabled = $('devHold').disabled = !online;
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
    function onRaw(v) {
        if (grab) { grab.push(v); return; }
        if (visible() && !$('follDialog').open) M.push(v, performance.now());
        else if (M.touch) dropTouch();   // ушли со вкладки — замер отменён
    }
    function onState(on, why) {
        online = on; dropTouch(); paint(); window.FollDrugs?.state(online);
        if (online) ready(); else { show(null); say(why, 'warn'); }
    }
    const WHY = {
        none: 'Прибор не найден. Подключите его к телефону через переходник OTG.',
        denied: 'Нет разрешения на прибор. Нажмите «Отключить», затем «Подключить прибор» и разрешите доступ.',
        ask: 'Телефон спрашивает разрешение на прибор. Разрешите.',
        host: 'Этот телефон не умеет подключать USB-устройства (нет режима OTG).',
        open: 'Прибор виден, но не отвечает. Отсоедините кабель и подключите снова.'
    };
    let usbReady = null;
    function connectUsb() {
        es = { close() { usb.stop().catch(() => {}); } };
        say('Ищу прибор…');
        usbReady = usbReady || Promise.all([
            usb.addListener('raw', e => { if (es && online) onRaw(e.v); }),
            usb.addListener('state', e => { if (es) onState(!!e.on, WHY[e.why] || WHY.none); })
        ]);
        usbReady.then(() => es && usb.start()).catch(e => say('Ошибка USB: ' + (e?.message || e), 'warn'));
        paint();
    }
    function connect() {
        if (es) return;
        if (usb) { connectUsb(); return; }
        es = new EventSource(URL_);
        say('Соединяюсь… Если браузер спросит про доступ к приложениям на устройстве, разрешите.');
        es.onmessage = e => onRaw(+e.data);
        es.addEventListener('state', e => onState(e.data === 'on', 'Прибор не найден. Проверьте кабель и закройте другие программы прибора.'));
        es.onerror = () => {
            if (online) window.FollDrugs?.state(false);
            online = false; dropTouch(); paint(); show(null);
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
        if (online) window.FollDrugs?.state(false);
        if (es) es.close();
        es = null; online = false; show(null); say(''); dropTouch(); paint();
    }

    $('devConnect').addEventListener('click', () => {
        if (get('on') === '1' && box.classList.contains('is-on')) { put('on', '0'); disconnect(); } else { put('on', '1'); connect(); }
    });
    $('devCal').addEventListener('click', () => {
        if (M.calibrate()) { put('k', JSON.stringify([today(), M.K])); } else say('Нет сигнала. Замкните электроды плотнее и нажмите ещё раз.', 'warn');
    });
    $('devHold').addEventListener('click', () => { if (M.touch) M.manual(performance.now()); else say('Сначала коснитесь точки щупом.', 'warn'); });
    $('devNext').checked = get('auto') === '1';
    $('devNext').addEventListener('change', e => {
        put('auto', e.target.checked ? '1' : '0');
        if (held && !e.target.checked) { const { tg } = held; unhold(); say(tg.text + ': нажмите «Записать» или измерьте ещё раз.'); }
    });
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
        dropTouch(); grab = [];
        await new Promise(r => setTimeout(r, ms));
        const a = grab; grab = null;
        return a.length < 5 ? null : a.map(raw => toScale(100000 / raw));
    }
    async function sample(ms) { const a = await samples(ms); return a && window.VollMeter.mean(a); }
    // Команды ячейкам памяти (раздел «Препараты»)
    async function cmd(op, cells) {
        if (!online) return { ok: false, error: 'прибор не подключён' };
        dropTouch();
        if (usb) {
            try { return JSON.parse((await usb.cmd({ op, cells: cells.join(',') })).json); } catch (e) { return { ok: false, error: e?.message || 'команда не выполнена' }; }
        }
        try {
            const r = await fetch('http://127.0.0.1:47201/cmd?op=' + op + '&cells=' + cells.join(','), { method: 'POST', headers: { 'X-Voll': '1' } });
            if (r.ok) return await r.json();
        } catch (e) { /* ниже */ }
        return { ok: false, error: 'программа прибора не выполнила команду. Нужна Pribor_Foll.exe версии 1.9 или новее' };
    }
    window.FollDevice = { unhold, cmd, sample, samples, calibrated: () => !!M.K, online: () => online, resume() { if (get('on') === '1' && !es) connect(); } };
    paint();
})();
