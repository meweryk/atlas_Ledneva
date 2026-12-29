/* ============================================================
   foll-results.js — раздел «Результаты» вкладки «Фолль».
   Всё считается из «Истории» активного пользователя за выбранный день:
   КИП слева и справа, круг меридианов, пять элементов, путь
   обследования («путеводитель»), один меридиан, протокол и печать.
   ============================================================ */
(function () {
    'use strict';
    const $ = id => document.getElementById(id);
    if (!$('follResults')) return;
    const F = window.Foll;
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const has = v => v !== null && v !== undefined;
    const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;

    // Суточный ход энергии: двухчасовые отрезки, начиная с 23:00
    const CLOCK = ['Жп', 'Пе', 'Ле', 'Тл', 'Же', 'Сп', 'Се', 'Тн', 'Мп', 'По', 'Кр', 'Энд'];
    const SHORT = { 'Жп': 'Жёлчный пузырь', 'Пе': 'Печень', 'Ле': 'Лёгкие', 'Тл': 'Толстая кишка', 'Же': 'Желудок', 'Сп': 'Селезёнка', 'Се': 'Сердце', 'Тн': 'Тонкая кишка', 'Мп': 'Мочевой пузырь', 'По': 'Почки', 'Кр': 'Перикард', 'Энд': 'Эндокринная' };
    const ELEMENTS = [['Огонь', ['Се', 'Тн', 'Кр', 'Энд']], ['Земля', ['Сп', 'Же']], ['Металл', ['Ле', 'Тл']], ['Вода', ['По', 'Мп']], ['Дерево', ['Пе', 'Жп']]];
    // Эти меридианы путеводитель не ведёт
    const NO_PILOT = ['Од', 'Алл', 'Стд', 'Ко', 'Жд'];

    let day = null, cmp = '', mer = -1, now = {}, old = null;

    const val = (map, it) => map[F.recName(it)] || {};
    const kips = () => F.data().meridians.flatMap(m => m.points.filter(p => p.kip).map(p => ({ m, p })));
    const others = () => F.data().meridians.flatMap(m => m.points.filter(p => !p.kip).map(p => ({ m, p })));
    const color = v => { const c = getFolColor(Math.round(v)); return c ? F.tone(c) : '#9fb3b5'; };
    const dateText = d => new Date(d).toLocaleDateString('ru-RU');

    // ---------- Полосы влево и вправо от подписи ----------
    function bars(items) {
        const W = 340, rowH = 19, mid = 46, half = (W - mid) / 2, len = half - 40, top = 16, H = top + items.length * rowH + 4;
        const L = half, R = half + mid, x = v => v / 100 * len;
        let s = `<svg class="res-bars" viewBox="0 0 ${W} ${H}" role="img" aria-label="Показания слева и справа">`;
        [[L, -1], [R, 1]].forEach(([o, d]) => {
            const a = o + d * x(49), b = o + d * x(65);
            s += `<rect class="res-norm" x="${Math.min(a, b)}" y="${top - 3}" width="${Math.abs(b - a)}" height="${H - top}"/>`;
        });
        s += `<text class="res-head" x="${L}" y="10" text-anchor="end">Левая</text><text class="res-head" x="${R}" y="10">Правая</text>`;
        items.forEach((it, i) => {
            const v = val(now, it), w = old ? val(old, it) : {}, y = top + i * rowH, h = 11;
            const diff = has(v.l) && has(v.r) && Math.abs(v.l - v.r) > 5;
            s += `<g class="res-row" data-code="${esc(F.label(it))}" tabindex="0" role="button"><title>${esc(F.label(it) + ' ' + it.p.name + ' · Л ' + (v.l ?? '–') + (v.dl ? ', падение на ' + v.dl : '') + ' · П ' + (v.r ?? '–') + (v.dr ? ', падение на ' + v.dr : '') + (old ? ' · было Л ' + (w.l ?? '–') + ', П ' + (w.r ?? '–') : ''))}</title>` +
                `<rect class="res-hit" x="0" y="${y - 3}" width="${W}" height="${rowH}"/>` +
                `<text class="res-code${diff ? ' is-diff' : ''}" x="${W / 2}" y="${y + 9.5}" text-anchor="middle">${esc(F.label(it))}</text>`;
            [['l', L, -1], ['r', R, 1]].forEach(([k, o, d]) => {
                if (has(v[k])) {
                    const n = x(Math.min(100, v[k]));
                    s += `<rect x="${d < 0 ? o - n : o}" y="${y}" width="${n}" height="${h}" rx="3" fill="${color(v[k])}"/>` +
                        `<text class="res-num" x="${o + d * (Math.max(n, has(w[k]) ? x(w[k]) : 0) + 5)}" y="${y + 9.5}" text-anchor="${d < 0 ? 'end' : 'start'}">${esc(v[k])}${v['d' + k] ? `<tspan class="res-fall"> ↓${esc(v['d' + k])}</tspan>` : ''}</text>`;
                }
                if (has(w[k])) s += `<rect class="res-old" x="${o + d * x(w[k]) - 1.25}" y="${y - 2}" width="2.5" height="${h + 4}"/>`;
            });
            s += '</g>';
        });
        return s + '</svg>';
    }

    // Среднее по КИП меридиана (обе стороны)
    function merValue(code) {
        const m = F.data().meridians.find(x => x.code === code);
        return avg(m.points.filter(p => p.kip).flatMap(p => { const v = val(now, { m, p }); return [v.l, v.r].filter(has); }));
    }

    function clock() {
        const C = 150, r1 = 62, r2 = 112, pt = (r, a) => [C + r * Math.sin(a), C - r * Math.cos(a)].map(n => n.toFixed(1)).join(' ');
        const h = new Date().getHours(), cur = Math.floor(((h + 1) % 24) / 2), step = Math.PI / 6;
        let s = '<svg class="res-round" viewBox="-8 -2 316 304" role="img" aria-label="Суточный круг меридианов">';
        CLOCK.forEach((c, i) => {
            const a = i * step, b = a + step, m = a + step / 2, v = merValue(c), from = (i * 2 + 23) % 24;   // 23–1 — первый сектор
            const [tx, ty] = pt((r1 + r2) / 2, m).split(' '), [hx, hy] = pt(134, m).split(' ');
            s += `<g class="res-row" data-mer="${c}" tabindex="0" role="button"><title>${SHORT[c]}, ${from}–${(from + 2) % 24} ч: ${v === null ? 'не измерен' : Math.round(v)}</title>` +
                `<path class="res-sector${i === cur ? ' is-now' : ''}" d="M${pt(r1, a)} L${pt(r2, a)} A${r2} ${r2} 0 0 1 ${pt(r2, b)} L${pt(r1, b)} A${r1} ${r1} 0 0 0 ${pt(r1, a)}Z"/>` +
                (v === null ? '' : `<path d="M${pt(r2 + 2, a + .03)} A${r2 + 2} ${r2 + 2} 0 0 1 ${pt(r2 + 2, b - .03)}" fill="none" stroke="${color(v)}" stroke-width="6"/>`) +
                `<text class="res-code" x="${tx}" y="${+ty - 1}" text-anchor="middle">${c}</text><text class="res-num" x="${tx}" y="${+ty + 12}" text-anchor="middle">${v === null ? '–' : Math.round(v)}</text></g>` +
                `<text class="res-hour" x="${hx}" y="${+hy + 3}" text-anchor="middle">${from}–${(from + 2) % 24}</text>`;
        });
        return s + `<text class="res-hour" x="${C}" y="${C - 8}" text-anchor="middle">сейчас активен</text><text class="res-code" x="${C}" y="${C + 9}" text-anchor="middle">${SHORT[CLOCK[cur]]}</text></svg>`;
    }

    function pentagram() {
        const C = 150, r = 98, p = i => [C + r * Math.sin(i * 2 * Math.PI / 5), C + 8 - r * Math.cos(i * 2 * Math.PI / 5)];
        const line = (i, j, cls) => { const [a, b] = p(i), [c, d] = p(j), n = Math.hypot(c - a, d - b), k = 33 / n; return `<line class="${cls}" x1="${a + (c - a) * k}" y1="${b + (d - b) * k}" x2="${c - (c - a) * k}" y2="${d - (d - b) * k}" marker-end="url(#resArrow)"/>`; };
        let s = '<svg class="res-round" viewBox="0 0 300 300" role="img" aria-label="Пять элементов"><defs><marker id="resArrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 8 4 0 8z" class="res-arrow"/></marker></defs>';
        for (let i = 0; i < 5; i++) s += line(i, (i + 1) % 5, 'res-feed') + line(i, (i + 2) % 5, 'res-hold');
        ELEMENTS.forEach(([name, codes], i) => {
            const v = avg(codes.map(merValue).filter(has)), [x, y] = p(i);
            s += `<g><title>${name}: ${codes.map(c => SHORT[c] + ' ' + (merValue(c) === null ? '–' : Math.round(merValue(c)))).join(', ')}</title><circle class="res-node" cx="${x}" cy="${y}" r="29" style="stroke:${v === null ? 'var(--border)' : color(v)}"/>` +
                `<text class="res-code" x="${x}" y="${y - 2}" text-anchor="middle">${name}</text><text class="res-num" x="${x}" y="${y + 13}" text-anchor="middle">${v === null ? '–' : Math.round(v)}</text></g>`;
        });
        return s + '</svg>';
    }

    // Куда идти дальше — порядок AlfaMain: сначала самые низкие КИП
    function pilot() {
        const rows = [];
        F.data().meridians.forEach((m, i) => {
            if (NO_PILOT.includes(m.code)) return;
            const got = m.points.filter(p => p.kip).flatMap(p => { const v = val(now, { m, p }); return [[v.l, 'Л', v.dl], [v.r, 'П', v.dr]].filter(x => has(x[0])); });
            if (!got.length) return;
            const low = got.reduce((a, b) => b[0] < a[0] ? b : a), high = got.reduce((a, b) => b[0] > a[0] ? b : a), fell = got.find(x => x[2]);
            const pick = low[0] < 49 ? low : high[0] > 65 ? high : fell;
            if (!pick) return;
            rows.push({ i, m, v: pick[0], s: pick[1], rank: pick[0] < 49 ? pick[0] : pick[0] > 65 ? 200 - pick[0] : 150, why: pick[0] < 49 ? 'ниже нормы' : pick[0] > 65 ? 'выше нормы' : 'было падение стрелки' });
        });
        return rows.sort((a, b) => a.rank - b.rank);
    }

    function stats(all) {
        const v = all.map(it => val(now, it)), n = v.filter(x => has(x.l)).length + v.filter(x => has(x.r)).length;
        const l = avg(v.map(x => x.l).filter(has)), r = avg(v.map(x => x.r).filter(has));
        const asym = v.filter(x => has(x.l) && has(x.r) && Math.abs(x.l - x.r) > 5).length, falls = all.concat(others()).flatMap(it => { const x = val(now, it), c = F.label(it); return [x.dl && c + ' Л', x.dr && c + ' П'].filter(Boolean); });
        const tile = (t, x, note) => `<div class="res-tile"><span>${t}</span><b>${x}</b>${note ? `<i>${note}</i>` : ''}</div>`;
        const z = F.zones().filter(q => has(val(now, q)[q.only])).map(q => tile(esc(F.zoneName(q)), val(now, q)[q.only] + (val(now, q)['d' + q.only] ? '↓' : ''), F.zoneText(val(now, q)[q.only]))).join('');
        return tile('Измерено КИП', `${n} из ${all.length * 2}`) + tile('Среднее слева', l === null ? '–' : Math.round(l)) + tile('Среднее справа', r === null ? '–' : Math.round(r)) +
            tile('Разница сторон больше 5', asym) + tile('Падение стрелки', falls.length, esc(falls.slice(0, 4).join(', ')) + (falls.length > 4 ? '…' : '')) + z;
    }

    // Протокол сеткой, как в AlfaMain: справа налево и слева направо от кода меридиана
    function grid() {
        const ms = F.data().meridians, top = Math.max(...ms.flatMap(m => m.points.map(p => p.n)));
        const nums = Array.from({ length: top }, (_, i) => i + 1);
        const half = s => {
            const order = s === 'r' ? nums : nums.slice().reverse(), word = s === 'r' ? 'Правая сторона' : 'Левая сторона';
            const cell = (m, n) => {
                const p = m.points.find(q => q.n === n);
                if (!p) return '<td></td>';
                const it = { m, p }, v = val(now, it), x = v[s], d = v['d' + s], w = old ? val(old, it)[s] : null;
                const text = `${F.label(it)} ${s === 'l' ? 'Л' : 'П'}, ${s === 'r' && p.nameR ? p.nameR : p.name}: ${has(x) ? x + (d ? ', падение на ' + d : '') : 'не измерена'}${has(w) ? ', было ' + w : ''}`;
                return `<td><button type="button" class="prot-cell${p.kip ? ' is-kip' : ''}${has(x) ? ' is-set' : ''}" data-code="${esc(F.label(it))}" data-side="${s}" title="${esc(text)}" aria-label="${esc(text)}"${has(x) ? ` style="background:${getFolColor(Math.round(x)).fill}"` : ' tabindex="-1"'}>${has(x) ? Math.round(x) : ''}${d ? '<i>↓</i>' : ''}</button></td>`;
            };
            const row = (code, cells) => { const c = `<th class="prot-code">${code}</th>`; return `<tr>${s === 'r' ? cells + c : c + cells}</tr>`; };
            return `<table class="prot-half is-${s}"><caption>${word}</caption><thead>${row('', order.map(n => `<th>${n}</th>`).join(''))}</thead><tbody>${ms.map(m => row(esc(m.code), order.map(n => cell(m, n)).join(''))).join('')}</tbody></table>`;
        };
        return `<div class="prot">${half('r')}${half('l')}</div>`;
    }

    function table() {
        const rows = [];
        F.zones().forEach(q => { const v = val(now, q); if (has(v[q.only])) rows.push([F.zoneName(q), '', q.only === 'l' ? v.l : null, q.only === 'r' ? v.r : null, v['d' + q.only], null, {}, F.zoneText(v[q.only])]); });
        F.data().meridians.forEach(m => m.points.forEach(p => {
            const it = { m, p }, v = val(now, it);
            if (has(v.l) || has(v.r) || has(v.e)) rows.push([F.label(it), p.name, v.l, v.r, v.dl, v.dr, old ? val(old, it) : {}, '', v.e]);
        }));
        const num = (v, d) => has(v) ? esc(v) + (d ? ` <span class="res-fall" title="падение стрелки">↓${esc(d)}</span>` : '') : '–';
        return `<table class="res-table"><thead><tr><th>Точка</th><th>Название</th><th>Л</th><th>П</th>${old ? '<th>Было Л</th><th>Было П</th>' : ''}<th>Примечание</th></tr></thead><tbody>` +
            rows.map(([c, n, l, r, dl, dr, w, z, e]) => `<tr><td><b>${esc(c)}</b></td><td>${esc(n)}</td><td>${num(l, dl)}</td><td>${num(r, z ? dl : dr)}</td>${old ? `<td>${num(w.l, w.dl)}</td><td>${num(w.r, w.dr)}</td>` : ''}` +
                `<td>${[z, has(l) && has(r) && Math.abs(l - r) > 5 ? 'разница сторон ' + Math.round(Math.abs(l - r)) : '', has(e) ? 'Эледия ' + esc(e) : ''].filter(Boolean).join(', ')}</td></tr>`).join('') + '</tbody></table>';
    }

    // Фигуры человека: руки и ноги по КИП, зоны между электродами, SPED. При сравнении сверху прежний день
    function limb(map, part, s) {
        const word = (part === 'hand' ? 'рука' : 'стопа') + (s === 'l' ? ', левая' : ', правая');
        const got = kips().filter(it => /^hand/.test(it.p.view) === (part === 'hand') && has(val(map, it)[s]));
        if (!got.length) return { v: null, title: word + ': КИП не измерены' };
        const v = avg(got.map(it => val(map, it)[s])), off = it => Math.abs(val(map, it)[s] - 57), far = got.reduce((a, b) => off(b) > off(a) ? b : a);
        return { v, falls: got.filter(it => val(map, it)['d' + s]).length, code: esc(F.label(far)), title: esc(`${word}: среднее ${Math.round(v)} по ${got.length} КИП. Дальше всех от нормы ${F.label(far)}: ${val(map, far)[s]}`) };
    }
    function figures(map) {
        const zone = i => { const q = F.zones()[i], w = val(map, q), v = w[q.only]; return { v, d: w['d' + q.only], name: esc(F.zoneName(q)), note: has(v) ? F.zoneText(v) : '', color: has(v) ? F.colorOf(q, v).fill : '' }; };
        const fig = (svg, title, note) => `<figure>${svg}<figcaption><b>${title}</b><span>${note}</span></figcaption></figure>`;
        const read = F.bodyRead(map), sped = window.FollBody.ORDER.some(n => has(read(n, 'l').v) || has(read(n, 'r').v)), zoned = F.zones().some((q, i) => has(zone(i).v));
        return fig(window.FollBody.limbs((p, s) => limb(map, p, s)), 'Руки и ноги', 'среднее по КИП, норма 49–65. ↓×2 — два падения стрелки') +
            fig(window.FollBody.zones(zone), 'Рука–рука, нога–нога, стороны', zoned ? 'норма 80–88' : 'не измерено. Нажмите на линию, чтобы измерить') +
            fig(F.figure(map), 'SPED, точки лимфы', sped ? 'Лф8 голова, Лф7 туловище, Лф1 ноги, Лф4 контур' : 'не измерено. Нажмите на фигуру, чтобы измерить');
    }
    const bodies = () => (old ? `<h3>${dateText(cmp)}</h3><div class="res-sped">${figures(old)}</div><h3>${dateText(day)}</h3>` : '') + `<div class="res-sped">${figures(now)}</div>`;

    const legend = () => `<div class="res-legend"><span><i class="is-norm"></i>норма 49–65</span><span><b class="res-fall">↓8</b> падение стрелки, на сколько</span><span><b class="is-diff">Код</b> разница сторон больше 5</span>${old ? '<span><i class="is-old"></i>' + dateText(cmp) + '</span>' : ''}</div>`;

    function render() {
        const user = typeof getActiveUser === 'function' ? getActiveUser() : null;
        const days = user ? F.days() : [];
        $('resEmpty').hidden = days.length > 0;
        $('resBody').hidden = !days.length;
        $('resTools').hidden = !days.length;
        if (!days.length) {
            $('resEmpty').textContent = user ? 'Замеров пока нет. Измерьте точки в разделе «Замеры», и здесь появятся диаграммы.' : 'Добавьте пользователя на вкладке «История»: результаты собираются по нему.';
            return;
        }
        if (!days.includes(day)) day = days[0];
        if (cmp === day || !days.includes(cmp)) cmp = '';
        $('resUser').textContent = user.name;
        $('resDay').innerHTML = days.map(d => `<option value="${d}"${d === day ? ' selected' : ''}>${dateText(d)}</option>`).join('');
        $('resCmp').innerHTML = '<option value="">без сравнения</option>' + days.filter(d => d !== day).map(d => `<option value="${d}"${d === cmp ? ' selected' : ''}>${dateText(d)}</option>`).join('');
        $('resCmp').disabled = days.length < 2;
        now = F.values(day); old = cmp ? F.values(cmp) : null;

        const all = kips();
        $('resStats').innerHTML = stats(all);
        const hand = it => /^hand/.test(it.p.view);
        $('resHands').innerHTML = bars(all.filter(hand));
        $('resFeet').innerHTML = bars(all.filter(it => !hand(it)));
        $('resLegend').innerHTML = legend();
        $('resClock').innerHTML = clock();
        $('resPenta').innerHTML = pentagram();
        const way = pilot();
        $('resPilot').innerHTML = way.length ? way.map((w, k) => `<li><button type="button" class="res-way" data-go="${w.i}"><b>${k + 1}. ${esc(w.m.name)}</b><span>${w.s} ${w.v}, ${w.why}</span></button></li>`).join('') : '<li class="res-note">Все измеренные КИП в норме.</li>';
        $('resSped').innerHTML = bodies();
        const ms = F.data().meridians;
        // по умолчанию — меридиан, где измерено больше всего точек
        if (mer < 0) mer = ms.map((m, i) => [m.points.filter(p => { const v = val(now, { m, p }); return has(v.l) || has(v.r); }).length, i]).reduce((a, b) => b[0] > a[0] ? b : a)[1];
        $('resMer').innerHTML = ms.map((m, i) => `<option value="${i}"${i === mer ? ' selected' : ''}>${esc(m.code)} — ${esc(m.name)}</option>`).join('');
        $('resMerBars').innerHTML = bars(ms[mer].points.map(p => ({ m: ms[mer], p })));
        $('resGrid').innerHTML = grid();
        $('resTable').innerHTML = table() + (window.FollDrugs?.table(day) || '');
    }

    function print() {
        const sheet = document.createElement('div');
        sheet.innerHTML = `<h1>Обследование по Фоллю</h1><p>${esc($('resUser').textContent)} · ${dateText(day)}${old ? ' · сравнение с ' + dateText(cmp) : ''}</p>` +
            `<div class="res-pair"><div><h2>Руки</h2>${$('resHands').innerHTML}</div><div><h2>Ноги</h2>${$('resFeet').innerHTML}</div></div>${legend()}<h2>Фигура человека</h2>${bodies()}<h2>Протокол</h2>${grid()}${table()}${window.FollDrugs?.table(day) || ''}<p class="res-note">Показания электропунктуры не являются медицинским диагнозом.</p>`;
        printSheet(sheet, `Фолль ${$('resUser').textContent} ${dateText(day)}`);
    }
    // Общая печать: белый лист вместо страницы. Имя становится именем файла PDF
    const app = window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins?.AtlasPrint : null;
    let clean = null;
    function printSheet(sheet, name) {
        clean?.();
        const title = document.title;
        sheet.id = 'printSheet';
        document.body.append(sheet);
        document.body.classList.add('print-sheet');
        document.title = name;
        clean = () => { clean = null; document.body.classList.remove('print-sheet'); sheet.remove(); document.title = title; };
        const end = () => clean?.();
        if (app) { app.print({ name }).catch(e => showToast(e?.message || 'Не удалось открыть печать')).then(end); return; }
        // Браузер телефона сообщает «напечатано», ещё готовя лист: убираем его при следующем касании страницы
        const phone = /Android|iPhone|iPad/i.test(navigator.userAgent);
        window.addEventListener(phone ? 'pointerdown' : 'afterprint', end, { once: true });
        if (window.print) window.print(); else { end(); showToast('Этот браузер не умеет печатать. Откройте Атлас в Chrome.'); }
    }

    const go = el => {
        const c = el && el.closest('[data-code],[data-mer],[data-go],[data-body],[data-zone]');
        if (!c) return;
        if (c.dataset.zone) { F.zone(+c.dataset.zone); return; }
        if (c.dataset.body) { F.sped(c.dataset.body); return; }
        if (c.dataset.code) F.open(c.dataset.code, c.dataset.side);
        else F.meridian(c.dataset.go !== undefined ? +c.dataset.go : F.data().meridians.findIndex(m => m.code === c.dataset.mer));
    };
    $('resBody').addEventListener('click', e => go(e.target));
    $('resBody').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') go(e.target); });
    $('resDay').addEventListener('change', e => { day = e.target.value; render(); });
    $('resCmp').addEventListener('change', e => { cmp = e.target.value; render(); });
    $('resMer').addEventListener('change', e => { mer = +e.target.value; render(); });
    $('resPrint').addEventListener('click', print);
    if (window.Capacitor?.isNativePlatform?.() && !app) $('resPrint').hidden = true;
    window.FollResults = { render, printSheet, canPrint: () => !window.Capacitor?.isNativePlatform?.() || !!app };
})();
