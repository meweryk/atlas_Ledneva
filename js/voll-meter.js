// Замер по логике AlfaMain: проводимость относительно замкнутых электродов × 99;
// резкое падение — это снятие щупа, а не показание. Значение захватывается само на «плато».
// Падение стрелки — по методическим рекомендациям: только ПОСЛЕ плато, больше чем на 5 единиц,
// проверка занимает 2,5 секунды, само падение ждём не дольше 2 секунд.
// Стрелка, которая секунду простояла и упала раньше полного плато, — тоже падение (hold). Скачок в начале касания падением не считается.
class VollMeter {
    constructor({ onLive, onLock, onEnd }) {
        const no = () => {};
        this.onLive = onLive || no; this.onLock = onLock || no; this.onEnd = onEnd || no;
        this.K = 0; this.recent = []; this.touch = null; this.wait = false;
    }
    // Шкала самого прибора: множитель найден по 17 парным замерам (от 38 до 82), ошибка около 1,5 единицы.
    // Таблица из Deltafil.txt, которую применяет AlfaMain, завышала в среднем на 3,5.
    static fix(v) { return Math.min(100, v * 1.015); }
    static median(a) { const s = [...a].sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
    // Среднее без крайних: прибор «дрожит» на несколько единиц даже при спокойном замере
    static mean(a) { const s = [...a].sort((p, q) => p - q), c = Math.floor(s.length / 5), m = s.slice(c, s.length - c); return m.reduce((p, q) => p + q, 0) / m.length; }
    calibrate() {
        const k = 100000 / (this.recent.length ? VollMeter.median(this.recent) : 65535);
        if (k <= 150) return false;
        this.K = k; this.touch = null; this.wait = true;   // ждём, пока электроды разомкнут
        return true;
    }
    push(raw, t) {
        if (!(raw > 0)) return;
        this.recent.push(raw); if (this.recent.length > 8) this.recent.shift();
        if (!this.K) return;
        const u = Math.min(99, 100000 / raw / this.K * 99);
        if (this.wait) { if (u < 5) { this.wait = false; this.onEnd(null); } else this.onLive({ value: VollMeter.fix(u), phase: 'калибровка', t }); return; }
        if (!this.touch) { if (u < 6) return; this.touch = { start: t, data: [], smooth: [], lock: null, quick: null }; }
        const c = this.touch;
        if (u < 5) {
            // щуп сняли до плато, но значение уже держалось — записываем без оценки падения
            if (!c.lock && c.quick !== null && this.fell(c, c.quick, t, 'быстро')) { /* записано с падением */ }
            else if (c.quick !== null && (!c.lock || (c.quick > c.lock.u + 2 && !c.lock.drop))) this.capture(c.quick, t, 'быстро');
            if (c.lock) { c.lock.peak = VollMeter.fix(c.peak); c.lock.end = Math.round(VollMeter.fix(c.last)); }
            this.touch = null; this.onEnd(c.lock); return;
        }
        c.data.push([t, u]); while (c.data[0][0] < t - 500) c.data.shift();
        const s = VollMeter.mean(c.data.map(d => d[1])), before = c.smooth.length ? c.smooth[c.smooth.length - 1][1] : s;
        // щуп снимают: последний отсчёт резко ниже сглаженного значения
        c.falling = u < s - 7 || (c.falling && u < before - 3);
        if (!c.falling) { c.peak = Math.max(c.peak || 0, s); c.last = s; }
        c.smooth.push([t, s]); while (c.smooth[0][0] < t - 1500) c.smooth.shift();
        const w = c.smooth.map(d => d[1]), span = Math.max(...w) - Math.min(...w), m = VollMeter.mean(w), full = t - c.start >= 1900;
        const near = c.smooth.filter(d => d[0] > t - 700).map(d => d[1]);
        if (!c.falling && s >= 20 && (c.lock || c.hold || c.peak - s <= 15) && t - c.start > 1000 && Math.max(...near) - Math.min(...near) <= 3) c.quick = VollMeter.mean(near);
        const sec = c.smooth.filter(d => d[0] > t - 1000).map(d => d[1]);
        if (!c.lock && !c.falling && s >= 20 && t - c.start > 1500 && Math.max(...sec) - Math.min(...sec) <= 3) c.hold = Math.max(c.hold || 0, VollMeter.mean(sec));
        const steady = !c.falling && full && span <= (t - c.start > 5000 && !c.lock ? 4 : 2.5);
        const trend = w[w.length - 1] - w[0];
        let phase;
        if (!c.lock) phase = t - c.start < 2500 ? 'устанавливается' : s < 20 ? 'слабо' : t - c.start < 4000 ? 'устанавливается' : trend < -2.5 ? 'падает без плато' : trend > 2.5 ? 'растёт' : 'устанавливается';
        else {
            // падение стрелки: после плато ниже больше чем на 5 единиц; быстрый обвал — это снятие щупа
            const L = c.lock, D = Math.round(VollMeter.fix(L.u)) - Math.round(VollMeter.fix(s)), ago = c.smooth.find(d => d[0] >= t - 400)[1];
            if (!L.final) {
                if (D > 5 && !c.falling && ago - s < 4) c.below = c.below || t; else c.below = null;
                if (c.below && t - c.below >= 250 && D > L.drop) {
                    if (!L.drop) L.dropAt = t;
                    L.drop = D; L.low = L.value = Math.round(VollMeter.fix(s)); this.onLock(L, false);
                }
                // конец: стрелка остановилась или прошло 2 секунды падения — дольше держать не нужно
                if (L.drop && !c.falling && ((t - L.dropAt > 500 && ago - s < 0.5) || t - L.dropAt > 2000)) { L.final = true; this.onLock(L, false); }
            }
            phase = L.final ? 'упала' : L.drop ? 'падает' : t - L.t > 2500 ? 'готово' : 'плато';
        }
        this.onLive({ value: VollMeter.fix(s), phase, plateau: c.lock ? VollMeter.fix(c.lock.u) : null, t });
        if (!steady) return;
        if (!c.lock && (c.peak - m > 15 && !c.hold || m < 20)) return;   // щуп почти сняли, это не показание
        if (!c.lock && this.fell(c, m, t, 'сам')) return;
        if (!c.lock || m > c.lock.u + 2) this.capture(m, t, 'сам');   // плато (или новое, более высокое)
    }
    // Пробел, как в AlfaMain
    manual(t) {
        const c = this.touch; if (!c || !c.smooth.length) return false;
        this.capture(c.smooth[c.smooth.length - 1][1], t, 'пробел'); return true;
    }
    // Стрелка держалась на hold и опустилась до u больше чем на 5 единиц ещё до захвата
    fell(c, u, t, how) {
        const low = Math.round(VollMeter.fix(u)), D = c.hold ? Math.round(VollMeter.fix(c.hold)) - low : 0;
        if (D <= 5) return false;
        this.capture(c.hold, t, how);
        const L = c.lock; L.drop = D; L.value = L.low = low; L.dropAt = t; L.final = true;
        this.onLock(L, false); return true;
    }
    capture(u, t, how) {
        const c = this.touch, first = !c.lock, r = c.lock || {};
        r.u = u; r.t = t; r.how = how; r.value = r.first = Math.round(VollMeter.fix(u)); r.seconds = (t - c.start) / 1000; r.drop = 0; r.low = null; r.final = false; c.below = null;
        c.lock = r; this.onLock(r, first);
    }
}
window.VollMeter = VollMeter;
