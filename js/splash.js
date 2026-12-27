// Заставка при запуске
    (function () {
        var splash = document.getElementById('splash');
        var skip = false;
        try {
            // Один раз за запуск; не показывать при возврате из «Световых озёр» и переходе по вкладке
            skip = sessionStorage.getItem('atlas_splash_shown') === '1' || !!location.hash || !!sessionStorage.getItem('atlas_return');
            sessionStorage.setItem('atlas_splash_shown', '1');
        } catch (e) {}
        if (skip) { splash.remove(); return; }
        var v = splash.querySelector('[data-app-version]'); if (v) v.textContent = self.APP_VERSION || '';

        var c = document.getElementById('splashStars'), ctx = c.getContext('2d');
        var dpr = Math.min(window.devicePixelRatio || 1, 2), stars = [], raf;
        function size() { c.width = innerWidth * dpr; c.height = innerHeight * dpr; }
        size();
        var colors = ['255,255,255', '255,226,170', '190,205,255', '255,190,150'];
        for (var i = 0; i < 70; i++) stars.push({
            x: Math.random(), y: Math.random(), r: (Math.random() * 1.3 + 0.3) * dpr,
            p: Math.random() * 6.28, s: Math.random() * 3 + 1.5, c: colors[i % 4]
        });
        function draw(t) {
            ctx.clearRect(0, 0, c.width, c.height);
            for (var i = 0; i < stars.length; i++) {
                var st = stars[i], a = 0.35 + 0.65 * Math.abs(Math.sin(st.p + t / 1000 * st.s));
                ctx.beginPath(); ctx.arc(st.x * c.width, st.y * c.height, st.r, 0, 6.283);
                ctx.fillStyle = 'rgba(' + st.c + ',' + a.toFixed(2) + ')'; ctx.fill();
            }
            raf = requestAnimationFrame(draw);
        }
        raf = requestAnimationFrame(draw);

        function hide() {
            if (splash.classList.contains('is-hiding')) return;
            splash.classList.add('is-hiding');
            setTimeout(function () { cancelAnimationFrame(raf); splash.remove(); }, 750);
        }
        setTimeout(hide, 2100);          // 2 с вращения + небольшая пауза
        splash.addEventListener('click', hide);
    })();
