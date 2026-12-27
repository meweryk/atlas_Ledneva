/* ============================================================
   foll.js — вкладка «Фолль»: меридианы и точки на рисунках кисти
   и стопы. Данные — foll.json, рисунки — pictures/foll/.
   • Режим «КИП» — контрольные точки по порядку меридианов.
   • Режим «Меридиан» — все точки одного меридиана.
   • Горит только выбранная точка; её название видно на рисунке,
     в карточке и в списке. Выбирать можно и на рисунке, и в списке.
   • Показания пишутся в общую «Историю» активного пользователя.
   ============================================================ */
(function () {
    'use strict';

    const PREFIX = 'Фолль: ';
    const SIDES = { l: 'Левая', r: 'Правая' };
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
        data.meridians.forEach((m, i) => {
            if (mode === 'meridian' && i !== merIndex) return;
            m.points.forEach(p => { if (mode === 'meridian' || p.kip) list.push({ m, p }); });
        });
        index = Math.min(index, list.length - 1);
    }

    function readValues() {
        values = {};
        const user = typeof getActiveUser === 'function' ? getActiveUser() : null;
        if (!user) return;
        const today = new Date().toDateString();
        loadHistory().records.forEach(r => {
            if (r.userId !== user.id || !String(r.pathologyName).startsWith(PREFIX)) return;
            if (new Date(r.timestamp).toDateString() !== today) return;
            const old = values[r.pointName];
            if (!old || old.t <= r.timestamp) {
                values[r.pointName] = { t: r.timestamp, id: r.id, l: r.measurements?.folLeft ?? null, r: r.measurements?.folRight ?? null };
            }
        });
    }

    // ---------- Рисунок ----------
    // Место точки на рисунке с учётом поворота на 180°
    const at = (it, s) => flip ? [198 - it.p[s][0], 354 - it.p[s][1]] : it.p[s];

    // Рисунки, через которые проходит меридиан выбранной точки (один или два)
    function viewsNow() {
        const m = list[index].m;
        return Object.keys(data.views).filter(v => m.points.some(p => p.view === v && (mode === 'meridian' || p.kip)));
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
        let svg = `<svg viewBox="${VB.x} ${VB.y} ${VB.w} ${VB.h}" role="img" aria-label="${SIDES[s]} ${info.limb}, ${info.side}${active ? '. Выбрана точка ' + esc(label(cur)) : ''}">` +
            `<image href="pictures/foll/${view}-${s}.webp" x="0" y="0" width="198" height="354"${flip ? ' transform="rotate(180 99 177)"' : ''}/>`;
        if (view === 'footSide') {
            const [inner, outer] = flip ? [216, 18] : [22, 180];
            svg += `<text class="foll-note" x="99" y="${inner}">внутренняя сторона</text><text class="foll-note" x="99" y="${outer}">наружная сторона</text>`;
        }
        if (mode === 'meridian') {
            svg += `<polyline class="foll-line" points="${here.map(o => at(o.it, s).join(',')).join(' ')}"/>`;
        }
        here.forEach(o => {
            if (o.i === index) return;
            const [x, y] = at(o.it, s);
            const v = values[recName(o.it)]?.[s];
            const c = v !== null && v !== undefined ? getFolColor(Math.round(v)) : null;
            svg += `<circle class="foll-dot${c ? ' has-value' : ''}" cx="${x}" cy="${y}" r="3.1"${c ? ` style="fill:${c.fill}"` : ''}/>`;
        });
        if (active) {
            const [x, y] = at(cur, s);
            const text = label(cur);
            const w = 11 + text.length * 7.4;
            // Подпись ставим туда, где она закрывает меньше соседних точек
            const spots = [[x + 11, y - 8.5], [x - 11 - w, y - 8.5], [x - w / 2, y - 29], [x - w / 2, y + 12], [x + 8, y - 25], [x - 8 - w, y - 25], [x + 8, y + 9], [x - 8 - w, y + 9]];
            const cost = ([a, b]) => {
                if (a < VB.x + 1 || a + w > VB.x + VB.w - 1 || b < VB.y + 1 || b + 17 > VB.y + VB.h - 1) return 99;
                return here.filter(o => {
                    const [px, py] = at(o.it, s);
                    return o.i !== index && px > a - 4 && px < a + w + 4 && py > b - 4 && py < b + 21;
                }).length;
            };
            const [tx, ty] = spots.reduce((m, c) => cost(c) < cost(m) ? c : m);
            svg += `<g class="foll-active">` +
                `<circle class="foll-halo" cx="${x}" cy="${y}" r="8.5"/>` +
                `<circle class="foll-core" cx="${x}" cy="${y}" r="4.6"/>` +
                `<rect x="${tx}" y="${ty}" width="${w}" height="17" rx="4"/>` +
                `<text x="${tx + w / 2}" y="${ty + 12.6}">${esc(text)}</text></g>`;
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
    }

    // Нажатие выбирает ближайшую точку: попадать точно в кружок не нужно
    function pick(ev, slot) {
        const svg = ev.currentTarget.querySelector('svg');
        if (!svg) return;
        const pt = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(svg.getScreenCTM().inverse());
        const view = $('follPanel' + slot).dataset.view;
        const s = side;
        let best = -1, dist = 16;
        list.forEach((it, i) => {
            if (it.p.view !== view) return;
            const d = Math.hypot(at(it, s)[0] - pt.x, at(it, s)[1] - pt.y);
            if (d < dist) { dist = d; best = i; }
        });
        if (best < 0) return;
        index = best;
        render();
    }

    // ---------- Карточка и список ----------
    function paintInput(el) {
        const v = el.value.trim();
        const c = v !== '' ? getFolColor(Math.round(parseFloat(v))) : null;
        el.style.borderColor = c ? c.stroke : '';
        el.style.boxShadow = c ? `inset 0 -4px 0 ${c.fill}` : '';
    }

    function render() {
        if (!data || !list.length) return;
        const cur = list[index];
        const views = viewsNow();
        drawPanel(1, views[0]);
        drawPanel(2, views[1]);
        $('follGrid').classList.toggle('is-two', views.length > 1);
        $('follViews').hidden = views.length < 2;
        $('follViews').innerHTML = views.map(v => `<button type="button" class="btn btn-outline-secondary${v === cur.p.view ? ' active' : ''}" data-view="${v}">${data.views[v].side}</button>`).join('');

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
        $('follStep').textContent = `${index + 1} из ${list.length}`;
        $('follCode').textContent = label(cur);
        $('follName').textContent = nameOf(cur, side);
        $('follMerName').textContent = cur.m.name;
        $('follWhere').textContent = `${SIDES[side]} ${info.limb}, ${info.side}.`;
        $('follLoc').textContent = cur.p.loc ? cur.p.loc + '.' : 'Текстового описания места нет, смотрите рисунок.';
        const other = side === 'l' ? 'r' : 'l';
        const diff = !!cur.p.nameR;
        $('follOther').hidden = !diff;
        if (diff) $('follOther').textContent = `${SIDES[other]} сторона: ${nameOf(cur, other)}`;

        const v = values[recName(cur)] || {};
        [['follValL', 'l'], ['follValR', 'r']].forEach(([id, s]) => {
            $(id).value = v[s] ?? '';
            paintInput($(id));
            $(id).closest('.foll-val').classList.toggle('is-current', s === side);
        });
        $('follPrev').disabled = index === 0 && side === 'l';
        $('follNext').disabled = index === list.length - 1 && side === 'r';

        const box = $('follList');
        box.innerHTML = list.map((it, i) => {
            const val = values[recName(it)];
            const chip = s => {
                const n = val?.[s];
                if (n === null || n === undefined) return '';
                const c = getFolColor(Math.round(n));
                return `<span class="foll-chip" style="border-color:${c ? c.stroke : '#999'}">${s === 'l' ? 'Л' : 'П'} ${n}</span>`;
            };
            return `<button type="button" class="foll-row${i === index ? ' active' : ''}" data-i="${i}"${i === index ? ' aria-current="true"' : ''}>` +
                `<b>${esc(label(it))}</b><span>${esc(nameOf(it, side))}</span>${chip('l')}${chip('r')}</button>`;
        }).join('');
        const row = box.querySelector('.active');
        if (row) box.scrollTop = row.offsetTop - box.clientHeight / 2 + row.clientHeight / 2;
    }

    function step(d) {
        // Порядок обхода: вся левая сторона, затем вся правая
        const n = Math.max(0, Math.min(list.length * 2 - 1, (side === 'r' ? list.length : 0) + index + d));
        side = n >= list.length ? 'r' : 'l';
        index = n % list.length;
        render();
    }

    // ---------- Запись показаний ----------
    function save() {
        const user = typeof getActiveUser === 'function' ? getActiveUser() : null;
        if (!user) {
            alert('Сначала добавьте пользователя на вкладке «История»: показания сохраняются за ним.');
            return;
        }
        const read = id => { const t = $(id).value.trim().replace(',', '.'); return t === '' ? null : Number(t); };
        const l = read('follValL'), r = read('follValR');
        if (l === null && r === null) { alert('Введите показание слева или справа.'); return; }
        if ([l, r].some(v => v !== null && !(v >= 0 && v <= 100))) { alert('Показание должно быть числом от 0 до 100.'); return; }

        const cur = list[index];
        const measurements = { elediya: null, folLeft: l, folRight: r, saved: true };
        let id = values[recName(cur)]?.id;
        if (!id) {
            const rec = addRecord({
                pointName: recName(cur), pathologyName: recPath(cur),
                dispersion: `${data.views[cur.p.view].limb}: ${cur.p.loc || data.views[cur.p.view].side}`
            });
            if (!rec) return;
            id = rec.id;
        }
        const h = loadHistory();
        const rec = h.records.find(x => x.id === id);
        if (!rec) return;
        rec.measurements = measurements;
        saveHistory(h);
        readValues();
        render();
        showToast(`${label(cur)}: показания записаны`);
    }

    // ---------- Внешние вызовы ----------
    async function show() {
        if (!(await load())) return;
        readValues();
        render();
    }

    // Открыть точку из «Истории» по имени записи («Лф3 КИП …»)
    async function open(pointName) {
        if (!(await load())) return;
        const code = String(pointName).split(' ')[0];
        data.meridians.forEach((m, i) => m.points.forEach((p, j) => {
            if (m.code + p.n === code) { mode = 'meridian'; merIndex = i; index = j; side = 'l'; }
        }));
        buildList();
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
            // остаёмся на том же меридиане
            if (mode === 'meridian') merIndex = data.meridians.indexOf(cur.m);
            buildList();
            const same = list.findIndex(it => it.p === cur.p);
            index = same >= 0 ? same : Math.max(0, list.findIndex(it => it.m === cur.m));
            render();
        });
        $('follMeridian').addEventListener('change', e => { merIndex = +e.target.value; index = 0; side = 'l'; buildList(); render(); });
        const mer = d => { merIndex = (merIndex + d + data.meridians.length) % data.meridians.length; index = 0; side = 'l'; buildList(); render(); };
        $('follMerPrev').addEventListener('click', () => mer(-1));
        $('follMerNext').addEventListener('click', () => mer(1));
        $('follViews').addEventListener('click', e => {
            const b = e.target.closest('[data-view]');
            if (!b || b.dataset.view === list[index].p.view) return;
            const i = list.findIndex(it => it.p.view === b.dataset.view);
            if (i >= 0) { index = i; render(); }
        });
        $('follSides').addEventListener('click', e => { const b = e.target.closest('[data-side]'); if (b) { side = b.dataset.side; render(); } });
        $('follPanel1').querySelector('.foll-canvas').addEventListener('click', e => pick(e, 1));
        $('follPanel2').querySelector('.foll-canvas').addEventListener('click', e => pick(e, 2));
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
        ['follValL', 'follValR'].forEach(id => {
            $(id).addEventListener('input', e => paintInput(e.target));
            $(id).addEventListener('focus', e => { const s = id === 'follValL' ? 'l' : 'r'; if (s !== side) { const t = e.target.value; side = s; const keep = [$('follValL').value, $('follValR').value]; render(); [$('follValL').value, $('follValR').value] = keep; paintInput($('follValL')); paintInput($('follValR')); e.target.value = t; } });
            $(id).addEventListener('keydown', e => { if (e.key === 'Enter') save(); });
        });
        document.addEventListener('keydown', e => {
            if ($('follPage').style.display === 'none' || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
            if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
            if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
        });
    }

    init();
    window.Foll = { show, open, PREFIX };
})();
