/* ============================================================
   programs.js — «Мои программы»: своя патология из точек базы.
   • Название программы + поиск точек по коду или названию.
   • Порядок точек меняется стрелками, лишние убираются крестиком.
   • Можно добавить сразу все точки любой патологии.
   • Программа хранится как своя патология: видна на главной,
     в поиске, общих точках, истории, экспорте и резервной копии.
   Использует функции и данные из app.js.
   ============================================================ */
(function () {
    'use strict';

    const modalEl = document.getElementById('programModal');
    if (!modalEl || !window.bootstrap) return;
    const modal = new bootstrap.Modal(modalEl);

    const nameInput = document.getElementById('programName');
    const searchInput = document.getElementById('programPointSearch');
    const resultsEl = document.getElementById('programPointResults');
    const listEl = document.getElementById('programPointsList');
    const emptyEl = document.getElementById('programEmpty');
    const countEl = document.getElementById('programCount');
    const fromSelect = document.getElementById('programFromPathology');
    const titleEl = document.getElementById('programModalTitle');
    const sectionSelect = document.getElementById('programSection');
    const sectionNewInput = document.getElementById('programSectionNew');
    const NEW_SECTION = '__new__';

    // Раздел программы: «Мои программы», любой из имеющихся или новый
    function fillSectionSelect(current) {
        const sections = getAllSections();
        sectionSelect.innerHTML = sections.map(sec =>
            `<option value="${escapeHtml(sec.key)}">${escapeHtml(sec.title)}</option>`).join('') +
            `<option value="${NEW_SECTION}">+ Новый раздел…</option>`;
        const value = current && sections.some(sec => sec.key === current) ? current : 'programs';
        sectionSelect.value = value;
        sectionNewInput.value = '';
        sectionNewInput.hidden = true;
    }
    sectionSelect.addEventListener('change', () => {
        sectionNewInput.hidden = sectionSelect.value !== NEW_SECTION;
        if (!sectionNewInput.hidden) sectionNewInput.focus();
    });
    function chosenSection() {
        if (sectionSelect.value !== NEW_SECTION) return sectionSelect.value;
        const title = sectionNewInput.value.trim().replace(/\s+/g, ' ');
        if (!title) return null;
        const same = getAllSections().find(sec => sec.title.toLowerCase() === title.toLowerCase());
        return same ? same.key : `custom:${title}`;
    }

    let editingName = null;   // имя программы, которую редактируем (null — новая)
    let selected = [];        // точки программы (копии)
    let currentResults = [];

    function copyPoint(p) {
        return {
            name: p.name,
            dispersion: p.dispersion || '',
            description: p.description || '',
            images: Array.isArray(p.images) ? [...p.images] : []
        };
    }

    // Все точки базы без повторов (по коду), с числом патологий
    function allUniquePoints() {
        const byCode = new Map();
        pathologiesData.forEach(path => {
            path.point.forEach(pt => {
                const code = pointCode(pt.name);
                const entry = byCode.get(code);
                if (entry) {
                    entry.count++;
                    // Предпочитаем запись с описанием и фото
                    if ((!entry.point.description && pt.description) ||
                        (!(entry.point.images || []).length && (pt.images || []).length)) {
                        entry.point = pt;
                    }
                } else {
                    byCode.set(code, { point: pt, count: 1 });
                }
            });
        });
        return Array.from(byCode.values());
    }

    function normalize(s) {
        return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[\s\-–]+/g, '');
    }

    function search(query) {
        const q = normalize(query);
        if (!q) return [];
        const items = allUniquePoints();
        const scored = [];
        items.forEach(it => {
            const name = normalize(it.point.name);
            const code = normalize(pointCode(it.point.name));
            let score = -1;
            if (code === q) score = 0;
            else if (code.startsWith(q)) score = 1;
            else if (name.includes(q)) score = 2;
            if (score >= 0) scored.push({ ...it, score });
        });
        scored.sort((a, b) => a.score - b.score || a.point.name.localeCompare(b.point.name, 'ru', { numeric: true }));
        return scored.slice(0, 30);
    }

    function isSelected(point) {
        const code = pointCode(point.name);
        return selected.some(p => pointCode(p.name) === code);
    }

    function renderResults() {
        const q = searchInput.value.trim();
        currentResults = search(q);
        if (!q) {
            resultsEl.innerHTML = '';
            resultsEl.hidden = true;
            return;
        }
        resultsEl.hidden = false;
        if (!currentResults.length) {
            resultsEl.innerHTML = '<div class="list-group-item text-muted small">Точка не найдена</div>';
            return;
        }
        resultsEl.innerHTML = currentResults.map((r, i) => {
            const added = isSelected(r.point);
            return `<button type="button" class="list-group-item list-group-item-action program-result${added ? ' is-added' : ''}" data-i="${i}">
                <span class="me-auto">${escapeHtml(r.point.name)}
                    <span class="text-muted small d-block">${escapeHtml(getShortArea(r.point.dispersion))} · в ${r.count} патол.</span>
                </span>
                <i class="bi ${added ? 'bi-check-circle-fill text-success' : 'bi-plus-circle'}"></i>
            </button>`;
        }).join('');
    }

    function addPoint(point) {
        if (isSelected(point)) {
            showToast('Эта точка уже есть в программе');
            return false;
        }
        selected.push(copyPoint(point));
        renderList();
        return true;
    }

    function renderList() {
        countEl.textContent = selected.length ? `${selected.length} т.` : '';
        emptyEl.hidden = selected.length > 0;
        listEl.innerHTML = selected.map((p, i) => `
            <li class="program-row" data-i="${i}">
                <span class="program-num">${i + 1}.</span>
                <span class="program-row-name">${escapeHtml(p.name)}
                    <span class="text-muted small d-block">${escapeHtml(getShortArea(p.dispersion))}</span>
                </span>
                <button type="button" class="btn btn-sm btn-light" data-act="up" ${i === 0 ? 'disabled' : ''} title="Выше" aria-label="Выше"><i class="bi bi-arrow-up"></i></button>
                <button type="button" class="btn btn-sm btn-light" data-act="down" ${i === selected.length - 1 ? 'disabled' : ''} title="Ниже" aria-label="Ниже"><i class="bi bi-arrow-down"></i></button>
                <button type="button" class="btn btn-sm btn-light text-danger" data-act="del" title="Убрать" aria-label="Убрать"><i class="bi bi-x-lg"></i></button>
            </li>`).join('');
        if (!resultsEl.hidden) renderResults();
    }

    function fillFromSelect() {
        fromSelect.innerHTML = '<option value="">+ Добавить все точки из патологии…</option>' +
            pathologiesData
                .filter(p => p.name !== editingName)
                .map(p => `<option value="${escapeHtml(p.name)}">${escapeHtml(p.name)} (${p.point.length})</option>`)
                .join('');
    }

    function openProgramModal(name) {
        const existing = name ? findPathology(name) : null;
        editingName = existing ? existing.name : null;
        selected = existing ? existing.point.map(copyPoint) : [];
        titleEl.textContent = existing ? 'Изменить программу' : 'Новая программа';
        nameInput.value = existing ? existing.name : '';
        fillSectionSelect(existing ? classifyPathology(existing).key : 'programs');
        searchInput.value = '';
        resultsEl.innerHTML = '';
        resultsEl.hidden = true;
        fillFromSelect();
        renderList();
        modal.show();
        setTimeout(() => (existing ? searchInput : nameInput).focus(), 300);
    }
    window.openProgramModal = openProgramModal;

    // --- события ---
    searchInput.addEventListener('input', renderResults);
    searchInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
            e.preventDefault();
            const first = currentResults.find(r => !isSelected(r.point));
            if (first && addPoint(first.point)) {
                searchInput.value = '';
                renderResults();
            }
        } else if (e.key === 'Escape' && searchInput.value) {
            e.stopPropagation();
            searchInput.value = '';
            renderResults();
        }
    });

    resultsEl.addEventListener('click', e => {
        const btn = e.target.closest('.program-result');
        if (!btn) return;
        const r = currentResults[parseInt(btn.dataset.i, 10)];
        if (r && addPoint(r.point)) {
            searchInput.value = '';
            renderResults();
            searchInput.focus();
        }
    });

    listEl.addEventListener('click', e => {
        const btn = e.target.closest('button[data-act]');
        if (!btn) return;
        const i = parseInt(btn.closest('.program-row').dataset.i, 10);
        const act = btn.dataset.act;
        if (act === 'up' && i > 0) [selected[i - 1], selected[i]] = [selected[i], selected[i - 1]];
        else if (act === 'down' && i < selected.length - 1) [selected[i + 1], selected[i]] = [selected[i], selected[i + 1]];
        else if (act === 'del') selected.splice(i, 1);
        renderList();
    });

    fromSelect.addEventListener('change', () => {
        const src = findPathology(fromSelect.value);
        fromSelect.value = '';
        if (!src) return;
        let added = 0;
        src.point.forEach(p => { if (!isSelected(p)) { selected.push(copyPoint(p)); added++; } });
        renderList();
        showToast(added ? `Добавлено точек: ${added}` : 'Все эти точки уже есть в программе');
        if (!nameInput.value.trim()) nameInput.value = src.name + ' — моя программа';
    });

    document.getElementById('saveProgramBtn')?.addEventListener('click', () => {
        const name = nameInput.value.trim().replace(/\s+/g, ' ');
        if (!name) {
            alert('Введите название программы');
            nameInput.focus();
            return;
        }
        if (!selected.length) {
            alert('Добавьте хотя бы одну точку');
            searchInput.focus();
            return;
        }
        const section = chosenSection();
        if (!section) {
            alert('Введите название нового раздела');
            sectionNewInput.focus();
            return;
        }
        const clash = pathologiesData.find(p => p.name.toLowerCase() === name.toLowerCase() && p.name !== editingName);
        if (clash) {
            alert(`Патология или программа «${clash.name}» уже есть. Выберите другое название.`);
            nameInput.focus();
            return;
        }

        const points = selected.map(copyPoint);
        if (editingName) {
            const prog = findPathology(editingName);
            if (prog) {
                prog.point = points;
                if (section === 'programs') delete prog.section; else prog.section = section;
                if (prog.name !== name) {
                    // История хранит имя патологии — переносим записи на новое имя
                    const history = loadHistory();
                    let moved = 0;
                    history.records.forEach(r => {
                        if (r.pathologyName === prog.name) { r.pathologyName = name; moved++; }
                    });
                    if (moved) saveHistory(history);
                    prog.name = name;
                }
            }
        } else {
            const prog = { name, links: [], point: points };
            if (section !== 'programs') prog.section = section;
            pathologiesData.push(prog);
        }
        sortPathologies();
        afterDataChange();
        modal.hide();
        showToast(editingName ? 'Программа сохранена' : `Программа «${name}» создана`);

        // Показать программу на главной
        const search = document.getElementById('mainSearchInput');
        if (search && search.value) { search.value = ''; applyMainFilter(); }
        if (typeof showPage === 'function') { setActiveNav('home'); showPage('main'); }
        const idx = pathologiesData.findIndex(p => p.name === name);
        const collapseEl = document.getElementById(`collapse-${idx}`);
        if (collapseEl) {
            const sectionEl = collapseEl.closest('.section-collapse');
            if (sectionEl) bootstrap.Collapse.getOrCreateInstance(sectionEl, { toggle: false }).show();
            bootstrap.Collapse.getOrCreateInstance(collapseEl, { toggle: false }).show();
            setTimeout(() => collapseEl.closest('.accordion-item')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 350);
        }
    });

    document.getElementById('btn-add-program')?.addEventListener('click', () => openProgramModal(null));
})();
