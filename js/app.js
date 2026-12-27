// ========== ІЗОЛЯЦІЯ ДАНИХ ==========
class AppStorage {
  constructor(appName = 'atlas_ledneva') {
    this.appName = appName;
    this.prefix = `${this.appName}_`;
    console.log('AppStorage ініціалізовано з префіксом:', this.prefix);
  }

  getKey(key) {
    return `${this.prefix}${key}`;
  }

  getItem(key) {
    return localStorage.getItem(this.getKey(key));
  }

  setItem(key, value) {
    localStorage.setItem(this.getKey(key), value);
  }

  removeItem(key) {
    localStorage.removeItem(this.getKey(key));
  }

  getAllKeys() {
    return Object.keys(localStorage).filter(key => key.startsWith(this.prefix));
  }

  migrateIfNeeded() {
    const oldData = localStorage.getItem('atlas_ledneva_data');
    const oldHistory = localStorage.getItem('atlas_history');
    const oldVersion = localStorage.getItem('app_version');
    let migrated = false;

    if (oldData && !this.getItem('atlas_data')) {
      this.setItem('atlas_data', oldData);
      console.log('Мігровано atlas_data');
      migrated = true;
    }
    if (oldHistory && !this.getItem('atlas_history')) {
      this.setItem('atlas_history', oldHistory);
      console.log('Мігровано atlas_history');
      migrated = true;
    }
    if (oldVersion && !this.getItem('app_version')) {
      this.setItem('app_version', oldVersion);
      console.log('Мігровано app_version');
      migrated = true;
    }

    return migrated;
  }

  loadAtlasData() {
    const stored = this.getItem('atlas_data');
    if (stored) {
      try {
        return JSON.parse(stored);
      } catch (e) {
        console.error('Помилка парсингу atlas_data', e);
        return [];
      }
    }
    return [];
  }

  saveAtlasData(data) {
    this.setItem('atlas_data', JSON.stringify(data));
  }

  // Пользовательские правки базы точек (добавленные, изменённые и удалённые
  // точки и патологии). Сама база всегда берётся из свежего point.json.
  loadOverrides() {
    const stored = this.getItem('atlas_overrides');
    if (!stored) return null;
    try {
      const parsed = JSON.parse(stored);
      if (parsed && typeof parsed === 'object' && parsed.v === 2) return cleanOverrides(parsed);
    } catch (e) {
      console.error('Ошибка разбора atlas_overrides', e);
    }
    return null;
  }

  saveOverrides(overrides) {
    this.setItem('atlas_overrides', JSON.stringify(overrides));
  }

  loadHistory() {
    const stored = this.getItem('atlas_history');
    if (stored) {
      try {
        // Испорченная запись отбрасывается, остальная история остаётся
        return cleanHistory(JSON.parse(stored));
      } catch (e) {
        console.error('Ошибка парсинга истории', e);
        return { users: [], records: [] };
      }
    }
    return { users: [], records: [] };
  }

  saveHistory(history) {
    this.setItem('atlas_history', JSON.stringify(history));
  }
}

window.appStorage = new AppStorage();

const APP_VERSION = "1.1.5";

let pathologiesData = [];
let pathologyAccordion = document.getElementById('pathologyAccordion');
let pointModal = new bootstrap.Modal(document.getElementById('pointModal'));
let viewPointModal = new bootstrap.Modal(document.getElementById('viewPointModal'));
let currentEditPathology = null;
let currentEditIndex = -1;
let currentPage = 'main';
let navbarCollapse = document.getElementById('navbarNav');

// ========== УНИВЕРСАЛЬНЫЙ CONFIRM ==========
// Если в index.html объявлен window.atlasConfirm (кастомная модалка),
// используем его. Иначе — откат на нативный confirm, чтобы ничего
// не сломалось, если inline-скрипт отсутствует.
function showConfirm(message) {
    if (typeof window.atlasConfirm === 'function') {
        return window.atlasConfirm(message);
    }
    return Promise.resolve(window.confirm(message));
}

// ========== РОБОТА З LOCALSTORAGE ==========
function saveToLocalStorage() {
    // Пока база не загружена, сохранять нечего: иначе все базовые точки
    // запишутся как «удалённые пользователем».
    if (!baseLoaded) return;
    try {
        appStorage.saveOverrides(computeOverrides(pathologiesData, basePathologies));
    } catch (e) {
        console.error('Не удалось сохранить правки', e);
        alert('Не удалось сохранить изменения (хранилище браузера переполнено?)');
    }
}

// ========== ЗАЩИТА ДАННЫХ ИЗ ФАЙЛОВ ==========
// История и правки попадают сюда и из резервной копии, то есть из чужого файла.
// Всё приводится к ожидаемому виду: числа — числами, тексты — строками разумной длины.
const LIMITS = { users: 1000, records: 200000, text: 300, longText: 20000, images: 100, importBytes: 20 * 1024 * 1024 };

function safeText(v, max = LIMITS.text) {
    return (typeof v === 'string' || typeof v === 'number') ? String(v).slice(0, max) : '';
}
function safeNumber(v) {
    if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
    const n = typeof v === 'string' ? Number(v.trim().replace(',', '.')) : v;
    return typeof n === 'number' && Number.isFinite(n) ? n : null;
}
function safeTime(v) {
    const n = typeof v === 'string' && !/^\d+$/.test(v) ? Date.parse(v) : Number(v);
    return Number.isFinite(n) && Math.abs(n) < 8.64e15 ? n : 0;
}
function cleanHistory(h) {
    const src = h && typeof h === 'object' ? h : {};
    const obj = x => x && typeof x === 'object' && !Array.isArray(x);
    return {
        ...src,
        users: (Array.isArray(src.users) ? src.users : []).filter(obj).slice(0, LIMITS.users)
            .map(u => ({ ...u, id: safeText(u.id), name: safeText(u.name), isActive: !!u.isActive })),
        records: (Array.isArray(src.records) ? src.records : []).filter(obj).slice(-LIMITS.records).map(r => {
            const { fol, ...m } = obj(r.measurements) ? r.measurements : {};
            if (m.folLeft === undefined) m.folLeft = fol;   // записи старых версий: одно общее показание
            return {
                ...r,
                id: safeText(r.id), userId: safeText(r.userId),
                pointName: safeText(r.pointName, 1000), pathologyName: safeText(r.pathologyName, 1000),
                shortArea: safeText(r.shortArea), timestamp: safeTime(r.timestamp),
                measurements: {
                    ...m,
                    elediya: safeNumber(m.elediya), folLeft: safeNumber(m.folLeft), folRight: safeNumber(m.folRight),
                    ...(m.dropLeft ? { dropLeft: safeNumber(m.dropLeft) } : {}), ...(m.dropRight ? { dropRight: safeNumber(m.dropRight) } : {}),
                    saved: !!m.saved
                }
            };
        })
    };
}
// Точка из файла: без имени — отбрасывается
function cleanPoints(list) {
    return (Array.isArray(list) ? list : [])
        .filter(p => p && typeof p === 'object' && safeText(p.name).trim())
        .map(p => ({ ...clonePoint(p), ...(typeof p.ref === 'string' ? { ref: p.ref } : {}) }));
}
function cleanOverrides(ov) {
    const strings = a => (Array.isArray(a) ? a : []).filter(x => typeof x === 'string');
    const out = { v: 2, deletedPathologies: strings(ov.deletedPathologies), pathologies: Object.create(null) };
    const src = ov.pathologies && typeof ov.pathologies === 'object' ? ov.pathologies : {};
    Object.keys(src).forEach(name => {
        const e = src[name];
        if (!name.trim() || !e || typeof e !== 'object') return;
        if (e.custom) {
            out.pathologies[name] = {
                custom: true, links: strings(e.links), points: cleanPoints(e.points),
                ...(typeof e.section === 'string' && e.section ? { section: e.section.slice(0, LIMITS.text) } : {})
            };
            return;
        }
        const edited = Object.create(null);
        const from = e.edited && typeof e.edited === 'object' ? e.edited : {};
        Object.keys(from).forEach(k => { const [p] = cleanPoints([from[k]]); if (p) edited[k] = p; });
        out.pathologies[name] = { edited, added: cleanPoints(e.added), deleted: strings(e.deleted) };
    });
    return out;
}

// ========== БАЗА + ПОЛЬЗОВАТЕЛЬСКИЕ ПРАВКИ ==========
// basePathologies — свежий point.json. В localStorage хранятся только
// отличия от него, поэтому обновления базы сразу видны всем пользователям.
let basePathologies = [];
let baseLoaded = false;

function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}

// Код точки — часть имени до первого «/», без регистра: «E36 / ST36 Цзу-сань-ли» → «e36».
function pointCode(name) {
    return String(name || '').split('/')[0].trim().toLowerCase();
}

// Поиск точки по точному имени, а если не найдено — по коду
// (имена в базе могут уточняться, а история и ссылки хранят старое имя).
function findPointInPathology(pathology, name) {
    if (!pathology || !Array.isArray(pathology.point)) return null;
    return pathology.point.find(p => p.name === name) ||
        pathology.point.find(p => pointCode(p.name) === pointCode(name)) ||
        null;
}

function normalizeImages(images) {
    if (Array.isArray(images)) return images.map(s => String(s).trim()).filter(Boolean);
    if (typeof images === 'string') return images.split(',').map(s => s.trim()).filter(Boolean);
    return [];
}

function clonePoint(p) {
    return {
        name: safeText(p.name, 1000),
        dispersion: safeText(p.dispersion, LIMITS.longText),
        description: safeText(p.description, LIMITS.longText),
        images: normalizeImages(p.images).slice(0, LIMITS.images)
    };
}

function samePoint(a, b) {
    return a.name === b.name &&
        (a.dispersion || '') === (b.dispersion || '') &&
        (a.description || '') === (b.description || '') &&
        JSON.stringify(normalizeImages(a.images)) === JSON.stringify(normalizeImages(b.images));
}

function emptyOverrides() {
    return { v: 2, deletedPathologies: [], pathologies: {} };
}

// Индекс базовых точек по точному имени (для программ из базовых точек).
// Одна точка в разных патологиях может иметь разное описание, поэтому
// храним все вхождения вместе с именем патологии.
function baseIndexByName(base) {
    const idx = new Map();
    base.forEach(p => (p.point || []).forEach(pt => {
        if (!idx.has(pt.name)) idx.set(pt.name, []);
        idx.get(pt.name).push({ pathology: p.name, point: pt });
    }));
    return idx;
}

function computeOverrides(current, base) {
    const ov = emptyOverrides();
    const baseIdx = baseIndexByName(base);
    const baseMap = new Map(base.map(p => [p.name, p]));
    const currentNames = new Set(current.map(p => p.name));

    base.forEach(bp => {
        if (!currentNames.has(bp.name)) ov.deletedPathologies.push(bp.name);
    });

    current.forEach(cp => {
        const points = Array.isArray(cp.point) ? cp.point : [];
        const bp = baseMap.get(cp.name);
        if (!bp) {
            ov.pathologies[cp.name] = {
                custom: true,
                links: Array.isArray(cp.links) ? cp.links : [],
                ...(cp.section ? { section: String(cp.section) } : {}),
                // Точка, не изменённая относительно базы, помечается ref:true —
                // при обновлении point.json она подтянет свежее описание и фото.
                points: points.map(pt => {
                    const c = clonePoint(pt);
                    const hit = (baseIdx.get(pt.name) || []).find(x => samePoint(pt, x.point));
                    if (hit) c.ref = hit.pathology;
                    return c;
                })
            };
            return;
        }
        const entry = { edited: {}, added: [], deleted: [] };
        const currentByName = new Map(points.map(p => [p.name, p]));
        bp.point.forEach(bpt => {
            const c = currentByName.get(bpt.name);
            if (!c) entry.deleted.push(bpt.name);
            else if (!samePoint(c, bpt)) entry.edited[bpt.name] = clonePoint(c);
        });
        const baseNames = new Set(bp.point.map(p => p.name));
        points.forEach(p => {
            if (!baseNames.has(p.name)) entry.added.push(clonePoint(p));
        });
        if (entry.deleted.length || entry.added.length || Object.keys(entry.edited).length) {
            ov.pathologies[cp.name] = entry;
        }
    });
    return ov;
}

function applyOverrides(base, ov) {
    const baseIdx = baseIndexByName(base);
    const deleted = new Set(ov.deletedPathologies || []);
    const result = base
        .filter(p => !deleted.has(p.name))
        .map(p => ({
            name: p.name,
            links: Array.isArray(p.links) ? [...p.links] : [],
            point: (p.point || []).map(clonePoint)
        }));
    const byName = new Map(result.map(p => [p.name, p]));

    Object.entries(ov.pathologies || {}).forEach(([name, e]) => {
        if (!e || typeof e !== 'object') return;
        let target = byName.get(name);

        if (e.custom) {
            const points = (e.points || []).map(pt => {
                let b = null;
                if (pt && pt.ref) {
                    const list = baseIdx.get(pt.name) || [];
                    const hit = list.find(x => x.pathology === pt.ref) || list[0];
                    b = hit ? hit.point : null;
                }
                return clonePoint(b || pt);
            });
            if (target) {
                // В базе появилась патология с тем же именем — дополняем её своими точками.
                points.forEach(p => {
                    if (!target.point.some(x => x.name === p.name)) target.point.push(p);
                });
            } else {
                target = { name, links: Array.isArray(e.links) ? e.links : [], point: points };
                if (typeof e.section === 'string' && e.section) target.section = e.section;
                result.push(target);
                byName.set(name, target);
            }
            return;
        }

        if (!target) {
            // Патология исчезла из базы (переименована) — сохраняем свои точки отдельно.
            const points = [...Object.values(e.edited || {}), ...(e.added || [])].map(clonePoint);
            if (points.length) {
                target = { name, links: [], point: points };
                result.push(target);
                byName.set(name, target);
            }
            return;
        }

        const del = new Set(e.deleted || []);
        const edited = e.edited || {};
        target.point = target.point
            .filter(p => !del.has(p.name))
            .map(p => edited[p.name] ? clonePoint(edited[p.name]) : p);
        (e.added || []).forEach(ap => {
            if (!target.point.some(x => x.name === ap.name)) target.point.push(clonePoint(ap));
        });
    });

    return result;
}

// Своя патология (программа) — та, которой нет в point.json
function isCustomPathology(pathology) {
    if (!pathology) return false;
    if (!baseLoaded) return String(pathology.name).endsWith('_Locale');
    return !basePathologies.some(b => b.name === pathology.name);
}

// Свои программы сверху, дальше всё по алфавиту
function sortPathologies() {
    pathologiesData.sort((a, b) => {
        const ca = isCustomPathology(a), cb = isCustomPathology(b);
        if (ca !== cb) return ca ? -1 : 1;
        return a.name.localeCompare(b.name);
    });
}

function findPathology(name) {
    return pathologiesData.find(p => p.name === name) ||
        pathologiesData.find(p => pathologyKey(p.name) === pathologyKey(name)) ||
        null;
}

// Нормализованное имя патологии: «Кр - стенокардия.» и «кр - стенокардия» совпадают.
function pathologyKey(name) {
    return String(name || '').trim().replace(/[.\s]+$/, '').toLowerCase();
}

// Старые версии хранили в atlas_data ПОЛНУЮ копию базы. Из неё берём только
// то, чего в базе нет: свои патологии и свои точки.
function migrateLegacyAtlasData(legacy, base) {
    const ov = emptyOverrides();
    const baseByKey = new Map(base.map(p => [pathologyKey(p.name), p]));
    legacy.forEach(lp => {
        if (!lp || !Array.isArray(lp.point)) return;
        const bp = baseByKey.get(pathologyKey(lp.name));
        if (!bp) {
            ov.pathologies[lp.name] = {
                custom: true,
                links: Array.isArray(lp.links) ? lp.links : [],
                points: lp.point.map(clonePoint)
            };
            return;
        }
        const added = lp.point.filter(pt => !findPointInPathology(bp, pt.name));
        if (added.length) {
            ov.pathologies[bp.name] = { edited: {}, added: added.map(clonePoint), deleted: [] };
        }
    });
    return ov;
}

function loadHistory() {
    return appStorage.loadHistory();
}

function saveHistory(history) {
    appStorage.saveHistory(history);
}

async function getVersionFromSW() {
    if (!navigator.serviceWorker.controller) return null;
    return new Promise((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = (e) => resolve(e.data.version);
        navigator.serviceWorker.controller.postMessage({ type: 'GET_VERSION' }, [channel.port2]);
    });
}

function showToast(message) {
    const toast = document.createElement('div');
    toast.className = 'toast-notification';
    toast.textContent = message;
    toast.style.cssText = `
        position: fixed;
        bottom: 84px;
        left: 50%;
        transform: translateX(-50%);
        background: rgba(0,0,0,0.8);
        color: white;
        padding: 10px 20px;
        border-radius: 5px;
        z-index: 9999;
        font-size: 14px;
    `;
    document.body.appendChild(toast);
    setTimeout(() => {
        toast.remove();
    }, 3000);
}

// ========== ДОПОМІЖНА ФУНКЦІЯ ДЛЯ КЛАСУ ФОЛЛЯ ==========
function getFolClass(val) {
    if (val === '' || val === null || val === undefined) return '';
    const num = parseFloat(val);
    if (isNaN(num)) return '';
    if (num >= 0 && num <= 20) return 'fol-range-0-20';
    if (num >= 21 && num <= 28) return 'fol-range-21-28';
    if (num >= 29 && num <= 38) return 'fol-range-29-38';
    if (num >= 39 && num <= 48) return 'fol-range-39-48';
    if (num >= 49 && num <= 65) return 'fol-range-49-65';
    if (num >= 66 && num <= 80) return 'fol-range-66-80';
    if (num >= 81 && num <= 100) return 'fol-range-81-100';
    return '';
}

// ========== ЗАВАНТАЖЕННЯ ДАНИХ ==========
async function loadData() {
    console.log('=== ИНИЦИАЛИЗАЦИЯ АТЛАСА ===');
    appStorage.migrateIfNeeded();

    let jsonData = [];
    try {
        // Service Worker отдаёт point.json из сети, а офлайн — из кеша.
        const response = await fetch('point.json', { cache: 'no-cache' });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const parsed = await response.json();
        if (Array.isArray(parsed)) jsonData = parsed;
    } catch (error) {
        console.error('Ошибка загрузки point.json', error);
    }

    if (jsonData.length === 0) {
        // Базы нет ни в сети, ни в кеше. Показываем то, что осталось от старых
        // версий, но ничего не сохраняем, чтобы не испортить правки.
        baseLoaded = false;
        let legacy = appStorage.loadAtlasData();
        if (!legacy.length) {
            try { legacy = JSON.parse(appStorage.getItem('atlas_data_backup_v1') || '[]'); } catch (e) { legacy = []; }
        }
        pathologiesData = Array.isArray(legacy) ? legacy : [];
        showToast('Не удалось загрузить базу точек (point.json)');
    } else {
        basePathologies = jsonData.filter(p => p && typeof p.name === 'string' && Array.isArray(p.point));
        baseLoaded = true;

        let overrides = appStorage.loadOverrides();
        if (!overrides) {
            const legacyRaw = appStorage.getItem('atlas_data');
            const legacy = appStorage.loadAtlasData();
            overrides = legacy.length ? migrateLegacyAtlasData(legacy, basePathologies) : emptyOverrides();
            if (legacyRaw) {
                // Старую полную копию сохраняем на всякий случай и больше не используем.
                appStorage.setItem('atlas_data_backup_v1', legacyRaw);
                appStorage.removeItem('atlas_data');
                console.log('Данные старого формата перенесены, копия: atlas_data_backup_v1');
            }
            appStorage.saveOverrides(overrides);
        }
        pathologiesData = applyOverrides(basePathologies, overrides);
    }

    sortPathologies();
    console.log('Патологий:', pathologiesData.length);

    afterDataChange();
    showPage('main');

    // ========== ВОССТАНОВЛЕНИЕ ПОСЛЕ ВОЗВРАТА ИЗ ВИЗУАЛИЗАТОРА ==========
    restoreReturnState();

    // Переход из «Световых озёр» по нижней панели: index.html#search и т. п.
    const hashPage = location.hash.slice(1);
    if (['search', 'history', 'nozod', 'foll', 'about'].includes(hashPage)) {
        document.getElementById(`nav-${hashPage}`)?.click();
    }
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
}

// ========== ВОССТАНОВЛЕНИЕ СОСТОЯНИЯ ПОСЛЕ ВИЗУАЛИЗАТОРА ==========
function restoreReturnState() {
    let state;
    try {
        const raw = sessionStorage.getItem('atlas_return');
        if (!raw) return;
        state = JSON.parse(raw);
        sessionStorage.removeItem('atlas_return');
    } catch (e) {
        sessionStorage.removeItem('atlas_return');
        return;
    }

    if (!state || state.page !== 'nozod') return;

    showPage('nozod');

    let tries = 0;
    const iv = setInterval(() => {
        tries++;
        const container = document.getElementById('nozodAccordion');
        if (container && container.children.length > 0) {
            clearInterval(iv);
            revealReturnedNozod(state);
        } else if (tries > 40) {
            clearInterval(iv);
            if (typeof state.scrollY === 'number') {
                window.scrollTo(0, state.scrollY);
            }
        }
    }, 100);
}

function revealReturnedNozod(state) {
    if (state.category) {
        const target = document.querySelector(state.category);
        if (target && window.bootstrap && window.bootstrap.Collapse) {
            const col = window.bootstrap.Collapse.getOrCreateInstance(target, { toggle: false });
            col.show();
        }
    }

    setTimeout(() => {
        if (state.name) {
            const allNames = document.querySelectorAll('.nozode-item .nozod-name');
            for (let i = 0; i < allNames.length; i++) {
                const el = allNames[i];
                if (el.textContent.indexOf(state.name) !== -1) {
                    const y = el.getBoundingClientRect().top + window.pageYOffset - 80;
                    window.scrollTo(0, y);
                    return;
                }
            }
        }
        if (typeof state.scrollY === 'number') {
            window.scrollTo(0, state.scrollY);
        }
    }, 200);
}

// ========== ІНШІ ФУНКЦІЇ ==========
function afterDataChange() {
    renderAccordion();
    applyMainFilter();
    fillPathologyDatalist();
    saveToLocalStorage();
}

function showPage(page) {
    const mainPage = document.getElementById('mainPage');
    const searchPage = document.getElementById('searchPage');
    const historyPage = document.getElementById('historyPage');
    const aboutPage = document.getElementById('aboutPage');
    const nozodPage = document.getElementById('nozodPage');
    if (!mainPage || !searchPage || !historyPage || !aboutPage) return;

    mainPage.style.display = 'none';
    searchPage.style.display = 'none';
    historyPage.style.display = 'none';
    aboutPage.style.display = 'none';
    if (nozodPage) nozodPage.style.display = 'none';
    const follPage = document.getElementById('follPage');
    if (follPage) follPage.style.display = 'none';
    document.body.classList.toggle('foll-open', page === 'foll');

    syncBottomTabs(page);

    if (page !== 'nozod' && window.Nozod && window.Nozod.stopAll) {
        window.Nozod.stopAll();
    }

    if (page === 'main') {
        updateMainPageGreeting();
        mainPage.style.display = 'block';
        currentPage = 'main';
    } else if (page === 'search') {
        searchPage.style.display = 'block';
        currentPage = 'search';
        renderPathologyCheckboxes();
    } else if (page === 'history') {
        historyPage.style.display = 'block';
        currentPage = 'history';
        renderHistoryPage();
    } else if (page === 'about') {
        aboutPage.style.display = 'block';
        currentPage = 'about';
        renderAboutSections();
        const versionEl = document.getElementById('appVersion');
        if (versionEl) versionEl.textContent = self.APP_VERSION || 'не определена';
    } else if (page === 'nozod') {
        if (nozodPage) nozodPage.style.display = 'block';
        currentPage = 'nozod';
        if (window.Nozod && window.Nozod.load) {
            window.Nozod.load();
        }
    } else if (page === 'foll') {
        if (follPage) follPage.style.display = 'block';
        currentPage = 'foll';
        window.Foll?.show();
    }
}

function initNavigation() {
    const navLinks = {
        home: document.getElementById('nav-home'),
        pathologies: document.getElementById('nav-pathologies'),
        points: document.getElementById('nav-points'),
        search: document.getElementById('nav-search'),
        about: document.getElementById('nav-about'),
        history: document.getElementById('nav-history'),
        nozod: document.getElementById('nav-nozod'),
        foll: document.getElementById('nav-foll'),
        vizar: document.getElementById('nav-vizar')
    };

    const collapseNavbar = () => {
        if (navbarCollapse && navbarCollapse.classList.contains('show')) {
            const bsCollapse = new bootstrap.Collapse(navbarCollapse, { toggle: false });
            bsCollapse.hide();
        }
    };

    if (navLinks.home) {
        navLinks.home.addEventListener('click', (e) => {
            e.preventDefault();
            setActiveNav('home');
            showPage('main');
            collapseNavbar();
        });
    }
    if (navLinks.search) {
        navLinks.search.addEventListener('click', (e) => {
            e.preventDefault();
            setActiveNav('search');
            showPage('search');
            collapseNavbar();
        });
    }
    if (navLinks.history) {
        navLinks.history.addEventListener('click', (e) => {
            e.preventDefault();
            setActiveNav('history');
            showPage('history');
            collapseNavbar();
        });
    }
    if (navLinks.pathologies) {
        navLinks.pathologies.addEventListener('click', (e) => {
            e.preventDefault();
            setActiveNav('pathologies');
            alert('Страница патологий в разработке');
            collapseNavbar();
        });
    }
    if (navLinks.points) {
        navLinks.points.addEventListener('click', (e) => {
            e.preventDefault();
            setActiveNav('points');
            alert('Страница точек в разработке');
            collapseNavbar();
        });
    }
    if (navLinks.about) {
        navLinks.about.addEventListener('click', (e) => {
            e.preventDefault();
            setActiveNav('about');
            showPage('about');
            collapseNavbar();
        });
    }
    if (navLinks.nozod) {
        navLinks.nozod.addEventListener('click', (e) => {
            e.preventDefault();
            setActiveNav('nozod');
            showPage('nozod');
            collapseNavbar();
        });
    }

    if (navLinks.foll) {
        navLinks.foll.addEventListener('click', (e) => {
            e.preventDefault();
            setActiveNav('foll');
            showPage('foll');
            collapseNavbar();
        });
    }

    if (navLinks.vizar) {
        navLinks.vizar.addEventListener('click', () => {
            collapseNavbar();
        });
    }
}

// ========== БЫСТРЫЙ ПОИСК НА ГЛАВНОЙ ==========
// Фильтрует патологии по названию и по точкам (код или название точки).
// Если совпали только точки, патология раскрывается автоматически.
function applyMainFilter() {
    const input = document.getElementById('mainSearchInput');
    if (!input || !pathologyAccordion) return;
    const q = input.value.trim().toLowerCase();
    let visibleCount = 0;

    pathologyAccordion.querySelectorAll('.accordion-item').forEach(item => {
        const collapseEl = item.querySelector('.accordion-collapse');
        const button = item.querySelector('.accordion-button');
        const points = item.querySelectorAll('.point-item');

        if (!q) {
            item.hidden = false;
            points.forEach(p => { p.hidden = false; });
            item.querySelectorAll('.area-group').forEach(g => { g.hidden = false; });
            if (collapseEl && collapseEl.dataset.autoOpen) {
                collapseEl.classList.remove('show');
                button?.classList.add('collapsed');
                delete collapseEl.dataset.autoOpen;
            }
            visibleCount++;
            return;
        }

        const nameMatch = (item.dataset.pathology || '').includes(q);
        let pointMatches = 0;
        points.forEach(p => {
            const m = (p.dataset.search || '').includes(q);
            if (m) pointMatches++;
            p.hidden = !(m || nameMatch);
        });
        item.querySelectorAll('.area-group').forEach(g => {
            g.hidden = !g.querySelector('.point-item:not([hidden])');
        });
        item.hidden = !(nameMatch || pointMatches);
        if (!item.hidden) visibleCount++;

        if (collapseEl) {
            if (pointMatches && !nameMatch) {
                if (!collapseEl.classList.contains('show')) {
                    collapseEl.classList.add('show');
                    button?.classList.remove('collapsed');
                    collapseEl.dataset.autoOpen = '1';
                }
            } else if (collapseEl.dataset.autoOpen) {
                collapseEl.classList.remove('show');
                button?.classList.add('collapsed');
                delete collapseEl.dataset.autoOpen;
            }
        }
    });

    // Разделы: прячем пустые, при поиске раскрываем найденные
    pathologyAccordion.querySelectorAll('.path-section').forEach(sec => {
        const col = sec.querySelector('.section-collapse');
        const header = sec.querySelector('.section-header');
        const hasVisible = !!sec.querySelector('.path-item:not([hidden])');
        sec.hidden = !hasVisible;
        if (q && hasVisible) {
            if (!col.classList.contains('show')) {
                col.classList.add('show');
                header.classList.remove('collapsed');
                header.setAttribute('aria-expanded', 'true');
                col.dataset.autoOpen = '1';
            }
        } else if (!q && col.dataset.autoOpen) {
            col.classList.remove('show');
            header.classList.add('collapsed');
            header.setAttribute('aria-expanded', 'false');
            delete col.dataset.autoOpen;
        }
    });

    let empty = document.getElementById('mainSearchEmpty');
    if (!empty) {
        empty = document.createElement('div');
        empty.id = 'mainSearchEmpty';
        empty.className = 'text-muted small p-2';
        empty.textContent = 'Ничего не найдено';
        pathologyAccordion.after(empty);
    }
    empty.hidden = visibleCount > 0;
}

document.getElementById('mainSearchInput')?.addEventListener('input', applyMainFilter);

// Нижняя панель вкладок на смартфоне повторяет пункты верхнего меню.
document.querySelectorAll('.bottom-tabs [data-nav]').forEach(btn => {
    btn.addEventListener('click', () => {
        const link = document.getElementById(`nav-${btn.dataset.nav}`);
        if (link) link.click();
        const main = document.querySelector('main');
        if (main) main.scrollTop = 0;
    });
});

function syncBottomTabs(page) {
    const id = page === 'main' ? 'home' : page;
    document.querySelectorAll('.bottom-tabs .bottom-tab[data-nav]').forEach(b => {
        b.classList.toggle('active', b.dataset.nav === id);
    });
}

function setActiveNav(activeId) {
    const navLinks = ['home', 'pathologies', 'points', 'search', 'about', 'history', 'nozod', 'foll', 'vizar'];
    navLinks.forEach(id => {
        const el = document.getElementById(`nav-${id}`);
        if (el) {
            if (id === activeId) {
                el.classList.add('active');
            } else {
                el.classList.remove('active');
            }
        }
    });
}

function fillPathologyDatalist() {
    const datalist = document.getElementById('pathologyList');
    if (!datalist) return;
    datalist.innerHTML = '';
    pathologiesData.forEach(p => {
        const option = document.createElement('option');
        option.value = p.name;
        datalist.appendChild(option);
    });
}

// ========== РАЗДЕЛЫ ГЛАВНОГО СПИСКА ==========
// Порядок = порядок показа. prefixes — сокращение в начале названия патологии («Кр - ...»).
const PATHOLOGY_SECTIONS = [
    { key: 'programs', title: 'Мои программы',              icon: 'star-fill',        color: '#b8901c' },
    { key: 'general',  title: 'Общеукрепляющие',            icon: 'shield-plus',      color: '#3f8a3f', prefixes: ['общеукрепляющие'] },
    { key: 'kr',       title: 'Кровеносная система',        icon: 'heart-pulse',      color: '#b5473f', prefixes: ['кр'] },
    { key: 'odyh',     title: 'Органы дыхания',             icon: 'lungs',            color: '#3a78ad', prefixes: ['одых'] },
    { key: 'op',       title: 'Органы пищеварения',         icon: 'capsule',          color: '#c27a26', prefixes: ['оп'] },
    { key: 'od',       title: 'Опорно-двигательный аппарат',icon: 'person-walking',   color: '#8a6638', prefixes: ['од'] },
    { key: 'ns',       title: 'Нервная система',            icon: 'lightning-charge', color: '#7552a3', prefixes: ['нс'] },
    { key: 'nevroz',   title: 'Неврозы',                    icon: 'moon-stars',       color: '#4f5aa6', prefixes: ['невроз'] },
    { key: 'ms',       title: 'Мочеполовая система',        icon: 'droplet',          color: '#2a8a84', prefixes: ['мс'] },
    { key: 'eyes',     title: 'Глаза',                      icon: 'eye',              color: '#2b87a8', prefixes: ['глаза'] },
    { key: 'lor',      title: 'ЛОР-органы',                 icon: 'ear',              color: '#a24f83', prefixes: ['лор'] },
    { key: 'mouth',    title: 'Полость рта',                icon: 'emoji-smile',      color: '#c0583c', prefixes: ['пр'] },
    { key: 'skin',     title: 'Заболевания кожи',           icon: 'bandaid',          color: '#9c7a2a', prefixes: ['зк'] },
    { key: 'diabet',   title: 'Диабет',                     icon: 'clipboard2-pulse', color: '#5f8a2a', prefixes: ['диабет'] },
    { key: 'foll',     title: 'Метод Фолля',                icon: 'hand-index',       color: '#4e7a5e', prefixes: ['фолль'] },
    { key: 'other',    title: 'Разное',                     icon: 'three-dots',       color: '#6f7a6f', prefixes: ['разные', 'разное'] }
];
const OPEN_SECTIONS_KEY = 'atlas_ledneva_open_sections';

// Раздел и короткое название (без сокращения) для патологии.
function classifyPathology(pathology) {
    if (isCustomPathology(pathology)) {
        const sec = pathology.section;
        if (sec && PATHOLOGY_SECTIONS.some(s => s.key === sec)) return { key: sec, short: pathology.name };
        if (sec && sec.startsWith('custom:')) return { key: sec, short: pathology.name };
        return { key: 'programs', short: pathology.name };
    }
    const name = String(pathology.name || '');
    const m = name.match(/^\s*([^\s\-–—][^\-–—]{0,14}?)\s*[-–—]\s*(.+)$/);
    if (m) {
        const prefix = m[1].trim().toLowerCase();
        const sec = PATHOLOGY_SECTIONS.find(s => s.prefixes && s.prefixes.includes(prefix));
        if (sec) {
            const short = m[2].trim().replace(/\.+$/, '');
            return { key: sec.key, short: short.charAt(0).toUpperCase() + short.slice(1) };
        }
    }
    if (/^общеукреп/i.test(name)) return { key: 'general', short: name.charAt(0).toUpperCase() + name.slice(1) };
    return { key: 'other', short: name };
}

// Свои разделы, заданные в программах («custom:Название»), — после «Мои программы»
const CUSTOM_SECTION_COLORS = ['#a0522d', '#2e7d6b', '#6a5acd', '#b5651d', '#3b7a9e', '#8b3a62'];
function customSectionTitle(key) { return String(key).slice('custom:'.length); }
function getAllSections() {
    const custom = [];
    pathologiesData.forEach(p => {
        const sec = p.section;
        if (sec && sec.startsWith('custom:') && isCustomPathology(p) && !custom.includes(sec)) custom.push(sec);
    });
    custom.sort((a, b) => customSectionTitle(a).localeCompare(customSectionTitle(b), 'ru'));
    const extra = custom.map((key, i) => ({
        key, title: customSectionTitle(key), icon: 'bookmark-star-fill',
        color: CUSTOM_SECTION_COLORS[i % CUSTOM_SECTION_COLORS.length], domId: `u${i}`
    }));
    const list = PATHOLOGY_SECTIONS.map(s => ({ ...s, domId: s.key }));
    list.splice(1, 0, ...extra);
    return list;
}

function getOpenSections() {
    try { return new Set(JSON.parse(localStorage.getItem(OPEN_SECTIONS_KEY) || '[]')); }
    catch (e) { return new Set(); }
}
function saveOpenSections(set) {
    try { localStorage.setItem(OPEN_SECTIONS_KEY, JSON.stringify([...set])); } catch (e) { /* ignore */ }
}

function renderAccordion() {
    if (!pathologyAccordion) return;
    pathologyAccordion.innerHTML = '';
    // Открыт только один раздел: при открытии другого предыдущий закрывается
    const openSections = new Set([...getOpenSections()].slice(-1));
    const sectionBodies = Object.create(null);
    const sectionCounts = Object.create(null);
    const groups = pathologiesData.map(p => classifyPathology(p));
    // Встроенный «Метод Фолля» целиком живёт на вкладке «Фолль», на главной его нет.
    // Свои программы, сохранённые в этот раздел, остаются видны.
    const isFollTab = p => !!window.Foll && window.Foll.isLegacy(p.name);
    groups.forEach((g, i) => { if (!isFollTab(pathologiesData[i])) sectionCounts[g.key] = (sectionCounts[g.key] || 0) + 1; });

    const allSections = getAllSections();
    const domIdByKey = {};
    allSections.forEach(sec => {
        if (!sectionCounts[sec.key]) return;
        domIdByKey[sec.key] = sec.domId;
        const isOpen = openSections.has(sec.key);
        const el = document.createElement('section');
        el.className = 'path-section';
        el.dataset.section = sec.domId;
        el.style.setProperty('--sec', sec.color);
        el.innerHTML = `
            <button class="section-header${isOpen ? '' : ' collapsed'}" type="button" data-bs-toggle="collapse" data-bs-target="#sec-${sec.domId}" aria-expanded="${isOpen}" aria-controls="sec-${sec.domId}">
                <span class="section-icon"><i class="bi bi-${sec.icon}"></i></span>
                <span class="section-title">${escapeHtml(sec.title)}</span>
                <span class="section-count">${sectionCounts[sec.key]}</span>
                <i class="bi bi-chevron-down section-chevron"></i>
            </button>
            <div id="sec-${sec.domId}" class="collapse section-collapse${isOpen ? ' show' : ''}" data-bs-parent="#pathologyAccordion">
                <div class="section-body" id="secbody-${sec.domId}"></div>
            </div>`;
        const col = el.querySelector('.section-collapse');
        col.addEventListener('shown.bs.collapse', (e) => {
            if (e.target !== col || col.dataset.autoOpen) return;
            saveOpenSections(new Set([sec.key]));
        });
        col.addEventListener('hidden.bs.collapse', (e) => {
            if (e.target !== col) return;
            delete col.dataset.autoOpen;
            const set = getOpenSections(); set.delete(sec.key); saveOpenSections(set);
        });
        pathologyAccordion.appendChild(el);
        sectionBodies[sec.key] = el.querySelector('.section-body');
    });

    pathologiesData.forEach((pathology, pathIdx) => {
        if (isFollTab(pathology)) return;
        const group = groups[pathIdx];
        const itemId = `collapse-${pathIdx}`;
        const headingId = `heading-${pathIdx}`;

        const pointsByArea = Object.create(null);
        pathology.point.forEach((point, pointIdx) => {
            let area = 'другое';
            if (point.dispersion && point.dispersion.includes(':')) {
                area = point.dispersion.split(':')[0].trim();
            }
            if (!pointsByArea[area]) pointsByArea[area] = [];
            pointsByArea[area].push({ point, pointIdx });
        });

        const isProgram = isCustomPathology(pathology);
        const sortedAreas = isProgram ? [] : Object.keys(pointsByArea).sort();
        let pointsHtml = '';
        if (isProgram) {
            // Своя программа: точки в заданном порядке, с номером и зоной
            pointsHtml += `<div class="area-group">`;
            pathology.point.forEach((point, pointIdx) => {
                const area = getShortArea(point.dispersion);
                pointsHtml += `
                    <div class="point-item" data-search="${escapeHtml(String(point.name).toLowerCase())}">
                        <span class="point-name" data-path-index="${pathIdx}" data-point-idx="${pointIdx}"><span class="program-num">${pointIdx + 1}.</span> ${escapeHtml(point.name)} <span class="text-muted small">${escapeHtml(area)}</span></span>
                        <i class="bi bi-pencil-square point-edit" data-path-index="${pathIdx}" data-point-idx="${pointIdx}"></i>
                    </div>
                `;
            });
            pointsHtml += `</div>`;
        }
        sortedAreas.forEach(area => {
            pointsHtml += `<div class="area-group"><div class="area-title">${escapeHtml(area)}</div>`;
            pointsByArea[area].forEach(({ point, pointIdx }) => {
                pointsHtml += `
                    <div class="point-item" data-search="${escapeHtml(String(point.name).toLowerCase())}">
                        <span class="point-name" data-path-index="${pathIdx}" data-point-idx="${pointIdx}">• ${escapeHtml(point.name)}</span>
                        <i class="bi bi-pencil-square point-edit" data-path-index="${pathIdx}" data-point-idx="${pointIdx}"></i>
                    </div>
                `;
            });
            pointsHtml += `</div>`;
        });

        const deleteBtn = document.createElement('i');
        deleteBtn.className = 'bi bi-trash delete-pathology';
        deleteBtn.title = 'Удалить';
        deleteBtn.setAttribute('role', 'button');
        deleteBtn.setAttribute('data-pathology-name', pathology.name);
        // === ИЗМЕНЕНО: async + await showConfirm ===
        deleteBtn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const ok = await showConfirm(`Удалить патологию "${pathology.name}" и все её точки?`);
            if (ok) {
                const index = pathologiesData.findIndex(p => p.name === pathology.name);
                if (index !== -1) {
                    pathologiesData.splice(index, 1);
                    afterDataChange();
                }
            }
        });

        const accordionItem = document.createElement('div');
        accordionItem.className = 'accordion-item path-item';
        accordionItem.dataset.pathology = pathology.name.toLowerCase();
        accordionItem.innerHTML = `
            <h2 class="accordion-header path-header" id="${headingId}">
                <button class="accordion-button collapsed" type="button" data-bs-toggle="collapse" data-bs-target="#${itemId}" aria-expanded="false" aria-controls="${itemId}" title="${escapeHtml(pathology.name)}">
                    <span class="path-title">${escapeHtml(group.short)}</span>
                    <span class="path-count">${pathology.point.length}</span>
                </button>
                <span class="path-actions"></span>
            </h2>
            <div id="${itemId}" class="accordion-collapse collapse" aria-labelledby="${headingId}" data-bs-parent="#secbody-${domIdByKey[group.key]}">
                <div class="accordion-body">${pointsHtml}</div>
            </div>
        `;

        const actions = accordionItem.querySelector('.path-actions');
        if (isProgram) {
            const editBtn = document.createElement('i');
            editBtn.className = 'bi bi-pencil-square edit-program';
            editBtn.title = 'Изменить программу';
            editBtn.setAttribute('role', 'button');
            editBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                openProgramModal(pathology.name);
            });
            actions.appendChild(editBtn);
        } else {
            actions.appendChild(Object.assign(document.createElement('span'), { className: 'action-spacer' }));
        }
        actions.appendChild(deleteBtn);

        sectionBodies[group.key].appendChild(accordionItem);
    });

    document.querySelectorAll('.point-name').forEach(el => {
        el.addEventListener('click', (e) => {
            const pathIdx = parseInt(el.dataset.pathIndex);
            const pointIdx = parseInt(el.dataset.pointIdx);
            const pathology = pathologiesData[pathIdx];
            const point = pathology.point[pointIdx];
            showPointCard(pathology, point);
        });
    });

    document.querySelectorAll('.point-edit').forEach(el => {
        el.addEventListener('click', (e) => {
            e.stopPropagation();
            const pathIdx = parseInt(el.dataset.pathIndex);
            const pointIdx = parseInt(el.dataset.pointIdx);
            const pathology = pathologiesData[pathIdx];
            const point = pathology.point[pointIdx];
            openEditModal(pathology, pointIdx, point);
        });
    });
}

// ========== ЗБЕРЕЖЕННЯ ПОКАЗАНЬ З МОДАЛЬНОГО ВІКНА ==========
function handleSaveMeasurement(pathology, point, checkBtn) {
    let currentActive = getActiveUser();

    if (!currentActive) {
        const name = prompt('Введите ваше имя для добавления в историю:');
        if (!name || name.trim() === '') return;
        const newUser = addUser(name.trim());
        if (newUser) {
            currentActive = newUser;
            alert(`Здравствуй, ${newUser.name}! Теперь ты активный пользователь.`);
        } else {
            return;
        }
    }

    const elediyaInput = document.getElementById('modalElediyaInput');
    const folLeftInput = document.getElementById('modalFolLeftInput');
    const folRightInput = document.getElementById('modalFolRightInput');

    const elediyaVal = elediyaInput?.value.trim() || '';
    const folLeftVal = folLeftInput?.value.trim() || '';
    const folRightVal = folRightInput?.value.trim() || '';

    const hasMeasurements = elediyaVal !== '' || folLeftVal !== '' || folRightVal !== '';

    const measurements = {
        elediya: elediyaVal !== '' ? parseFloat(elediyaVal) : null,
        folLeft: folLeftVal !== '' ? parseFloat(folLeftVal) : null,
        folRight: folRightVal !== '' ? parseFloat(folRightVal) : null,
        saved: hasMeasurements
    };

    const oneHour = 60 * 60 * 1000;
    const last = getLastRecordTime(point.name, pathology.name, currentActive.id);
    const now = Date.now();

    if (last && (now - last) < oneHour) {
        if (hasMeasurements) {
            const history = loadHistory();
            const matching = history.records.filter(r =>
                r.userId === currentActive.id &&
                r.pointName === point.name &&
                r.pathologyName === pathology.name
            ).sort((a, b) => b.timestamp - a.timestamp);
            if (matching.length > 0) {
                matching[0].measurements = measurements;
                saveHistory(history);
                alert('Показания обновлены');
            }
        } else {
            alert('Эта точка уже была добавлена в течение последнего часа. Введите показания приборов для обновления.');
        }
        return;
    }

    const newRecord = addRecord({
        pointName: point.name,
        pathologyName: pathology.name,
        dispersion: point.dispersion
    });

    if (newRecord) {
        if (hasMeasurements) {
            const history = loadHistory();
            const rec = history.records.find(r => r.id === newRecord.id);
            if (rec) {
                rec.measurements = measurements;
                saveHistory(history);
            }
        }
        if (checkBtn) checkBtn.style.color = 'rgba(40, 167, 69, 1)';
        alert(hasMeasurements ? 'Точка и показания добавлены в историю' : 'Точка добавлена в историю');
    }
}

// ========== КАРТКА ТОЧКИ ==========
function showPointCard(pathology, point) {
    // Раздел «Метод Фолля» живёт на вкладке «Фолль»: там рисунок, описание и показания
    if (window.Foll && window.Foll.isLegacy(pathology?.name)) {
        window.Foll.open(point.name);
        return;
    }
    const titleEl = document.getElementById('viewPointTitle');
    const dispEl = document.getElementById('viewDispersion');
    const descEl = document.getElementById('viewDescription');
    if (!titleEl || !dispEl || !descEl) return;
    titleEl.textContent = point.name;
    dispEl.textContent = point.dispersion;
    descEl.textContent = point.description || '—';

    let images = [];
    if (point.images && Array.isArray(point.images) && point.images.length > 0) {
        images = point.images;
    } else if (point.images && typeof point.images === 'string') {
        images = point.images.split(',').map(s => s.trim());
    } else if (pathology.links && pathology.links.length > 0) {
        images = pathology.links;
    }

    const carouselContainer = document.getElementById('carouselContainer');
    const carouselInner = document.getElementById('carouselInner');
    const prevBtn = document.querySelector('.carousel-control-prev');
    const nextBtn = document.querySelector('.carousel-control-next');

    if (!carouselContainer || !carouselInner || !prevBtn || !nextBtn) return;

    if (images.length === 0) {
        carouselContainer.style.display = 'none';
    } else {
        carouselContainer.style.display = 'block';
        carouselInner.innerHTML = '';
        images.forEach((src, idx) => {
            const activeClass = idx === 0 ? 'active' : '';
            const slide = document.createElement('div');
            slide.className = `carousel-item ${activeClass}`;
            const img = document.createElement('img');
            img.className = 'd-block w-100';
            img.alt = 'Фото точки';
            img.src = src;
            // Файла нет (или он не скачался офлайн) — показываем понятную заглушку.
            img.addEventListener('error', () => {
                const ph = document.createElement('div');
                ph.className = 'img-missing d-flex align-items-center justify-content-center text-muted';
                ph.style.cssText = 'min-height:180px;background:var(--surface-2);border-radius:6px;font-size:0.9rem;';
                ph.textContent = 'Фото пока нет';
                img.replaceWith(ph);
            }, { once: true });
            slide.appendChild(img);
            carouselInner.appendChild(slide);
        });

        if (images.length <= 1) {
            prevBtn.style.display = 'none';
            nextBtn.style.display = 'none';
        } else {
            prevBtn.style.display = '';
            nextBtn.style.display = '';

            // Свайп обрабатывает сам Bootstrap. Раньше здесь при каждом открытии
            // карточки добавлялись новые обработчики, и один свайп листал
            // несколько фото. Экземпляр создаётся один раз и переиспользуется.
            const carousel = document.getElementById('pointCarousel');
            if (carousel && window.bootstrap && bootstrap.Carousel) {
                bootstrap.Carousel.getOrCreateInstance(carousel, { interval: false, ride: false, touch: true });
            }
        }
    }

    // ========== СЕКЦІЯ ПОКАЗАНЬ ПРИБОРІВ У МОДАЛЬНОМУ ВІКНІ ==========
    const oldMeasurementSection = document.getElementById('modalMeasurementSection');
    if (oldMeasurementSection) oldMeasurementSection.remove();

    const modalBody = document.querySelector('#viewPointModal .modal-body');
    if (modalBody) {
        const activeUser = getActiveUser();
        let recentRecord = null;

        // Ищем запись ТОЛЬКО текущего активного пользователя за СЕГОДНЯ.
        // У каждого аккаунта — своя история, чужие записи не подставляются.
        if (activeUser) {
            const history = loadHistory();
            const todayStr = new Date().toLocaleDateString('ru-RU');
            const matching = history.records.filter(r => {
                if (r.userId !== activeUser.id) return false;
                if (r.pointName !== point.name) return false;
                if (r.pathologyName !== pathology.name) return false;
                return new Date(r.timestamp).toLocaleDateString('ru-RU') === todayStr;
            }).sort((a, b) => b.timestamp - a.timestamp);
            if (matching.length > 0) {
                recentRecord = matching[0];
            }
        }

        const savedElediya = recentRecord?.measurements?.elediya ?? '';
        const savedFolLeft = recentRecord?.measurements?.folLeft ?? '';
        const savedFolRight = recentRecord?.measurements?.folRight ?? '';

        const measurementSection = document.createElement('div');
        measurementSection.id = 'modalMeasurementSection';
        measurementSection.className = 'mt-3 p-2 border rounded';
        measurementSection.style.background = 'var(--surface-2)';

        let hint;
        if (!activeUser) {
            hint = 'Нет активного пользователя. Нажмите ✓ на фото — попросим ввести имя.';
        } else if (recentRecord) {
            hint = `Запись за сегодня существует — можно обновить показания (${activeUser.name}).`;
        } else {
            hint = `Введите значения и нажмите ✓ на фото (или кнопку «Записать»). Пользователь: ${activeUser.name}.`;
        }

        measurementSection.innerHTML = `
            <strong>Показания приборов:</strong>
            <div class="d-flex flex-wrap gap-2 mt-2 align-items-center">
                <div class="input-group input-group-sm w-100">
                    <span class="input-group-text">Эледия</span>
                    <input type="number" class="form-control" id="modalElediyaInput" placeholder="" value="${escapeHtml(savedElediya)}">
                </div>
                <div class="input-group input-group-sm flex-grow-1" style="min-width: 100px;">
                    <span class="input-group-text">Фолль Л</span>
                    <input type="number" class="form-control" id="modalFolLeftInput" placeholder="" value="${escapeHtml(savedFolLeft)}">
                </div>
                <div class="input-group input-group-sm flex-grow-1" style="min-width: 100px;">
                    <span class="input-group-text">Фолль П</span>
                    <input type="number" class="form-control" id="modalFolRightInput" placeholder="" value="${escapeHtml(savedFolRight)}">
                </div>
            </div>
            <button class="btn btn-sm btn-success mt-2 w-100" id="modalSaveMeasurementBtn">
                <i class="bi bi-check-circle"></i> Записать
            </button>
            <small class="text-muted d-block mt-1">${escapeHtml(hint)}</small>
        `;
        modalBody.appendChild(measurementSection);

        const saveBtn = document.getElementById('modalSaveMeasurementBtn');
        if (saveBtn) {
            saveBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                e.preventDefault();
                const checkBtn = document.getElementById('pointCheckButton');
                handleSaveMeasurement(pathology, point, checkBtn);
            });
        }
    }

    // ========== ЧЕКБОКС НА ФОТО ==========
    const oldCheck = document.getElementById('pointCheckButton');
    if (oldCheck) oldCheck.remove();

    if (carouselContainer.style.display !== 'none') {
        const checkBtn = document.createElement('div');
        checkBtn.id = 'pointCheckButton';
        checkBtn.style.cssText = `
            position: absolute;
            bottom: 10px;
            right: 10px;
            z-index: 10;
            cursor: pointer;
            font-size: 2.5rem;
            line-height: 1;
            color: rgba(40, 167, 69, 0.3);
            transition: color 0.2s;
            background: rgba(255,255,255,0.7);
            border-radius: 50%;
            width: 50px;
            height: 50px;
            display: flex;
            align-items: center;
            justify-content: center;
        `;
        checkBtn.innerHTML = '<i class="bi bi-check-circle-fill"></i>';

        // === Галочка активна, если у ТЕКУЩЕГО пользователя есть запись за СЕГОДНЯ ===
        const activeUser = getActiveUser();
        let isFresh = false;
        if (activeUser) {
            const lastTime = getLastRecordTime(point.name, pathology.name, activeUser.id);
            if (lastTime) {
                const lastDateStr = new Date(lastTime).toLocaleDateString('ru-RU');
                const todayStr = new Date().toLocaleDateString('ru-RU');
                isFresh = lastDateStr === todayStr;
            }
        }
        checkBtn.style.color = isFresh ? 'rgba(40, 167, 69, 1)' : 'rgba(40, 167, 69, 0.3)';

        checkBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            e.preventDefault();
            handleSaveMeasurement(pathology, point, checkBtn);
        });

        const pointCarousel = document.getElementById('pointCarousel');
        if (pointCarousel) {
            pointCarousel.style.position = 'relative';
            pointCarousel.appendChild(checkBtn);
        }
    }
    viewPointModal.show();
}

function openEditModal(pathology, pointIdx, point) {
    const fields = {
        pointPathology: pathology.name,
        pointName: point.name,
        pointDispersion: point.dispersion,
        pointDescription: point.description || '',
        pointImages: point.images ? point.images.join(', ') : '',
        editPathology: pathology.name,
        editIndex: pointIdx
    };
    for (let [id, value] of Object.entries(fields)) {
        const el = document.getElementById(id);
        if (el) el.value = value;
    }
    document.getElementById('pointModalLabel').textContent = 'Редактировать точку';
    currentEditPathology = pathology;
    currentEditIndex = pointIdx;
    pointModal.show();
}

function openAddModal() {
    const ids = ['pointPathology', 'pointName', 'pointDispersion', 'pointDescription', 'pointImages', 'editPathology', 'editIndex'];
    ids.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    document.getElementById('pointModalLabel').textContent = 'Добавить точку';
    currentEditPathology = null;
    currentEditIndex = -1;
    pointModal.show();
}

document.getElementById('btn-add-point')?.addEventListener('click', openAddModal);

document.getElementById('savePointBtn')?.addEventListener('click', () => {
    const pathologyInputRaw = document.getElementById('pointPathology')?.value.trim();
    let pointNameRaw = document.getElementById('pointName')?.value.trim();
    const dispersion = document.getElementById('pointDispersion')?.value.trim();
    const description = document.getElementById('pointDescription')?.value.trim();
    const imagesInput = document.getElementById('pointImages')?.value.trim();
    const editPathologyEl = document.getElementById('editPathology');
    const editIndexEl = document.getElementById('editIndex');

    if (!pathologyInputRaw || !pointNameRaw || !dispersion) {
        alert('Заполните обязательные поля');
        return;
    }

    const editPathologyName = editPathologyEl?.value;
    const editIdx = parseInt(editIndexEl?.value);
    const isEditing = editPathologyName && !isNaN(editIdx) && editIdx >= 0;

    const LOCALE_SUFFIX = '_Locale';

    // === Приставка _Locale для НОВОЙ точки ===
    // Если это не редактирование и имя ещё не содержит суффикс — добавляем.
    // Так пользовательская точка никогда не совпадёт по имени с базовой
    // из point.json, и merge в loadData() её не перезапишет.
    let pointName = pointNameRaw;
    if (!isEditing && !pointName.endsWith(LOCALE_SUFFIX)) {
        pointName = pointName + LOCALE_SUFFIX;
    }

    // === Приставка _Locale для НОВОЙ патологии ===
    // Патология считается «новой», если её нет в текущем pathologiesData.
    // (Т.е. она не пришла из point.json и не была создана ранее.)
    let pathologyInput = pathologyInputRaw;
    const existingPathology = pathologiesData.find(p => p.name === pathologyInputRaw);
    if (!existingPathology && !pathologyInput.endsWith(LOCALE_SUFFIX)) {
        pathologyInput = pathologyInput + LOCALE_SUFFIX;
    }

    let images = [];
    if (imagesInput) {
        images = imagesInput.split(',').map(s => s.trim()).filter(s => s);
    }

    const newPoint = { name: pointName, dispersion, description, images };

    if (isEditing) {
        const oldPathology = pathologiesData.find(p => p.name === editPathologyName);
        if (oldPathology) {
            if (oldPathology.name === pathologyInput) {
                oldPathology.point[editIdx] = newPoint;
            } else {
                oldPathology.point.splice(editIdx, 1);
                let newPathology = pathologiesData.find(p => p.name === pathologyInput);
                if (!newPathology) {
                    newPathology = { name: pathologyInput, links: [], point: [] };
                    pathologiesData.push(newPathology);
                }
                newPathology.point.push(newPoint);
            }
        }
    } else {
        let pathology = pathologiesData.find(p => p.name === pathologyInput);
        if (!pathology) {
            pathology = { name: pathologyInput, links: [], point: [] };
            pathologiesData.push(pathology);
        }
        pathology.point.push(newPoint);
    }

    sortPathologies();
    afterDataChange();
    pointModal.hide();
});

// ========== ДОПОМІЖНІ ФУНКЦІЇ ==========
function isValidImageUrl(str) {
    if (!str || typeof str !== 'string') return false;
    const trimmed = str.trim();
    if (trimmed === '') return false;
    return trimmed.includes('/') ||
           trimmed.includes('http') ||
           trimmed.includes('.jpg') ||
           trimmed.includes('.png') ||
           trimmed.includes('.jpeg') ||
           trimmed.includes('.gif') ||
           trimmed.includes('.webp') ||
           trimmed.startsWith('data:image');
}

function hasValidImages(images) {
    if (!images || !Array.isArray(images)) return false;
    return images.some(img => isValidImageUrl(img));
}

function areImagesEqual(images1, images2) {
    if (!images1 && !images2) return true;
    if (!images1 || !images2) return false;
    const sorted1 = [...images1].sort();
    const sorted2 = [...images2].sort();
    return JSON.stringify(sorted1) === JSON.stringify(sorted2);
}

// ========== ЕКСПОРТ ==========
document.getElementById('btn-export-csv')?.addEventListener('click', () => {
    try {
        const LOCALE_SUFFIX = '_Locale';
        const isLocaleEntry = (name) =>
            typeof name === 'string' && name.endsWith(LOCALE_SUFFIX);

        // --- Точки пользователя ---
        const userPoints = [];
        pathologiesData.forEach(pathology => {
            const wholePathology = isCustomPathology(pathology);
            pathology.point.forEach(point => {
                if (wholePathology || isLocaleEntry(point.name)) {
                    userPoints.push({ pathology: pathology.name, point });
                }
            });
        });

        // --- Нозоды пользователя ---
        let userNozodes = [];
        try {
            const raw = localStorage.getItem('atlas_ledneva_user_nozodes');
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) {
                    userNozodes = parsed.filter(r => r && isLocaleEntry(r.name));
                }
            }
        } catch (e) { console.warn('Не удалось прочитать пользовательские нозоды:', e); }

        if (userPoints.length === 0 && userNozodes.length === 0) {
            alert(
                'Нет созданных вами записей о точках или нозодах.\n\n' +
                'Экспортируются только созданные вами записи — чтобы ими ' +
                'можно было поделиться или перенести на другое устройство.\n\n' +
                'Базовые точки и нозоды уже вшиты в программу и в экспорт не попадают.'
            );
            return;
        }

        const escapeCSV = (str) => {
            if (str === undefined || str === null) return '';
            // «=», «+», «@» в начале Excel принял бы за формулу — ставим апостроф (импорт его убирает)
            const s = String(str).replace(/^(?=[=+@\t]|-[^\s\d])/, "'");
            if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
                return '"' + s.replace(/"/g, '""') + '"';
            }
            return s;
        };

        const rows = [[
            'Тип','Патология','Название','Расположение','Описание','Фото',
            'Частоты','Функция','Категория','Источник'
        ]];

        // Точки
        userPoints.forEach(({ pathology, point }) => {
            let images = '';
            if (Array.isArray(point.images)) {
                images = point.images.filter(img => isValidImageUrl(img)).join(';');
            }
            rows.push([
                'Точка',
                escapeCSV(pathology),
                escapeCSV(point.name),
                escapeCSV(point.dispersion),
                escapeCSV(point.description || ''),
                escapeCSV(images),
                '', '', '', ''
            ]);
        });

        // Нозоды
        userNozodes.forEach(n => {
            const freqs = Array.isArray(n.frequencies)
                ? n.frequencies.join(';')
                : String(n.frequencies || '');
            rows.push([
                'Нозод',
                '',
                escapeCSV(n.name),
                '',
                escapeCSV(n.description || ''),
                '',
                escapeCSV(freqs),
                escapeCSV(n.function || ''),
                escapeCSV(n.category || 'other'),
                escapeCSV(n.source || 'CALF')
            ]);
        });

        if (rows.length < 2) {
            alert('Нет данных для экспорта: все записи отфильтрованы.');
            return;
        }

        const csvContent = rows.map(row => row.join(',')).join('\n');
        const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });

        const now = new Date();
        const dateStr = now.toISOString().slice(0, 19).replace(/:/g, '-').replace('T', '_');
        const fileName = `atlasLed_${appStorage.appName}_${dateStr}.csv`;

        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(link.href);

        showToast(`Экспортировано: ${userPoints.length} точек, ${userNozodes.length} нозодов`);
    } catch (error) {
        console.error('Ошибка экспорта:', error);
        alert('Ошибка при экспорте данных');
    }
});

// Пользовательские нозоды из CSV: добавляются или обновляются по имени
// в том же хранилище, что использует вкладка «Нозод».
async function importUserNozodes(rows) {
    const KEY = 'atlas_ledneva_user_nozodes';
    const SUFFIX = '_Locale';
    let list = [];
    try {
        const parsed = JSON.parse(localStorage.getItem(KEY) || '[]');
        if (Array.isArray(parsed)) list = parsed;
    } catch (e) { list = []; }

    let added = 0, updated = 0, skipped = 0;
    const prepared = [];
    rows.forEach(r => {
        let name = (r.name || '').trim();
        const freqs = String(r.frequencies || '').split(/[;,]/).map(x => parseFloat(x.trim())).filter(n => isFinite(n) && n > 0);
        if (!name || freqs.length === 0) { skipped++; return; }
        if (!name.endsWith(SUFFIX)) name += SUFFIX;
        prepared.push({
            name,
            frequencies: freqs.join('; '),
            description: r.description || '',
            function: r.function || '',
            category: r.category || 'other',
            source: r.source || 'CALF',
            _userAdded: true
        });
    });
    if (prepared.length === 0) return;

    prepared.forEach(n => {
        const idx = list.findIndex(x => x && x.name === n.name);
        if (idx === -1) { list.push(n); added++; }
        else if (JSON.stringify(list[idx]) !== JSON.stringify(n)) { list[idx] = n; updated++; }
    });
    if (added === 0 && updated === 0) {
        showToast('Нозоды из файла уже есть');
        return;
    }
    const ok = await showConfirm(`Нозоды в CSV:\n- новых: ${added}\n- обновлённых: ${updated}` +
        (skipped ? `\n- пропущено (нет имени или частот): ${skipped}` : '') + `\n\nИмпортировать нозоды?`);
    if (!ok) return;
    try {
        localStorage.setItem(KEY, JSON.stringify(list));
    } catch (e) {
        alert('Не удалось сохранить нозоды (хранилище браузера переполнено?)');
        return;
    }
    if (window.Nozod && typeof window.Nozod.reloadLocal === 'function') {
        try { window.Nozod.reloadLocal(); } catch (e) { /* вкладка ещё не открыта */ }
    }
    showToast(`Нозоды: добавлено ${added}, обновлено ${updated}`);
}

// ========== ІМПОРТ ==========
document.getElementById('btn-import-csv')?.addEventListener('click', () => {
    document.getElementById('import-file')?.click();
});

document.getElementById('import-file')?.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > LIMITS.importBytes) {
        alert('Файл слишком большой: импорт принимает до 20 МБ.');
        e.target.value = '';
        return;
    }

    const reader = new FileReader();
    // === ИЗМЕНЕНО: async, чтобы можно было использовать await showConfirm ===
    reader.onload = async (e) => {
        const text = e.target.result;
        const cleanText = text.replace(/^\uFEFF/, '');

        const rows = [];
        let currentRow = [];
        let currentCell = '';
        let inQuotes = false;

        for (let i = 0; i < cleanText.length; i++) {
            const char = cleanText[i];
            const nextChar = cleanText[i + 1];

            if (char === '"') {
                if (inQuotes && nextChar === '"') {
                    currentCell += '"';
                    i++;
                } else {
                    inQuotes = !inQuotes;
                }
            } else if (char === ',' && !inQuotes) {
                currentRow.push(currentCell);
                currentCell = '';
            } else if (char === '\r' && !inQuotes) {
                continue;
            } else if (char === '\n' && !inQuotes) {
                currentRow.push(currentCell);
                rows.push(currentRow);
                currentRow = [];
                currentCell = '';
            } else {
                currentCell += char;
            }
        }
        if (currentCell !== '' || currentRow.length > 0) {
            currentRow.push(currentCell);
            rows.push(currentRow);
        }

        if (rows.length === 0) {
            alert('Файл пустой');
            return;
        }

        const header = rows[0];

        // Поддерживаются два формата:
        //  • текущий экспорт: Тип, Патология, Название, Расположение, Описание, Фото,
        //    Частоты, Функция, Категория, Источник (точки и нозоды в одном файле);
        //  • старый: Патология, Название точки, Расположение, Описание, Ссылки на фото.
        const headerCells = (header || []).map(h => String(h || '').trim().toLowerCase());
        const isTyped = headerCells[0] === 'тип' && headerCells[1] && headerCells[1].includes('патология');
        const isLegacy = headerCells[0] && headerCells[0].includes('патология');

        if (!header || header.length < 4 || (!isTyped && !isLegacy)) {
            alert('Неправильный формат CSV-файла. Ожидается файл, созданный кнопкой экспорта, или столбцы: Патология, Название точки, Расположение, Описание, Ссылки на фото');
            return;
        }

        const off = isTyped ? 1 : 0;
        const pathIdx = 0 + off;
        const pointIdx = 1 + off;
        const dispIdx = 2 + off;
        const descIdx = 3 + off;
        const imgIdx = 4 + off;

        let addedCount = 0;
        let updatedCount = 0;
        let skippedCount = 0;
        let imagesAddedCount = 0;
        let imagesSkippedCount = 0;
        const nozodRows = [];

        const originalData = JSON.parse(JSON.stringify(pathologiesData));

        for (let i = 1; i < rows.length; i++) {
            const row = rows[i].map(c => c.replace(/^'(?=[=+@\t]|-[^\s\d])/, ''));
            if (row.length === 0 || (row.length === 1 && row[0].trim() === '')) continue;

            if (isTyped) {
                const type = (row[0] || '').trim().toLowerCase();
                if (type === 'нозод') {
                    nozodRows.push({
                        name: (row[2] || '').trim(),
                        description: (row[4] || '').trim(),
                        frequencies: (row[6] || '').trim(),
                        function: (row[7] || '').trim(),
                        category: (row[8] || '').trim() || 'other',
                        source: (row[9] || '').trim() || 'CALF'
                    });
                    continue;
                }
                if (type !== 'точка') {
                    skippedCount++;
                    continue;
                }
            }

            const pathologyName = (row[pathIdx] || '').trim();
            const pointName = (row[pointIdx] || '').trim();
            const dispersion = (row[dispIdx] || '').trim();
            const description = (row[descIdx] || '').trim();
            const imagesStr = row.length > imgIdx ? (row[imgIdx] || '').trim() : '';

            if (!pathologyName || !pointName) {
                skippedCount++;
                continue;
            }

            let newImages = [];
            if (imagesStr) {
                let rawImages = [];
                if (imagesStr.includes(';')) {
                    rawImages = imagesStr.split(';');
                } else if (imagesStr.includes(',')) {
                    rawImages = imagesStr.split(',');
                } else {
                    rawImages = [imagesStr];
                }
                newImages = rawImages.map(s => s.trim()).filter(img => isValidImageUrl(img));
            }

            let pathology = pathologiesData.find(p => p.name === pathologyName);

            if (!pathology) {
                pathology = { name: pathologyName, links: [], point: [] };
                pathologiesData.push(pathology);
                addedCount++;
            }

            const existingPoint = pathology.point.find(p => p.name === pointName);

            if (existingPoint) {
                let needsUpdate = false;
                let changes = [];

                if (description && description.length > 0) {
                    const currentDesc = existingPoint.description || '';
                    if (currentDesc === '' || (description.length > currentDesc.length && currentDesc.length < 10)) {
                        existingPoint.description = description;
                        needsUpdate = true;
                        changes.push('описание');
                    }
                }

                if (dispersion && dispersion.length > 0) {
                    const currentDisp = existingPoint.dispersion || '';
                    if (currentDisp === '' || (dispersion.length > currentDisp.length && currentDisp.length < 10)) {
                        existingPoint.dispersion = dispersion;
                        needsUpdate = true;
                        changes.push('расположение');
                    }
                }

                const currentImages = existingPoint.images || [];
                const hasCurrentValidImages = hasValidImages(currentImages);
                const hasNewValidImages = newImages.length > 0;

                if (hasNewValidImages) {
                    if (!hasCurrentValidImages) {
                        existingPoint.images = newImages;
                        needsUpdate = true;
                        imagesAddedCount++;
                        changes.push(`фото (добавлено ${newImages.length})`);
                    }
                    else if (!areImagesEqual(currentImages, newImages)) {
                        // === ИЗМЕНЕНО: await showConfirm ===
                        const updateChoice = await showConfirm(
                            `Точка "${pointName}" уже имеет фото:\n${currentImages.join('\n')}\n\n` +
                            `Заменить на фото из CSV?\n${newImages.join('\n')}\n\n` +
                            `OK — заменить, Отмена — сохранить текущие`
                        );

                        if (updateChoice) {
                            existingPoint.images = newImages;
                            needsUpdate = true;
                            imagesAddedCount++;
                            changes.push(`фото (заменено на ${newImages.length})`);
                        } else {
                            imagesSkippedCount++;
                            changes.push(`фото (сохранены текущие)`);
                        }
                    }
                }

                if (needsUpdate) {
                    updatedCount++;
                }
            } else {
                pathology.point.push({
                    name: pointName,
                    dispersion: dispersion,
                    description: description || '',
                    images: newImages
                });
                addedCount++;
                if (newImages.length > 0) {
                    imagesAddedCount++;
                }
            }
        }

        if (nozodRows.length > 0) {
            await importUserNozodes(nozodRows);
        }

        if (addedCount > 0 || updatedCount > 0) {
            const hasChanges = JSON.stringify(originalData) !== JSON.stringify(pathologiesData);

            if (hasChanges) {
                let confirmMessage = `Найдены новые данные в CSV:\n`;
                confirmMessage += `- Добавлено точек: ${addedCount}\n`;
                confirmMessage += `- Обновлено точек: ${updatedCount}\n`;
                if (imagesAddedCount > 0) {
                    confirmMessage += `- Добавлено/обновлено фото: ${imagesAddedCount}\n`;
                }
                if (imagesSkippedCount > 0) {
                    confirmMessage += `- Сохранено существующих фото: ${imagesSkippedCount}\n`;
                }
                if (skippedCount > 0) {
                    confirmMessage += `- Пропущено строк: ${skippedCount}\n`;
                }
                confirmMessage += `\nПродолжить импорт?`;

                // === ИЗМЕНЕНО: await showConfirm ===
                const proceed = await showConfirm(confirmMessage);

                if (proceed) {
                    sortPathologies();
                    pathologiesData.forEach(pathology => {
                        pathology.point.sort((a, b) => a.name.localeCompare(b.name));
                    });

                    afterDataChange();

                    let message = `Импорт завершён: добавлено ${addedCount} точек, обновлено ${updatedCount} точек`;
                    if (imagesAddedCount > 0) message += `, фото: ${imagesAddedCount}`;
                    if (imagesSkippedCount > 0) message += `, сохранено фото: ${imagesSkippedCount}`;
                    if (skippedCount > 0) message += `, пропущено: ${skippedCount}`;
                    showToast(message);

                    if (currentPage === 'search') {
                        renderPathologyCheckboxes();
                    } else if (currentPage === 'main') {
                        renderAccordion();
                    }
                } else {
                    pathologiesData = originalData;
                    showToast('Импорт отменён');
                }
            } else {
                showToast('Нет новых точек для импорта');
            }
        } else {
            showToast('Нет новых точек для импорта');
        }
    };

    reader.onerror = () => {
        alert('Ошибка чтения файла');
    };

    reader.readAsText(file, 'UTF-8');
    e.target.value = '';
});

function renderPathologyCheckboxes() {
    const container = document.getElementById('pathologyCheckboxList');
    if (!container) return;
    container.innerHTML = '';
    pathologiesData.forEach((pathology, idx) => {
        const safeId = `chk-${idx}`;
        const div = document.createElement('div');
        div.className = 'form-check';
        div.innerHTML = `
            <input class="form-check-input" type="checkbox" value="${escapeHtml(pathology.name)}" id="${safeId}">
            <label class="form-check-label" for="${safeId}">${escapeHtml(pathology.name)}</label>
        `;
        container.appendChild(div);
    });
}

document.getElementById('pointSearchInput')?.addEventListener('input', function(e) {
    const query = e.target.value.trim().toLowerCase();
    const resultsDiv = document.getElementById('searchResults');
    const detailsDiv = document.getElementById('singlePointDetails');
    if (!resultsDiv || !detailsDiv) return;

    if (query === '') {
        resultsDiv.innerHTML = '';
        detailsDiv.style.display = 'none';
        return;
    }

    const allPoints = [];
    pathologiesData.forEach(pathology => {
        pathology.point.forEach(point => {
            allPoints.push({
                ...point,
                pathologyName: pathology.name,
                pathologyLinks: pathology.links || []
            });
        });
    });

    const matched = allPoints.filter(p => p.name.toLowerCase().includes(query));

    if (matched.length === 0) {
        resultsDiv.innerHTML = '<div class="text-muted">Ничего не найдено</div>';
        detailsDiv.style.display = 'none';
    } else if (matched.length === 1) {
        resultsDiv.innerHTML = '';
        const point = matched[0];
        const pathologiesWithPoint = pathologiesData.filter(p =>
            p.point.some(pt => pt.name === point.name)
        ).map(p => p.name);

        let html = `<div class="alert alert-info p-2">
            <strong>${escapeHtml(point.name)}</strong><br>
            <small>Встречается в: ${escapeHtml(pathologiesWithPoint.join(', '))}</small><br>
            <strong>Расположение:</strong> ${escapeHtml(point.dispersion)}<br>
            <strong>Описание:</strong> ${escapeHtml(point.description || '—')}<br>
        `;
        if (pathologiesWithPoint.length > 0) {
            const firstPathology = pathologiesData.find(p => p.name === pathologiesWithPoint[0]);
            if (firstPathology && firstPathology.links && firstPathology.links.length > 0) {
                html += `<img src="${escapeHtml(firstPathology.links[0])}" class="img-fluid mt-2" style="max-width: 100%;" alt="Фото">`;
            }
        }
        html += `</div>`;
        detailsDiv.innerHTML = html;
        detailsDiv.style.display = 'block';
    } else {
        detailsDiv.style.display = 'none';
        let listHtml = '';
        matched.forEach(point => {
            const shortArea = getShortArea(point.dispersion);
            listHtml += `<div class="point-search-item" data-point-name="${escapeHtml(point.name)}" data-pathology="${escapeHtml(point.pathologyName)}">
                • ${escapeHtml(point.name)} <span class="text-muted">(${escapeHtml(shortArea)}, ${escapeHtml(point.pathologyName)})</span>
            </div>`;
        });
        resultsDiv.innerHTML = listHtml;

        document.querySelectorAll('.point-search-item').forEach(el => {
            el.addEventListener('click', () => {
                const pointName = el.dataset.pointName;
                const pathologyName = el.dataset.pathology;
                const pathology = findPathology(pathologyName);
                const point = findPointInPathology(pathology, pointName);
                if (point) showPointCard(pathology, point);
            });
        });
    }
});

function getShortArea(dispersion) {
    if (!dispersion) return '';
    const colonIndex = dispersion.indexOf(':');
    if (colonIndex > 0) {
        return dispersion.substring(0, colonIndex).trim();
    }
    return 'другое';
}

document.getElementById('findCommonPointsBtn')?.addEventListener('click', () => {
    const checkboxes = document.querySelectorAll('#pathologyCheckboxList input[type="checkbox"]:checked');
    const selectedPathologies = Array.from(checkboxes).map(cb => cb.value);
    if (selectedPathologies.length === 0) {
        alert('Выберите хотя бы одну патологию');
        return;
    }

    const pointsPerPathology = selectedPathologies.map(name => {
        const path = pathologiesData.find(p => p.name === name);
        return path ? path.point.map(p => ({ name: p.name, dispersion: p.dispersion })) : [];
    });

    // Сравниваем по коду точки (E36, TR5…), а не по полному имени:
    // в разных патологиях одна точка может быть записана по-разному
    // («TR5 / TE5 / SJ5 Вай-гуань» и «TR5 / TE5 Вай-гуань»).
    const codesPerPathology = pointsPerPathology.map(arr => new Set(arr.map(p => pointCode(p.name))));
    const seenCodes = new Set();
    const commonPointNames = pointsPerPathology[0]
        .map(p => p.name)
        .filter(name => {
            const code = pointCode(name);
            if (seenCodes.has(code)) return false;
            seenCodes.add(code);
            return codesPerPathology.every(set => set.has(code));
        });

    const resultDiv = document.getElementById('commonPointsResult');
    if (!resultDiv) return;
    if (commonPointNames.length === 0) {
        resultDiv.innerHTML = '<div class="text-muted">Нет общих точек</div>';
        return;
    }

    let html = '';
    commonPointNames.forEach(pointName => {
        const firstPathology = pathologiesData.find(p => p.name === selectedPathologies[0]);
        const point = findPointInPathology(firstPathology, pointName);
        const shortArea = point ? getShortArea(point.dispersion) : '';
        html += `<div class="point-common-item" data-point-name="${escapeHtml(pointName)}" data-pathology="${escapeHtml(selectedPathologies[0])}">
            • ${escapeHtml(pointName)} <span class="text-muted">(${escapeHtml(shortArea)})</span>
        </div>`;
    });
    resultDiv.innerHTML = html;

    document.querySelectorAll('.point-common-item').forEach(el => {
        el.addEventListener('click', () => {
            const pointName = el.dataset.pointName;
            const pathologyName = el.dataset.pathology;
            const pathology = findPathology(pathologyName);
            const point = findPointInPathology(pathology, pointName);
            if (point) showPointCard(pathology, point);
        });
    });
});

document.getElementById('clearCommonPointsBtn')?.addEventListener('click', () => {
    document.querySelectorAll('#pathologyCheckboxList input[type="checkbox"]').forEach(cb => cb.checked = false);
    const resultDiv = document.getElementById('commonPointsResult');
    if (resultDiv) resultDiv.innerHTML = '';
});

// ========== Секундомер ==========
// Две небольшие кнопки по центру над нижней панелью: старт/пауза и сброс.
const timerDisplay = document.getElementById('timerDisplay');
const timerStartPauseBtn = document.getElementById('timerStartPause');
const timerResetBtn = document.getElementById('timerReset');

let timerInterval = null;
let timerSeconds = 0;
let timerRunning = false;

function updateTimerDisplay() {
    const minutes = Math.floor(timerSeconds / 60);
    const seconds = timerSeconds % 60;
    timerDisplay.textContent = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

function syncTimerButton() {
    if (!timerStartPauseBtn) return;
    timerStartPauseBtn.innerHTML = timerRunning ? '<i class="bi bi-pause-fill"></i>' : '<i class="bi bi-play-fill"></i>';
    timerStartPauseBtn.classList.toggle('is-running', timerRunning);
    timerStartPauseBtn.setAttribute('aria-label', timerRunning ? 'Секундомер: пауза' : 'Секундомер: старт');
    timerDisplay?.classList.toggle('is-running', timerRunning);
}

function toggleTimer() {
    if (timerRunning) {
        clearInterval(timerInterval);
        timerInterval = null;
        timerRunning = false;
    } else {
        timerRunning = true;
        timerInterval = setInterval(() => {
            timerSeconds++;
            updateTimerDisplay();
        }, 1000);
    }
    syncTimerButton();
}

function resetTimer() {
    if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
    }
    timerRunning = false;
    timerSeconds = 0;
    updateTimerDisplay();
    syncTimerButton();
}

timerStartPauseBtn?.addEventListener('click', toggleTimer);
timerResetBtn?.addEventListener('click', resetTimer);
updateTimerDisplay();
syncTimerButton();

// ========== Функції для історії ==========
function getLastRecordTime(pointName, pathologyName, userId) {
    const history = loadHistory();
    const userRecords = history.records.filter(r =>
        r.userId === userId &&
        r.pointName === pointName &&
        r.pathologyName === pathologyName
    );
    if (userRecords.length === 0) return null;
    userRecords.sort((a, b) => b.timestamp - a.timestamp);
    return userRecords[0].timestamp;
}

function getActiveUser() {
    const history = loadHistory();
    const active = history.users.find(u => u.isActive === true);
    return active || null;
}

function setActiveUser(userId) {
    const history = loadHistory();
    let changed = false;
    history.users.forEach(u => {
        if (u.id === userId) {
            if (!u.isActive) {
                u.isActive = true;
                changed = true;
            }
        } else {
            if (u.isActive) {
                u.isActive = false;
                changed = true;
            }
        }
    });
    if (changed) {
        saveHistory(history);
    }
    return changed;
}

function addUser(name) {
    if (!name || name.trim() === '') return null;
    const history = loadHistory();
    history.users.forEach(u => u.isActive = false);
    const newUser = {
        id: Date.now() + '-' + Math.random().toString(36).substr(2, 9),
        name: name.trim(),
        isActive: true
    };
    history.users.push(newUser);
    saveHistory(history);
    return newUser;
}

function deleteUser(userId) {
    const history = loadHistory();
    history.records = history.records.filter(r => r.userId !== userId);
    const index = history.users.findIndex(u => u.id === userId);
    if (index !== -1) {
        const wasActive = history.users[index].isActive;
        history.users.splice(index, 1);
        if (wasActive && history.users.length > 0) {
            history.users[0].isActive = true;
        }
        saveHistory(history);
        return true;
    }
    return false;
}

function addRecord(pointData) {
    const { pointName, pathologyName, dispersion } = pointData;
    if (!pointName || !pathologyName) return null;

    const activeUser = getActiveUser();
    if (!activeUser) return null;

    let shortArea = 'другое';
    if (dispersion && dispersion.includes(':')) {
        shortArea = dispersion.split(':')[0].trim();
    }

    const newRecord = {
        id: Date.now() + '-' + Math.random().toString(36).substr(2, 9),
        userId: activeUser.id,
        pointName: pointName,
        pathologyName: pathologyName,
        shortArea: shortArea,
        timestamp: Date.now(),
        measurements: {
            elediya: null,
            folLeft: null,
            folRight: null,
            saved: false
        }
    };

    const history = loadHistory();
    history.records.push(newRecord);
    saveHistory(history);
    return newRecord;
}

function getRecordsByUser(userId) {
    const history = loadHistory();
    return history.records
        .filter(r => r.userId === userId)
        .sort((a, b) => b.timestamp - a.timestamp);
}

function getAllUsers() {
    const history = loadHistory();
    return history.users;
}

function renderHistoryPage() {
    const users = getAllUsers().sort((a, b) => a.name.localeCompare(b.name));
    const accordion = document.getElementById('usersAccordion');
    const recordsContainer = document.getElementById('userRecordsContainer');
    const selectedUserNameEl = document.getElementById('selectedUserName');
    const recordsListEl = document.getElementById('recordsList');

    if (!accordion || !recordsContainer || !selectedUserNameEl || !recordsListEl) return;

    accordion.innerHTML = '';

    if (users.length === 0) {
        accordion.innerHTML = '<p class="text-muted">Нет пользователей. Добавьте имя.</p>';
        recordsContainer.style.display = 'none';
        return;
    }

    users.forEach((user, index) => {
        const itemId = `user-item-${index}`;
        const isActiveClass = user.isActive ? 'active-user' : '';

        const accordionItem = document.createElement('div');
        accordionItem.className = 'accordion-item';
        accordionItem.innerHTML = `
            <h2 class="accordion-header" id="heading-user-${index}">
                <button class="accordion-button collapsed ${isActiveClass}" type="button" data-bs-toggle="collapse" data-bs-target="#${itemId}" aria-expanded="false" aria-controls="${itemId}" data-user-id="${escapeHtml(user.id)}">
                    <span class="me-2">${escapeHtml(user.name)}</span>
                    ${user.isActive ? '<span class="badge bg-success">Активен</span>' : ''}
                    <i class="bi bi-trash ms-auto delete-user" data-user-id="${escapeHtml(user.id)}" style="cursor:pointer; color:#dc3545;"></i>
                </button>
            </h2>
            <div id="${itemId}" class="accordion-collapse collapse" aria-labelledby="heading-user-${index}" data-bs-parent="#usersAccordion">
                <div class="accordion-body p-2"></div>
            </div>
        `;
        accordion.appendChild(accordionItem);
    });

    document.querySelectorAll('#usersAccordion .accordion-button').forEach(btn => {
        btn.addEventListener('click', (e) => {
            if (e.target.closest('.delete-user')) return;

            const userId = btn.dataset.userId;
            if (!userId) return;

            setActiveUser(userId);
            updateMainPageGreeting();
            updateActiveUserDisplay();
            showUserRecords(userId);

            const openCollapse = document.querySelector('#usersAccordion .accordion-collapse.show');
            if (openCollapse) {
                const collapse = bootstrap.Collapse.getInstance(openCollapse);
                if (collapse) collapse.hide();
            }
        });
    });

    document.querySelectorAll('.delete-user').forEach(btn => {
        // === ИЗМЕНЕНО: async + await showConfirm ===
        btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const userId = btn.dataset.userId;
            const ok = await showConfirm('Удалить пользователя и все его записи?');
            if (ok) {
                deleteUser(userId);
                renderHistoryPage();
            }
        });
    });

    const activeUser = getActiveUser();
    if (activeUser) {
        showUserRecords(activeUser.id);
        recordsContainer.style.display = 'block';
        selectedUserNameEl.textContent = `Записи пользователя: ${activeUser.name}`;
    } else {
        recordsContainer.style.display = 'none';
    }

    updateActiveUserDisplay();
}

function showUserRecords(userId) {
    const selectedUserNameEl = document.getElementById('selectedUserName');
    const recordsListEl = document.getElementById('recordsList');
    if (!selectedUserNameEl || !recordsListEl) return;

    chartState.userId = userId;

    const user = getAllUsers().find(u => u.id === userId);
    selectedUserNameEl.textContent = user ? `Записи пользователя: ${user.name}` : '';

    const records = getRecordsByUser(userId);
    if (records.length === 0) {
        recordsListEl.innerHTML = '<p class="text-muted">Нет записей</p>';
        if (chartState.mode === 'chart') renderFolChart(userId);
        return;
    }

    const groupedByDate = {};
    records.forEach(rec => {
        const date = new Date(rec.timestamp);
        const dateStr = date.toLocaleDateString('ru-RU');
        if (!groupedByDate[dateStr]) groupedByDate[dateStr] = [];
        groupedByDate[dateStr].push(rec);
    });

    const sortedDates = Object.keys(groupedByDate).sort((a, b) => {
        const [d1, m1, y1] = a.split('.').map(Number);
        const [d2, m2, y2] = b.split('.').map(Number);
        const dateA = new Date(y1, m1 - 1, d1);
        const dateB = new Date(y2, m2 - 1, d2);
        return dateB - dateA;
    });

    let html = '';
    sortedDates.forEach(dateStr => {
        const dayRecords = groupedByDate[dateStr];

        const byPathology = Object.create(null);
        dayRecords.forEach(rec => {
            if (!byPathology[rec.pathologyName]) byPathology[rec.pathologyName] = [];
            byPathology[rec.pathologyName].push(rec);
        });

        const sortedPathologies = Object.keys(byPathology).sort((a, b) => a.localeCompare(b));

        const dateId = 'date-' + dateStr.replace(/\./g, '-');

        html += `
            <div class="date-group mb-2">
                <div class="date-header p-2 bg-light border rounded" data-target="${dateId}" style="cursor: pointer; user-select: none;">
                    <strong>${dateStr}</strong>
                </div>
                <div id="${dateId}" class="date-records collapse">
        `;

        sortedPathologies.forEach(pathology => {
            const pathRecords = byPathology[pathology];
            pathRecords.sort((a, b) => a.timestamp - b.timestamp);

            html += `<div class="ms-3 mt-2"><em>${escapeHtml(pathology)}</em></div>`;
            html += `<div class="ms-4">`;

            pathRecords.forEach(rec => {
                const time = new Date(rec.timestamp).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
                const shortName = rec.pointName.split('/')[0].trim();
                const isSaved = rec.measurements && rec.measurements.saved;
                const elediyaVal = rec.measurements?.elediya !== null && rec.measurements?.elediya !== undefined ? rec.measurements.elediya : '';
                const folLeftVal = rec.measurements?.folLeft !== null && rec.measurements?.folLeft !== undefined ? rec.measurements.folLeft : '';
                const folRightVal = rec.measurements?.folRight !== null && rec.measurements?.folRight !== undefined ? rec.measurements.folRight : '';

                const folLeftClass = pathology === 'Фолль: Зоны' ? '' : getFolClass(folLeftVal);
                const folRightClass = pathology === 'Фолль: Зоны' ? '' : getFolClass(folRightVal);

                html += `
                    <div class="record-row mb-1 px-2 py-0 border rounded" data-record-id="${escapeHtml(rec.id)}">
                        <div class="d-flex flex-wrap gap-1 align-items-center">
                            <span class="point-history-link me-2" data-point-name="${escapeHtml(rec.pointName)}" data-pathology="${escapeHtml(rec.pathologyName)}" style="cursor:pointer; text-decoration:underline;">
                                <strong>${escapeHtml(shortName)}</strong> <span class="text-muted">(${time})</span>
                            </span>
                            <div class="d-flex flex-wrap gap-1 ms-auto align-items-center">
                                <div class="input-group input-group-sm" style="width: 75px;">
                                    <span class="input-group-text px-1" style="font-size:0.7rem;">Э</span>
                                    <input type="number" class="form-control elediya-input" placeholder="" value="${escapeHtml(elediyaVal)}" ${isSaved ? 'disabled' : ''}>
                                </div>
                                <div class="input-group input-group-sm rec-val">
                                    <span class="input-group-text px-1" style="font-size:0.7rem;">Л</span>
                                    <input type="number" class="form-control fol-left-input ${folLeftClass}" placeholder="" value="${escapeHtml(folLeftVal)}" ${isSaved ? 'disabled' : ''}>
                                    ${rec.measurements?.dropLeft ? `<span class="input-group-text rec-drop" title="Падение стрелки на ${escapeHtml(rec.measurements.dropLeft)}">↓${escapeHtml(rec.measurements.dropLeft)}</span>` : ''}
                                </div>
                                <div class="input-group input-group-sm rec-val">
                                    <span class="input-group-text px-1" style="font-size:0.7rem;">П</span>
                                    <input type="number" class="form-control fol-right-input ${folRightClass}" placeholder="" value="${escapeHtml(folRightVal)}" ${isSaved ? 'disabled' : ''}>
                                    ${rec.measurements?.dropRight ? `<span class="input-group-text rec-drop" title="Падение стрелки на ${escapeHtml(rec.measurements.dropRight)}">↓${escapeHtml(rec.measurements.dropRight)}</span>` : ''}
                                </div>
                                ${!isSaved ? '<button class="btn btn-sm btn-success save-measurement px-2 py-0" style="font-size:0.75rem;">save</button>' : ''}
                            </div>
                        </div>
                    </div>
                `;
            });

            html += `</div>`;
        });

        html += `</div></div>`;
    });

    recordsListEl.innerHTML = html;

    document.querySelectorAll('.date-header').forEach(header => {
        header.addEventListener('click', () => {
            const targetId = header.dataset.target;
            const targetDiv = document.getElementById(targetId);
            if (targetDiv) {
                targetDiv.classList.toggle('collapse');
                targetDiv.classList.toggle('show');
            }
        });
    });

    document.querySelectorAll('.save-measurement').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const recordRow = btn.closest('.record-row');
            if (!recordRow) return;
            const recordId = recordRow.dataset.recordId;
            const elediyaInput = recordRow.querySelector('.elediya-input');
            const folLeftInput = recordRow.querySelector('.fol-left-input');
            const folRightInput = recordRow.querySelector('.fol-right-input');

            const elediyaVal = elediyaInput.value.trim();
            const folLeftVal = folLeftInput.value.trim();
            const folRightVal = folRightInput.value.trim();

            if (elediyaVal === '' && folLeftVal === '' && folRightVal === '') {
                alert('Введите хотя бы одно значение');
                return;
            }

            const history = loadHistory();
            const record = history.records.find(r => r.id === recordId);
            if (!record) return;

            record.measurements = {
                elediya: elediyaVal !== '' ? parseFloat(elediyaVal) : null,
                folLeft: folLeftVal !== '' ? parseFloat(folLeftVal) : null,
                folRight: folRightVal !== '' ? parseFloat(folRightVal) : null,
                saved: true
            };
            saveHistory(history);

            elediyaInput.disabled = true;
            folLeftInput.disabled = true;
            folRightInput.disabled = true;
            btn.remove();

            if (folLeftVal !== '') folLeftInput.classList.add(getFolClass(folLeftVal));
            if (folRightVal !== '') folRightInput.classList.add(getFolClass(folRightVal));
        });
    });

    document.querySelectorAll('.point-history-link').forEach(link => {
        link.addEventListener('click', (e) => {
            e.stopPropagation();
            const pointName = link.dataset.pointName;
            const pathologyName = link.dataset.pathology;
            // Записи вкладки «Фолль» открываем на рисунке
            if (window.Foll && pathologyName.startsWith(window.Foll.PREFIX)) {
                window.Foll.open(pointName);
                return;
            }
            const pathology = findPathology(pathologyName);
            const point = findPointInPathology(pathology, pointName);
            if (point) showPointCard(pathology, point);
        });
    });

    if (chartState.mode === 'chart') {
        renderFolChart(userId);
    }
}

function updateMainPageGreeting() {
    const titleEl = document.getElementById('mainPageTitle');
    if (!titleEl) return;
    const activeUser = getActiveUser();
    if (activeUser) {
        titleEl.textContent = `Добро пожаловать в Атлас, ${activeUser.name}`;
    } else {
        titleEl.textContent = 'Добро пожаловать в Атлас';
    }
}

function updateActiveUserDisplay() {
    const activeUser = getActiveUser();
    document.querySelectorAll('#usersAccordion .accordion-button').forEach(btn => {
        const userId = btn.dataset.userId;
        if (userId === activeUser?.id) {
            btn.classList.add('active-user');
            if (!btn.querySelector('.badge.bg-success')) {
                const nameSpan = btn.querySelector('span:first-child');
                if (nameSpan) {
                    const badge = document.createElement('span');
                    badge.className = 'badge bg-success ms-2';
                    badge.textContent = 'Активен';
                    nameSpan.insertAdjacentElement('afterend', badge);
                }
            }
        } else {
            btn.classList.remove('active-user');
            const badge = btn.querySelector('.badge.bg-success');
            if (badge) badge.remove();
        }
    });
}

document.getElementById('addUserNameBtn')?.addEventListener('click', () => {
    const name = prompt('Введите имя пользователя:');
    if (name && name.trim() !== '') {
        const newUser = addUser(name.trim());
        if (newUser) {
            renderHistoryPage();
            updateMainPageGreeting();
            showUserRecords(newUser.id);
            document.getElementById('selectedUserName').textContent = `Записи пользователя: ${newUser.name}`;
            alert(`Здравствуй, ${newUser.name}! Все последующие записи в истории принадлежат тебе.`);
        }
    }
});

// ================== ГРАФІК ФОЛЛЯ (НОВЕ) ==================
const chartState = { mode: 'list', activeDate: null, userId: null };

function ensureChartStyles() {
    if (document.getElementById('chartStyles')) return;
    const style = document.createElement('style');
    style.id = 'chartStyles';
    style.textContent = `
        .chart-date-picker-wrap {
            display: flex; overflow-x: auto; gap: 6px; padding: 6px 2px;
            -webkit-overflow-scrolling: touch; scrollbar-width: thin;
            border-bottom: 1px solid #eef2f7;
        }
        .chart-date-picker-wrap::-webkit-scrollbar { height: 5px; }
        .chart-date-picker-wrap::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 3px; }
        .chart-date-pill {
            flex: 0 0 auto; border: 1px solid #d1d5db; background: #f8fafc; color: #94a3b8;
            padding: 4px 10px; border-radius: 999px; font-size: 12px; cursor: pointer;
            transition: all .15s ease; white-space: nowrap; font-weight: 500;
        }
        .chart-date-pill.has-data { color: #0e7490; border-color: #67e8f9; background: #ecfeff; }
        .chart-date-pill.active { background: #0891b2; color: #fff; border-color: #0e7490;
            box-shadow: 0 2px 6px rgba(8,145,178,0.35); }
        .chart-date-pill.has-data.active { background: #0e7490; border-color: #0e7490; }
        .chart-container {
            width: 100%; background: #eef6f5; border: 1px solid #b9d5d2;
            border-radius: 8px; padding: 8px; overflow-x: auto;
        }
        .chart-legend {
            display: flex; gap: 12px; justify-content: center; margin-top: 8px;
            font-size: 11px; color: #475569; flex-wrap: wrap; align-items: center;
        }
        .chart-legend .swatch {
            display: inline-block; width: 12px; height: 12px; border-radius: 3px;
            border: 1px solid rgba(0,0,0,0.15); vertical-align: -2px; margin-right: 4px;
        }
        .chart-empty { text-align: center; color: #94a3b8; padding: 40px 8px; font-size: 14px; }
        .chart-x-label { cursor: pointer; font-weight: 500; }
        .chart-x-label:hover { fill: #0a58ca !important; }
    `;
    document.head.appendChild(style);
}

function setHistoryViewMode(mode) {
    chartState.mode = mode;
    const listBtn = document.getElementById('viewModeList');
    const chartBtn = document.getElementById('viewModeChart');
    const recordsList = document.getElementById('recordsList');
    const chartView = document.getElementById('chartView');
    if (!listBtn || !chartBtn || !recordsList || !chartView) return;

    if (mode === 'chart') {
        listBtn.classList.remove('active');
        chartBtn.classList.add('active');
        recordsList.style.display = 'none';
        chartView.style.display = 'block';
        ensureChartStyles();
        renderFolChart(chartState.userId);
    } else {
        chartBtn.classList.remove('active');
        listBtn.classList.add('active');
        recordsList.style.display = '';
        chartView.style.display = 'none';
    }
}

// ========== КОРОТКИЕ ПОДПИСИ ТОЧЕК ==========
function shortPointLabel(name) {
    if (!name) return '';
    // Извлекаем код из начала строки: "1.3 КИП ..." → "1.3", "VG20 / BL20 ..." → "VG20", "GI4 / LI4 ..." → "GI4"
    const match = name.match(/^([A-Za-zА-Яа-яІЇЄіїє]{0,3}\d+(?:[.\-]\d+)?)/);
    if (match) return match[1];
    // Fallback: первое слово до пробела или слэша
    const first = name.split(/[\s\/]+/)[0];
    return first.length <= 10 ? first : first.substring(0, 8) + '…';
}

// ========== ЦВЕТ ПО ШКАЛЕ КИП (0–100) ==========
function getFolColor(val) {
    const num = parseFloat(val);
    if (isNaN(num)) return null;
    if (num >= 0 && num <= 20)   return { fill: '#1f2937', stroke: '#111827', text: '#1f2937' };
    if (num >= 21 && num <= 28)  return { fill: '#a855f7', stroke: '#6b21a8', text: '#6b21a8' };
    if (num >= 29 && num <= 38)  return { fill: '#3b82f6', stroke: '#1e40af', text: '#1e40af' };
    if (num >= 39 && num <= 48)  return { fill: '#6366f1', stroke: '#3730a3', text: '#3730a3' };
    if (num >= 49 && num <= 65)  return { fill: '#22c55e', stroke: '#15803d', text: '#15803d' };
    if (num >= 66 && num <= 80)  return { fill: '#f97316', stroke: '#c2410c', text: '#c2410c' };
    if (num >= 81 && num <= 100) return { fill: '#ef4444', stroke: '#991b1b', text: '#991b1b' };
    return null;
}

function getFolEmptyColor() {
    return { fill: '#f1f5f9', stroke: '#cbd5e1', text: '#94a3b8' };
}

// ========== РЕНДЕР ГРАФИКА ==========
function renderFolChart(userId) {
    ensureChartStyles();
    const container = document.getElementById('folChartContainer');
    const datePicker = document.getElementById('chartDatePicker');
    if (!container || !datePicker) return;

    if (!userId) {
        datePicker.innerHTML = '';
        container.innerHTML = '<div class="chart-empty">Выберите пользователя</div>';
        return;
    }

    const records = getRecordsByUser(userId);
    if (records.length === 0) {
        datePicker.innerHTML = '';
        container.innerHTML = '<div class="chart-empty">Нет записей для отображения</div>';
        return;
    }

    const byDate = {};
    records.forEach(rec => {
        if (rec.pathologyName === 'Фолль: Зоны') return;   // у зон своя норма, на шкале КИП их не показываем
        const dateStr = new Date(rec.timestamp).toLocaleDateString('ru-RU');
        if (!byDate[dateStr]) byDate[dateStr] = [];
        byDate[dateStr].push(rec);
    });

    const sortedDates = Object.keys(byDate).sort((a, b) => {
        const [d1, m1, y1] = a.split('.').map(Number);
        const [d2, m2, y2] = b.split('.').map(Number);
        return new Date(y2, m2 - 1, d2) - new Date(y1, m1 - 1, d1);
    });

    if (!chartState.activeDate || !byDate[chartState.activeDate]) {
        let picked = null;
        for (const dStr of sortedDates) {
            const hasFol = byDate[dStr].some(r => {
                const m = r.measurements;
                return m && ((m.folLeft !== null && m.folLeft !== undefined) ||
                             (m.folRight !== null && m.folRight !== undefined));
            });
            if (hasFol) { picked = dStr; break; }
        }
        chartState.activeDate = picked || sortedDates[0];
    }

    // ===== Date picker =====
    datePicker.innerHTML = '';
    sortedDates.forEach(dateStr => {
        const recs = byDate[dateStr];
        const hasFol = recs.some(r => {
            const m = r.measurements;
            return m && ((m.folLeft !== null && m.folLeft !== undefined) ||
                         (m.folRight !== null && m.folRight !== undefined));
        });
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chart-date-pill' + (hasFol ? ' has-data' : '') + (dateStr === chartState.activeDate ? ' active' : '');
        btn.textContent = dateStr;
        btn.addEventListener('click', () => {
            chartState.activeDate = dateStr;
            renderFolChart(chartState.userId);
        });
        datePicker.appendChild(btn);
    });

    // ===== Данные за выбранную дату =====
    const dayRecords = byDate[chartState.activeDate] || [];
    const byPoint = Object.create(null);
    dayRecords.forEach(rec => {
        if (!byPoint[rec.pointName]) {
            byPoint[rec.pointName] = {
                pointName: rec.pointName, pathologyName: rec.pathologyName,
                left: null, right: null, dropL: null, dropR: null, timestamp: rec.timestamp
            };
        }
        const m = rec.measurements;
        if (m) {
            if (m.folLeft !== null && m.folLeft !== undefined) { byPoint[rec.pointName].left = m.folLeft; byPoint[rec.pointName].dropL = m.dropLeft; }
            if (m.folRight !== null && m.folRight !== undefined) { byPoint[rec.pointName].right = m.folRight; byPoint[rec.pointName].dropR = m.dropRight; }
        }
    });

    const points = Object.values(byPoint).sort((a, b) => a.timestamp - b.timestamp);
    const hasAnyFol = points.some(p => p.left !== null || p.right !== null);
    if (!hasAnyFol) {
        container.innerHTML = `<div class="chart-empty">За ${chartState.activeDate} нет измерений фолля</div>`;
        return;
    }

    // ===== SVG-геометрия =====
    const padding = { top: 18, right: 12, bottom: points.length > 5 ? 52 : 36, left: 32 };
    const chartH = 140;
    const minGroupW = 34, maxGroupW = 46;
    const minWidth = padding.left + padding.right + points.length * minGroupW;
    // График не растягивается на весь экран: столбики стоят рядом, их легко сравнить
    const width = Math.max(Math.min(container.clientWidth || 0, padding.left + padding.right + points.length * maxGroupW), minWidth, 320);
    const height = chartH + padding.top + padding.bottom;
    const innerW = width - padding.left - padding.right;

    const maxVal = 100;
    const yTicks = [0, 20, 40, 60, 80, 100];
    const groupW = innerW / points.length;
    const barW = Math.min(groupW * 0.32, 11);
    const gap = Math.max(3, groupW * 0.06);
    const pairW = barW * 2 + gap;
    const baseY = padding.top + chartH;

    const esc = s => String(s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="display:block; margin:0 auto; font-family: system-ui, -apple-system, sans-serif;">`;

    // Сетка
    yTicks.forEach(val => {
        const y = padding.top + chartH - (val / maxVal) * chartH;
        svg += `<line x1="${padding.left}" y1="${y}" x2="${width - padding.right}" y2="${y}" stroke="#e5e7eb" stroke-dasharray="3 4" />`;
        svg += `<text x="${padding.left - 6}" y="${y + 4}" text-anchor="end" font-size="11" fill="#6b7280">${val}</text>`;
    });

    // Оптимальная зона 49–65
    const yTopOpt = padding.top + chartH - (65 / maxVal) * chartH;
    const yBotOpt = padding.top + chartH - (49 / maxVal) * chartH;
    svg += `<rect x="${padding.left}" y="${yTopOpt}" width="${innerW}" height="${yBotOpt - yTopOpt}" fill="#86efac" opacity="0.13" />`;
    svg += `<line x1="${padding.left}" y1="${yTopOpt}" x2="${width - padding.right}" y2="${yTopOpt}" stroke="#22c55e" stroke-dasharray="4 4" opacity="0.55" stroke-width="1" />`;
    svg += `<line x1="${padding.left}" y1="${yBotOpt}" x2="${width - padding.right}" y2="${yBotOpt}" stroke="#22c55e" stroke-dasharray="4 4" opacity="0.55" stroke-width="1" />`;

    // Оси
    svg += `<line x1="${padding.left}" y1="${padding.top}" x2="${padding.left}" y2="${baseY}" stroke="#9ca3af" stroke-width="1" />`;
    svg += `<line x1="${padding.left}" y1="${baseY}" x2="${width - padding.right}" y2="${baseY}" stroke="#9ca3af" stroke-width="1" />`;

    // ===== Столбики (цвет по шкале КИП) =====
    const rotateLabels = points.length > 5;
    points.forEach((p, i) => {
        const cx = padding.left + groupW * i + groupW / 2;
        const leftX = cx - pairW / 2;
        const rightX = leftX + barW + gap;

        const hasLeft = p.left !== null && p.left !== undefined;
        const hasRight = p.right !== null && p.right !== undefined;
        const leftVal = hasLeft ? Math.min(Math.max(p.left, 0), 100) : 0;
        const rightVal = hasRight ? Math.min(Math.max(p.right, 0), 100) : 0;
        const leftH = (leftVal / maxVal) * chartH;
        const rightH = (rightVal / maxVal) * chartH;

        const leftColors = hasLeft ? getFolColor(p.left) : getFolEmptyColor();
        const rightColors = hasRight ? getFolColor(p.right) : getFolEmptyColor();

        // Левый столбик (позиция «Л»)
        svg += `<rect x="${leftX.toFixed(1)}" y="${(baseY - leftH).toFixed(1)}" width="${barW.toFixed(1)}" height="${leftH.toFixed(1)}" fill="${leftColors.fill}" stroke="${leftColors.stroke}" stroke-width="1" rx="2" />`;
        if (p.dropL) {
            const top = Math.min(100, p.left + p.dropL) / maxVal * chartH;
            svg += `<rect x="${leftX.toFixed(1)}" y="${(baseY - top).toFixed(1)}" width="${barW.toFixed(1)}" height="${(top - leftH).toFixed(1)}" fill="none" stroke="#b91c1c" stroke-width="1.2" stroke-dasharray="3 2" />`;
        }
        if (hasLeft) {
            svg += `<text x="${(p.dropL ? leftX + barW : leftX + barW / 2).toFixed(1)}" y="${(baseY - (p.dropL ? Math.min(100, p.left + p.dropL) / maxVal * chartH : leftH) - 4).toFixed(1)}" text-anchor="${p.dropL ? 'end' : 'middle'}" font-size="10" fill="${leftColors.text}" font-weight="600">${esc(p.left)}${p.dropL ? "↓" + esc(p.dropL) : ""}</text>`;
        }

        // Правый столбик (позиция «П»)
        svg += `<rect x="${rightX.toFixed(1)}" y="${(baseY - rightH).toFixed(1)}" width="${barW.toFixed(1)}" height="${rightH.toFixed(1)}" fill="${rightColors.fill}" stroke="${rightColors.stroke}" stroke-width="1" rx="2" />`;
        if (p.dropR) {
            const top = Math.min(100, p.right + p.dropR) / maxVal * chartH;
            svg += `<rect x="${rightX.toFixed(1)}" y="${(baseY - top).toFixed(1)}" width="${barW.toFixed(1)}" height="${(top - rightH).toFixed(1)}" fill="none" stroke="#b91c1c" stroke-width="1.2" stroke-dasharray="3 2" />`;
        }
        if (hasRight) {
            svg += `<text x="${(p.dropR ? rightX + 0 : rightX + barW / 2).toFixed(1)}" y="${(baseY - (p.dropR ? Math.min(100, p.right + p.dropR) / maxVal * chartH : rightH) - 4).toFixed(1)}" text-anchor="${p.dropR ? 'start' : 'middle'}" font-size="10" fill="${rightColors.text}" font-weight="600">${esc(p.right)}${p.dropR ? "↓" + esc(p.dropR) : ""}</text>`;
        }

        // Короткая метка Л/П под столбиком
        svg += `<text x="${(leftX + barW / 2).toFixed(1)}" y="${(baseY + 12).toFixed(1)}" text-anchor="middle" font-size="9" fill="#64748b">Л</text>`;
        svg += `<text x="${(rightX + barW / 2).toFixed(1)}" y="${(baseY + 12).toFixed(1)}" text-anchor="middle" font-size="9" fill="#64748b">П</text>`;

        // Подпись точки (короткий код) — кликабельная
        const shortName = shortPointLabel(p.pointName);
        const labelY = baseY + 26;
        const safeName = esc(shortName);
        const safeFull = esc(p.pointName);
        const safePath = esc(p.pathologyName);
        const labelAttrs = `data-point-name="${safeFull}" data-pathology="${safePath}" class="chart-x-label"`;
        if (rotateLabels) {
            svg += `<text x="${cx.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="end" font-size="11" fill="#0d6efd" ${labelAttrs} transform="rotate(-32 ${cx.toFixed(1)} ${labelY.toFixed(1)})">${safeName}</text>`;
        } else {
            svg += `<text x="${cx.toFixed(1)}" y="${labelY.toFixed(1)}" text-anchor="middle" font-size="12" fill="#0d6efd" ${labelAttrs}>${safeName}</text>`;
        }
    });

    svg += '</svg>';

    // ===== Легенда: цветовая шкала КИП =====
    container.innerHTML = svg + `
        <div class="chart-legend">
            <span><span class="swatch" style="background:#1f2937; border-color:#111827;"></span>0–20</span>
            <span><span class="swatch" style="background:#a855f7; border-color:#6b21a8;"></span>21–28</span>
            <span><span class="swatch" style="background:#3b82f6; border-color:#1e40af;"></span>29–38</span>
            <span><span class="swatch" style="background:#6366f1; border-color:#3730a3;"></span>39–48</span>
            <span><span class="swatch" style="background:#22c55e; border-color:#15803d;"></span><strong>49–65 (оптимум)</strong></span>
            <span><span class="swatch" style="background:#f97316; border-color:#c2410c;"></span>66–80</span>
            <span><span class="swatch" style="background:#ef4444; border-color:#991b1b;"></span>81–100</span>
        </div>
        <div style="text-align:center; font-size:11px; color:#64748b; margin-top:6px;">
            Л — левая сторона, П — правая сторона · ${points.some(p => p.dropL || p.dropR) ? 'красный пунктир и ↓ — падение стрелки' : 'падений стрелки в этот день не записано'} · цвет по шкале КИП Фолля
        </div>`;

    // ===== Клик по метке точки → карточка точки =====
    container.querySelectorAll('.chart-x-label').forEach(el => {
        el.addEventListener('click', () => {
            const pointName = el.getAttribute('data-point-name');
            const pathologyName = el.getAttribute('data-pathology');
            if (window.Foll && pathologyName.startsWith(window.Foll.PREFIX)) {
                window.Foll.open(pointName);
                return;
            }
            const pathology = findPathology(pathologyName);
            const point = findPointInPathology(pathology, pointName)
                || pathology?.point.find(p => p.name.split('/')[0].trim() === pointName.split('/')[0].trim());
            if (point) showPointCard(pathology, point);
            else showToast('Точка не найдена в текущем атласе');
        });
    });
}

// Перерисовка графика при ресайзе
let chartResizeTimer = null;
window.addEventListener('resize', () => {
    if (chartState.mode !== 'chart' || !chartState.userId) return;
    clearTimeout(chartResizeTimer);
    chartResizeTimer = setTimeout(() => renderFolChart(chartState.userId), 150);
});

document.getElementById('viewModeList')?.addEventListener('click', () => setHistoryViewMode('list'));
document.getElementById('viewModeChart')?.addEventListener('click', () => setHistoryViewMode('chart'));

// ========== ІНІЦІАЛІЗАЦІЯ ==========
document.addEventListener('DOMContentLoaded', () => {
    appStorage.migrateIfNeeded();

    const pathInput = document.getElementById('pointPathology');
    if (pathInput) {
        pathInput.setAttribute('autocomplete', 'off');
        pathInput.setAttribute('autocorrect', 'off');
        pathInput.setAttribute('autocapitalize', 'off');
        pathInput.setAttribute('spellcheck', 'false');
    }

    loadData();
    initNavigation();
    updateTimerDisplay();
});

// Номер версии во всех местах, где он показывается (подвал, меню «Ещё», заставка)
document.querySelectorAll('[data-app-version]').forEach(el => { el.textContent = self.APP_VERSION || ''; });

// «О программе»: актуальный состав базы по разделам (вместо устаревшего списка)
function renderAboutSections() {
    const box = document.getElementById('aboutSections');
    if (!box || !Array.isArray(pathologiesData)) return;
    const bySection = Object.create(null);
    pathologiesData.forEach(p => {
        const g = classifyPathology(p);
        (bySection[g.key] = bySection[g.key] || []).push(`${g.short} (${p.point.length})`);
    });
    box.innerHTML = getAllSections().filter(sec => bySection[sec.key]).map(sec => `
        <div class="about-section" style="--sec:${sec.color}">
            <div class="about-section-title"><i class="bi bi-${sec.icon}"></i> ${escapeHtml(sec.title)}</div>
            <div class="about-section-items">${bySection[sec.key].map(escapeHtml).join(' · ')}</div>
        </div>`).join('');
}
