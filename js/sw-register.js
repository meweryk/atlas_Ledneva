// Регистрация Service Worker и запрос на обновление
    // В Android-приложении файлы уже лежат на устройстве, Service Worker не нужен
    if ('serviceWorker' in navigator && !window.Capacitor?.isNativePlatform?.()) {
        window.addEventListener('load', () => {
            const basePath = window.location.pathname.replace(/\/[^/]*$/, '');

            navigator.serviceWorker.register(`${basePath}/service-worker.js`, {
                scope: `${basePath}/`
            }).then(reg => {
                console.log('SW registered:', reg);

                // Периодическая проверка обновлений
                setInterval(() => reg.update(), 5 * 60 * 1000);

                // Случай 1: страница открыта, SW нашёл обновление в реальном времени
                reg.addEventListener('updatefound', () => {
                    const newWorker = reg.installing;
                    if (!newWorker) return;
                    newWorker.addEventListener('statechange', () => {
                        if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                            promptUpdate(newWorker);
                        }
                    });
                });

                // Случай 2: страница открыта ПОСЛЕ того, как SW уже был установлен
                if (reg.waiting && navigator.serviceWorker.controller) {
                    promptUpdate(reg.waiting);
                }
            }).catch(err => console.log('SW registration failed:', err));

            // === ИЗМЕНЕНО: async + await window.atlasConfirm ===
            // Новая версия ставится только после согласия пользователя
            function askVersion(worker) {
                return new Promise(resolve => {
                    try {
                        const ch = new MessageChannel();
                        ch.port1.onmessage = e => resolve(e.data && e.data.version);
                        worker.postMessage({ type: 'GET_VERSION' }, [ch.port2]);
                        setTimeout(() => resolve(null), 1500);
                    } catch (e) { resolve(null); }
                });
            }
            async function promptUpdate(worker) {
                const next = await askVersion(worker);
                const cur = self.APP_VERSION ? `v${self.APP_VERSION}` : '';
                const text = next && cur && next !== cur
                    ? `Доступна новая версия приложения: ${next} (у вас ${cur}). Обновить сейчас?`
                    : 'Доступна новая версия приложения. Обновить сейчас?';
                const ok = await window.atlasConfirm(text);
                if (ok) {
                    worker.postMessage({ type: 'SKIP_WAITING' });
                }
            }

            // Перезагрузка один раз после того, как новый SW встал под контроль
            // При самой первой установке перезагружать страницу не нужно
            // (иначе теряется открытый раздел), только при обновлении версии.
            const hadController = !!navigator.serviceWorker.controller;
            let refreshing = false;
            navigator.serviceWorker.addEventListener('controllerchange', () => {
                if (!hadController || refreshing) return;
                refreshing = true;
                window.location.reload();
            });
        });
    }
