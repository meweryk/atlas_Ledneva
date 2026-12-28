/* ============================================================
   foll-body.js — раскрашенная фигура человека, режим SPED.
   Как в AlfaMain: четыре точки лимфатического меридиана слева и
   справа окрашивают свои зоны рисунка: Лф4 — контур вокруг фигуры,
   Лф1 — ноги, Лф7 — туловище и руки, Лф8 — голова.
   Человек смотрит на нас, его левая сторона справа.
   ============================================================ */
(function () {
    'use strict';
    const ORDER = [4, 1, 7, 8];   // порядок обхода в AlfaMain
    const ZONE = { 4: 'контур вокруг фигуры', 1: 'ноги', 7: 'туловище и руки', 8: 'голова' };
    // Половина рисунка справа от середины (x = 120), вторая — её отражение
    const PATH = {
        4: 'M136 14 C176 18 226 70 226 160 C226 246 180 302 120 304 L120 298 C170 294 206 244 206 168 C206 138 200 118 190 104 C160 92 140 58 136 14Z',
        8: 'M120 24 C135 24 141 36 140 50 C139 62 133 70 128 74 L128 84 C126 86 123 87 120 87Z',
        7: 'M120 90 C125 90 129 88 131 86 C140 91 150 92 155 99 C161 107 163 119 168 132 C173 146 181 158 187 171 C191 175 193 181 190 186 C187 190 182 187 181 181 C173 168 163 154 157 140 C154 133 151 127 149 121 C149 136 146 146 146 155 C146 163 149 169 150 177 L120 177Z',
        1: 'M120 180 L150.5 180 C153 196 150 212 147 226 C146 236 147 246 144 258 C142 266 141 272 141 278 C146 283 152 286 150 289 L133 289 C131 284 132 276 132 268 C130 250 129 238 128 226 C126 212 123 202 120 194Z'
    };
    // Где стоят числа: [x, y] на правой половине рисунка
    const NUM = { 4: [184, 78], 8: [130, 52], 7: [135, 134], 1: [137, 210] };
    const has = v => v !== null && v !== undefined;

    // read(n, side) → { v, d }: показание точки Лф n и падение стрелки; pick: { n, side } — выбранная
    function draw(read, pick) {
        let zones = '', nums = '', chosen = '';
        ['r', 'l'].forEach(side => ORDER.forEach(n => {
            const { v, d } = read(n, side), c = has(v) ? getFolColor(Math.round(v)) : null;
            const mirror = side === 'r' ? ' transform="matrix(-1 0 0 1 240 0)"' : '', on = pick && pick.n === n && pick.side === side;
            const name = `Лф${n} ${side === 'l' ? 'слева' : 'справа'}, ${ZONE[n]}: ${has(v) ? v + (d ? ', падение на ' + d : '') : 'не измерено'}`;
            zones += `<path class="body-zone" data-body="${n}${side}" tabindex="0" role="button" aria-label="${name}" d="${PATH[n]}"${mirror}${c ? ` style="fill:${c.fill}"` : ''}><title>${name}</title></path>`;
            if (on) chosen = `<path class="body-pick" d="${PATH[n]}"${mirror}/>`;
            if (!has(v)) return;
            const x = side === 'l' ? NUM[n][0] : 240 - NUM[n][0];
            nums += `<text class="body-num" x="${x}" y="${NUM[n][1]}">${Math.round(v)}</text>` + (d ? `<text class="body-num is-drop" x="${x}" y="${NUM[n][1] + 13}">↓${Math.round(d)}</text>` : '');
        }));
        return `<svg class="foll-body" viewBox="0 0 240 312" role="group" aria-label="Фигура человека по точкам лимфатического меридиана">${zones}${chosen}${nums}` +
            '<text class="foll-note" x="4" y="16" style="text-anchor:start">правая</text><text class="foll-note" x="236" y="16" style="text-anchor:end">левая</text></svg>';
    }
    window.FollBody = { draw, ORDER, ZONE };
})();
