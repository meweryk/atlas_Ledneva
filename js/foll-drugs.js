/* ============================================================
   foll-drugs.js — раздел «Препараты» вкладки «Фолль» (как в AlfaMain).
   • Список ячеек памяти прибора: foll-cells.json (бывший mrkinf.txt)
     и свои записи пользователя поверх него.
   • Сумматор: выбранные ячейки подключаются в цепь замера.
   • Замер с препаратом сравнивается с исходным показанием точки.
   • Рецепт, трансфер, запись вещества в ячейку, стирание одной ячейки.
   Команды прибору отправляет device.js через Pribor_Foll.exe.
   ============================================================ */
(function () {
    'use strict';
    const $ = id => document.getElementById(id);
    if (!$('follDrugs')) return;
    const F = window.Foll, KEY = 'atlas_ledneva_foll_drugs', CELLS = 256, MAX = 20;
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const has = v => v !== null && v !== undefined;
    const isCell = n => Number.isInteger(n) && n >= 0 && n < CELLS;
    const D = () => window.FollDevice;

    let groups = null;          // [{name, cells: [[номер, название]]}]
    let store = null;           // { names: {номер: название|null}, tests: [], recipe: {пользователь: [номера]} }
    let sum = [];               // сумматор: что выбрано
    let sent = '';              // что реально подключено в приборе
    let map = '';               // занятость ячеек после проверки памяти
    let point = null;           // { key, side } — точка, на которой проверяем
    let last = null;            // незаписанный результат
    let busy = false;

    // ---------- Хранение ----------
    function load() {
        let s = null;
        try { s = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* начнём заново */ }
        const obj = x => x && typeof x === 'object' && !Array.isArray(x) ? x : {};
        s = obj(s);
        // данные могли прийти из чужой резервной копии — берём только ожидаемое
        const names = {}, recipe = {};
        Object.entries(obj(s.names)).forEach(([n, t]) => { if (isCell(+n)) names[+n] = t === null ? null : String(t).slice(0, 120); });
        Object.entries(obj(s.recipe)).forEach(([u, a]) => { if (Array.isArray(a)) recipe[String(u)] = a.filter(isCell).slice(0, MAX); });
        const num = v => typeof v === 'number' && Number.isFinite(v) ? v : 0;
        const tests = (Array.isArray(s.tests) ? s.tests : []).filter(t => t && typeof t === 'object').slice(-3000).map(t => ({
            id: String(t.id || ''), user: String(t.user || ''), t: num(t.t), point: String(t.point || '').slice(0, 40), side: t.side === 'r' ? 'r' : 'l',
            cells: (Array.isArray(t.cells) ? t.cells : []).filter(isCell), names: (Array.isArray(t.names) ? t.names : []).map(x => String(x).slice(0, 120)),
            before: num(t.before), after: num(t.after), drop: num(t.drop)
        }));
        store = { names, tests, recipe };
    }
    function save() {
        try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { alert('Не удалось сохранить: память браузера переполнена.'); }
    }
    const user = () => typeof getActiveUser === 'function' ? getActiveUser() : null;
    const recipe = () => store.recipe[user()?.id || ''] || [];
    const setRecipe = a => { store.recipe[user()?.id || ''] = a; save(); };

    async function loadCells() {
        if (groups) return true;
        try {
            const r = await fetch('./foll-cells.json');
            if (!r.ok) throw new Error(r.status);
            groups = (await r.json()).groups;
        } catch (e) { return false; }
        return true;
    }
    // Все записи с учётом своих названий
    function all() {
        const known = new Set(), out = groups.map(g => ({ name: g.name, cells: g.cells.map(([n, t]) => { known.add(n); return [n, n in store.names ? store.names[n] : t]; }).filter(c => c[1]) }));
        const own = Object.entries(store.names).map(([n, t]) => [+n, t]).filter(([n, t]) => t && !known.has(n)).sort((a, b) => a[0] - b[0]);
        return own.length ? [{ name: 'Мои записи', cells: own }, ...out] : out;
    }
    function nameOf(n) { for (const g of all()) for (const c of g.cells) if (c[0] === n) return c[1]; return 'Ячейка ' + n; }
    const isFactory = n => groups.some(g => g.cells.some(c => c[0] === n));
    const isNamed = n => all().some(g => g.cells.some(c => c[0] === n));

    // ---------- Правило AlfaMain ----------
    function verdict(before, after) {
        const ok = before <= 20 ? after >= 30 && after <= 65 : before <= 28 ? after >= 40 && after <= 65 : before < 49 ? after >= 48 && after <= 65 : before > 65 ? after >= 48 && after <= 65 : false;
        if (ok) return ['подошёл', 'ok'];
        const norm = v => v >= 49 && v <= 65;
        if (norm(before)) return norm(after) ? ['осталось в норме', ''] : ['вышло из нормы', 'warn'];
        if (Math.abs(after - before) <= 2) return ['не влияет', ''];
        return [Math.abs(after - 57) < Math.abs(before - 57) ? 'ближе к норме' : 'дальше от нормы', Math.abs(after - 57) < Math.abs(before - 57) ? '' : 'warn'];
    }

    // ---------- Точка ----------
    // Точки с исходным показанием за сегодня
    function measured() {
        const v = F.values(new Date().toDateString()), out = [];
        F.data().meridians.forEach(m => m.points.forEach(p => {
            const it = { m, p }, x = v[F.recName(it)];
            if (x) ['l', 'r'].forEach(s => { if (has(x[s])) out.push({ key: F.label(it), side: s, value: x[s], name: s === 'r' && p.nameR ? p.nameR : p.name }); });
        }));
        return out;
    }
    const current = () => measured().find(q => point && q.key === point.key && q.side === point.side) || null;

    // ---------- Прибор ----------
    async function run(op, cells) {
        if (busy) return { ok: false, error: 'прибор занят предыдущей командой' };
        busy = true; paint();
        try { return await D().cmd(op, cells); } finally { busy = false; paint(); }
    }
    // Подключить в приборе то, что выбрано
    let timer = 0;
    function sync() {
        clearTimeout(timer);
        timer = setTimeout(async () => {
            if ($('follDrugs').hidden) return;   // открыт другой раздел, ячейками управляет он
            if (busy) { sync(); return; }
            const want = sum.join(',');
            if (!D()?.online() || want === sent) { paint(); return; }
            const r = await run(sum.length ? 'connect' : 'clear', sum);
            if (r.ok) sent = want; else { sent = '?'; note(r.error, 'warn'); }
            paint();
            if (r.ok && sum.join(',') !== want) sync();
        }, 200);
    }
    function toggle(n) {
        if (sum.includes(n)) sum = sum.filter(x => x !== n);
        else if (sum.length >= MAX) { note(`В сумматор помещается не больше ${MAX} записей.`, 'warn'); return; }
        else sum = [...sum, n];
        last = null;
        render(); sync();
    }
    function note(t, kind) { $('drugNote').textContent = t || ''; $('drugNote').className = 'res-note' + (kind ? ' is-' + kind : ''); }

    // Замер с препаратом: вызывается из foll.js
    const target = () => {
        if (blind) return { drug: true, blind: true, ready: !busy, text: `Касание ${blind.got.length + 1}` };
        const c = current();
        last = null; result();
        return { drug: true, point: c, cells: sum.slice(), ready: sent === sum.join(','), text: c ? `${c.key} ${c.side === 'l' ? 'Л' : 'П'}` : 'Точка не выбрана' };
    };
    function fill(t, value, drop) {
        if (t.blind) return false;
        if (!t.point || !t.cells.length || !t.ready) return false;
        last = { t, value, drop: drop || 0 };
        result();
        return true;
    }
    function why(t) { return t.blind ? '' : !t.point ? 'Выберите точку с исходным показанием.' : !t.cells.length ? 'Выберите препарат в списке.' : 'Препарат ещё не подключён, повторите замер.'; }
    function record() {
        if (!last) return false;
        const u = user(), { t, value, drop } = last;
        if (!u) { note('Сначала добавьте пользователя на вкладке «История».', 'warn'); return false; }
        store.tests.push({ id: Date.now() + '-' + Math.random().toString(36).slice(2, 7), user: u.id, t: Date.now(), point: t.point.key, side: t.point.side, cells: t.cells, names: t.cells.map(nameOf), before: t.point.value, after: value, drop });
        if (verdict(t.point.value, value)[0] === 'подошёл') {
            const add = t.cells.filter(n => !recipe().includes(n));
            if (add.length && recipe().length + add.length <= MAX) { setRecipe([...recipe(), ...add]); note('Препарат подошёл и добавлен в рецепт.', 'ok'); }
        }
        last = null;
        save(); render();
        return true;
    }
    function commit(t, value, drop) { if (t.blind) return blindGot(t, value); return fill(t, value, drop) ? record() || 'Не записано: добавьте пользователя на вкладке «История».' : why(t); }

    // ---------- Показ ----------
    function result() {
        const c = current(), box = $('drugResult');
        $('drugSave').disabled = !last;
        if (!last) { box.className = 'drug-result'; if (blind) return; box.innerHTML = c ? `Исходное <b>${esc(c.value)}</b>. ${sum.length ? 'Коснитесь точки щупом.' : 'Выберите препарат слева.'}` : 'Выберите точку.'; return; }
        const v = verdict(last.t.point.value, last.value);
        box.className = 'drug-result' + (v[1] ? ' is-' + v[1] : '');
        box.innerHTML = `Было <b>${esc(last.t.point.value)}</b> → стало <b>${esc(last.value)}</b>${last.drop ? ` ↓${esc(last.drop)}` : ''}: ${v[0]}`;
    }
    const chips = a => a.map(n => `<button type="button" class="drug-chip" data-off="${n}" title="Убрать">${esc(nameOf(n))} <span>×</span></button>`).join('');
    function testRows(list, del) {
        return list.map(t => { const v = verdict(t.before, t.after); return `<tr><td><b>${esc(t.point)}</b> ${t.side === 'l' ? 'Л' : 'П'}</td><td>${t.names.map(esc).join(' + ')}</td><td>${esc(t.before)}</td><td>${esc(t.after)}${t.drop ? ` ↓${esc(t.drop)}` : ''}</td><td class="${v[1] ? 'is-' + v[1] : ''}">${v[0]}</td>${del ? `<td><button type="button" class="drug-x" data-del="${esc(t.id)}" aria-label="Убрать проверку">×</button></td>` : ''}</tr>`; }).join('');
    }
    const HEAD = '<thead><tr><th>Точка</th><th>Препарат</th><th>Было</th><th>Стало</th><th>Итог</th>';
    const testsOf = day => store.tests.filter(t => t.user === user()?.id && new Date(t.t).toDateString() === day);

    function drawList() {
        const q = $('drugFind').value.trim().toLowerCase();
        const open = new Set([...document.querySelectorAll('#drugList details[open]')].map(d => d.dataset.g));
        $('drugList').innerHTML = all().map(g => {
            const cells = g.cells.filter(c => !q || c[1].toLowerCase().includes(q) || String(c[0]) === q);
            if (!cells.length) return '';
            const on = cells.filter(c => sum.includes(c[0])).length;
            return `<details data-g="${esc(g.name)}"${q || open.has(g.name) || on || g.name === 'Мои записи' ? ' open' : ''}><summary>${esc(g.name)} <span>${on ? on + ' / ' : ''}${cells.length}</span></summary>` + cells.map(([n, t]) =>
                `<div class="drug-row${sum.includes(n) ? ' is-on' : ''}"><button type="button" data-n="${n}" aria-pressed="${sum.includes(n)}">${esc(t)}</button>` +
                `<button type="button" class="drug-cell${map && map[n] === '0' ? ' is-free' : ''}" data-cell="${n}" title="Ячейка ${n}${map ? map[n] === '1' ? ', занята' : ', в приборе свободна' : ''}">${n}</button></div>`).join('') + '</details>';
        }).join('') || '<p class="res-note m-2">Ничего не найдено.</p>';
    }
    function paint() {
        const on = !!D() && D().online() && !busy;
        ['drugScan', 'drugRecord'].forEach(id => { $(id).disabled = !on; });
        $('drugTransfer').disabled = !on || !sum.length;
        $('drugLink').textContent = !sum.length ? '' : !D()?.online() ? 'прибор не подключён' : busy ? 'подключаю…' : sent === sum.join(',') ? 'подключено в приборе' : 'не подключено';
    }
    function render() {
        if (!groups || !F.data()) return;
        const list = measured();
        if (!current()) point = list[0] ? { key: list[0].key, side: list[0].side } : null;
        $('drugPoint').innerHTML = list.length ? list.map(q => `<option value="${esc(q.key + '|' + q.side)}"${point && q.key === point.key && q.side === point.side ? ' selected' : ''}>${esc(q.key)} ${q.side === 'l' ? 'Л' : 'П'}: ${esc(q.value)} · ${esc(q.name)}</option>`).join('') : '<option>Сначала измерьте точку в разделе «Замеры»</option>';
        $('drugPoint').disabled = !list.length;
        drawList();
        $('drugSum').innerHTML = sum.length ? chips(sum) : '<span class="res-note">Пусто. Нажмите на препарат в списке.</span>';
        $('drugClear').hidden = !sum.length;
        const rec = recipe(), tests = testsOf(new Date().toDateString()).slice().reverse();
        $('drugRecipe').innerHTML = rec.length ? rec.map(n => `<button type="button" class="drug-chip" data-unrec="${n}" title="Убрать из рецепта">${esc(nameOf(n))} <span>×</span></button>`).join('') : '<span class="res-note">Сюда попадают препараты, которые подошли.</span>';
        $('drugUseRecipe').hidden = !rec.length;
        $('drugAddRecipe').hidden = !sum.length;
        $('drugTests').innerHTML = tests.length ? `<table class="res-table">${HEAD}<th></th></tr></thead><tbody>${testRows(tests, true)}</tbody></table>` : '<p class="res-note">Проверок сегодня нет.</p>';
        result(); paint();
    }

    // ---------- Ячейка: название, проверка, запись, стирание ----------
    const dlg = $('drugDialog');
    let cell = null, making = false;
    const say = (t, kind) => { $('cellState').textContent = t; $('cellState').className = 'res-note' + (kind ? ' is-' + kind : ''); };
    function firstFree() { for (let n = 0; n < CELLS; n++) if (map ? map[n] === '0' && !isNamed(n) && n !== 241 : !isNamed(n) && n !== 241) return n; return null; }
    function openCell(n, record) {
        cell = n; making = record;
        $('cellTitle').textContent = record ? 'Записать вещество' : 'Ячейка ' + n;
        $('cellHow').hidden = !record;
        $('cellNo').value = n ?? ''; $('cellNo').disabled = !record;
        $('cellName').value = record ? '' : nameOf(n);
        $('cellSave').textContent = record ? 'Получить и записать' : 'Сохранить название';
        $('cellCheck').hidden = record; $('cellErase').hidden = record; $('cellEraseBox').hidden = true; $('cellSure').value = '';
        const on = !!D() && D().online();
        $('cellCheck').disabled = $('cellErase').disabled = !on;
        $('cellSave').disabled = record && !on;
        say(record ? '' : isFactory(n) ? 'Заводская запись прибора.' : 'Ваша запись.');
        dlg.showModal(); $('cellName').focus();
    }
    const cleanName = () => $('cellName').value.replace(/[/*@]/g, ' ').replace(/\s+/g, ' ').trim();
    const lock = on => dlg.querySelectorAll('button').forEach(b => { b.disabled = on; });
    async function saveCell() {
        const name = cleanName();
        if (!name) { say('Введите название.', 'warn'); return; }
        if (!making) { store.names[cell] = name; save(); dlg.close(); render(); return; }
        const n = Number($('cellNo').value);
        if (!isCell(n)) { say('Номер ячейки: от 0 до 255.', 'warn'); return; }
        if (isNamed(n)) { say(`Ячейка ${n} занята: «${nameOf(n)}». Выберите другую.`, 'warn'); return; }
        lock(true); say('Записываю, не убирайте вещество…');
        const r = await run('record', [n]);
        lock(false);
        sent = '?'; sum = [];
        if (!r.ok) { say('Не записано: ' + r.error, 'warn'); render(); return; }
        store.names[n] = name; save();
        if (map) map = map.slice(0, n) + '1' + map.slice(n + 1);
        dlg.close(); $('drugFind').value = ''; render();
        note(`Записано: «${name}», ячейка ${n}.`, 'ok');
    }
    // Ячейка стёрта в приборе: убираем её из списка, рецепта и карты памяти
    function forget(n) {
        if (isFactory(n)) store.names[n] = null; else delete store.names[n];
        save();
        setRecipe(recipe().filter(x => x !== n));
        if (map) map = map.slice(0, n) + '0' + map.slice(n + 1);
    }
    // Стирание своих записей: только отмеченные, по одной, каждая с проверкой
    const wipe = $('wipeDialog');
    const own = () => { const g = all().find(x => x.name === 'Мои записи'); return g ? g.cells : []; };
    const ticked = () => [...$('wipeList').querySelectorAll('input:checked')].map(i => +i.value);
    const wsay = (t, kind) => { $('wipeState').textContent = t; $('wipeState').className = 'res-note' + (kind ? ' is-' + kind : ''); };
    let wiping = false;
    function wipeCount() { const n = ticked().length; $('wipeGo').textContent = n ? `Стереть отмеченные: ${n}` : 'Стереть отмеченные'; $('wipeGo').disabled = !n || wiping || !D()?.online(); }
    function wipeDraw() {
        const list = own();
        $('wipeList').innerHTML = list.length ? list.map(([n, t]) => `<label><input type="checkbox" value="${n}"> <b>${n}</b> ${esc(t)}</label>`).join('') : '<p class="res-note">Своих записей нет.</p>';
        wipeCount();
    }
    function openWipe() {
        wipeDraw(); $('wipeWord').value = '';
        wsay(D()?.online() ? '' : 'Прибор не подключён, стереть нельзя.', 'warn');
        wipe.showModal();
    }
    async function wipeRun() {
        const cells = ticked();
        if (!cells.length || wiping) return;
        if ($('wipeWord').value.trim() !== String(cells.length)) { wsay(`Чтобы подтвердить, впишите, сколько ячеек стереть: ${cells.length}.`, 'warn'); $('wipeWord').focus(); return; }
        wiping = true; wipeCount(); $('wipeList').querySelectorAll('input').forEach(i => { i.disabled = true; });
        const done = []; let bad = '';
        for (const n of cells) {
            wsay(`Стираю ${done.length + 1} из ${cells.length}: ячейка ${n}, «${nameOf(n)}»…`);
            const r = await run('erase', [n]);
            if (!r.ok) { bad = r.error; break; }   // при первой же ошибке останавливаемся
            forget(n); done.push(n);
        }
        wiping = false; sent = '?'; sum = [];
        render(); sync(); wipeDraw(); $('wipeWord').value = '';
        wsay((done.length ? `Стёрты ячейки: ${done.join(', ')}.` : '') + (bad ? ` Остановлено: ${bad}.` : ''), bad ? 'warn' : 'ok');
    }
    $('drugWipe').addEventListener('click', openWipe);
    $('wipeList').addEventListener('change', wipeCount);
    $('wipeAll').addEventListener('click', () => { const b = [...$('wipeList').querySelectorAll('input')], on = b.some(i => !i.checked); b.forEach(i => { i.checked = on; }); wipeCount(); });
    $('wipeGo').addEventListener('click', wipeRun);
    $('wipeClose').addEventListener('click', () => wipe.close());
    wipe.addEventListener('cancel', e => { if (wiping) e.preventDefault(); });

    async function eraseCell() {
        if ($('cellEraseBox').hidden) {
            $('cellEraseBox').hidden = false;
            $('cellEraseText').textContent = `Ячейка ${cell}, «${nameOf(cell)}», будет стёрта из прибора навсегда.${isFactory(cell) ? ' Это заводская запись, вернуть её нельзя.' : ''} Чтобы подтвердить, введите номер ячейки:`;
            $('cellSure').focus();
            return;
        }
        if ($('cellSure').value.trim() !== String(cell)) { say('Номер не совпадает, ничего не стёрто.', 'warn'); return; }
        lock(true); say('Стираю…');
        const r = await run('erase', [cell]);
        lock(false);
        sent = '?'; sum = [];
        if (!r.ok) { say('Не стёрто: ' + r.error, 'warn'); render(); return; }
        const was = nameOf(cell);
        forget(cell);
        dlg.close(); render();
        note(`Стёрта ячейка ${cell}: «${was}».`, 'ok');
    }
    async function scan() {
        note('Проверяю 256 ячеек…');
        const r = await run('scan', []);
        sent = '?';
        if (!r.ok) { note(r.error, 'warn'); return; }
        map = /^[01]{256}$/.test(r.map) ? r.map : '';
        const used = [...map].filter(x => x === '1').length, named = all().flatMap(g => g.cells.map(c => c[0]));
        const lost = named.filter(n => map[n] === '0'), extra = [...map].map((x, n) => x === '1' && !named.includes(n) && n !== 241 ? n : -1).filter(n => n >= 0);
        note(`Занято ${used}, свободно ${CELLS - used}.` + (lost.length ? ` С названием, но пустые: ${lost.length > 12 ? lost.length + ' шт.' : lost.join(', ')}.` : '') + (extra.length ? ` Заняты, но без названия: ${extra.length > 12 ? extra.length + ' шт.' : extra.join(', ')}.` : ''), lost.length || extra.length ? 'warn' : 'ok');
        drawList(); sync();
    }
    // Список в том же виде, что mrkinf.txt: название/ячейка/справка
    function exportList() {
        const text = all().map(g => `.     ${g.name}/241/\r\n` + g.cells.map(([n, t]) => `${t}/${n}/`).join('\r\n')).join('\r\n') + '\r\n@';
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/plain;charset=utf-8' }));
        a.download = 'yacheyki_pribora.txt'; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }

    // ---------- Влияет ли ячейка на показание ----------
    // «Без рук»: электроды стоят на постоянной нагрузке, программа сама в случайном порядке
    // подключает ничего / выбранное / ячейку 241 (её AlfaVRT включает на заголовках групп).
    // «Вслепую»: человек мерит как обычно и не знает, что сейчас подключено.
    const test = $('testDialog');
    let blind = null, stop = false, report = '';
    const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
    const sd = a => { const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / Math.max(1, a.length - 1)); };
    const f1 = x => x.toFixed(1).replace('.', ',');
    const tell = (t, kind) => { $('testState').textContent = t; $('testState').className = 'res-note' + (kind ? ' is-' + kind : ''); };
    // Разница считается настоящей, если она больше единицы и заметно больше разброса
    const real = (d, se) => Math.abs(d) > 1 && Math.abs(d) > 2.3 * se;
    const conclude = (d, se) => real(d, se) ? `показание ${d > 0 ? 'выше' : 'ниже'} на ${f1(Math.abs(d))}, это больше разброса` : `разницы не видно (${d > 0 ? '+' : ''}${f1(d)}, разброс ±${f1(2 * se)})`;
    function buttons(on) { ['testAuto', 'testBlind'].forEach(id => { $(id).disabled = on || !picked.length; }); ['testSens', 'testAll', 'testProbe'].forEach(id => { $(id).disabled = on; }); $('testStop').hidden = !on; $('testCopy').hidden = on || !report; }
    let picked = [];   // что проверяем: сумматор «Препаратов» или маркеры «Шиммеля»
    const names = () => picked.map(nameOf).join(' + ');
    function openTest(cells) {
        if (!D()?.online() || !D().calibrated()) { note('Подключите прибор и сделайте калибровку.', 'warn'); return; }
        picked = cells.slice();
        report = ''; $('testOut').innerHTML = ''; $('testWhat').textContent = names() || 'ничего не выбрано, доступен только перебор';
        tell(''); buttons(false); test.showModal();
    }
    const connect = async c => { const r = await run(c.length ? 'connect' : 'clear', c); sent = '?'; if (!r.ok) throw new Error(r.error); };
    async function auto() {
        const states = [['ничего', []], ['выбранное', picked], ['ячейка 241', [241]]], N = 8, got = states.map(() => []);
        stop = false; report = ''; buttons(true);
        try {
            for (let k = 0; k < N; k++) for (const i of shuffle([0, 1, 2])) {
                if (stop) throw new Error('Остановлено.');
                tell(`Проверяю, круг ${k + 1} из ${N}. Не трогайте электроды.`);
                await connect(states[i][1]);
                await new Promise(r => setTimeout(r, 400));
                const v = await D().sample(900);
                if (v === null) throw new Error('Прибор перестал отвечать.');
                if (v < 5) throw new Error('Нет контакта. Закрепите оба электрода на нагрузке и повторите.');
                got[i].push(v);
            }
            const rows = states.map((s, i) => { if (!i) return [s[0], got[0], '']; const d = got[i].map((v, k) => v - got[0][k]); return [s[0], got[i], conclude(mean(d), sd(d) / Math.sqrt(N))]; });
            show('Без рук', rows, N);
        } catch (e) { tell(e.message, 'warn'); }
        buttons(false); sync();
    }
    function show(kind, rows, n) {
        $('testOut').innerHTML = '<table class="res-table"><thead><tr><th>Подключено</th><th>Среднее</th><th>Вывод</th></tr></thead><tbody>' + rows.map(r => `<tr><td>${esc(r[0])}</td><td>${f1(mean(r[1]))}</td><td style="white-space:normal">${esc(r[2])}</td></tr>`).join('') + '</tbody></table>';
        report = [`Проверка влияния: ${kind}, препарат: ${names()}`, ...rows.map(r => `${r[0]}: ${r[1].map(v => v.toFixed(1)).join(' ')} | среднее ${mean(r[1]).toFixed(1)}${r[2] ? ' | ' + r[2] : ''}`)].join('\n');
        tell('Готово.', 'ok');
    }
    const BLIND = 12;
    async function blindStart() {
        report = ''; $('testOut').innerHTML = ''; stop = false;
        blind = { plan: shuffle(Array.from({ length: BLIND }, (_, i) => i % 2)), got: [] };
        buttons(true); tell('Готовлю первое касание…'); await blindNext();
    }
    async function blindNext() {
        const k = blind.got.length;
        try { await connect(blind.plan[k] ? picked : []); } catch (e) { blind = null; tell(e.message, 'warn'); buttons(false); sync(); return; }
        tell(`Касание ${k + 1} из ${BLIND}: измерьте одну и ту же точку с одинаковым нажимом.`, 'ok');
    }
    function blindGot(t, value) {
        if (!blind || !t.ready) return 'повторите касание';
        blind.got.push(value);
        if (blind.got.length < BLIND) { blindNext(); return true; }
        const a = blind.got.filter((_, i) => !blind.plan[i]), b = blind.got.filter((_, i) => blind.plan[i]);
        blind = null;
        show('вслепую', [['ничего', a, ''], ['выбранное', b, conclude(mean(b) - mean(a), Math.sqrt(sd(a) ** 2 / a.length + sd(b) ** 2 / b.length))]]);
        buttons(false); sync();
        return true;
    }
    // Перебор на одной точке: щуп стоит, программа сама меняет ячейки в случайном порядке.
    // До и после каждой пробы ячейки отключены: так вычитается медленный уход показания.
    // Среди проб есть пустышки, по ним виден обычный разброс.
    const pause = ms => new Promise(r => setTimeout(r, ms));
    async function sweep(kind) {
        const cells = kind === 'sens' ? groups[0].cells.map(c => c[0]).filter(isNamed)
            : groups.flatMap(g => shuffle(g.cells.map(c => c[0]).filter(isNamed)).slice(0, 2)).sort((a, b) => a - b);
        const reps = kind === 'sens' ? 2 : 1, plan = [];
        for (let r = 0; r < reps; r++) plan.push(...cells);
        for (let i = 0; i < 5; i++) plan.push(-1);
        shuffle(plan);
        const got = new Map([[-1, []], ...cells.map(n => [n, []])]), bases = [];
        const title = kind === 'sens' ? 'перебор «' + groups[0].name + '»' : 'перебор по разделам';
        stop = false; report = ''; $('testOut').innerHTML = ''; buttons(true);
        tell('Готовлю перебор…');
        const check = () => { if (stop) throw new Error('Остановлено.'); };
        // Среднее за отрезок; null — щуп сняли
        const hold = async ms => {
            const a = await D().samples(ms); check();
            if (!a) throw new Error('Прибор перестал отвечать.');
            return Math.min(...a) < 10 ? null : mean(a);
        };
        const contact = async text => {
            for (let i = 0; i < 300; i++) {
                const a = await D().samples(400); check();
                if (!a) throw new Error('Прибор перестал отвечать.');
                if (Math.min(...a) > 10 && Math.max(...a) - Math.min(...a) < 10) return;
                tell(text, 'warn');
            }
            throw new Error('Нет контакта две минуты, проверка остановлена.');
        };
        const part = async (c, ms) => { await connect(c); await pause(300); check(); return hold(ms); };
        try {
            let base = null;
            for (let k = 0; k < plan.length;) {
                if (base === null) {
                    await contact('Поставьте щуп на точку и держите с ровным нажимом. Можно снимать, чтобы отдохнуть: проба повторится.');
                    await pause(1500);
                    base = await part([], 2000);
                    if (base === null) continue;
                }
                tell(`Проба ${k + 1} из ${plan.length}. Держите ровно.`, 'ok');
                const x = await part(plan[k] < 0 ? [] : [plan[k]], 5000);
                const after = x === null ? null : await part([], 2000);
                if (after === null) { base = null; continue; }
                const b = (base + after) / 2;
                got.get(plan[k]).push(x / b); bases.push(b);
                base = after; k++;
            }
            sweepShow(title, got, cells, reps, mean(bases));
        } catch (e) { tell(e.message, 'warn'); }
        buttons(false); sync();
    }
    function sweepShow(title, got, cells, reps, level) {
        const f2 = x => x.toFixed(2).replace('.', ',');
        // разброс: по пустышкам и по повторам одного нозода, но не меньше 1,5%
        const zero = got.get(-1), dev = zero.map(r => (r - 1) ** 2);
        if (reps > 1) cells.forEach(n => { const a = got.get(n), m = mean(a); dev.push(a.reduce((s, r) => s + (r - m) ** 2, 0) / (a.length - 1)); });
        const s = Math.max(.015, Math.sqrt(mean(dev))), lim = 3 * s / Math.sqrt(reps);
        const rows = cells.map(n => { const m = mean(got.get(n)); return { n, m, all: got.get(n), out: Math.abs(m - 1) > lim }; });
        const hit = rows.filter(r => r.out).length;
        $('testOut').innerHTML = '<table class="res-table"><thead><tr><th>Подключено</th><th>Множитель</th><th>Вместо 80</th></tr></thead><tbody>' +
            [{ n: -1, m: mean(zero), out: false }, ...rows].map(r => `<tr><td style="white-space:normal">${r.n < 0 ? 'Пустышка' : esc(r.n + '. ' + nameOf(r.n))}</td><td class="${r.out ? 'is-warn' : ''}">× ${f2(r.m)}</td><td>${Math.min(99, Math.round(80 * r.m))}</td></tr>`).join('') + '</tbody></table>';
        report = [`Проверка влияния: ${title}, показание точки ${level.toFixed(1)}`, `пустышка: ${zero.map(r => r.toFixed(3)).join(' ')}`,
            ...rows.map(r => `${r.n}. ${nameOf(r.n)}: ${r.all.map(x => x.toFixed(3)).join(' ')} | x${r.m.toFixed(2)}${r.out ? ' | больше разброса' : ''}`), `граница разброса: ±${(lim * 100).toFixed(1)}%, вышли за неё: ${hit} из ${rows.length}`].join('\n');
        tell(`Готово. Обычный разброс ±${Math.round(lim * 100)}%, за него вышли ${hit} из ${rows.length}.`, 'ok');
    }
    // Связь: меняется ли служебный ответ прибора после команд
    async function probe() {
        report = ''; $('testOut').innerHTML = ''; tell('Проверяю связь…');
        const r = await run('probe', []); sent = '?'; sync();
        if (!r.ok || !Array.isArray(r.steps)) { tell(r.ok || r.error === 'нужна одна ячейка' ? 'Нужна Pribor_Foll.exe версии 1.10.' : r.error, 'warn'); return; }
        // байты 5 и 6 — само показание электродов, их не сравниваем
        const steps = r.steps.map(s => { const [name, f] = String(s).split('|'); return { name, f: f.split(' '), key: f.split(' ').map(x => x.slice(0, 10) + x.slice(14)) }; });
        const key = i => [...new Set(steps[i].key)].sort().join(','), diff = (a, b) => key(a) !== key(b);
        const line = (what, yes) => `<tr><td style="white-space:normal">${what}</td><td class="${yes ? 'is-ok' : ''}" style="white-space:normal">${yes ? 'ответ изменился' : 'ответ не изменился'}</td></tr>`;
        $('testOut').innerHTML = '<table class="res-table"><thead><tr><th>Команда</th><th>Прибор</th></tr></thead><tbody>' + line('Проверить занятую и пустую ячейку', diff(6, 7)) + line('Подключить ячейку 3', diff(1, 2)) + line('Добавить ячейку 4', diff(2, 3)) + line('Подключить пустую ячейку 241', diff(4, 5)) + '</tbody></table>';
        report = ['Проверка связи', ...steps.map(s => s.name + ': ' + s.f.join(' '))].join('\n');
        $('testCopy').hidden = false;
        tell('Готово. Скопируйте результат для чата.', 'ok');
    }
    function halt() { stop = true; if (blind) { blind = null; tell('Остановлено.'); buttons(false); sync(); } }
    $('drugTest').addEventListener('click', () => openTest(sum));
    $('testAuto').addEventListener('click', auto);
    $('testBlind').addEventListener('click', blindStart);
    $('testSens').addEventListener('click', () => sweep('sens'));
    $('testAll').addEventListener('click', () => sweep('all'));
    $('testProbe').addEventListener('click', probe);
    $('testStop').addEventListener('click', halt);
    $('testClose').addEventListener('click', () => test.close());
    test.addEventListener('close', () => { halt(); if ($('follDrugs').hidden) window.FollVrt.resync(); });
    $('testCopy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(report); tell('Скопировано, вставьте в чат.', 'ok'); } catch (e) { tell(report); } });

    // Загрузить названия из mrkinf.txt (AlfaMain, кодировка Windows-1251) или из скачанного здесь списка
    async function importList(file) {
        if (!file || file.size > 200000) { note('Это не список ячеек.', 'warn'); return; }
        const buf = await file.arrayBuffer();
        let text;
        try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { text = new TextDecoder('windows-1251').decode(buf); }
        const found = new Map(), twice = [];
        text.split(/\r?\n/).forEach(line => {
            const m = /^(.+)\/(\d{1,3})\/[^/]*$/.exec(line.trim());
            if (!m || m[1].startsWith('.') || !isCell(+m[2])) return;
            const t = m[1].replace(/\s+/g, ' ').trim().slice(0, 120);
            if (found.has(+m[2])) twice.push(+m[2]); else found.set(+m[2], t);
        });
        if (!found.size) { note('В файле нет строк вида «Название/номер/». Нужен mrkinf.txt.', 'warn'); return; }
        const same = (a, b) => a.replace(/\s+/g, ' ').trim() === b;
        const change = [...found].filter(([n, t]) => !isNamed(n) || !same(nameOf(n), t));
        if (!change.length) { note('Все названия из файла уже есть.', 'ok'); return; }
        const list = change.slice(0, 15).map(([n, t]) => `${n}: ${t}${isNamed(n) ? ` (сейчас «${nameOf(n)}»)` : ''}`).join('\n');
        if (!await window.atlasConfirm(`Добавить названия ячеек: ${change.length}?\n\n${list}${change.length > 15 ? '\n…' : ''}\n\nВ прибор ничего не записывается.`)) return;
        change.forEach(([n, t]) => { store.names[n] = t; });
        save(); render();
        const empty = map ? change.filter(([n]) => map[n] === '0').map(c => c[0]) : [];
        note(`Добавлено названий: ${change.length}.` + (twice.length ? ` Повторы номеров пропущены: ${twice.join(', ')}.` : '') + (empty.length ? ` В приборе пустые: ${empty.join(', ')}.` : ''), twice.length || empty.length ? 'warn' : 'ok');
    }

    // ---------- События ----------
    $('drugFind').addEventListener('input', drawList);
    $('drugList').addEventListener('click', e => {
        const b = e.target.closest('[data-n]'), c = e.target.closest('[data-cell]');
        if (b) toggle(+b.dataset.n); else if (c) openCell(+c.dataset.cell, false);
    });
    $('drugPoint').addEventListener('change', e => { const [key, side] = e.target.value.split('|'); point = { key, side }; last = null; result(); });
    $('drugSum').addEventListener('click', e => { const b = e.target.closest('[data-off]'); if (b) toggle(+b.dataset.off); });
    $('drugClear').addEventListener('click', () => { sum = []; last = null; render(); sync(); });
    $('drugSave').addEventListener('click', record);
    $('drugRecipe').addEventListener('click', e => { const b = e.target.closest('[data-unrec]'); if (b) { setRecipe(recipe().filter(n => n !== +b.dataset.unrec)); render(); } });
    $('drugUseRecipe').addEventListener('click', () => { sum = recipe().slice(); last = null; render(); sync(); });
    $('drugAddRecipe').addEventListener('click', () => { setRecipe([...new Set([...recipe(), ...sum])].slice(0, MAX)); render(); });
    $('drugTests').addEventListener('click', e => { const b = e.target.closest('[data-del]'); if (b) { store.tests = store.tests.filter(t => t.id !== b.dataset.del); save(); render(); } });
    $('drugTransfer').addEventListener('click', async () => {
        if (!await window.atlasConfirm(`Перенести на носитель: ${sum.map(nameOf).join(', ')}?\n\nПоложите крупку, воду или таблетку в чашку прибора.`)) return;
        note('Переношу…');
        const r = await run('transfer', sum);
        note(r.ok ? 'Трансфер окончен. Можно убрать носитель.' : 'Не перенесено: ' + r.error, r.ok ? 'ok' : 'warn');
    });
    $('drugRecord').addEventListener('click', async () => {
        if (!map) await scan();
        if (!map) return;
        const n = firstFree(); if (n === null) note('Свободных ячеек нет.', 'warn'); else openCell(n, true);
    });
    $('drugScan').addEventListener('click', scan);
    $('drugExport').addEventListener('click', exportList);
    $('drugImport').addEventListener('click', () => $('drugFile').click());
    $('drugFile').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) importList(f); });
    $('cellSave').addEventListener('click', saveCell);
    $('cellErase').addEventListener('click', eraseCell);
    $('cellCheck').addEventListener('click', async () => {
        const r = await run('check', [cell]);
        sent = '?'; sync();
        say(!r.ok ? r.error : r.busy ? `Ячейка ${cell} занята.` : `Ячейка ${cell} свободна.`, r.ok ? 'ok' : 'warn');
    });
    $('cellClose').addEventListener('click', () => dlg.close());

    window.FollDrugs = {
        target, fill, commit, why, run, all, nameOf, openTest,
        busy: () => busy,
        async ready() { load(); return loadCells(); },
        async show() {
            load();
            if (!(await loadCells())) { note('Не удалось загрузить список ячеек. Проверьте интернет.', 'warn'); return; }
            render(); sync();
        },
        // Уходим из раздела: препараты отключаем, иначе они исказили бы обычный замер
        blind: () => !!blind,
        leave() { clearTimeout(timer); if (sent && D()?.online()) D().cmd('clear', []); sent = ''; last = null; },
        state(on) { sent = on ? '' : '?'; if (!$('follDrugs').hidden) { paint(); if (on) sync(); } window.FollVrt?.state(on); },
        table(day) {
            if (!store) load();
            const list = testsOf(day);
            return list.length ? `<h2>Препараты</h2><table class="res-table">${HEAD}</tr></thead><tbody>${testRows(list, false)}</tbody></table>` : '';
        }
    };
})();
