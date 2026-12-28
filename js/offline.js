/* ============================================================
   offline.js — офлайн-режим, установка приложения, резервная копия.
   • Индикатор «Офлайн»: показывает, всё ли (страницы, базы, фото)
     сохранено на устройстве, и докачивает недостающее по нажатию.
   • Кнопка «Установить» (Android/Chrome/Edge) и подсказка для iPhone.
   • Резервная копия всех данных приложения в один JSON-файл.
   ============================================================ */
(function () {
    'use strict';

    const STORAGE_PREFIX = 'atlas_ledneva_';

    // То же, что предкеширует service-worker.js (без картинок точек).
    const CORE_URLS = [
        './index.html',
        './LUXE METALLICS.html',
        './manifest.json',
        './point.json',
        './nozod.json',
        './css/style.css',
        './js/atlas-ui.js',
        './js/app.js',
        './js/star.js',
        './js/nozod.js',
        './js/offline.js',
        './js/programs.js',
        './js/foll.js',
        './js/foll-body.js',
        './js/foll-results.js',
        './js/foll-drugs.js',
        './js/foll-vrt.js',
        './js/foll-help.js',
        './foll-cells.json',
        './js/voll-meter.js',
        './js/device.js',
        './js/guard.js',
        './js/lakes.js',
        './js/splash.js',
        './js/sw-register.js',
        './js/luxe.js',
        './js/luxe-start.js',
        './js/android.js',
        './foll.json',
        './pictures/foll/handDorsal-l.webp',
        './pictures/foll/handDorsal-r.webp',
        './pictures/foll/handPalmar-l.webp',
        './pictures/foll/handPalmar-r.webp',
        './pictures/foll/footDorsal-l.webp',
        './pictures/foll/footDorsal-r.webp',
        './pictures/foll/footSide-l.webp',
        './pictures/foll/footSide-r.webp',
        './vendor/bootstrap.min.css',
        './vendor/bootstrap.bundle.min.js',
        './vendor/bootstrap-icons.min.css',
        './vendor/fonts/bootstrap-icons.woff2',
        './vendor/tailwind.css'
    ];

    const chip = document.getElementById('offlineStatus');
    const chipText = chip ? chip.querySelector('.status-text') : null;
    const chipIcon = chip ? chip.querySelector('i') : null;

    let lastStatus = { total: 0, cached: 0, missing: [] };
    let downloading = false;

    function setChip(state, text, title) {
        if (!chip) return;
        chip.classList.remove('is-ready', 'is-partial', 'is-offline', 'is-busy');
        chip.classList.add(state);
        if (chipText) chipText.textContent = text;
        if (chipIcon) {
            chipIcon.className = 'bi ' + ({
                'is-ready': 'bi-cloud-check',
                'is-partial': 'bi-cloud-arrow-down',
                'is-offline': 'bi-wifi-off',
                'is-busy': 'bi-arrow-repeat spin'
            }[state] || 'bi-cloud');
        }
        chip.title = title || text;
    }

    function abs(u) {
        return new URL(u, document.baseURI).href;
    }

    async function collectImageUrls() {
        try {
            const resp = await fetch('point.json');
            const data = await resp.json();
            const urls = new Set();
            const add = list => {
                if (typeof list === 'string') list = list.split(',');
                if (!Array.isArray(list)) return;
                list.forEach(u => {
                    u = String(u || '').trim();
                    if (u && !/^https?:|^data:/i.test(u)) urls.add(u);
                });
            };
            (Array.isArray(data) ? data : []).forEach(p => {
                add(p.links);
                (p.point || []).forEach(pt => add(pt.images));
            });
            return Array.from(urls);
        } catch (e) {
            return [];
        }
    }

    async function getImagesCacheName() {
        const names = await caches.keys();
        const own = names.filter(n => n.startsWith('atlas-images-'));
        if (typeof getVersionFromSW === 'function') {
            try {
                const v = await Promise.race([
                    getVersionFromSW(),
                    new Promise(r => setTimeout(() => r(null), 1500))
                ]);
                if (v) return 'atlas-images-' + v;
            } catch (e) { /* нет SW */ }
        }
        return own.sort().pop() || 'atlas-images-extra';
    }

    async function checkStatus() {
        if (!('caches' in window) || !('serviceWorker' in navigator)) {
            if (chip) chip.hidden = true;
            return;
        }
        const images = await collectImageUrls();
        const all = CORE_URLS.concat(images);
        const missing = [];
        await Promise.all(all.map(async u => {
            const hit = await caches.match(abs(u), { ignoreSearch: true });
            if (!hit) missing.push(u);
        }));
        lastStatus = { total: all.length, cached: all.length - missing.length, missing };
        render();
        return lastStatus;
    }

    function render() {
        if (downloading) return;
        const { total, cached, missing } = lastStatus;
        if (!navigator.onLine) {
            setChip('is-offline', missing.length ? `Нет сети · ${cached}/${total}` : 'Нет сети',
                missing.length
                    ? `Нет подключения. На устройстве ${cached} из ${total} файлов, часть фото может не открыться.`
                    : 'Нет подключения. Все данные сохранены на устройстве, приложение работает.');
            return;
        }
        if (total && missing.length === 0) {
            setChip('is-ready', 'Офлайн', 'Всё сохранено на устройстве: приложение работает без интернета');
        } else if (total) {
            setChip('is-partial', `${cached}/${total}`, 'Не всё сохранено для работы без интернета. Нажмите, чтобы скачать');
        }
    }

    async function downloadMissing() {
        if (downloading) return;
        const missing = lastStatus.missing.slice();
        if (!missing.length) return;
        downloading = true;
        const cacheName = await getImagesCacheName();
        const cache = await caches.open(cacheName);
        let done = 0, failed = 0;
        setChip('is-busy', `0/${missing.length}`, 'Скачиваю для офлайна…');
        // Небольшими порциями, чтобы не забивать слабую сеть
        for (let i = 0; i < missing.length; i += 6) {
            await Promise.all(missing.slice(i, i + 6).map(u =>
                cache.add(abs(u)).then(() => { done++; }).catch(() => { failed++; })
            ));
            setChip('is-busy', `${done + failed}/${missing.length}`, 'Скачиваю для офлайна…');
        }
        downloading = false;
        await checkStatus();
        if (failed) {
            alert(`Скачано ${done} из ${missing.length} файлов. ${failed} не удалось загрузить (возможно, их нет на сервере).`);
        }
    }

    if (chip) {
        chip.addEventListener('click', async () => {
            if (downloading) return;
            if (!navigator.onLine) {
                alert(chip.title);
                return;
            }
            if (lastStatus.missing.length) {
                const ok = await window.atlasConfirm(
                    `Для работы без интернета не хватает ${lastStatus.missing.length} файлов (в основном фото точек).\n\nСкачать сейчас?`);
                if (ok) downloadMissing();
            } else {
                alert(`Всё сохранено на устройстве (${lastStatus.total} файлов).\nПриложение работает без интернета.\n\nВаши записи, точки и нозоды хранятся только в этом браузере. Делайте резервную копию: Главная → «Копия».`);
            }
        });
    }

    window.addEventListener('online', render);
    window.addEventListener('offline', render);

    // Просим браузер не удалять данные при нехватке места.
    if (navigator.storage && navigator.storage.persist) {
        navigator.storage.persisted().then(p => { if (!p) navigator.storage.persist(); }).catch(() => {});
    }

    window.addEventListener('load', () => {
        // В Android-приложении всё уже на устройстве
        if (!('serviceWorker' in navigator) || window.Capacitor?.isNativePlatform?.()) { if (chip) chip.hidden = true; return; }
        setChip('is-busy', 'Офлайн…', 'Проверяю, что сохранено на устройстве');
        checkStatus();
        // Первый визит: Service Worker ещё качает файлы — проверяем повторно.
        navigator.serviceWorker.ready.then(() => setTimeout(checkStatus, 1500));
        let tries = 0;
        const iv = setInterval(() => {
            tries++;
            if (tries > 12 || (lastStatus.total && !lastStatus.missing.length)) { clearInterval(iv); return; }
            if (!downloading) checkStatus();
        }, 5000);
    });

    // ========== УСТАНОВКА ==========
    const installBtn = document.getElementById('installBtn');
    let deferredPrompt = null;
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);

    window.addEventListener('beforeinstallprompt', e => {
        e.preventDefault();
        deferredPrompt = e;
        if (installBtn) installBtn.classList.remove('d-none');
    });
    window.addEventListener('appinstalled', () => {
        deferredPrompt = null;
        if (installBtn) installBtn.classList.add('d-none');
    });
    if (installBtn && isIOS && !isStandalone) installBtn.classList.remove('d-none');

    installBtn?.addEventListener('click', async () => {
        if (deferredPrompt) {
            deferredPrompt.prompt();
            await deferredPrompt.userChoice.catch(() => null);
            deferredPrompt = null;
            installBtn.classList.add('d-none');
        } else if (isIOS) {
            alert('Чтобы установить Атлас на iPhone или iPad:\n1. Нажмите «Поделиться» внизу Safari.\n2. Выберите «На экран Домой».');
        }
    });

    // ========== РЕЗЕРВНАЯ КОПИЯ ==========
    function collectBackup() {
        const data = {};
        Object.keys(localStorage)
            .filter(k => k.startsWith(STORAGE_PREFIX))
            .forEach(k => { data[k] = localStorage.getItem(k); });
        return { app: 'atlas_ledneva', format: 1, created: new Date().toISOString(), data };
    }

    document.getElementById('btn-backup-save')?.addEventListener('click', () => {
        const backup = collectBackup();
        const blob = new Blob([JSON.stringify(backup, null, 1)], { type: 'application/json' });
        const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `atlas_backup_${stamp}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        if (typeof showToast === 'function') showToast('Резервная копия сохранена');
    });

    document.getElementById('btn-backup-restore')?.addEventListener('click', () => {
        document.getElementById('backup-file')?.click();
    });

    document.getElementById('backup-file')?.addEventListener('change', e => {
        const file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!file) return;
        if (file.size > 20 * 1024 * 1024) { alert('Файл слишком большой: резервная копия Атласа занимает не больше 20 МБ.'); return; }
        const reader = new FileReader();
        reader.onload = async () => {
            let backup;
            try { backup = JSON.parse(reader.result); } catch (err) { backup = null; }
            if (!backup || backup.app !== 'atlas_ledneva' || !backup.data || typeof backup.data !== 'object' || Array.isArray(backup.data)) {
                alert('Это не файл резервной копии Атласа.');
                return;
            }
            const keys = Object.keys(backup.data).filter(k => /^atlas_ledneva_\w{1,60}$/.test(k) && typeof backup.data[k] === 'string');
            // Главные данные должны читаться, иначе повреждённый файл стёр бы рабочие записи
            const broken = keys.some(k => /_(atlas_history|atlas_overrides|user_nozodes)$/.test(k) && (() => {
                try { const v = JSON.parse(backup.data[k]); return !v || typeof v !== 'object'; } catch (err) { return true; }
            })());
            if (!keys.length || broken) { alert('Файл резервной копии повреждён. Ваши данные не изменены.'); return; }
            const when = backup.created ? new Date(backup.created).toLocaleString('ru-RU') : 'неизвестно';
            const ok = await window.atlasConfirm(
                `Восстановить данные из копии от ${when}?\n\nТекущие точки, история и нозоды в этом браузере будут заменены данными из файла.`);
            if (!ok) return;
            const before = collectBackup().data;
            const clearOwn = () => Object.keys(localStorage)
                .filter(k => k.startsWith(STORAGE_PREFIX))
                .forEach(k => localStorage.removeItem(k));
            try {
                clearOwn();
                keys.forEach(k => localStorage.setItem(k, backup.data[k]));
            } catch (err) {
                // Возвращаем как было, чтобы не потерять данные
                try {
                    clearOwn();
                    Object.keys(before).forEach(k => localStorage.setItem(k, before[k]));
                } catch (e2) { /* ничего не поделать */ }
                alert('Не удалось восстановить: хранилище браузера переполнено. Данные оставлены как были.');
                return;
            }
            window.location.reload();
        };
        reader.readAsText(file, 'UTF-8');
    });
})();
