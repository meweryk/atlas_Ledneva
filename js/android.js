/* ============================================================
   android.js — связь веб-версии и Android-приложения.
   • На сайте: ссылка «Приложение для Android» (видна, когда релиз
     с APK действительно есть) и проверка обновления офлайн-копии.
   • В приложении (APK, Capacitor): ссылка на веб-версию, обновление
     прямо из приложения, сохранение файлов в «Загрузки/Атлас».
   Страницы у сайта и приложения одни и те же, версия — js/version.js.
   ============================================================ */
(function () {
    'use strict';

    const REPO = 'meweryk/atlas_Ledneva';
    const WEB_URL = 'https://meweryk.github.io/atlas_Ledneva/';
    const APK_URL = `https://github.com/${REPO}/releases/latest/download/atlas.apk`;
    const CHECK_KEY = 'atlas_ledneva_update_check';
    const DAY = 24 * 60 * 60 * 1000;

    const cap = window.Capacitor;
    const isApp = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
    const Up = isApp && cap.Plugins ? cap.Plugins.AtlasUpdate : null;
    const Files = isApp && cap.Plugins ? cap.Plugins.AtlasFiles : null;
    const each = (sel, fn) => document.querySelectorAll(sel).forEach(fn);
    const message = e => (e && e.message) || String(e);

    // ---------- Ссылки ----------
    each('[data-link-web]', a => { a.href = WEB_URL; a.hidden = !isApp; });
    each('[data-link-apk]', a => { a.href = APK_URL; });
    each('[data-only-app]', el => { el.hidden = !isApp; });
    each('[data-only-web]', el => { el.hidden = isApp; });

    // HEAD, а не GET: Service Worker кеширует чужие GET-ответы навсегда
    if (!isApp && navigator.onLine) {
        fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { method: 'HEAD' })
            .then(r => { if (r.ok) each('[data-link-apk]', a => { a.hidden = false; }); })
            .catch(() => { /* нет сети — ссылку не показываем */ });
    }

    // ---------- Обновление приложения ----------
    async function updateApp(btn, quiet) {
        let r;
        try {
            r = await Up.check();
        } catch (e) {
            if (!quiet) alert(message(e));
            return;
        }
        if (!r.available) {
            if (!quiet) alert(`У вас последняя версия: ${r.currentName} (сборка ${r.currentCode}).`);
            return;
        }
        const mb = r.size ? ` (${(r.size / 1048576).toFixed(1)} МБ)` : '';
        const ok = await window.atlasConfirm(`Доступна новая версия ${r.latestName}${mb}, у вас ${r.currentName}.\n\nСкачать и установить? Записи и точки сохранятся.`);
        if (!ok) return;
        let sub = null;
        try {
            sub = await Up.addListener('progress', p => { if (btn && p.total) btn.textContent = `Загрузка ${Math.round(p.loaded * 100 / p.total)}%`; });
            if (typeof showToast === 'function') showToast('Скачиваю обновление…');
            await Up.download();
            const res = await Up.install();
            if (res && res.needsPermission) {
                alert('Разрешите Атласу устанавливать обновления на открывшемся экране, вернитесь и снова нажмите «Проверить обновления».');
            }
        } catch (e) {
            alert(message(e));
        } finally {
            if (sub && sub.remove) sub.remove();
        }
    }

    // ---------- Обновление веб-версии ----------
    async function updateWeb() {
        const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
        if (!reg) { alert('Офлайн-копия ещё не установлена. Откройте Атлас с интернетом.'); return; }
        if (!reg.waiting) {
            try { await reg.update(); } catch (e) { alert('Не удалось проверить обновления. Нужен интернет.'); return; }
        }
        // Если новая версия только скачивается, вопрос об обновлении задаст сама страница
        if (reg.installing) { if (typeof showToast === 'function') showToast('Скачиваю новую версию…'); return; }
        if (!reg.waiting) { alert(`У вас последняя версия: ${self.APP_VERSION}.`); return; }
        if (await window.atlasConfirm('Доступна новая версия. Обновить сейчас? Записи и точки сохранятся.')) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
    }

    each('[data-check-updates]', btn => {
        const html = btn.innerHTML;
        btn.addEventListener('click', async () => {
            if (btn.disabled) return;
            btn.disabled = true;
            btn.textContent = 'Проверяю…';
            try { await (Up ? updateApp(btn, false) : updateWeb()); }
            finally { btn.disabled = false; btn.innerHTML = html; }
        });
    });

    if (!isApp) return;

    // ================= Только в приложении =================
    document.body.classList.add('is-app');

    if (Up) {
        Up.info().then(i => each('[data-app-build]', el => { el.textContent = `, сборка ${i.versionCode}`; })).catch(() => {});
        // Раз в сутки при запуске спрашиваем, нет ли новой версии
        const last = Number(localStorage.getItem(CHECK_KEY)) || 0;
        if (navigator.onLine && Date.now() - last > DAY) {
            localStorage.setItem(CHECK_KEY, String(Date.now()));
            setTimeout(() => updateApp(null, true), 4000);
        }
    }

    // WebView не умеет <a download>: отдаём файл приложению кусками
    async function saveFile(name, blob) {
        const CHUNK = 1536 * 1024;
        const toBase64 = part => new Promise((resolve, reject) => {
            const fr = new FileReader();
            fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
            fr.onerror = () => reject(fr.error);
            fr.readAsDataURL(part);
        });
        await Files.begin({ name });
        try {
            for (let i = 0; i < blob.size; i += CHUNK) await Files.append({ base64: await toBase64(blob.slice(i, i + CHUNK)) });
            return await Files.finish({ share: /\.json$/i.test(name) });
        } catch (e) {
            Files.abort().catch(() => {});
            throw e;
        }
    }

    function takeDownload(a) {
        const href = a.href || '';
        if (!Files || !a.hasAttribute('download') || !/^(blob:|data:)/.test(href)) return false;
        fetch(href).then(r => r.blob())
            .then(b => saveFile(a.getAttribute('download') || 'atlas.txt', b))
            .then(r => alert(`Файл сохранён: ${r.path}`))
            .catch(e => alert(`Не удалось сохранить файл: ${message(e)}`));
        return true;
    }

    const nativeClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () { if (!takeDownload(this)) nativeClick.call(this); };
    document.addEventListener('click', e => {
        const a = e.target.closest && e.target.closest('a[download]');
        if (a && takeDownload(a)) e.preventDefault();
    }, true);
})();
