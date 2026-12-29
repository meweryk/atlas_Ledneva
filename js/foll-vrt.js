/* ============================================================
   foll-vrt.js — раздел «Шиммель» вкладки «Фолль» (ВРТ, как в AlfaVRT).
   • Показание одной точки принимают за 80 («накачанное значение»):
     множитель = 80 / показание, он один для всех маркеров.
   • Маркер — ячейка памяти прибора. Закреплённые маркеры (фильтры)
     остаются в цепи, следующий маркер добавляется к ним.
   • Рядом со шкалой всегда видно настоящее число прибора.
   • Протокол хранится за пользователем, схемы — из справки AlfaVRT.
   Список ячеек и команды прибору — общие с foll-drugs.js.
   ============================================================ */
(function () {
    'use strict';
    const $ = id => document.getElementById(id);
    if (!$('follVrt')) return;
    const KEY = 'atlas_ledneva_foll_vrt', MAX = 20, TOP = 80;
    // Меньшие сдвиги дают нажим и влажность кожи: их не считаем снижением
    const STEP = 10, REAL = 5;
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const L = () => window.FollDrugs, D = () => window.FollDevice;
    const isCell = n => Number.isInteger(n) && n >= 0 && n < 256;

    // Схемы: filter — ячейки-фильтры прибора
    const ORGAN = 'орган', SCHEMES = [
        ['Повышение чувствительности', [0, 1, 2, 3], 'Epiphisis D26 добавляют по одной: 1ue, 2ue, 3ue, 4ue, пока показание не снизится. Затем берут на одну единицу меньше и оставляют фильтром на всё обследование.'],
        ['Поражённый орган', [40, 41], `Орган без фильтра: снижение (−) указывает на орган. С фильтром 40 возврат к 80 (+) указывает на наиболее поражённый орган, с фильтром 41 на источник жалоб.`],
        ['Воспалительный процесс в органе', [42, 43], 'Фильтр 42 для острого процесса, 43 для хронического. Затем добавляют орган: возврат к 80 (+) указывает на него.'],
        ['Геопатогенная нагрузка', [7, 8], `Нагрузка (−), затем нагрузка (−) + ${ORGAN} (+): орган-мишень. Нагрузка (−) + средство (+): подходящее средство.`],
        ['Радиоактивная нагрузка', [24], `Нагрузка (−), затем нагрузка (−) + ${ORGAN} (+): орган-мишень. Нагрузка (−) + средство (+): подходящее средство.`],
        ['Электромагнитные поля', [32], `Нагрузка (−), затем нагрузка (−) + ${ORGAN} (+): орган-мишень. Нагрузка (−) + средство (+): подходящее средство.`],
        ['Полярность инь-ян', [21, 22, 23], 'Льняное масло 21 (−): инь-состояние. Сладкая вода 22 (−): ян-состояние. Ложная полярность 23 (−): полярность нарушена. Масло (−) + сладкая вода (+): гармоничный тип.'],
        ['Вирусные отягощения', [140], `Указание (−), затем указание (−) + нозод (+): вид. Нозод (−) + ${ORGAN} (+): поражённый орган.`],
        ['Бактериальные отягощения', [137], `Указание (−), затем указание (−) + нозод (+): вид. Нозод (−) + ${ORGAN} (+): поражённый орган.`],
        ['Грибковые отягощения', [145, 146], `Указание (−), затем указание (−) + вид грибка (+): вид. Вид грибка (−) + ${ORGAN} (+): орган-мишень.`],
        ['Отягощение ртутью', [170], `Ртуть (−), затем ртуть (−) + ${ORGAN} (+): место отягощения. Ртуть (−) + препарат (+): препарат выведения.`],
        ['Психовегетативные нагрузки', [212, 216], 'Указание (−), затем указание (−) + меридианальный комплекс (+): меридиан. Сначала исключают другие нагрузки.'],
        ['Минералы, витамины, ферменты, гормоны', [166, 143, 174, 144], 'Указание на дефицит (−), затем указание (−) + конкретное вещество (+): недостающее вещество.'],
        ['Резервы адаптации', [201, 202, 203, 204, 205], 'Проверяют по порядку, от первой ступени. Между замерами делают паузу 20–30 секунд.']
    ];

    let tests = null;            // протокол: записи всех пользователей
    let base = null;             // { v, id } — показание точки, принятое за 80
    let fixed = [], cur = null;  // фильтры и проверяемый маркер
    let sent = '', timer = 0, day = '';

    // ---------- Хранение ----------
    function load() {
        let a = null;
        try { a = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* начнём заново */ }
        // данные могли прийти из чужой резервной копии — берём только ожидаемое
        const num = v => typeof v === 'number' && Number.isFinite(v) ? v : 0;
        const list = v => (Array.isArray(v) ? v : []).filter(x => x && isCell(x.n)).slice(0, MAX + 1).map(x => ({ n: x.n, t: String(x.t).slice(0, 120) }));
        tests = (Array.isArray(a?.tests) ? a.tests : []).filter(t => t && typeof t === 'object' && t.base > 0).slice(-3000).map(t => ({
            id: String(t.id || ''), user: String(t.user || ''), t: num(t.t), set: String(t.set || ''), base: num(t.base), value: num(t.value), fixed: list(t.fixed), cur: list([t.cur])[0] || null
        }));
    }
    function save() { try { localStorage.setItem(KEY, JSON.stringify({ tests })); } catch (e) { alert('Не удалось сохранить: память браузера переполнена.'); } }
    const user = () => typeof getActiveUser === 'function' ? getActiveUser() : null;
    const uid = () => Date.now() + '-' + Math.random().toString(36).slice(2, 7);

    // ---------- Шкала ----------
    const scale = (v, b) => Math.min(99, Math.round(v * TOP / b));
    const f2 = x => x.toFixed(2).replace('.', ',');
    // Знак по методу: «−» снижение, «+» у отметки 80
    function sign(v, b, back) {
        const s = scale(v, b);
        if (TOP - s > STEP && b - v > REAL) return ['−', 'снижение', 'warn'];
        if (s - TOP > STEP && v - b > REAL) return ['', 'выше 80', ''];
        return ['+', back ? 'вернулось к 80' : 'держится у 80', 'ok'];
    }
    // Был ли снижен ответ на одни только фильтры: тогда «+» означает возврат
    function fell(set, cells) {
        const key = cells.map(c => c.n ?? c).join(',');
        const t = tests.filter(x => x.set === set && [...x.fixed, ...(x.cur ? [x.cur] : [])].map(c => c.n).join(',') === key).pop();
        return !!t && sign(t.value, t.base)[0] === '−';
    }

    // ---------- Прибор ----------
    const want = () => base ? [...fixed, ...(cur === null ? [] : [cur])] : [];   // саму точку выбирают без маркеров
    const key = () => want().join(',');
    function sync() {
        clearTimeout(timer);
        timer = setTimeout(async () => {
            if ($('follVrt').hidden || !D()?.online()) { paint(); return; }
            if (L().busy()) { sync(); return; }
            const cells = want(), k = cells.join(',');
            if (k === sent) { paint(); return; }
            const r = await L().run(cells.length ? 'connect' : 'clear', cells);
            if ($('follVrt').hidden) return;
            if (r.ok) sent = k; else { sent = '?'; note(r.error, 'warn'); }
            paint();
            if (r.ok && key() !== k) sync();
        }, 200);
    }
    function note(t, kind) { $('vrtNote').textContent = t || ''; $('vrtNote').className = 'res-note' + (kind ? ' is-' + kind : ''); }
    const what = () => want().length ? want().map(n => L().nameOf(n)).join(' + ') : 'без маркера';
    const target = () => ({ vrt: true, base, key: key(), ready: sent === key(), text: base ? what() : 'Точка', done: base ? 'Нажмите «Записать» или измерьте ещё раз.' : 'Нажмите «Принять за 80» или измерьте ещё раз.' });
    const same = t => t.ready && t.base === base && t.key === key();
    const why = t => t.ready ? 'маркер сменили во время замера, повторите' : 'маркер ещё не подключён, повторите замер';
    function live(t, v) { if (t && t.vrt) bar(v); }
    function fill(t, value) {
        if (!same(t)) return false;
        $('vrtVal').value = value;
        bar(value); verdict(value);
        return true;
    }
    const commit = (t, value) => fill(t, value) ? take() : why(t);

    // ---------- Запись ----------
    function reset() { $('vrtVal').value = ''; bar(null); verdict(null); }
    function pick(n) {
        if (cur === n) cur = null;
        else if (fixed.includes(n)) fixed = fixed.filter(x => x !== n);
        else if (fixed.length >= MAX - 1) { note(`Одновременно подключается не больше ${MAX} маркеров.`, 'warn'); return; }
        else cur = n;
        changed();
    }
    function changed() { note(''); reset(); render(); sync(); }
    // Кнопка: сначала принять точку за 80, потом записывать ответы на маркеры
    function take() {
        const s = $('vrtVal').value.trim().replace(',', '.'), v = Number(s);
        if (s === '' || !(v > 0 && v <= 100)) { note('Введите показание прибора, число от 1 до 100.', 'warn'); return 'Нет показания.'; }
        if (!base) {
            if (v < 20) { note('Показание ниже 20 не подходит. Возьмите точку, где оно выше.', 'warn'); return 'Показание ниже 20 не подходит, возьмите другую точку.'; }
            base = { v, id: uid() };
            changed();
            note(v < 40 ? `Точка принята за 80. Множитель большой (× ${f2(TOP / v)}), поэтому случайные колебания тоже видны сильнее. Лучше взять точку с показанием выше 40.` : 'Точка принята за 80. Выберите маркер в списке и измерьте ту же точку.', v < 40 ? 'warn' : 'ok');
            return true;
        }
        const u = user();
        if (!u) { note('Сначала добавьте пользователя на вкладке «История».', 'warn'); return 'Не записано: добавьте пользователя на вкладке «История».'; }
        const named = n => ({ n, t: L().nameOf(n) });
        tests.push({ id: uid(), user: u.id, t: Date.now(), set: base.id, base: base.v, value: v, fixed: fixed.map(named), cur: cur === null ? null : named(cur) });
        save();
        day = new Date().toDateString();
        const r = sign(v, base.v, backNow());
        reset(); render();
        note(`Записано: ${what()}: ${scale(v, base.v)}, ${r[1]}${r[0] ? ` (${r[0]})` : ''}.`, 'ok');
        return true;
    }
    const backNow = () => cur !== null && fixed.length > 0 && fell(base.id, fixed);

    // ---------- Показ ----------
    function bar(v) {
        const b = base ? base.v : null, s = v === null ? null : b ? scale(v, b) : Math.round(v);
        $('vrtBig').textContent = s === null ? '–' : s;
        $('vrtFill').style.width = (s || 0) + '%';
        $('vrtMark').hidden = !b;
        $('vrtReal').textContent = !b ? 'настоящее показание прибора' : `прибор: ${v === null ? '–' : Math.round(v)}, исходное ${b}, множитель × ${f2(TOP / b)}`;
    }
    function verdict(v) {
        const box = $('vrtVerdict');
        box.className = 'drug-result';
        if (v === null || !base) { box.textContent = base ? what() : 'Без маркеров'; return; }
        const r = sign(v, base.v, backNow());
        if (r[2]) box.classList.add('is-' + r[2]);
        box.textContent = `${what()}: ${r[1]}${r[0] ? ` (${r[0]})` : ''}`;
    }
    const chip = (n, attr, title) => `<button type="button" class="drug-chip" ${attr}="${n}" title="${title}">${esc(L().nameOf(n))} <span>×</span></button>`;
    function paint() {
        const on = !!D()?.online();
        $('vrtLink').textContent = !base ? '' : !on ? 'прибор не подключён' : L().busy() ? 'подключаю…' : sent === key() ? 'подключено в приборе' : 'не подключено';
        $('vrtTest').disabled = !on || !want().length;
    }
    function drawList() {
        const q = $('vrtFind').value.trim().toLowerCase(), box = $('vrtList');
        const open = new Set([...box.querySelectorAll('details[open]')].map(d => d.dataset.g)), top = box.scrollTop;
        const used = n => n === cur || fixed.includes(n);
        box.innerHTML = L().all().map(g => {
            const cells = g.cells.filter(c => !q || c[1].toLowerCase().includes(q) || String(c[0]) === q);
            if (!cells.length) return '';
            return `<details data-g="${esc(g.name)}"${q || open.has(g.name) || cells.some(c => used(c[0])) ? ' open' : ''}><summary>${esc(g.name)} <span>${cells.length}</span></summary>` +
                cells.map(([n, t]) => `<div class="drug-row${used(n) ? ' is-on' : ''}"><button type="button" data-n="${n}" aria-pressed="${used(n)}">${esc(t)}</button><span class="drug-cell">${fixed.includes(n) ? 'фильтр' : n}</span></div>`).join('') + '</details>';
        }).join('') || '<p class="res-note m-2">Ничего не найдено.</p>';
        box.scrollTop = top;
    }
    function drawScheme() {
        const i = $('vrtScheme').value, s = i === '' ? null : SCHEMES[+i];
        $('vrtHow').textContent = s ? s[2] : 'Выберите схему: появятся порядок и маркеры-фильтры.';
        $('vrtFilters').innerHTML = s ? s[1].map(n => `<button type="button" class="drug-chip" data-pick="${n}">${n}. ${esc(L().nameOf(n))}</button>`).join('') : '';
    }
    const mine = () => tests.filter(t => t.user === user()?.id);
    function table(d, del) {
        const list = mine().filter(t => new Date(t.t).toDateString() === d);
        if (!list.length) return '';
        const rows = [], sets = [...new Set(list.map(t => t.set))];
        sets.forEach((set, i) => {
            const part = list.filter(t => t.set === set);
            rows.push(`<tr class="vrt-set"><td colspan="${del ? 6 : 5}">Точка ${i + 1}, ${new Date(part[0].t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}: исходное ${esc(part[0].base)}, множитель × ${f2(TOP / part[0].base)}</td></tr>`);
            part.forEach(t => {
                const r = sign(t.value, t.base, t.cur && t.fixed.length > 0 && fell(t.set, t.fixed));
                rows.push(`<tr><td style="white-space:normal">${t.fixed.map(c => esc(c.t)).join(' + ') || '–'}</td><td>${t.cur ? esc(t.cur.t) : '–'}</td><td><b>${scale(t.value, t.base)}</b></td><td>${esc(t.value)}</td><td class="${r[2] ? 'is-' + r[2] : ''}">${r[1]}${r[0] ? ` (${r[0]})` : ''}</td>` +
                    (del ? `<td><button type="button" class="drug-x" data-del="${esc(t.id)}" aria-label="Убрать запись">×</button></td>` : '') + '</tr>');
            });
        });
        return `<table class="res-table"><thead><tr><th>Фильтр</th><th>Маркер</th><th>Шкала</th><th>Прибор</th><th>Итог</th>${del ? '<th></th>' : ''}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
    }
    function drawProtocol() {
        const days = [...new Set(mine().sort((a, b) => b.t - a.t).map(t => new Date(t.t).toDateString()))];
        if (!days.includes(day)) day = days[0] || '';
        $('vrtDay').innerHTML = days.map(d => `<option value="${d}"${d === day ? ' selected' : ''}>${new Date(d).toLocaleDateString('ru-RU')}</option>`).join('');
        $('vrtDay').hidden = !days.length;
        $('vrtPrint').hidden = !days.length || !window.FollResults.canPrint();
        $('vrtTable').innerHTML = day ? table(day, true) : '<p class="res-note">Записей пока нет.</p>';
    }
    function render() {
        $('vrtStep').textContent = !base ? 'Шаг 1. Выберите любую точку, где показание повторяется, и измерьте её без маркеров.' : cur === null && !fixed.length ? 'Шаг 2. Выберите маркер в списке и измерьте ту же точку.' : 'Измерьте ту же точку с тем же нажимом.';
        $('vrtSave').textContent = base ? 'Записать' : 'Принять за 80';
        $('vrtNew').hidden = !base;
        $('vrtFixed').innerHTML = fixed.length ? fixed.map(n => chip(n, 'data-unfix', 'Убрать фильтр')).join('') : '<span class="res-note">нет</span>';
        $('vrtCur').innerHTML = cur === null ? '<span class="res-note">не выбран</span>' : chip(cur, 'data-uncur', 'Убрать маркер');
        $('vrtFix').hidden = cur === null;
        const v = $('vrtVal').value;
        bar(v === '' ? null : Number(v)); verdict(v === '' ? null : Number(v));
        drawList(); drawScheme(); drawProtocol(); paint();
    }
    function print() {
        const sheet = document.createElement('div');
        sheet.innerHTML = `<h1>Вегетативный резонансный тест по Шиммелю</h1><p>${esc(user().name)} · ${new Date(day).toLocaleDateString('ru-RU')}</p>${table(day, false)}` +
            '<p class="res-note">Шкала: показание прибора, умноженное на множитель точки. Показания электропунктуры не являются медицинским диагнозом.</p>';
        window.FollResults.printSheet(sheet, `Шиммель ${getActiveUser()?.name || ''} ${new Date(day).toLocaleDateString('ru-RU')}`.replace(/  +/g, ' '));
    }

    // ---------- События ----------
    $('vrtScheme').innerHTML = '<option value="">Схема проверки</option>' + SCHEMES.map((s, i) => `<option value="${i}">${s[0]}</option>`).join('');
    $('vrtScheme').addEventListener('change', drawScheme);
    $('vrtFind').addEventListener('input', drawList);
    $('vrtList').addEventListener('click', e => { const b = e.target.closest('[data-n]'); if (b) pick(+b.dataset.n); });
    $('vrtFilters').addEventListener('click', e => { const b = e.target.closest('[data-pick]'); if (b && cur !== +b.dataset.pick && !fixed.includes(+b.dataset.pick)) pick(+b.dataset.pick); });
    $('vrtFixed').addEventListener('click', e => { const b = e.target.closest('[data-unfix]'); if (b) { fixed = fixed.filter(n => n !== +b.dataset.unfix); changed(); } });
    $('vrtCur').addEventListener('click', e => { if (e.target.closest('[data-uncur]')) { cur = null; changed(); } });
    $('vrtFix').addEventListener('click', () => { if (cur === null) return; fixed.push(cur); cur = null; changed(); });
    $('vrtNew').addEventListener('click', () => { base = null; cur = null; changed(); });
    $('vrtSave').addEventListener('click', take);
    $('vrtVal').addEventListener('input', e => { const v = parseFloat(e.target.value); bar(v > 0 ? v : null); verdict(v > 0 ? v : null); });
    $('vrtVal').addEventListener('keydown', e => { if (e.key === 'Enter') take(); });
    $('vrtTest').addEventListener('click', () => { if (D()?.calibrated()) { sent = '?'; L().openTest(want()); } else note('Сначала сделайте калибровку.', 'warn'); });
    $('vrtTable').addEventListener('click', e => { const b = e.target.closest('[data-del]'); if (b) { tests = tests.filter(t => t.id !== b.dataset.del); save(); render(); } });
    $('vrtDay').addEventListener('change', e => { day = e.target.value; drawProtocol(); });
    $('vrtPrint').addEventListener('click', print);

    window.FollVrt = {
        target, fill, commit, why, live,
        async show() {
            load();
            if (!(await L().ready())) { note('Не удалось загрузить список маркеров. Проверьте интернет.', 'warn'); return; }
            render(); sync();
        },
        // Уходим из раздела: маркеры отключаем, иначе они остались бы в цепи обычного замера
        leave() { clearTimeout(timer); if (sent && D()?.online()) D().cmd('clear', []); sent = ''; },
        state(on) { sent = on ? '' : '?'; if (!$('follVrt').hidden) { paint(); if (on) sync(); } },
        resync() { sent = '?'; paint(); sync(); }
    };
})();
