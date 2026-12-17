function getCaseForEncyclopediaEntry(entryId) {
    return getCaseById(entryId) || getCaseById(String(entryId).split('__')[0]);
}

function getVariantLabel(variantId, baseCaseId) {
    if (variantId === baseCaseId) return '原病例';
    const match = String(variantId).match(/__v(\d+)$/);
    return match ? '变体 ' + match[1] : '变体';
}

function openEncyclopediaEntry(baseCaseId) {
    const entry = gameState.encyclopedia[baseCaseId];
    if (!entry) return;
    const variants = entry.seenVariantIds.length ? entry.seenVariantIds : [baseCaseId];
    let activeVariant = variants[0];

    function renderEntry(modalBody) {
        const caseData = getCaseForEncyclopediaEntry(activeVariant);
        if (!caseData) {
            modalBody.innerHTML = '<div class="empty-state">病例资料已不可用。</div>';
            return;
        }
        let html = `<div class="variant-switch">`;
        variants.forEach(id => {
            html += `<button class="${id === activeVariant ? 'selected' : ''}" data-variant-id="${escapeHtml(id)}">${escapeHtml(getVariantLabel(id, baseCaseId))}</button>`;
        });
        html += `</div><div class="narrative-title">${escapeHtml(caseData.title)}</div>
            <p style="font-size:12px;color:var(--muted);margin-bottom:8px;">${getDeptName(caseData.department)} · ${escapeHtml(caseData.sex === 'female' ? '女性' : '男性')} · ${caseData.ageRange?.[0] ?? ''}–${caseData.ageRange?.[1] ?? ''} 岁</p>
            <div class="info-block"><h4>主诉</h4><p>${escapeHtml(caseData.formalChart?.chiefComplaintFormal || caseData.chiefComplaint || caseData.title)}</p></div>
            <div class="info-block"><h4>门诊摘要</h4><p>${escapeHtml(caseData.medicalRecord || '')}</p></div>
            <h3 style="font-size:14px;margin:14px 0 4px;">正确诊疗记录</h3>`;
        entry.records.forEach(record => {
            const label = record.kind === 'followup' ? '复诊' :
                record.kind === 'previous' ? '上次' : '初次';
            html += `<div class="encyclopedia-record">
                <h4>${label}</h4>
                <p><strong>正确诊断：</strong>${escapeHtml(record.correctDiagnosis)}</p>
                <p><strong>正确处置：</strong>${escapeHtml(record.correctTreatment)}</p>
            </div>`;
        });
        modalBody.innerHTML = html;
        modalBody.querySelectorAll('[data-variant-id]').forEach(button => {
            button.addEventListener('click', () => {
                activeVariant = button.dataset.variantId;
                renderEntry(modalBody);
            });
        });
        applyStaggerEntrance(modalBody, '.info-block, .encyclopedia-record, .variant-switch', 8);
    }

    showModalHTML(`
        <div class="modal-header"><h2>图鉴详情 · ${escapeHtml(getCaseForEncyclopediaEntry(baseCaseId)?.title || '病例')}</h2>
          <button class="modal-close" id="modalClose">×</button></div>
        <div class="modal-body" id="encyclopediaDetailBody"></div>
        <div class="modal-actions"><button class="btn-secondary" id="encyclopediaClose">关闭</button></div>
    `);
    renderEntry(document.getElementById('encyclopediaDetailBody'));
    document.getElementById('modalClose').addEventListener('click', closeModal);
    document.getElementById('encyclopediaClose').addEventListener('click', closeModal);
}

function drugReferenceText(value) {
    if (Array.isArray(value)) return value.map(drugReferenceText).filter(Boolean).join('；');
    return typeof value === 'string' ? value.trim() : '';
}

function getDrugReferencePage(drugs, keyword, pageIndex) {
    const normalize = text => drugReferenceText(text).normalize('NFKC').toLowerCase();
    const term = normalize(keyword);
    const named = drugs.filter(drug => drug && (drugReferenceText(drug.displayName) || drugReferenceText(drug.name)));
    const matching = named.filter(drug => [
        drug.displayName, drug.name, drug.aliases,
        drug.outpatient?.genericName, drug.outpatient?.tradeName
    ].some(value => normalize(value).includes(term)));
    const pageSize = 12;
    const pages = Math.max(1, Math.ceil(matching.length / pageSize));
    const page = Math.min(pages - 1, Math.max(0, Number.isInteger(pageIndex) ? pageIndex : 0));
    return { total: matching.length, catalogTotal: named.length, pages, page, pageSize,
        rows: matching.slice(page * pageSize, (page + 1) * pageSize) };
}

function renderDrugReferenceRows(rows) {
    if (!rows.length) return '<p class="empty-state">未找到匹配的药品。</p>';
    return rows.map(drug => {
        const ref = drug.outpatient || {};
        const firstText = (...values) => values.map(drugReferenceText).find(Boolean) || '资料未收录';
        const name = firstText(drug.displayName, drug.name);
        const category = drugReferenceText(drug.category);
        const status = drug.catalogOnly === true ?
            ('资料条目 · 未纳入开方目录') : '';
        const indications = firstText(ref.indications, ref.indication, drug.indication);
        const contraindications = firstText(ref.contraindications, ref.contraindication,
            drug.contraindications, drug.contraindication);
        return `<details class="info-block">
            <summary>${escapeHtml(name)}${status ? ` · ${escapeHtml(status)}` : ''}</summary>
            ${category ? `<p><strong>分类：</strong>${escapeHtml(category)}</p>` : ''}
            <p style="white-space:pre-line;overflow-wrap:anywhere"><strong>适应证：</strong>${escapeHtml(indications)}</p>
            <p style="white-space:pre-line;overflow-wrap:anywhere"><strong>禁忌：</strong>${escapeHtml(contraindications)}</p>
        </details>`;
    }).join('');
}

function openDrugReference(trigger) {
    showModalHTML(`
        <div class="modal-header"><h2 id="drugReferenceTitle">药品资料库</h2>
            <button class="modal-close" id="drugReferenceClose" type="button" aria-label="关闭药品资料库">×</button></div>
        <div class="modal-body">
            <p id="drugReferenceHelp">游戏学习资料，不用于现实用药决策。</p>
            <label for="drugReferenceSearch">药品名称</label>
            <input id="drugReferenceSearch" class="pharmacy-search" type="search" placeholder="输入药名关键词" autocomplete="off">
            <p id="drugReferenceCount" role="status" aria-live="polite"></p>
            <div id="drugReferenceResults"></div>
        </div>
        <div class="modal-actions">
            <button class="btn-secondary" id="drugReferencePrev" type="button">上一页</button>
            <button class="btn-secondary" id="drugReferenceNext" type="button">下一页</button>
        </div>
    `);
    const search = document.getElementById('drugReferenceSearch');
    const results = document.getElementById('drugReferenceResults');
    const count = document.getElementById('drugReferenceCount');
    const prev = document.getElementById('drugReferencePrev');
    const next = document.getElementById('drugReferenceNext');
    const dismiss = document.getElementById('drugReferenceClose');
    const backdrop = document.getElementById('modalBackdrop');
    const panel = dismiss.closest('[role="dialog"]');
    panel.setAttribute('aria-labelledby', 'drugReferenceTitle');
    panel.setAttribute('aria-describedby', 'drugReferenceHelp');
    let page = 0;
    const paint = () => {
        const view = getDrugReferencePage(DRUGS, search.value, page);
        page = view.page;
        const first = page * view.pageSize + 1;
        count.textContent = view.total
            ? `找到 ${view.total} 种（共 ${view.catalogTotal} 种） · 显示第 ${first}–${first + view.rows.length - 1} 种 · 第 ${page + 1}/${view.pages} 页`
            : `找到 0 种（共 ${view.catalogTotal} 种）`;
        results.innerHTML = renderDrugReferenceRows(view.rows);
        prev.disabled = page === 0;
        next.disabled = page + 1 >= view.pages;
        if (document.activeElement === prev && prev.disabled) (next.disabled ? search : next).focus();
        if (document.activeElement === next && next.disabled) (prev.disabled ? search : prev).focus();
    };
    const dismissDialog = () => {
        closeModal();
        trigger?.focus();
    };
    search.addEventListener('input', () => { page = 0; paint(); });
    prev.addEventListener('click', () => { page--; paint(); });
    next.addEventListener('click', () => { page++; paint(); });
    dismiss.addEventListener('click', dismissDialog);
    backdrop.addEventListener('click', event => {
        if (event.target !== backdrop) return;
        event.stopImmediatePropagation();
        dismissDialog();
    }, true);
    panel.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            dismissDialog();
            return;
        }
        if (event.key !== 'Tab') return;
        event.stopPropagation();
        const focusable = Array.from(panel.querySelectorAll('button:not([disabled]), input, summary'));
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
        }
    });
    paint();
    search.focus();
}

function renderEncyclopediaScreen() {
    const container = document.getElementById('screenContainer');
    if (!container) return;
    const entries = Object.entries(gameState.encyclopedia || {});
    let content = '';
    if (entries.length === 0) {
        content = '<div class="empty-state">还没有收录病例。给出诊断后才会收录。</div>';
    } else {
        content = '<div class="encyclopedia-groups">';
        DEPARTMENTS.forEach(dept => {
            const cases = entries
                .map(([baseId, entry]) => ({ baseId, entry, caseData: getCaseForEncyclopediaEntry(baseId) }))
                .filter(item => item.caseData && item.caseData.department === dept.id);
            if (!cases.length) return;
            content += `<section class="encyclopedia-group"><h3>${dept.name}</h3>`;
            cases.forEach(item => {
                content += `<button class="encyclopedia-entry" data-encyclopedia-id="${escapeHtml(item.baseId)}">
                    ${escapeHtml(item.caseData.title)}
                    <span style="display:block;color:var(--muted);font-size:11px;">已见 ${item.entry.seenVariantIds.length} 个版本 · ${item.entry.records.length} 条诊疗记录</span>
                </button>`;
            });
            content += '</section>';
        });
        content += '</div>';
    }
    container.innerHTML = `
        <div class="menu-screen sub-screen">
            <h2 class="screen-sticky-title">图鉴</h2>
            <p class="subtitle">只读资料 · 给出诊断后才会收录</p>
            <p><button class="btn-secondary" id="btnDrugReference" type="button">药品资料库</button></p>
            ${content}
            <div class="screen-footer-actions">
                <button class="btn-secondary" id="btnEncyclopediaBack">返回主菜单</button>
            </div>
        </div>`;
    const drugReference = document.getElementById('btnDrugReference');
    drugReference.addEventListener('click', () => openDrugReference(drugReference));
    document.getElementById('btnEncyclopediaBack').addEventListener('click', () => {
        if (typeof transitionToScreen === 'function') {
            transitionToScreen('menu', 'back');
        } else {
            gameState.screen = 'menu';
            renderScreen();
        }
    });
    container.querySelectorAll('[data-encyclopedia-id]').forEach(button => {
        button.addEventListener('click', () => openEncyclopediaEntry(button.dataset.encyclopediaId));
    });
    applyStaggerEntrance(container, '.encyclopedia-group, .empty-state', 8);
}
