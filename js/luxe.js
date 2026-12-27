// «Световые озёра»: расчёт, звук и визуализация
    const SPEED_OF_LIGHT = 299792458;
    const SAMPLE_RATE = 48000;

    const freqInput = document.getElementById('freqInput');
    const btnPlay = document.getElementById('btnPlay');
    const btnBack = document.getElementById('btnBack');
    const btnStop = document.getElementById('btnStop');
    const iconPause = document.getElementById('iconPause');
    const iconPlayResume = document.getElementById('iconPlayResume');
    const btnToggleSound = document.getElementById('btnToggleSound');
    const btnToggleInfo = document.getElementById('btnToggleInfo');
    const btnToggleMic = document.getElementById('btnToggleMic');
    const btnToggleStars = document.getElementById('btnToggleStars');
    const btnLoadAudio = document.getElementById('btnLoadAudio');
    const btnPlaylist = document.getElementById('btnPlaylist');
    const btnClearPlaylist = document.getElementById('btnClearPlaylist');
    const playlistPanel = document.getElementById('playlistPanel');
    const playlistItems = document.getElementById('playlistItems');
    const playlistCount = document.getElementById('playlistCount');
    const playlistTotal = document.getElementById('playlistTotal');
    const audioFileInput = document.getElementById('audioFileInput');
    const audioPlayer = document.getElementById('audioPlayer');
    const iconMicOn = document.getElementById('iconMicOn');
    const iconMicOff = document.getElementById('iconMicOff');
    const iconSoundOn = document.getElementById('iconSoundOn');
    const iconSoundOff = document.getElementById('iconSoundOff');
    const infoDrawer = document.getElementById('infoDrawer');
    const activeSwatches = document.getElementById('activeSwatches');
    const activeCount = document.getElementById('activeCount');
    const resultsTable = document.getElementById('resultsTable');
    const appInterface = document.getElementById('app-interface');
    const fullscreenOverlay = document.getElementById('fullscreen-overlay');
    const fluidCanvas = document.getElementById('fluidCanvas');
    const glareMultiplier = document.getElementById('glareMultiplier');
    const glareSpeedLabel = document.getElementById('glareSpeedLabel');
    const variantHint = document.getElementById('variantHint');
    const ctx = fluidCanvas.getContext('2d');

    let audioCtx = null;
    let activeOscillators = [];
    let activeDelays = [];
    let activeMerger = null;
    let activeGainNode = null;

    // Микрофон
    let micStream = null;
    let analyserNode = null;
    let micSourceNode = null;
    let isMicActive = false;
    let micDataArray = null;

    // Аудиофайлы
    let audioSourceNode = null;
    let fileAnalyserNode = null;
    let isFileActive = false;
    let fileDataArray = null;
    let currentFileName = '';

    // Плейлист
    let playlist = [];
    let currentTrackIndex = -1;

    let animationFrameId = null;
    let colorNodes = [];
    let particles = [];
    let isMuted = false;
    let isInfoOpen = false;
    let isPlaying = false;

    let vizMode = 'text';

    // Режим: 'A' — как сейчас, 'D' — умеренный (8/n)^0.4, 'B' — мягкий (8/n)^0.25
    let brightnessVariant = 'A';

    // Логические размеры canvas (без DPR)
    let canvasW = 0;
    let canvasH = 0;

    // Реальное звёздное небо
    let showRealStars = false;
    let realStarData = null;
    let lastRealStarsUpdate = 0;
    const REAL_STARS_UPDATE_MS = 60000;

    // Карта мерцания звёзд (сохраняется между пересчётами)
    const starTwinkleMap = new Map();

    // Цвета звёзд по спектральному классу
    const STAR_COLORS = {
      'Rigel': [155, 195, 255],
      'Spica': [160, 200, 255],
      'Bellatrix': [170, 205, 255],
      'Alnilam': [165, 200, 255],
      'Regulus': [175, 210, 255],
      'Deneb': [180, 210, 255],
      'Adhara': [155, 195, 255],
      'Wezen': [175, 210, 255],
      'Mintaka': [165, 200, 255],
      'Vega': [195, 215, 255],
      'Sirius': [200, 220, 255],
      'Castor': [190, 210, 255],
      'Alpheratz': [190, 210, 255],
      'Altair': [220, 235, 255],
      'Procyon': [245, 245, 235],
      'Polaris': [250, 245, 225],
      'Sadr': [250, 245, 225],
      'Capella': [255, 245, 200],
      'Menkalinan': [250, 245, 210],
      'Arcturus': [255, 215, 155],
      'Pollux': [255, 220, 165],
      'Aldebaran': [255, 200, 135],
      'Dubhe': [255, 215, 160],
      'Hamal': [255, 215, 160],
      'Betelgeuse': [255, 150, 100],
      'Antares': [255, 140, 90],
      'Sargas': [255, 200, 160]
    };

    /* ---------- УТИЛИТЫ ---------- */

    function escapeHtml(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
      }[c]));
    }

    // Универсальный confirm: если на странице определён window.atlasConfirm
    // (например, при встраивании этого модуля в index.html), используем его;
    // иначе — откат на нативный confirm. Возвращает Promise<boolean>.
    function showConfirm(message) {
      if (typeof window.atlasConfirm === 'function') {
        return window.atlasConfirm(message);
      }
      return Promise.resolve(window.confirm(message));
    }

    function parseFrequencies() {
      return freqInput.value
        .split(';')
        .map(v => parseFloat(v.trim().replace(',', '.')))
        .filter(v => Number.isFinite(v) && v > 0)
        .slice(0, 200);   // тысячи частот из ссылки или вставки «подвесили» бы устройство
    }

    function getFreqBasePeriod(freq) {
      const step = Math.floor(freq / 1000);
      return Math.max(0.25, 5.25 - step * 0.25);
    }

    // Базовая градация размера по частоте:
    //   f ≥ 3000 Гц → 0.5;  f = 1500 Гц → 1.0;  f → 0 → 1.5
    // Этот коэффициент умножается на общий масштаб (computeSizeScale),
    // поэтому градация по частоте сохраняется при любом режиме.
    function getFreqSizeCoeff(freq) {
      if (freq >= 3000) return 0.5;
      return 1.5 - (freq / 3000.0);
    }

    function getSilverColor(freq, index) {
      const base = 192;
      const metallicShifts = [0, -15, 12, -8, 18, -12, 24, -20];
      const idx = index >= 0 ? index : Math.abs(Math.floor(freq)) % metallicShifts.length;
      const shift = metallicShifts[idx % metallicShifts.length];

      const val = Math.min(240, Math.max(150, base + shift));
      const r = val, g = val, b = Math.min(245, val + 2);

      const hex = "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1).toUpperCase();
      return { r, g, b, hex, rgbStr: `rgb(${r}, ${g}, ${b})` };
    }

    function getGoldColor(freq, index) {
      const goldShades = [
        { r: 212, g: 175, b: 55 },
        { r: 230, g: 202, b: 101 },
        { r: 255, g: 215, b: 0 },
        { r: 205, g: 149, b: 12 },
        { r: 238, g: 201, b: 0 },
        { r: 240, g: 216, b: 120 },
        { r: 218, g: 165, b: 32 },
        { r: 225, g: 190, b: 80 }
      ];
      const idx = index >= 0 ? index : Math.abs(Math.floor(freq)) % goldShades.length;
      const c = goldShades[idx % goldShades.length];

      const hex = "#" + ((1 << 24) + (c.r << 16) + (c.g << 8) + c.b).toString(16).slice(1).toUpperCase();
      return { r: c.r, g: c.g, b: c.b, hex, rgbStr: `rgb(${c.r}, ${c.g}, ${c.b})` };
    }

    function calculateSpectrum(freq) {
      const origLambdaMeters = SPEED_OF_LIGHT / freq;
      let lambdaNm = origLambdaMeters * 1e9;

      let octavePower = 0;
      if (lambdaNm > 780) {
        while (lambdaNm > 780) {
          lambdaNm /= 2;
          octavePower--;
        }
      } else if (lambdaNm < 380) {
        while (lambdaNm < 380) {
          lambdaNm *= 2;
          octavePower++;
        }
      }

      const silverList = [1059, 1101, 1148, 1185, 1225, 1298, 2203, 2371];
      const goldList = [887, 909, 932, 948, 965, 1773, 1864, 1930];

      const roundedF = Math.round(freq);
      let colorData;

      if (silverList.includes(roundedF)) {
        colorData = getSilverColor(freq, silverList.indexOf(roundedF));
      } else if (goldList.includes(roundedF)) {
        colorData = getGoldColor(freq, goldList.indexOf(roundedF));
      } else {
        colorData = wavelengthToRGBContinuous(lambdaNm);
      }

      const basePeriod = getFreqBasePeriod(freq);
      const sizeCoeff = getFreqSizeCoeff(freq);

      return { freq, origLambdaMeters, octavePower, visibleLambdaNm: lambdaNm, color: colorData, basePeriod, sizeCoeff };
    }

    function wavelengthToRGBContinuous(wl) {
      let R = 0, G = 0, B = 0;

      if (wl >= 380 && wl < 440) {
        R = -(wl - 440) / (440 - 380); G = 0; B = 1;
      } else if (wl >= 440 && wl < 490) {
        R = 0; G = (wl - 440) / (490 - 440); B = 1;
      } else if (wl >= 490 && wl < 510) {
        R = 0; G = 1; B = -(wl - 510) / (510 - 490);
      } else if (wl >= 510 && wl < 580) {
        R = (wl - 510) / (580 - 510); G = 1; B = 0;
      } else if (wl >= 580 && wl < 645) {
        R = 1; G = -(wl - 645) / (645 - 580); B = 0;
      } else if (wl >= 645 && wl <= 780) {
        R = 1.0 - 0.6 * Math.pow((wl - 645) / (780 - 645), 1.5);
        G = 0;
        B = 0.15 * Math.sin(((wl - 645) / (780 - 645)) * Math.PI);
      }

      let factor = 1.0;
      if (wl >= 380 && wl < 420) {
        factor = 0.3 + 0.7 * (wl - 380) / (420 - 380);
      } else if (wl >= 680 && wl <= 780) {
        factor = 0.3 + 0.7 * (780 - wl) / (780 - 680);
      }

      const gamma = 0.8;
      const r = Math.min(255, Math.max(0, Math.round(Math.pow(R * factor, gamma) * 255)));
      const g = Math.min(255, Math.max(0, Math.round(Math.pow(G * factor, gamma) * 255)));
      const b = Math.min(255, Math.max(0, Math.round(Math.pow(B * factor, gamma) * 255)));

      const hex = "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1).toUpperCase();
      return { r, g, b, hex, rgbStr: `rgb(${r}, ${g}, ${b})` };
    }

    function formatMeters(m) {
      if (m > 1000 || m < 0.001) return m.toExponential(3) + ' м';
      return m.toFixed(2) + ' м';
    }

    function updateTable() {
      const freqs = parseFrequencies();
      resultsTable.innerHTML = '';

      if (freqs.length === 0) {
        resultsTable.innerHTML = `<tr><td colspan="8" class="text-center py-4 text-slate-500">Введите частоты через ";"</td></tr>`;
        return;
      }

      freqs.forEach(f => {
        const data = calculateSpectrum(f);
        const tr = document.createElement('tr');
        tr.className = 'hover:bg-slate-800/40 transition-colors';
        tr.innerHTML = `
          <td class="py-2 px-3 font-semibold text-amber-200">${data.freq} Гц</td>
          <td class="py-2 px-3 text-slate-400">${formatMeters(data.origLambdaMeters)}</td>
          <td class="py-2 px-3 text-amber-400">${data.octavePower > 0 ? '+' : ''}${data.octavePower} oct</td>
          <td class="py-2 px-3 text-cyan-300 font-bold">${data.visibleLambdaNm.toFixed(1)} нм</td>
          <td class="py-2 px-3">
            <div class="w-6 h-6 rounded-md border border-white/20 shadow-inner" style="background-color: ${data.color.hex}"></div>
          </td>
          <td class="py-2 px-3 text-slate-300">${data.color.hex}</td>
          <td class="py-2 px-3 text-emerald-400 font-bold">${data.basePeriod.toFixed(2)} с</td>
          <td class="py-2 px-3 text-purple-300 font-bold">${data.sizeCoeff.toFixed(2)}x</td>
        `;
        resultsTable.appendChild(tr);
      });
    }

    function resizeCanvas() {
      const dpr = window.devicePixelRatio || 1;
      canvasW = window.innerWidth;
      canvasH = window.innerHeight;

      fluidCanvas.width = Math.floor(canvasW * dpr);
      fluidCanvas.height = Math.floor(canvasH * dpr);
      fluidCanvas.style.width = canvasW + 'px';
      fluidCanvas.style.height = canvasH + 'px';

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.scale(dpr, dpr);
    }
    window.addEventListener('resize', resizeCanvas);

    /* ---------- РЕАЛЬНОЕ ЗВЁЗДНОЕ НЕБО ---------- */

    function updateRealStars(force) {
      if (!window.StarData) return;
      const now = performance.now();
      if (!force && now - lastRealStarsUpdate < REAL_STARS_UPDATE_MS) return;
      try {
        realStarData = window.StarData.getStarData(new Date());
        lastRealStarsUpdate = now;
      } catch (e) {
        console.warn('StarData.getStarData error:', e);
        realStarData = null;
      }
    }

    function drawRealStars() {
      if (!showRealStars || !realStarData) return;

      const w = canvasW;
      const h = canvasH;
      const time = performance.now() / 1000;

      const cx = w * 0.50;
      const cy = h * 0.56;
      const rx = w * 0.52;
      const ry = h * 0.50;

      function project(az, alt) {
        const distFromZenith = Math.max(0, (90 - alt) / 90);
        const r = Math.pow(distFromZenith, 0.7);
        const azRad = az * Math.PI / 180;
        return {
          x: cx + rx * r * Math.sin(azRad),
          y: cy - ry * r * Math.cos(azRad)
        };
      }

      // Звёзды — в полную яркость, независимо от режима пятен.
      realStarData.stars.forEach(function (s) {
        const p = project(s.azimuth, s.altitude);

        const size = Math.max(0.55, 2.0 - s.mag * 0.38);
        const baseAlpha = Math.max(0.28, Math.min(0.85, 0.85 - s.mag * 0.13));

        let tw = starTwinkleMap.get(s.name);
        if (!tw) {
          tw = {
            phase: Math.random() * Math.PI * 2,
            speed: 1.5 + Math.random() * 2.5,
            amp:   0.10 + Math.random() * 0.18
          };
          starTwinkleMap.set(s.name, tw);
        }

        const flicker = Math.sin(time * tw.speed + tw.phase) * tw.amp;
        const alpha = Math.max(0.12, Math.min(1, baseAlpha + flicker));

        let col = STAR_COLORS[s.name];
        if (!col) {
          let tint = starTwinkleMap.get(s.name + '_tint');
          if (!tint) {
            const palette = [
              [200, 215, 255],
              [225, 230, 250],
              [245, 240, 230],
              [255, 245, 215]
            ];
            tint = palette[Math.floor(Math.random() * palette.length)];
            starTwinkleMap.set(s.name + '_tint', tint);
          }
          col = tint;
        }
        const cr = col[0], cg = col[1], cb = col[2];

        if (s.mag < 1.0) {
          const haloR = size * 3;
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, haloR);
          grad.addColorStop(0, `rgba(${cr}, ${cg}, ${cb}, ${alpha * 0.45})`);
          grad.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, haloR, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = `rgba(${cr}, ${cg}, ${cb}, ${alpha})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, size, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    /* ---------- МАСШТАБ ЯРКОСТИ И РАЗМЕРА ПО ВАРИАНТАМ ---------- */
    //  Масштаб применяется ТОЛЬКО к цветовым пятнам.
    //  Звёзды и партиклы-блёстки сохраняют полную яркость при любом режиме.
    //
    //  Градация размера пятна ПО ЧАСТОТЕ (getFreqSizeCoeff) сохраняется:
    //  итоговый радиус = базовый * freqCoeff * sizeScale.

    function getActiveFreqCount(explicitN) {
      if (explicitN != null) return explicitN;
      if (vizMode === 'text') return parseFrequencies().length || 2;
      return Math.max(1, Math.round(colorNodes.length / 2));
    }

    // Яркость пятна.
    //  A: 1.0 всегда
    //  D: (8/n)^0.4  → 16 → 0.76, 32 → 0.57, 64 → 0.44
    //  B: (8/n)^0.25 → 16 → 0.84, 32 → 0.71, 64 → 0.60
    function computeBrightnessScale(explicitN) {
      if (brightnessVariant === 'A') return 1.0;
      const n = getActiveFreqCount(explicitN);
      if (n <= 8) return 1.0;
      const ratio = 8 / n;
      if (brightnessVariant === 'D') return Math.pow(ratio, 0.4);
      return Math.pow(ratio, 0.25);
    }

    // Размер пятна.
    //  A: 1.0 всегда
    //  D: (8/n)^0.25  → 16 → 0.84, 32 → 0.71, 64 → 0.60 (мин. 0.45)
    //  B: (8/n)^0.15  → 16 → 0.90, 32 → 0.81, 64 → 0.73 (мин. 0.60)
    function computeSizeScale(explicitN) {
      if (brightnessVariant === 'A') return 1.0;
      const n = getActiveFreqCount(explicitN);
      if (n <= 8) return 1.0;
      const ratio = 8 / n;
      if (brightnessVariant === 'D') return Math.max(0.45, Math.pow(ratio, 0.25));
      return Math.max(0.60, Math.pow(ratio, 0.15));
    }

    function updateVariantHint() {
      if (!variantHint) return;
      const bScale = computeBrightnessScale();
      const sScale = computeSizeScale();
      variantHint.textContent = `Яркость пятен: ${bScale.toFixed(3)}× • Размер пятен: ${sScale.toFixed(3)}×`;
      variantHint.classList.remove('hidden');
    }

    function updateVariantButtons() {
      document.querySelectorAll('.variant-btn').forEach(btn => {
        if (btn.dataset.variant === brightnessVariant) {
          btn.classList.add('variant-active');
        } else {
          btn.classList.remove('variant-active');
        }
      });
      updateVariantHint();
    }

    document.querySelectorAll('.variant-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        brightnessVariant = btn.dataset.variant || 'A';
        updateVariantButtons();

        // Мгновенно пересчитываем целевые радиусы существующих узлов,
        // сохраняя частотную градацию (getFreqSizeCoeff).
        if (isPlaying && colorNodes.length > 0) {
          const sizeScale = computeSizeScale();
          colorNodes.forEach(node => {
            const baseSizeCoeff = getFreqSizeCoeff(node.freq);
            node.targetBaseRadius = Math.min(canvasW, canvasH) * 0.45 * baseSizeCoeff * sizeScale;
          });
        }
      });
    });

    /* ---------- ЦВЕТОВЫЕ УЗЛЫ И ЧАСТИЦЫ ---------- */

    function initColorNodes(calculatedData) {
      resizeCanvas();
      colorNodes = [];
      particles = [];

      const w = canvasW;
      const h = canvasH;

      // Масштаб размера по числу частот (передаём n явно, т.к. узлов ещё нет).
      const sizeScale = computeSizeScale(calculatedData.length);

      calculatedData.forEach((item) => {
        const freqSpeedFactor = 5.25 / item.basePeriod;

        for (let k = 0; k < 2; k++) {
          const angle = Math.random() * Math.PI * 2;
          // Градация по частоте (item.sizeCoeff) сохранена — умножается на общий масштаб.
          const spotRadius = Math.min(w, h) * 0.45 * item.sizeCoeff * sizeScale;

          colorNodes.push({
            freq: item.freq,
            r: item.color.r,
            g: item.color.g,
            b: item.color.b,
            targetR: item.color.r,
            targetG: item.color.g,
            targetB: item.color.b,
            x: Math.random() * w,
            y: Math.random() * h,
            baseRadius: spotRadius,
            targetBaseRadius: spotRadius,
            vx: Math.cos(angle) * (0.4 + Math.random() * 0.4) * freqSpeedFactor,
            vy: Math.sin(angle) * (0.4 + Math.random() * 0.4) * freqSpeedFactor,
            phase: Math.random() * Math.PI * 2,
            pulseSpeed: 0.02 * freqSpeedFactor
          });
        }
      });

      for (let i = 0; i < 15; i++) {
        particles.push({
          x: Math.random() * w,
          y: Math.random() * h,
          size: Math.random() * 2.0 + 1.0,
          alpha: Math.random(),
          speed: Math.random() * 0.02 + 0.005
        });
      }

      updateVariantHint();
    }

    /* ---------- ПАНЕЛИ ---------- */

    function renderTextSwatches(calculatedData, countText) {
      activeSwatches.innerHTML = '';
      activeCount.textContent = countText;

      calculatedData.forEach(item => {
        const badge = document.createElement('div');
        badge.className = 'flex items-center justify-between text-xs font-mono p-1.5 rounded-lg bg-black/40 border border-white/10';
        badge.innerHTML = `
          <div class="flex items-center gap-2">
            <span class="w-3 h-3 rounded-full shadow" style="background-color: ${item.color.hex}"></span>
            <span class="text-amber-200 font-bold">${item.freq} Гц</span>
          </div>
          <span class="text-cyan-300">${item.visibleLambdaNm.toFixed(0)} нм</span>
          <span class="text-emerald-400 font-semibold">${item.basePeriod.toFixed(2)}с</span>
          <span class="text-purple-300 font-semibold">${item.sizeCoeff.toFixed(2)}x</span>
        `;
        activeSwatches.appendChild(badge);
      });
    }

    function updateMicSwatches(calculatedData, label) {
      activeSwatches.innerHTML = '';
      activeCount.textContent = `${calculatedData.length} частот (${label})`;

      calculatedData.forEach(item => {
        const badge = document.createElement('div');
        badge.className = 'flex items-center justify-between text-xs font-mono p-1.5 rounded-lg bg-black/40 border border-amber-500/30';
        badge.innerHTML = `
          <div class="flex items-center gap-2">
            <span class="w-3 h-3 rounded-full shadow" style="background-color: ${item.color.hex}"></span>
            <span class="text-amber-200 font-bold">${item.freq} Гц</span>
          </div>
          <span class="text-cyan-300">${item.visibleLambdaNm.toFixed(0)} нм</span>
        `;
        activeSwatches.appendChild(badge);
      });
    }

    /* ---------- ПЛЕЙЛИСТ UI ---------- */

    // Строка под кнопкой «Показать и озвучить»: какие файлы выбраны
    function updateStartPlaylistInfo() {
      const box = document.getElementById('startPlaylistInfo');
      const badge = document.getElementById('startPlaylistBadge');
      const text = document.getElementById('startPlaylistText');
      if (!box || !badge || !text) return;
      const n = playlist.length;
      box.classList.toggle('on', n > 0);
      badge.hidden = n === 0;
      badge.textContent = n;
      if (n > 0) {
        const names = playlist.slice(0, 2).map(tr => tr.name).join(', ');
        text.textContent = '🎵 ' + names + (n > 2 ? ' и ещё ' + (n - 2) : '') + ' — запустится плейлист';
      }
    }

    function updatePlaylistUI() {
      updateStartPlaylistInfo();
      if (!playlistItems) return;

      if (playlist.length === 0) {
        playlistCount.classList.add('hidden');
        playlistTotal.textContent = '(0)';
        playlistItems.innerHTML = '<div class="text-xs text-slate-500 italic text-center py-3">Плейлист пуст. Загрузите файлы кнопкой 🎵</div>';
        return;
      }

      playlistCount.textContent = playlist.length;
      playlistCount.classList.remove('hidden');
      playlistTotal.textContent = `(${playlist.length})`;

      playlistItems.innerHTML = playlist.map((track, i) => {
        const isActive = (i === currentTrackIndex);
        return `
          <div class="playlist-item flex items-center gap-2 p-2 rounded-lg cursor-pointer transition ${isActive ? 'bg-amber-500/20 border border-amber-500/40' : 'hover:bg-white/10 border border-transparent'}" data-index="${i}">
            <span class="text-xs font-mono ${isActive ? 'text-amber-300' : 'text-slate-500'} w-5 flex-shrink-0">${isActive ? '▶' : (i + 1) + '.'}</span>
            <span class="flex-1 text-xs truncate ${isActive ? 'text-amber-200 font-bold' : 'text-slate-300'}">${escapeHtml(track.name)}</span>
            <button class="playlist-remove text-red-400 hover:text-red-300 p-0.5 flex-shrink-0" data-index="${i}" title="Удалить из плейлиста">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
            </button>
          </div>
        `;
      }).join('');

      playlistItems.querySelectorAll('.playlist-item').forEach(el => {
        el.addEventListener('click', (e) => {
          if (e.target.closest('.playlist-remove')) return;
          const idx = parseInt(el.dataset.index);
          playTrackFromPlaylist(idx);
        });
      });

      playlistItems.querySelectorAll('.playlist-remove').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const idx = parseInt(btn.dataset.index);
          removeTrackFromPlaylist(idx);
        });
      });
    }

    function togglePlaylistPanel() {
      playlistPanel.classList.toggle('hidden');
    }

    /* ---------- ПЛЕЙЛИСТ: ЛОГИКА ---------- */

    async function addFilesToPlaylist(files, opts) {
      if (!files || files.length === 0) return;

      try {
        if (!audioCtx) {
          const Ctx = window.AudioContext || window.webkitAudioContext;
          audioCtx = new Ctx({ sampleRate: SAMPLE_RATE });
        }
        if (audioCtx.state === 'suspended') await audioCtx.resume();

        const wasPlayingFile = isFileActive;
        const firstNewIndex = playlist.length;

        for (const file of files) {
          playlist.push({
            name: file.name,
            url: URL.createObjectURL(file)
          });
        }

        updatePlaylistUI();

        // На первом экране файлы только добавляются; играть начнут по кнопке
        if (!wasPlayingFile && !(opts && opts.autoplay === false)) {
          await playTrackFromPlaylist(firstNewIndex);
        }
      } catch (err) {
        console.error(err);
        alert('Не удалось загрузить файлы: ' + err.message);
      }
    }

    async function playTrackFromPlaylist(index) {
      if (index < 0 || index >= playlist.length) return;

      try {
        if (!audioCtx) {
          const Ctx = window.AudioContext || window.webkitAudioContext;
          audioCtx = new Ctx({ sampleRate: SAMPLE_RATE });
        }
        if (audioCtx.state === 'suspended') await audioCtx.resume();

        stopAudio();
        stopMicrophone();

        currentTrackIndex = index;
        const track = playlist[index];
        currentFileName = track.name;

        audioPlayer.src = track.url;
        audioPlayer.loop = (playlist.length === 1);
        audioPlayer.muted = isMuted;

        if (!audioSourceNode) {
          audioSourceNode = audioCtx.createMediaElementSource(audioPlayer);
        }
        if (!fileAnalyserNode) {
          fileAnalyserNode = audioCtx.createAnalyser();
          fileAnalyserNode.fftSize = 2048;
          fileAnalyserNode.smoothingTimeConstant = 0.85;
        }

        try { audioSourceNode.disconnect(); } catch(e) {}
        try { fileAnalyserNode.disconnect(); } catch(e) {}

        audioSourceNode.connect(fileAnalyserNode);
        fileAnalyserNode.connect(audioCtx.destination);

        await audioPlayer.play();

        isFileActive = true;
        vizMode = 'file';

        if (!isPlaying) {
          launchShow('file');
        } else {
          colorNodes = [];
          particles = [];
          activeSwatches.innerHTML = '<div class="text-xs text-slate-500 italic">Анализ аудиофайла…</div>';
          activeCount.textContent = 'аудиофайл';
          if (animationFrameId) {
            cancelAnimationFrame(animationFrameId);
            animationFrameId = null;
          }
          renderFluid();
        }

        updatePlaylistUI();
      } catch (err) {
        console.error(err);
        alert('Ошибка воспроизведения: ' + err.message);
      }
    }

    function removeTrackFromPlaylist(index) {
      if (index < 0 || index >= playlist.length) return;

      const wasCurrent = (index === currentTrackIndex);
      const track = playlist[index];

      try { URL.revokeObjectURL(track.url); } catch(e) {}

      playlist.splice(index, 1);

      if (wasCurrent) {
        try { audioPlayer.pause(); } catch(e) {}
        try { audioPlayer.removeAttribute('src'); } catch(e) {}
        isFileActive = false;
        currentTrackIndex = -1;

        if (playlist.length > 0) {
          const nextIndex = Math.min(index, playlist.length - 1);
          playTrackFromPlaylist(nextIndex);
        } else {
          if (!isMicActive) {
            if (isPlaying) switchVizToText();
          }
        }
      } else if (index < currentTrackIndex) {
        currentTrackIndex--;
      }

      updatePlaylistUI();
    }

    function clearPlaylist() {
      if (playlist.length === 0) return;

      const wasPlaying = isFileActive;

      try { audioPlayer.pause(); } catch(e) {}
      try { audioPlayer.removeAttribute('src'); } catch(e) {}
      isFileActive = false;
      currentTrackIndex = -1;
      currentFileName = '';

      playlist.forEach(t => {
        try { URL.revokeObjectURL(t.url); } catch(e) {}
      });
      playlist = [];

      if (wasPlaying && isPlaying && !isMicActive) {
        switchVizToText();
      }

      updatePlaylistUI();
    }

    /* ---------- ПЕРЕКЛЮЧЕНИЕ ВИЗУАЛИЗАЦИИ НА ТЕКСТОВЫЕ ЧАСТОТЫ ---------- */

    function switchVizToText() {
      const freqs = parseFrequencies();
      const calcFreqs = (freqs.length > 0 ? freqs : [440, 880]);
      const calculatedData = calcFreqs.map(f => calculateSpectrum(f));

      initColorNodes(calculatedData);
      renderTextSwatches(calculatedData, `${freqs.length} частот`);

      vizMode = 'text';
      updateVariantHint();
    }

    /* ---------- ЕДИНЫЙ АНАЛИЗ СПЕКТРА ---------- */

    function extractPeakFrequencies(analyser, setter, getter) {
      if (!analyser || !audioCtx) return [];

      const bufferLength = analyser.frequencyBinCount;
      let buf = getter();
      if (!buf || buf.length !== bufferLength) {
        buf = new Uint8Array(bufferLength);
        setter(buf);
      }
      analyser.getByteFrequencyData(buf);

      const sampleRate = audioCtx.sampleRate;
      const binWidth = (sampleRate / 2) / bufferLength;
      const maxBin3000 = Math.min(bufferLength, Math.floor(3000 / binWidth));

      const peaks = [];
      for (let i = 2; i < maxBin3000 - 2; i++) {
        const val = buf[i];
        if (val > 65 && val > buf[i - 1] && val > buf[i + 1]) {
          peaks.push({ freq: Math.round(i * binWidth), amp: val });
        }
      }

      peaks.sort((a, b) => b.amp - a.amp);
      return peaks.slice(0, 6);
    }

    function updateVizFromPeaks(calculatedData, sourceLabel) {
      if (calculatedData.length === 0) {
        colorNodes.forEach(n => {
          n.targetR = 20;
          n.targetG = 25;
          n.targetB = 35;
        });
        return;
      }

      updateMicSwatches(calculatedData, sourceLabel);

      if (colorNodes.length === 0) {
        initColorNodes(calculatedData);
      } else {
        const requiredNodes = calculatedData.length * 2;
        if (colorNodes.length > requiredNodes) {
          colorNodes.length = requiredNodes;
        }

        // Пересчёт целевого радиуса с учётом масштаба по числу частот.
        // Градация по частоте (item.sizeCoeff) сохранена.
        const sizeScale = computeSizeScale(calculatedData.length);

        calculatedData.forEach((item, idx) => {
          const n1 = colorNodes[idx * 2];
          const n2 = colorNodes[idx * 2 + 1];
          const spotRadius = Math.min(canvasW, canvasH) * 0.45 * item.sizeCoeff * sizeScale;

          if (n1) {
            n1.targetR = item.color.r;
            n1.targetG = item.color.g;
            n1.targetB = item.color.b;
            n1.targetBaseRadius = spotRadius;
          }
          if (n2) {
            n2.targetR = item.color.r;
            n2.targetG = item.color.g;
            n2.targetB = item.color.b;
            n2.targetBaseRadius = spotRadius;
          }
        });
      }

      updateVariantHint();
    }

    /* ---------- РЕНДЕР ---------- */

    function renderFluid() {
      if (!isPlaying) return;

      if (isMicActive && analyserNode) {
        const peaks = extractPeakFrequencies(
          analyserNode,
          v => { micDataArray = v; },
          () => micDataArray
        );
        const calc = peaks.map(p => calculateSpectrum(p.freq));
        updateVizFromPeaks(calc, 'микрофон');
      } else if (isFileActive && fileAnalyserNode) {
        const peaks = extractPeakFrequencies(
          fileAnalyserNode,
          v => { fileDataArray = v; },
          () => fileDataArray
        );
        const calc = peaks.map(p => calculateSpectrum(p.freq));
        updateVizFromPeaks(calc, 'файл');
      }

      const w = canvasW;
      const h = canvasH;
      const sliderCoeff = parseFloat(glareMultiplier.value) || 2.4;

      // Масштаб яркости применяется ТОЛЬКО к цветовым пятнам.
      const brightScale = computeBrightnessScale();

      ctx.fillStyle = '#050608';
      ctx.fillRect(0, 0, w, h);

      // Реальное звёздное небо — в полную яркость, независимо от режима.
      if (showRealStars) {
        updateRealStars();
        drawRealStars();
      }

      ctx.globalCompositeOperation = 'screen';
      colorNodes.forEach(node => {
        node.r += (node.targetR - node.r) * 0.06;
        node.g += (node.targetG - node.g) * 0.06;
        node.b += (node.targetB - node.b) * 0.06;
        node.baseRadius += (node.targetBaseRadius - node.baseRadius) * 0.05;

        node.phase += node.pulseSpeed * sliderCoeff;
        node.x += (node.vx * sliderCoeff) + Math.sin(node.phase) * 0.5 * sliderCoeff;
        node.y += (node.vy * sliderCoeff) + Math.cos(node.phase) * 0.5 * sliderCoeff;

        if (node.x < -200) node.x = w + 200;
        if (node.x > w + 200) node.x = -200;
        if (node.y < -200) node.y = h + 200;
        if (node.y > h + 200) node.y = -200;

        const currentRadius = Math.max(60, node.baseRadius * 2 * (0.85 + 0.3 * Math.sin(node.phase)));
        const currentAlpha = (0.55 + 0.35 * Math.cos(node.phase * 1.3)) * brightScale;

        const rInt = Math.round(node.r);
        const gInt = Math.round(node.g);
        const bInt = Math.round(node.b);

        const grad = ctx.createRadialGradient(node.x, node.y, 10, node.x, node.y, currentRadius);
        grad.addColorStop(0, `rgba(${rInt}, ${gInt}, ${bInt}, ${currentAlpha})`);
        grad.addColorStop(0.5, `rgba(${rInt}, ${gInt}, ${bInt}, ${currentAlpha * 0.3})`);
        grad.addColorStop(1, `rgba(${rInt}, ${gInt}, ${bInt}, 0)`);

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(node.x, node.y, currentRadius, 0, Math.PI * 2);
        ctx.fill();
      });

      // Партиклы-блёстки — в полную яркость, независимо от режима.
      if (!showRealStars) {
        ctx.globalCompositeOperation = 'lighter';
        particles.forEach(p => {
          p.alpha += p.speed * sliderCoeff;
          const currentAlpha = (Math.sin(p.alpha) + 1) / 2;
          ctx.fillStyle = `rgba(255, 255, 255, ${currentAlpha * 0.7})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        });
      }

      ctx.globalCompositeOperation = 'source-over';
      animationFrameId = requestAnimationFrame(renderFluid);
    }

    /* ---------- МИКРОФОН ---------- */

    async function toggleMicrophone() {
      if (isMicActive) {
        stopMicrophone();
        return;
      }

      try {
        if (!audioCtx) {
          const Ctx = window.AudioContext || window.webkitAudioContext;
          audioCtx = new Ctx({ sampleRate: SAMPLE_RATE });
        }
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume();
        }

        stopAudio();
        if (isFileActive) {
          try { audioPlayer.pause(); } catch(e) {}
        }

        micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false
          },
          video: false
        });
        micSourceNode = audioCtx.createMediaStreamSource(micStream);

        analyserNode = audioCtx.createAnalyser();
        analyserNode.fftSize = 2048;
        analyserNode.smoothingTimeConstant = 0.88;

        micSourceNode.connect(analyserNode);

        isMicActive = true;
        iconMicOff.classList.add('hidden');
        iconMicOn.classList.remove('hidden');

        if (!isPlaying) {
          launchShow('mic');
        } else {
          colorNodes = [];
          particles = [];
          vizMode = 'mic';
          activeSwatches.innerHTML =
            '<div class="text-xs text-slate-500 italic">Ожидание звука с микрофона…</div>';
          activeCount.textContent = 'микрофон (живой анализ)';
        }
      } catch (err) {
        alert('Не удалось получить доступ к микрофону: ' + err.message);
      }
    }

    function stopMicrophone() {
      const wasMic = isMicActive;

      if (micStream) {
        micStream.getTracks().forEach(track => track.stop());
        micStream = null;
      }
      if (micSourceNode) {
        try { micSourceNode.disconnect(); } catch(e) {}
        micSourceNode = null;
      }
      if (analyserNode) {
        try { analyserNode.disconnect(); } catch(e) {}
        analyserNode = null;
      }
      micDataArray = null;

      isMicActive = false;
      iconMicOff.classList.remove('hidden');
      iconMicOn.classList.add('hidden');

      if (wasMic && isPlaying && vizMode === 'mic') {
        if (isFileActive) {
          try { audioPlayer.play(); } catch(e) {}
          vizMode = 'file';
        } else {
          switchVizToText();
        }
      }
    }

    /* ---------- ЗВУК (осцилляторы) ---------- */

    function updateGlareSpeedLabel() {
      const mult = parseFloat(glareMultiplier.value) || 2.4;
      glareSpeedLabel.textContent = `${mult.toFixed(1)}x (Коэффициент)`;
    }

    function stopAudio() {
      activeOscillators.forEach(osc => {
        try { osc.stop(); osc.disconnect(); } catch(e) {}
      });
      activeOscillators = [];

      activeDelays.forEach(d => {
        try { d.disconnect(); } catch(e) {}
      });
      activeDelays = [];

      if (activeMerger) {
        try { activeMerger.disconnect(); } catch(e) {}
        activeMerger = null;
      }

      if (activeGainNode) {
        try { activeGainNode.disconnect(); } catch(e) {}
        activeGainNode = null;
      }
    }

    function startAudio(freqs) {
      stopAudio();
      if (!freqs || freqs.length === 0 || isMicActive || isFileActive) return;

      if (!audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        audioCtx = new Ctx({ sampleRate: SAMPLE_RATE });
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume();
      }

      const masterVol = isMuted ? 0 : (0.25 / Math.sqrt(freqs.length));
      activeGainNode = audioCtx.createGain();
      activeGainNode.gain.setValueAtTime(masterVol, audioCtx.currentTime);
      activeGainNode.connect(audioCtx.destination);

      activeMerger = audioCtx.createChannelMerger(2);
      activeMerger.connect(activeGainNode);

      activeOscillators = [];
      activeDelays = [];

      freqs.forEach(f => {
        const osc = audioCtx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, audioCtx.currentTime);

        osc.connect(activeMerger, 0, 1);

        const delayL = audioCtx.createDelay(1.0);
        const quarterPeriod = 1 / (4 * f);
        delayL.delayTime.value = Math.max(quarterPeriod, 1 / SAMPLE_RATE);

        osc.connect(delayL);
        delayL.connect(activeMerger, 0, 0);

        osc.start();
        activeOscillators.push(osc);
        activeDelays.push(delayL);
      });
    }

    /* ---------- УПРАВЛЕНИЕ ---------- */

    function togglePlayPause() {
      if (isPlaying) {
        isPlaying = false;
        stopAudio();
        if (isMicActive) stopMicrophone();
        if (isFileActive) {
          try { audioPlayer.pause(); } catch(e) {}
        }
        if (animationFrameId) {
          cancelAnimationFrame(animationFrameId);
          animationFrameId = null;
        }
        iconPause.classList.add('hidden');
        iconPlayResume.classList.remove('hidden');
        btnStop.classList.add('bg-emerald-500/20', 'text-emerald-300', 'border-emerald-500/40');
        btnStop.classList.remove('bg-amber-500/20', 'text-amber-300', 'border-amber-500/40');
      } else {
        isPlaying = true;
        iconPlayResume.classList.add('hidden');
        iconPause.classList.remove('hidden');
        btnStop.classList.remove('bg-emerald-500/20', 'text-emerald-300', 'border-emerald-500/40');
        btnStop.classList.add('bg-amber-500/20', 'text-amber-300', 'border-amber-500/40');

        if (isFileActive) {
          try { audioPlayer.play(); } catch(e) {}
        } else if (isMicActive) {
          // микрофон — продолжаем
        } else {
          const freqs = parseFrequencies();
          if (freqs.length === 0) {
            isPlaying = false;
            return;
          }
          startAudio(freqs);
          if (vizMode !== 'text' || colorNodes.length === 0) {
            switchVizToText();
          }
        }

        if (animationFrameId) {
          cancelAnimationFrame(animationFrameId);
          animationFrameId = null;
        }
        renderFluid();
      }
    }

    function toggleMute() {
      isMuted = !isMuted;
      if (isMuted) {
        iconSoundOn.classList.add('hidden');
        iconSoundOff.classList.remove('hidden');
        if (activeGainNode && audioCtx) activeGainNode.gain.setValueAtTime(0, audioCtx.currentTime);
        if (audioPlayer) audioPlayer.muted = true;
      } else {
        iconSoundOn.classList.remove('hidden');
        iconSoundOff.classList.add('hidden');
        const freqs = parseFrequencies();
        const masterVol = 0.25 / Math.sqrt(freqs.length || 1);
        if (activeGainNode && audioCtx) activeGainNode.gain.setValueAtTime(masterVol, audioCtx.currentTime);
        if (audioPlayer) audioPlayer.muted = false;
      }
    }

    function toggleInfoDrawer() {
      isInfoOpen = !isInfoOpen;
      if (isInfoOpen) {
        infoDrawer.classList.remove('opacity-0', 'pointer-events-none', '-translate-y-4');
        infoDrawer.classList.add('opacity-100', 'translate-y-0');
      } else {
        infoDrawer.classList.add('opacity-0', 'pointer-events-none', '-translate-y-4');
        infoDrawer.classList.remove('opacity-100', 'translate-y-0');
      }
    }

    function launchShow(mode) {
      if (mode === undefined) mode = 'text';
      const freqs = parseFrequencies();

      if (mode === 'text' && (isMicActive || isFileActive)) {
        if (isMicActive) stopMicrophone();
        if (isFileActive) {
          try { audioPlayer.pause(); } catch(e) {}
          isFileActive = false;
          currentTrackIndex = -1;
        }
        mode = 'text';
      }

      const isSpecialMode = (mode === 'mic' || mode === 'file');

      if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
      }

      if (isSpecialMode) {
        colorNodes = [];
        particles = [];
        vizMode = mode;
        activeSwatches.innerHTML =
          '<div class="text-xs text-slate-500 italic">Ожидание сигнала…</div>';
        activeCount.textContent = (mode === 'mic') ? 'микрофон (живой анализ)' : 'аудиофайл';
      } else {
        switchVizToText();
      }

      fullscreenOverlay.classList.remove('opacity-0', 'pointer-events-none');
      appInterface.classList.add('opacity-0');

      isPlaying = true;
      iconPlayResume.classList.add('hidden');
      iconPause.classList.remove('hidden');

      renderFluid();

      if (mode === 'text' && freqs.length > 0) {
        startAudio(freqs);
      }

      updateVariantHint();
    }

    function exitShow() {
      fullscreenOverlay.classList.add('opacity-0', 'pointer-events-none');
      appInterface.classList.remove('opacity-0');

      isPlaying = false;
      if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
      }
      stopAudio();
      stopMicrophone();

      if (isFileActive) {
        try { audioPlayer.pause(); } catch(e) {}
        isFileActive = false;
        currentTrackIndex = -1;
      }

      if (isInfoOpen) toggleInfoDrawer();
      playlistPanel.classList.add('hidden');
    }

    /* ---------- СОБЫТИЯ ---------- */

    freqInput.addEventListener('input', () => {
      updateTable();
      updateVariantHint();
    });
    glareMultiplier.addEventListener('input', updateGlareSpeedLabel);

    document.querySelectorAll('.preset-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        freqInput.value = btn.getAttribute('data-val');
        updateTable();
        updateVariantHint();
      });
    });

    // Кнопка реального звёздного неба
    function updateStarsButton() {
      if (showRealStars) {
        btnToggleStars.style.background = 'rgba(245, 158, 11, 0.25)';
        btnToggleStars.style.borderColor = 'rgba(245, 158, 11, 0.5)';
        btnToggleStars.style.color = '#fcd34d';
      } else {
        btnToggleStars.style.background = 'rgba(255, 255, 255, 0.05)';
        btnToggleStars.style.borderColor = 'rgba(255, 255, 255, 0.15)';
        btnToggleStars.style.color = 'rgba(255, 255, 255, 0.35)';
      }
    }

    btnToggleStars.addEventListener('click', () => {
      showRealStars = !showRealStars;
      if (showRealStars) {
        updateRealStars(true);
      }
      updateStarsButton();
    });

    btnLoadAudio.addEventListener('click', () => {
      audioFileInput.click();
    });

    audioFileInput.addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      if (files.length > 0) {
        const inShow = !fullscreenOverlay.classList.contains('opacity-0');
        addFilesToPlaylist(files, { autoplay: inShow });
      }
      e.target.value = '';
    });

    btnPlaylist.addEventListener('click', (e) => {
      e.stopPropagation();
      togglePlaylistPanel();
    });

    // === ИЗМЕНЕНО: async + await showConfirm ===
    btnClearPlaylist.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (playlist.length === 0) return;
      const ok = await showConfirm('Очистить плейлист и остановить воспроизведение?');
      if (ok) {
        clearPlaylist();
      }
    });

    document.addEventListener('click', (e) => {
      if (playlistPanel.classList.contains('hidden')) return;
      const inPanel = playlistPanel.contains(e.target);
      const onBtn = btnPlaylist.contains(e.target);
      if (!inPanel && !onBtn) {
        playlistPanel.classList.add('hidden');
      }
    });

    audioPlayer.addEventListener('ended', () => {
      if (playlist.length > 1 && currentTrackIndex >= 0) {
        const nextIndex = (currentTrackIndex + 1) % playlist.length;
        playTrackFromPlaylist(nextIndex);
      }
    });

    btnPlay.addEventListener('click', () => {
      if (playlist.length > 0) playTrackFromPlaylist(0);   // выбраны файлы — играет плейлист
      else launchShow('text');                              // нет файлов — частоты
    });
    document.getElementById('btnPickFiles').addEventListener('click', () => audioFileInput.click());
    document.getElementById('btnStartClear').addEventListener('click', () => clearPlaylist());
    // Открыто из Атласа с автозапуском — «назад» возвращает в Атлас,
    // иначе — на первый экран синтезатора.
    const launchedFromAtlas = new URLSearchParams(location.search).get('autoPlay') === '1';
    // «Назад» прячет картину, а звук продолжается, пока его не выключат
    const atlas = (() => { try { return window.parent !== window ? window.parent.Lakes : null; } catch (e) { return null; } })();
    let fromNozod = launchedFromAtlas;

    function leaveShow() {
      if (isMicActive || vizMode === 'mic' || !isPlaying) { exitShow(); return; }   // микрофон в фоне не слушаем
      fullscreenOverlay.classList.add('opacity-0', 'pointer-events-none');
      appInterface.classList.remove('opacity-0');
      if (animationFrameId) { cancelAnimationFrame(animationFrameId); animationFrameId = null; }
      if (isInfoOpen) toggleInfoDrawer();
      playlistPanel.classList.add('hidden');
      updateNow();
    }
    function resumeShow() {
      fullscreenOverlay.classList.remove('opacity-0', 'pointer-events-none');
      appInterface.classList.add('opacity-0');
      if (animationFrameId) cancelAnimationFrame(animationFrameId);
      renderFluid();
      updateNow();
    }
    const showVisible = () => !fullscreenOverlay.classList.contains('opacity-0');
    const nowTitle = () => isFileActive && currentFileName ? currentFileName : `Частоты: ${parseFrequencies().length}`;

    // Строка «сейчас звучит» на первом экране озёр
    const nowBar = document.getElementById('nowBar');
    function updateNow() {
      nowBar.hidden = !isPlaying || showVisible();
      if (!nowBar.hidden) document.getElementById('nowTitle').textContent = nowTitle();
    }
    document.getElementById('nowOpen').addEventListener('click', resumeShow);
    document.getElementById('nowStop').addEventListener('click', () => { exitShow(); updateNow(); });

    window.LakesApp = {
      playing: () => isPlaying && !isMicActive,
      title: nowTitle,
      leave: () => { if (showVisible()) leaveShow(); else if (isMicActive) stopMicrophone(); },
      enter: () => { fromNozod = false; if (isPlaying) resumeShow(); },
      stop: () => { exitShow(); updateNow(); },
      start: freqs => {
        fromNozod = true;
        freqInput.value = freqs;
        updateTable();
        launchShow('text');
        updateNow();
      }
    };
    if (atlas) {
      document.querySelectorAll('.atlas-tabs a[href*="#"]').forEach(a => a.addEventListener('click', e => {
        e.preventDefault();
        const page = a.getAttribute('href').split('#')[1];
        if (page) atlas.hide(page);
      }));
    }

    btnBack.addEventListener('click', () => {
      if (atlas) {
        if (fromNozod) atlas.hide(); else leaveShow();
        return;
      }
      if (launchedFromAtlas && typeof goBackToAtlas === 'function') goBackToAtlas();
      else exitShow();
    });
    btnStop.addEventListener('click', togglePlayPause);
    btnToggleSound.addEventListener('click', toggleMute);
    btnToggleInfo.addEventListener('click', toggleInfoDrawer);
    btnToggleMic.addEventListener('click', toggleMicrophone);

    // Инициализация
    updateTable();
    updatePlaylistUI();
    updateStarsButton();
    updateVariantButtons();
