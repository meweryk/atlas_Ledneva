/* ============================================================
   foll.js — вкладка «Фолль»: меридианы и точки на рисунках кисти
   и стопы. Данные — foll.json, рисунки — pictures/foll/.
   • Режим «КИП» — контрольные точки по порядку меридианов.
   • Режим «КИП+СП» — контрольные и суммарные точки.
   • Режим «Меридиан» — все точки одного меридиана.
   • Описания точек — из раздела «Фолль - КИП и СП (ладонь)» в point.json:
     связь по старому номеру (old: "1.3"). Записи истории, сделанные
     в том разделе, открываются здесь же.
   • Горит только выбранная точка; её название видно на рисунке,
     в карточке и в списке. Выбирать можно и на рисунке, и в списке.
   • Показания пишутся в общую «Историю» активного пользователя.
   ============================================================ */
(function () {
    'use strict';

    const PREFIX = 'Фолль: ';
    const LEGACY = 'Фолль - КИП и СП (ладонь)';
    const isLegacy = name => String(name || '').trim() === LEGACY;
    const oldNo = name => String(name || '').trim().split(/\s+/)[0];
    // Места точек на схеме кисти pictures/fol-hand.webp
    const MAP = {
        '1.3': [567, 494], '2.3': [533, 515], '3.4': [415, 738], '4.3': [387, 775], '4.4': [384, 737], '4.8': [366, 422],
        '4.9': [352, 360], '5.1': [297, 873], '5.4': [307, 750], '6.4': [273, 750], '7.4': [194, 718], '8.1': [148, 820],
        '8.2': [153, 790], '8.3': [163, 709], '8.7': [228, 346], '9.5': [114, 578], '10.4': [66, 612]
    };
    const inMode = p => mode === 'meridian' || p.kip || (mode === 'sp' && p.sp) || isSped();
    const SIDES = { l: 'Левая', r: 'Правая' };
    // Замеры по зонам (квадранты): значение одно, сторона важна только у «Рука–нога»
    const ZM = { code: '', name: 'Зоны', points: [] };
    const zp = (n, how) => ({ n, name: 'проводимость зоны', zone: true, how });
    const SIDE = zp('Рука–нога', 'Подключённый пластинчатый электрод «−» под стопу, неподключённый электрод в руку той же стороны. Щупом коснитесь электрода в руке на 5–10 секунд.');
    const ZONES = [
        { m: ZM, only: 'l', p: zp('Рука–рука', 'Подключённый электрод «−» в одну руку, неподключённый электрод в другую. Щупом коснитесь неподключённого электрода на 5–10 секунд.') },
        { m: ZM, only: 'l', p: zp('Нога–нога', 'Подключённый пластинчатый электрод «−» под одну стопу, неподключённый под другую. Щупом коснитесь неподключённого электрода на 5–10 секунд.') },
        { m: ZM, only: 'l', p: SIDE }, { m: ZM, only: 'r', p: SIDE }
    ];
    const isZone = () => mode === 'zone';
    // SPED: четыре точки лимфы раскрашивают фигуру человека (foll-body.js)
    const isSped = () => mode === 'sped';
    const lymph = () => data.meridians.find(m => m.code === 'Лф');
    let bodyFirst = true;     // на телефоне: фигура или рисунок с точкой
    const zoneName = z => z.p === SIDE ? (z.only === 'l' ? 'Левая сторона' : 'Правая сторона') : z.p.n;
    const zoneText = v => v < 80 ? 'ниже нормы 80–88' : v > 88 ? 'выше нормы 80–88' : 'норма';
    const colorOf = (it, v) => !it.p.zone ? getFolColor(v) : { fill: v < 80 ? '#3b82f6' : v > 88 ? '#ef4444' : '#22c55e' };
    const VB = { x: -16, y: -8, w: 230, h: 370 };

    let data = null;          // { views, meridians }
    let list = [];            // точки текущего обхода: { m, p }
    let mode = 'kip';
    let merIndex = 0;
    let index = 0;
    let side = 'l';
    const FLIP_KEY = 'atlas_ledneva_foll_flip';
    let flip = false;         // рисунок повёрнут пальцами вверх
    try { flip = localStorage.getItem(FLIP_KEY) === '1'; } catch (e) { /* хранилище недоступно */ }
    let values = {};          // показания активного пользователя за сегодня
    const $ = id => document.getElementById(id);
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    // Рамка цвета шкалы на тёмном фоне; «чёрный» диапазон показываем серым
    const tone = c => c.fill === '#1f2937' ? '#9fb3b5' : c.fill;
    const label = it => it.m.code + it.p.n;
    const nameOf = (it, s) => (s === 'r' && it.p.nameR) ? it.p.nameR : it.p.name;
    const recName = it => `${label(it)} ${it.p.name}`.replace(/\//g, '⁄');
    const recPath = it => `${PREFIX}${it.m.name}`;

    // ---------- Данные ----------
    async function load() {
        if (data) return true;
        try {
            const resp = await fetch('./foll.json');
            if (!resp.ok) throw new Error(resp.status);
            data = await resp.json();
        } catch (e) {
            $('follBody').hidden = true;
            $('follError').hidden = false;
            return false;
        }
        $('follBody').hidden = false;
        $('follError').hidden = true;
        $('follMeridian').innerHTML = data.meridians
            .map((m, i) => `<option value="${i}">${esc(m.code)} — ${esc(m.name)}</option>`).join('');
        buildList();
        return true;
    }

    function buildList() {
        list = [];
        if (isZone()) list = ZONES.slice();
        else if (isSped()) { const m = lymph(); list = window.FollBody.ORDER.map(n => ({ m, p: m.points.find(p => p.n === n) })); }
        else data.meridians.forEach((m, i) => {
            if (mode === 'meridian' && i !== merIndex) return;
            m.points.forEach(p => { if (inMode(p)) list.push({ m, p }); });
        });
        index = Math.min(index, list.length - 1);
    }

    // Точка по имени из старого раздела («1.3 КИП …»)
    function findOld(name) {
        const no = oldNo(name);
        for (const m of data.meridians) {
            const p = m.points.find(x => x.old === no);
            if (p) return { m, p };
        }
        return null;
    }

    // Развёрнутое описание: с правками пользователя, если они есть
    function infoOf(p, s) {
        if (!p.old) return (s === 'r' && p.infoR) || p.info || '';
        for (const src of [pathologiesData, basePathologies]) {
            const found = (src || []).find(x => isLegacy(x.name))?.point.find(x => oldNo(x.name) === p.old);
            if (found && found.description) return found.description;
        }
        return '';
    }

    function readValues() { values = valuesOf(new Date().toDateString()); }
    // Дни, в которые есть показания, новые первыми
    function days() {
        const user = getActiveUser(), out = new Map();
        if (user) loadHistory().records.forEach(r => {
            const m = r.measurements || {};
            if (r.userId !== user.id || !(isLegacy(r.pathologyName) || String(r.pathologyName).startsWith(PREFIX))) return;
            if ([m.folLeft, m.folRight].every(x => x === null || x === undefined)) return;
            const d = new Date(r.timestamp).toDateString();
            out.set(d, Math.max(out.get(d) || 0, r.timestamp));
        });
        return [...out].sort((a, b) => b[1] - a[1]).map(x => x[0]);
    }
    function valuesOf(today) {
        const values = Object.create(null);
        const user = typeof getActiveUser === 'function' ? getActiveUser() : null;
        if (!user) return values;
        loadHistory().records.forEach(r => {
            if (r.userId !== user.id) return;
            const legacy = isLegacy(r.pathologyName);
            if (!legacy && !String(r.pathologyName).startsWith(PREFIX)) return;
            if (new Date(r.timestamp).toDateString() !== today) return;
            const same = legacy ? findOld(r.pointName) : null;
            if (legacy && !same) return;
            const key = legacy ? recName(same) : r.pointName;
            const old = values[key];
            if (!old || old.t <= r.timestamp) {
                values[key] = { t: r.timestamp, id: r.id, e: r.measurements?.elediya ?? null, l: r.measurements?.folLeft ?? null, r: r.measurements?.folRight ?? null, dl: r.measurements?.dropLeft ?? null, dr: r.measurements?.dropRight ?? null };
            }
        });
        return values;
    }

    // ---------- Рисунок ----------
    // Место точки на рисунке с учётом поворота на 180°
    const at = (it, s) => flip ? [198 - it.p[s][0], 354 - it.p[s][1]] : it.p[s];

    // Увеличение: общее для обоих рисунков, середина окна у каждого своя
    const ZOOMS = [1, 1.6, 2.5, 4];
    let zoom = 0;
    const mid = {};           // { 1: { key, view, x, y }, 2: … }
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    function windowOf(slot) {
        const z = ZOOMS[zoom], w = VB.w / z, h = VB.h / z, m = mid[slot];
        return { x: clamp(m.x - w / 2, VB.x, VB.x + VB.w - w), y: clamp(m.y - h / 2, VB.y, VB.y + VB.h - h), w, h };
    }
    // Окно стоит на месте, пока выбранная точка в нём хорошо видна
    function aim(slot, view, here, active) {
        const s = side, key = [view, s, flip].join();
        const spots = here.filter(o => !active || o.i === index).map(o => at(o.it, s));
        const c = [0, 1].map(k => spots.reduce((a, p) => a + p[k], 0) / (spots.length || 1));
        if (mid[slot]?.key !== key) { mid[slot] = { key, x: c[0], y: c[1] }; return; }
        if (!active || mid[slot].point === index) return;
        const v = windowOf(slot);
        if (c[0] < v.x + v.w * .15 || c[0] > v.x + v.w * .85 || c[1] < v.y + v.h * .15 || c[1] > v.y + v.h * .85) Object.assign(mid[slot], { x: c[0], y: c[1] });
    }
    const boxText = v => `${v.x} ${v.y} ${v.w} ${v.h}`;
    function zoomBy(d) {
        zoom = clamp(zoom + d, 0, ZOOMS.length - 1);
        // увеличиваем к выбранной точке
        const p = list[index].p;
        [1, 2].forEach(n => { if (mid[n] && $('follPanel' + n).dataset.view === p.view) [mid[n].x, mid[n].y] = at(list[index], side); });
        render();
    }
    // Увеличенный рисунок двигают пальцем или мышью
    function dragging(slot) {
        const el = $('follPanel' + slot).querySelector('.foll-canvas');
        let from = null, moved = false;
        el.addEventListener('pointerdown', e => {
            moved = false;
            if (!zoom || !e.isPrimary || e.button) return;
            const v = windowOf(slot);
            from = { x: e.clientX, y: e.clientY, cx: v.x + v.w / 2, cy: v.y + v.h / 2, k: 1 / el.querySelector('svg').getScreenCTM().a };
        });
        el.addEventListener('pointermove', e => {
            if (!from || !e.isPrimary) return;
            const dx = e.clientX - from.x, dy = e.clientY - from.y;
            if (!moved && Math.hypot(dx, dy) < 6) return;
            if (!moved) { moved = true; el.setPointerCapture(e.pointerId); }
            const w = VB.w / ZOOMS[zoom] / 2, h = VB.h / ZOOMS[zoom] / 2;
            mid[slot].x = clamp(from.cx - dx * from.k, VB.x + w, VB.x + VB.w - w);
            mid[slot].y = clamp(from.cy - dy * from.k, VB.y + h, VB.y + VB.h - h);
            el.querySelector('svg').setAttribute('viewBox', boxText(windowOf(slot)));
        });
        const end = () => { from = null; };
        el.addEventListener('pointerup', end);
        el.addEventListener('pointercancel', end);
        el.addEventListener('click', e => { if (moved) moved = false; else pick(e, slot); });
    }

    // Рисунки, через которые проходит меридиан выбранной точки (один или два)
    function viewsNow() {
        const m = list[index].m;
        return Object.keys(data.views).filter(v => m.points.some(p => p.view === v && inMode(p)));
    }

    function drawPanel(slot, view) {
        const box = $('follPanel' + slot);
        box.hidden = !view;
        if (!view) { box.querySelector('.foll-canvas').innerHTML = ''; return; }
        const s = side;
        const cur = list[index];
        const active = cur.p.view === view;
        const info = data.views[view];
        const here = list.map((it, i) => ({ it, i })).filter(o => o.it.p.view === view);
        aim(slot, view, here, active);
        if (active) mid[slot].point = index;
        // Метки растут медленнее рисунка, поэтому соседние точки расходятся
        const v = windowOf(slot), k = ZOOMS[zoom] ** -0.7;
        const mark = (x, y, body) => `<g transform="translate(${x} ${y}) scale(${k})">${body}</g>`;
        let svg = `<svg viewBox="${boxText(v)}" role="img" aria-label="${SIDES[s]} ${info.limb}, ${info.side}${active ? '. Выбрана точка ' + esc(label(cur)) : ''}">` +
            `<image href="pictures/foll/${view}-${s}.webp" x="0" y="0" width="198" height="354"${flip ? ' transform="rotate(180 99 177)"' : ''}/>`;
        if (view === 'footSide') {
            const [inner, outer] = flip ? [216, 18] : [22, 180];
            svg += `<text class="foll-note" x="99" y="${inner}">внутренняя сторона</text><text class="foll-note" x="99" y="${outer}">наружная сторона</text>`;
        }
        if (mode === 'meridian') {
            svg += `<polyline class="foll-line" style="stroke-width:${0.9 * k}" points="${here.map(o => at(o.it, s).join(',')).join(' ')}"/>`;
        }
        here.forEach(o => {
            if (o.i === index) return;
            const [x, y] = at(o.it, s);
            const n = values[recName(o.it)]?.[s];
            const c = n !== null && n !== undefined ? getFolColor(Math.round(n)) : null;
            svg += mark(x, y, `<circle class="foll-dot${c ? ' has-value' : ''}" r="3.1"${c ? ` style="fill:${c.fill}"` : ''}/>`);
        });
        if (active) {
            const [x, y] = at(cur, s);
            const text = label(cur);
            const w = 11 + text.length * 7.4;
            // Подпись ставим туда, где она закрывает меньше соседних точек
            const spots = [[11, -8.5], [-11 - w, -8.5], [-w / 2, -29], [-w / 2, 12], [8, -25], [-8 - w, -25], [8, 9], [-8 - w, 9]];
            const cost = ([dx, dy]) => {
                const a = x + dx * k, b = y + dy * k;
                if (a < v.x + 1 || a + w * k > v.x + v.w - 1 || b < v.y + 1 || b + 17 * k > v.y + v.h - 1) return 99;
                return here.filter(o => {
                    const [px, py] = at(o.it, s);
                    return o.i !== index && px > a - 4 * k && px < a + (w + 4) * k && py > b - 4 * k && py < b + 21 * k;
                }).length;
            };
            const [tx, ty] = spots.reduce((m, c) => cost(c) < cost(m) ? c : m);
            svg += mark(x, y, `<g class="foll-active">` +
                `<circle class="foll-halo" r="8.5"/>` +
                `<circle class="foll-core" r="4.6"/>` +
                `<rect x="${tx}" y="${ty}" width="${w}" height="17" rx="4"/>` +
                `<text x="${tx + w / 2}" y="${ty + 12.6}">${esc(text)}</text></g>`);
        }
        svg += '</svg>';
        box.classList.toggle('is-current', active);
        box.dataset.view = view;
        box.querySelector('.foll-panel-limb').textContent = `${SIDES[s]} ${info.limb}`;
        box.querySelector('.foll-panel-side').textContent = info.side;
        const turn = box.querySelector('.foll-rotate');
        turn.title = flip ? 'Повернуть пальцами вниз' : 'Повернуть пальцами вверх';
        turn.setAttribute('aria-label', turn.title);
        box.querySelector('.foll-canvas').innerHTML = svg;
        box.classList.toggle('is-zoomed', zoom > 0);
        box.querySelector('[data-zoom="1"]').disabled = zoom === ZOOMS.length - 1;
        box.querySelector('[data-zoom="-1"]').disabled = zoom === 0;
    }

    // Нажатие выбирает ближайшую точку: попадать точно в кружок не нужно
    function pick(ev, slot) {
        const svg = ev.currentTarget.querySelector('svg');
        if (!svg) return;
        const pt = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(svg.getScreenCTM().inverse());
        const view = $('follPanel' + slot).dataset.view;
        const s = side;
        let best = -1, dist = 16 * ZOOMS[zoom] ** -0.7;
        list.forEach((it, i) => {
            if (it.p.view !== view) return;
            const d = Math.hypot(at(it, s)[0] - pt.x, at(it, s)[1] - pt.y);
            if (d < dist) { dist = d; best = i; }
        });
        if (best < 0) return;
        index = best;
        render();
    }

    // Схема зоны: где лежат электроды. Человек смотрит на нас, его левая рука справа
    function drawZone() {
        const z = list[index], right = z.only === 'r', arms = z.p.n === 'Рука–рука';
        const HL = [168, 176], HR = [32, 176], FL = [122, 318], FR = [78, 318];
        const [a, b] = z.p === SIDE ? (right ? [FR, HR] : [FL, HL]) : arms ? [HR, HL] : [FR, FL];
        const path = z.p === SIDE ? (right ? 'M78 318 L88 200 L84 92 L60 110 L32 176' : 'M122 318 L112 200 L116 92 L140 110 L168 176')
            : arms ? 'M32 176 L60 110 L84 92 L116 92 L140 110 L168 176' : 'M78 318 L88 200 L112 200 L122 318';
        const mark = ([x, y], s, c) => `<circle cx="${x}" cy="${y}" r="13" class="zone-${c}"/><text x="${x}" y="${y + 6}" class="zone-sign">${s}</text>`;
        $('follZone').innerHTML = `<svg viewBox="0 0 200 345" role="img" aria-label="${esc(zoneName(z))}">` +
            '<g class="zone-body"><circle cx="100" cy="42" r="22"/><path d="M100 66 V90 M84 92 H116 M84 92 L60 110 L32 176 M116 92 L140 110 L168 176 M84 92 L88 200 H112 L116 92 M88 200 L78 318 M112 200 L122 318"/></g>' +
            `<path class="zone-path" d="${path}"/>${mark(a, '−', 'minus')}${mark(b, '+', 'plus')}` +
            '<text x="12" y="215" class="foll-note" style="text-anchor:start">правая</text><text x="188" y="215" class="foll-note" style="text-anchor:end">левая</text></svg>';
    }

    // Фигура по показаниям: read подходит и «Замерам», и «Результатам»
    const bodyRead = map => (n, s) => { const m = lymph(), v = map[recName({ m, p: m.points.find(p => p.n === n) })] || {}; return { v: v[s], d: v['d' + s] }; };
    const figure = (map, pick) => window.FollBody.draw(bodyRead(map), pick);
    function zone(i) { mode = 'zone'; index = i; buildList(); setSection('measure'); }
    function sped(id) {
        mode = 'sped'; buildList();
        index = Math.max(0, list.findIndex(it => it.p.n === parseInt(id, 10)));
        side = String(id).endsWith('r') ? 'r' : 'l';
        setSection('measure');
    }

    // ---------- Карточка и список ----------
    function paintInput(el) {
        const v = el.value.trim();
        const c = v !== '' ? colorOf(list[index], Math.round(parseFloat(v))) : null;
        el.style.borderColor = c ? tone(c) : '';
        el.style.boxShadow = c ? `inset 0 -4px 0 ${tone(c)}` : '';
    }

    function render() {
        if (!data || !list.length) return;
        const cur = list[index];
        if (isZone()) side = cur.only;
        const views = isZone() ? [] : viewsNow();
        $('follZone').hidden = !isZone();
        if (isZone()) drawZone();
        $('follSides').hidden = isZone();
        document.querySelector('#follPage .foll-card').dataset.only = isZone() ? cur.only : '';
        drawPanel(1, views[0]);
        drawPanel(2, views[1]);
        $('follFigure').hidden = !isSped();
        if (isSped()) $('follFigure').innerHTML = figure(values, { n: cur.p.n, side });
        $('follGrid').classList.toggle('is-two', views.length > 1 || isSped());
        $('follGrid').classList.toggle('is-sped', isSped());
        $('follGrid').classList.toggle('is-point', isSped() && !bodyFirst);
        $('follViews').hidden = views.length < 2 && !isSped();
        $('follViews').innerHTML = views.map(v => `<button type="button" class="btn btn-outline-secondary${v === cur.p.view ? ' active' : ''}" data-view="${v}">${data.views[v].side}</button>`).join('');
        if (isSped()) $('follViews').innerHTML = [['1', 'Фигура', bodyFirst], ['', 'Где точка', !bodyFirst]].map(([k, t, on]) => `<button type="button" class="btn btn-outline-secondary${on ? ' active' : ''}" data-body-view="${k}">${t}</button>`).join('');

        document.querySelectorAll('#follModes [data-mode]').forEach(b => {
            b.classList.toggle('active', b.dataset.mode === mode);
            b.setAttribute('aria-pressed', b.dataset.mode === mode);
        });
        $('follMeridianRow').hidden = mode !== 'meridian';
        $('follMeridian').value = merIndex;
        document.querySelectorAll('#follSides [data-side]').forEach(b => {
            b.classList.toggle('active', b.dataset.side === side);
            b.setAttribute('aria-pressed', b.dataset.side === side);
        });
        const info = data.views[cur.p.view];
        const zone = isZone();
        $('follStep').textContent = `${index + 1} из ${list.length}`;
        $('follCode').textContent = label(cur);
        $('follName').textContent = !zone ? nameOf(cur, side) : cur.p === SIDE ? zoneName(cur) : 'Проводимость зоны';
        $('follMerName').textContent = zone ? 'Замер до точек, норма 80–88' : cur.m.name;
        $('follWhere').textContent = zone ? '' : `${SIDES[side]} ${info.limb}, ${info.side}.`;
        $('follLoc').textContent = zone ? cur.p.how : cur.p.loc ? cur.p.loc + '.' : 'Текстового описания места нет, смотрите рисунок.';
        if (isSped()) $('follMerName').textContent = `Лимфа, на фигуре: ${window.FollBody.ZONE[cur.p.n]}`;
        const text = zone ? '' : infoOf(cur.p, side);
        if ($('follInfo').textContent !== text) $('follInfo').setAttribute('aria-expanded', 'false');
        $('follInfo').textContent = text;
        $('follInfo').hidden = !text;
        $('follScheme').hidden = !cur.p.old;
        $('follScheme').textContent = 'Схема с описаниями';
        const other = side === 'l' ? 'r' : 'l';
        const diff = !!cur.p.nameR;
        $('follOther').hidden = !diff;
        if (diff) $('follOther').textContent = `${SIDES[other]} сторона: ${nameOf(cur, other)}`;

        const v = values[recName(cur)] || {};
        $('follValE').value = v.e ?? '';
        $('follRead').textContent = readingLine(v);
        $('follRead').hidden = !$('follRead').textContent;
        [['follValL', 'l'], ['follValR', 'r']].forEach(([id, s]) => {
            $(id).value = v[s] ?? '';
            paintInput($(id));
            $(id).closest('.foll-val').classList.toggle('is-current', s === side);
        });
        $('follPrev').disabled = index === 0 && (zone || side === 'l');
        $('follNext').disabled = index === list.length - 1 && (zone || side === 'r');

        const box = $('follList');
        box.innerHTML = list.map((it, i) => {
            const val = values[recName(it)];
            const chip = s => {
                const n = val?.[s];
                if (n === null || n === undefined) return '';
                const c = colorOf(it, Math.round(n));
                return `<span class="foll-chip" style="border-color:${c ? tone(c) : '#999'}">${it.p.zone ? '' : s === 'l' ? 'Л ' : 'П '}${esc(n)}${val['d' + s] ? `<i class="is-fall">↓${esc(val['d' + s])}</i>` : ''}</span>`;
            };
            return `<button type="button" class="foll-row${i === index ? ' active' : ''}" data-i="${i}"${i === index ? ' aria-current="true"' : ''}>` +
                `<b${it.p.zone ? ' class="is-zone"' : ''}>${esc(it.p.zone ? zoneName(it) : label(it))}</b><span>${it.p.zone ? '' : esc(nameOf(it, side))}</span>${it.p.zone ? chip(it.only) : chip('l') + chip('r')}</button>`;
        }).join('');
        const row = box.querySelector('.active');
        if (row) box.scrollTop = row.offsetTop - box.clientHeight / 2 + row.clientHeight / 2;
    }

    function step(d) {
        if (isZone()) { index = Math.max(0, Math.min(list.length - 1, index + d)); render(); return; }
        // Порядок обхода: вся левая сторона, затем вся правая
        const n = Math.max(0, Math.min(list.length * 2 - 1, (side === 'r' ? list.length : 0) + index + d));
        side = n >= list.length ? 'r' : 'l';
        index = n % list.length;
        render();
    }

    // ---------- Схема кисти с описаниями ----------
    function drawMap() {
        const cur = list[index].p;
        const [ax, ay] = MAP[cur.old];
        $('follMap').innerHTML = `<svg viewBox="0 0 644 940" role="img" aria-label="Схема кисти, выбрана точка ${cur.old}">` +
            '<image href="pictures/fol-hand.webp" width="644" height="940"/>' +
            `<circle class="foll-spot-halo" cx="${ax}" cy="${ay}" r="21"/>` +
            Object.entries(MAP).map(([no, [x, y]]) => `<circle class="foll-spot${no === cur.old ? ' active' : ''}" cx="${x}" cy="${y}" r="${no === cur.old ? 11 : 8}"/>`).join('') + '</svg>';
        $('follMapName').textContent = `${cur.old} · ${label(list[index])} ${nameOf(list[index], side)}`;
        $('follMapInfo').textContent = infoOf(cur);
    }

    function pickMap(ev) {
        const svg = ev.currentTarget.querySelector('svg');
        const pt = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(svg.getScreenCTM().inverse());
        let best = null, dist = 60;
        Object.entries(MAP).forEach(([no, [x, y]]) => {
            const d = Math.hypot(x - pt.x, y - pt.y);
            if (d < dist) { dist = d; best = no; }
        });
        if (!best) return;
        const hit = findOld(best);
        let i = list.findIndex(it => it.p === hit.p);
        if (i < 0) {
            // точки нет в текущем обходе: в «КИП» нет суммарных, в «Меридианах» — чужих
            if (mode === 'meridian') merIndex = data.meridians.indexOf(hit.m); else mode = 'sp';
            buildList();
            i = list.findIndex(it => it.p === hit.p);
        }
        index = i;
        render();
        drawMap();
    }

    // Что означает показание: шкала Фолля по методическим рекомендациям Минздрава РФ № 98/232
    function readingText(n) {
        if (n >= 90) return 'общее воспаление';
        if (n > 80) return 'частичное воспаление';
        if (n > 65) return 'повышенная возбудимость';
        if (n >= 49) return 'норма';
        if (n >= 40) return 'начальное снижение функции';
        if (n >= 30) return 'умеренное снижение функции';
        if (n >= 20) return 'значительное снижение функции';
        return 'резкое снижение функции';
    }
    function readingLine(v) {
        const has = x => x !== null && x !== undefined;
        const out = [];
        const z = list[index];
        if (z.p.zone) return has(v[z.only]) ? `${v[z.only]}: ${zoneText(v[z.only])}${v['d' + z.only] ? ', падение на ' + v['d' + z.only] : ''}` : '';
        const fall = d => d ? `, падение на ${d}` : '';
        if (has(v.l)) out.push(`Л ${v.l}: ${readingText(v.l)}${fall(v.dl)}`);
        if (has(v.r)) out.push(`П ${v.r}: ${readingText(v.r)}${fall(v.dr)}`);
        if (has(v.l) && has(v.r) && Math.abs(v.l - v.r) > 5) out.push(`разница сторон ${Math.round(Math.abs(v.l - v.r))}`);
        return out.join(' · ');
    }

    // ---------- Запись показаний ----------
    // auto: замер записан прибором сам, переход к следующей точке делает device.js
    function save(auto) {
        const user = typeof getActiveUser === 'function' ? getActiveUser() : null;
        if (!user) {
            alert('Сначала добавьте пользователя на вкладке «История»: показания сохраняются за ним.');
            return;
        }
        const read = id => { const t = $(id).value.trim().replace(',', '.'); return t === '' ? null : Number(t); };
        const e = read('follValE'), l = read('follValL'), r = read('follValR');
        if (e === null && l === null && r === null) { alert('Введите показание: Эледия, Фолль слева или справа.'); return; }
        if (e !== null && !Number.isFinite(e)) { alert('Показание Эледии должно быть числом.'); return; }
        if ([l, r].some(v => v !== null && !(v >= 0 && v <= 100))) { alert('Показание Фолля должно быть числом от 0 до 100.'); return; }

        const cur = list[index];
        const measurements = { elediya: e, folLeft: l, folRight: r, saved: true };
        // Падение стрелки остаётся, пока само показание не исправили вручную
        const was = values[recName(cur)] || {};
        const dl = drops.l && drops.l.p === cur.p && drops.l.v === l ? drops.l.d : was.l === l ? was.dl : null;
        const dr = drops.r && drops.r.p === cur.p && drops.r.v === r ? drops.r.d : was.r === r ? was.dr : null;
        if (dl) measurements.dropLeft = dl;
        if (dr) measurements.dropRight = dr;
        drops = {};
        if (auto !== true) window.FollDevice?.unhold();   // записали сами, не дожидаясь прибора
        if (!store(cur, measurements)) return;
        readValues();
        render();
        showToast(`${label(cur)}: показания записаны`);
        if (auto !== true) step(1);   // записали кнопкой — сразу следующая точка с чистыми полями
        return true;
    }
    function store(cur, measurements) {
        let id = values[recName(cur)]?.id;
        if (!id) {
            const rec = addRecord({
                pointName: recName(cur), pathologyName: recPath(cur),
                dispersion: cur.p.zone ? 'Замер по зонам' : `${data.views[cur.p.view].limb}: ${cur.p.loc || data.views[cur.p.view].side}`
            });
            if (!rec) return false;
            id = rec.id;
        }
        const h = loadHistory();
        const rec = h.records.find(x => x.id === id);
        if (!rec) return false;
        rec.measurements = measurements;
        saveHistory(h);
        return true;
    }

    // ---------- Прибор (device.js) ----------
    let drops = {};   // падение стрелки из текущего замера, ещё не записанное
    const FIELD = { l: 'follValL', r: 'follValR' };
    const here = t => list[index] && list[index].p === t.p && side === t.side;
    const drugs = () => section === 'drugs';
    // Проверка вслепую идёт поверх «Препаратов» и «Шиммеля», её касания забирает foll-drugs.js
    const target = () => drugs() || window.FollDrugs.blind() ? window.FollDrugs.target() : section === 'vrt' ? window.FollVrt.target() : list.length ? { p: list[index].p, it: list[index], side, text: isZone() ? zoneName(list[index]) : `${label(list[index])} ${side === 'l' ? 'Л' : 'П'}` } : null;
    // Поймано значение: показываем в поле
    function fill(t, value, drop) {
        if (t.drug) return drugs() && window.FollDrugs.fill(t, value, drop);
        if (t.vrt) return section === 'vrt' && window.FollVrt.fill(t, value);
        if (!here(t)) return false;
        $(FIELD[t.side]).value = value;
        paintInput($(FIELD[t.side]));
        drops[t.side] = { p: t.p, v: value, d: drop || null };
        return true;
    }
    // Щуп убрали, включена автоматическая запись. Возвращает true или причину, почему не записано
    function commit(t, value, drop) {
        if (t.drug) return window.FollDrugs.commit(t, value, drop);
        if (t.vrt) return section === 'vrt' ? window.FollVrt.commit(t, value) : 'Раздел закрыли, не записано.';
        const user = typeof getActiveUser === 'function' && getActiveUser();
        if (!here(t)) {
            // уже выбрали другую точку: пишем за той, которую мерили, поля на экране не трогаем
            if (!user) return `${t.text}: не записано, добавьте пользователя на вкладке «История».`;
            readValues();
            const w = values[recName(t.it)] || {}, get = s => s === t.side ? [value, drop] : [w[s] ?? null, w['d' + s]];
            const [l, dl] = get('l'), [r, dr] = get('r');
            if (!store(t.it, { elediya: w.e ?? null, folLeft: l, folRight: r, saved: true, ...(dl ? { dropLeft: dl } : {}), ...(dr ? { dropRight: dr } : {}) })) return `${t.text}: не записано`;
            readValues();
            if (section === 'results') window.FollResults.render();
            return true;
        }
        fill(t, value, drop);
        if (!user) return 'Значение в поле. Чтобы записать, добавьте пользователя на вкладке «История».';
        return save(true) === true || 'Значение в поле, но не записано. Проверьте остальные поля.';
    }
    const next = t => { if (!t.drug && !t.vrt && here(t)) step(1); };
    const why = t => t.drug ? window.FollDrugs.why(t) : t.vrt ? window.FollVrt.why(t) : 'выбрали другую точку, значение не сохранено';

    // ---------- Внешние вызовы ----------
    async function show() {
        if (!(await load())) return;
        readValues();
        render();
        if (section === 'results') window.FollResults.render();
        if (section === 'drugs') window.FollDrugs.show();
        if (section === 'vrt') window.FollVrt.show();
        window.FollDevice?.resume();
    }

    // Разделы вкладки: «Замеры», «Результаты», «Препараты», «Шиммель»
    let section = 'measure';
    function setSection(name) {
        if (section === 'drugs' && name !== 'drugs') window.FollDrugs.leave();
        if (section === 'vrt' && name !== 'vrt') window.FollVrt.leave();
        section = name;
        document.querySelectorAll('#follSections [data-section]').forEach(b => {
            b.classList.toggle('active', b.dataset.section === name);
            b.setAttribute('aria-pressed', b.dataset.section === name);
        });
        $('follPage').classList.toggle('is-results', name !== 'measure');
        $('follResults').hidden = name !== 'results';
        $('follDrugs').hidden = name !== 'drugs';
        $('follVrt').hidden = name !== 'vrt';
        // Панель прибора одна на все разделы
        const dev = $('follDevice');
        if (name === 'drugs') $('drugDevice').append(dev); else if (name === 'vrt') $('vrtDevice').append(dev); else document.querySelector('#follPage .foll-vals').before(dev);
        readValues();
        if (name === 'results') window.FollResults.render(); else if (name === 'drugs') window.FollDrugs.show(); else if (name === 'vrt') window.FollVrt.show(); else render();
    }
    // Все точки одного меридиана
    function meridian(i) {
        mode = 'meridian'; merIndex = i; index = 0; side = 'l';
        buildList();
        setSection('measure');
    }

    // Открыть точку из «Истории» по имени записи («Лф3 КИП …»)
    async function open(pointName, s) {
        if (!(await load())) return;
        const zi = ZONES.findIndex(z => String(pointName).startsWith(z.p.n));
        if (zi >= 0) {
            mode = 'zone'; index = zi;
            buildList();
            setSection('measure');
            setActiveNav('foll');
            showPage('foll');
            return;
        }
        const was = findOld(pointName);   // имя из старого раздела
        const code = was ? label(was) : String(pointName).split(' ')[0];
        data.meridians.forEach((m, i) => m.points.forEach((p, j) => {
            if (m.code + p.n === code) { mode = 'meridian'; merIndex = i; index = j; side = s === 'r' ? 'r' : 'l'; }
        }));
        buildList();
        setSection('measure');
        setActiveNav('foll');
        showPage('foll');
    }

    function init() {
        if (!$('follPage')) return;
        $('follModes').addEventListener('click', e => {
            const b = e.target.closest('[data-mode]');
            if (!b || b.dataset.mode === mode) return;
            const cur = list[index];
            mode = b.dataset.mode;
            if (isZone() || isSped()) { index = 0; side = 'l'; bodyFirst = true; buildList(); render(); return; }
            // остаёмся на том же меридиане
            if (mode === 'meridian' && !cur.p.zone) merIndex = data.meridians.indexOf(cur.m);
            buildList();
            const same = list.findIndex(it => it.p === cur.p);
            index = same >= 0 ? same : Math.max(0, list.findIndex(it => it.m === cur.m));
            render();
        });
        $('follSections').addEventListener('click', e => { const b = e.target.closest('[data-section]'); if (b) setSection(b.dataset.section); });
        $('follMeridian').addEventListener('change', e => { merIndex = +e.target.value; index = 0; side = 'l'; buildList(); render(); });
        const mer = d => { merIndex = (merIndex + d + data.meridians.length) % data.meridians.length; index = 0; side = 'l'; buildList(); render(); };
        $('follMerPrev').addEventListener('click', () => mer(-1));
        $('follMerNext').addEventListener('click', () => mer(1));
        $('follFigure').addEventListener('click', e => { const z = e.target.closest('[data-body]'); if (z) sped(z.dataset.body); });
        $('follFigure').addEventListener('keydown', e => { const z = e.target.closest('[data-body]'); if (z && e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); sped(z.dataset.body); } });
        $('follViews').addEventListener('click', e => {
            const f = e.target.closest('[data-body-view]');
            if (f) { bodyFirst = !!f.dataset.bodyView; render(); return; }
            const b = e.target.closest('[data-view]');
            if (!b || b.dataset.view === list[index].p.view) return;
            const i = list.findIndex(it => it.p.view === b.dataset.view);
            if (i >= 0) { index = i; render(); }
        });
        $('follSides').addEventListener('click', e => { const b = e.target.closest('[data-side]'); if (b) { side = b.dataset.side; render(); } });
        [1, 2].forEach(dragging);
        document.querySelectorAll('#follPage [data-zoom]').forEach(b => b.addEventListener('click', () => zoomBy(+b.dataset.zoom)));
        document.querySelectorAll('#follPage .foll-rotate').forEach(b => b.addEventListener('click', () => {
            flip = !flip;
            try { localStorage.setItem(FLIP_KEY, flip ? '1' : '0'); } catch (e) { /* не запомнится */ }
            render();
        }));
        $('follList').addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) { index = +b.dataset.i; render(); } });
        $('follPrev').addEventListener('click', () => step(-1));
        $('follNext').addEventListener('click', () => step(1));
        $('follSave').addEventListener('click', save);
        $('follRetry').addEventListener('click', show);
        $('follValE').addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
        $('follInfo').addEventListener('click', e => e.currentTarget.setAttribute('aria-expanded', e.currentTarget.getAttribute('aria-expanded') !== 'true'));
        $('follScheme').addEventListener('click', () => { drawMap(); $('follDialog').showModal(); });
        $('follMap').addEventListener('click', pickMap);
        $('follMapClose').addEventListener('click', () => $('follDialog').close());
        $('follDialog').addEventListener('click', e => { if (e.target === e.currentTarget) $('follDialog').close(); });
        ['follValL', 'follValR'].forEach(id => {
            $(id).addEventListener('input', e => { paintInput(e.target); window.FollDevice?.unhold(); });   // правят вручную — прибор не перезаписывает
            $(id).addEventListener('focus', e => { const s = id === 'follValL' ? 'l' : 'r'; if (s !== side) { const t = e.target.value; side = s; const keep = [$('follValL').value, $('follValR').value, $('follValE').value]; render(); [$('follValL').value, $('follValR').value, $('follValE').value] = keep; paintInput($('follValL')); paintInput($('follValR')); e.target.value = t; } });
            $(id).addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
        });
        document.addEventListener('keydown', e => {
            if ($('follPage').style.display === 'none' || section !== 'measure' || $('follDialog').open || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
            if (e.key === 'Enter' && e.target.tagName !== 'BUTTON' && ['follValE', 'follValL', 'follValR'].some(id => $(id).value !== '')) { e.preventDefault(); save(); }
            if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
            if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
        });
    }

    init();
    window.Foll = { show, load, colorOf, findOld, open, why, isLegacy, PREFIX, target, fill, commit, next, meridian, sped, zone, figure, bodyRead, data: () => data, values: valuesOf, days, recName, label, tone, zones: () => ZONES, zoneName, zoneText, measuring: () => section !== 'results' };
})();
