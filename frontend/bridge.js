// Rust 持有游戏状态。界面只保留导航、当前选中项和通知动画，便于沿用网页版模板。
let snapshot;
let DRUGS, DEVICES, DEPARTMENTS, SURGERIES, ABBREV_TIPS;
const gameState = {
    screen: 'menu', settings: {}, patients: [], notifications: [],
    selectedPatientId: null, extractedNotifId: null
};

function getCaseById(id) {
    return snapshot.cases.find(c => c.id === id);
}

function displayOrders(ids, catalog) {
    return ids.map(id => catalog.find(item => item.id === id)?.displayName || id).join('、');
}

function surgeryPresentation(p) {
    return {choices:p.options.surgery, hasSurgicalIndication:p.options.surgery.some(c => c.hint)};
}

function patientView(p, index) {
    const data = snapshot.cases[p.case];
    const surgery = getSurgeryById(p.surgery_id);
    const inSurgery = p.surgery_until > 0;
    return {
        ...p, uid: String(index), caseData: data, options: snapshot.options[index],
        visitMinutes: p.visit, sex: data.sex, slotKey: p.slot,
        label: (data.initialLabel || data.title) + (p.variant > 0 ? '（变体）' : ''),
        faceId: p.face, severityTier: p.severity, deathCountdown: p.countdown,
        needsAdmission: p.needs_admission, isReturned: p.returns > 0,
        hasSeenPhysicalExam: p.physical, examsDone: p.exams,
        diagnosisId: p.diagnosis, diagnosisCorrect: p.correct,
        drugsUsed: p.drugs, devicesUsed: p.devices,
        drugsConfirmed: p.drugs_confirmed, devicesConfirmed: p.devices_confirmed,
        consultCompleted: p.consulted, lastCompletenessReport: p.report,
        inSurgery, surgeryResolved: p.surgery_done,
        surgeryState: inSurgery ? {displayName:surgery?.displayName, completeAt:p.surgery_until} : null,
        surgeryHistory: p.surgery_history
    };
}

function syncView(view) {
    snapshot = view;
    DRUGS = view.drugs;
    DEVICES = view.devices;
    DEPARTMENTS = view.departments;
    SURGERIES = view.surgeries;
    ABBREV_TIPS = view.abbreviations;
    const shiftType = view.level % 2 ? 'day' : 'night';
    const patients = view.patients.map(patientView);
    Object.assign(gameState, {
        caseDataLoaded: view.cases.length > 0,
        mode: view.mode, department: view.department, difficulty: view.difficulty,
        shiftType, shiftNumber: view.level, gameMinutes: view.now, overtimeActive: view.overtime,
        patients, waitingQueue: patients.filter(p => p.status === 'waiting'),
        score: view.score, shiftRating: view.rating, endedEarly: view.early,
        usedHintsThisShift: view.used_hints, handoffTips: view.tips,
        deaths: view.stats.deaths, returnHospitalCount: view.stats.returns,
        successfulSurgeries: view.stats.successful_surgeries, wrongSurgeries: view.stats.wrong_surgeries,
        redundantSurgeries: view.stats.redundant_surgeries,
        activeRunSnapshot: view.phase === 'game' ? {department:view.department, shiftType, gameMinutes:view.now} : null,
        encyclopedia: Object.fromEntries(view.collection.map(index => {
            const c = view.cases[index];
            return [c.id, {seenVariantIds:view.variants[index] || [c.id], records:[{
                correctDiagnosis:getCorrectDiagnosisText(c), correctTreatment:getCorrectTreatmentText(c)
            }]}];
        }))
    });
    if (!getSelectedPatient()) gameState.selectedPatientId = null;
}

function loadPreferences() {
    gameState.tutorialPromptSeen = !!snapshot.settings.tutorialPromptSeen;
    gameState.settings = {...snapshot.settings};
    applyMotionPreference();
    document.documentElement.style.setProperty('--font-scale',String(gameState.settings.fontScale / 100));
}

function resetPanels() {
    for (const id of notifDismissTimers.keys()) clearNotifDismissTimer(id);
    gameState.notifications = [];
    gameState.extractedNotifId = null;
    gameState.selectedPatientId = null;
    resetMobileUIState();
}

function levelPicker() {
    const items = snapshot.progress.map((stars, i) =>
        `<option value="${i+1}" ${i >= snapshot.unlocked ? 'disabled' : ''} ${gameState.shiftNumber === i+1 ? 'selected' : ''}>第${i+1}班 ${i >= snapshot.unlocked ? '未解锁' : '★'.repeat(stars)}</option>`);
    return `<label>关卡 <select id="levelPicker">${items.join('')}</select></label>`;
}

document.addEventListener('change', event => {
    if (event.target.id === 'levelPicker') {
        gameState.shiftNumber = Number(event.target.value);
        renderScreen();
        document.getElementById('levelPicker').focus();
    }
});

function startShift({openTutorial = false} = {}) {
    const start = () => dispatch({
        kind:'start', mode:'campaign', department:'psychiatry',
        difficulty:gameState.difficulty, level:gameState.shiftNumber
    }, openTutorial);
    if (snapshot.phase === 'game') {
        renderScreen();
        showModal('重新开始值班', '新班次将覆盖进行中的班次。', [
            {label:'开始新班次', action:start},
            {label:'取消', cls:'btn-secondary', action:closeModal}
        ]);
    } else start();
}

function resumeActiveRun() {
    syncView(snapshot);
    gameState.screen = 'game';
    resetPanels();
    renderScreen();
    publishNotices(snapshot.notices.slice(-3));
}

function publishNotices(messages, action = {}, previous = null) {
    // 复诊姓名包含初诊姓名，先试最长的姓名，避免点击通知跳回原就诊记录。
    const patients = [...gameState.patients].sort((a,b) => b.name.length - a.name.length);
    for (const text of messages.slice(-6)) {
        const p = patients.find(row => text.startsWith(row.name)) ||
            patients.find(row => text.includes(row.name));
        if (action.kind === 'discharge' && p?.uid === String(action.i)) continue;
        const type = /恶化返院|返回医院/.test(text) ? 'return_urgent'
            : /查体|检查结果/.test(text) ? 'lab'
            : /预约手术/.test(text) ? 'surgery_sched'
            : /术后/.test(text) ? 'surgery_warn'
            : /复诊|出院|转科/.test(text) ? 'followup'
            : /恶化|死亡|加重|离开|会诊|好转|危重|去世|超时离院/.test(text) ? 'change' : 'admit';
        pushNotification(type, p?.uid, p?.status === 'waiting' ? 'waiting' : p?.slotKey,
            p ? text.replace(p.name,'').replace(/^[ ·]+/, '') : text);
    }
    if (action.kind === 'discharge') {
        const p = gameState.patients[action.i];
        const report = p.report;
        if (previous.patients[action.i].slot.startsWith('op-') && report?.totalScore != null) {
            pushNotification('finish_diag', p.uid, '', '查看诊断完整性', {report});
        } else {
            const receipt = report?.receipt;
            pushNotification('followup', p.uid, '已出院', receipt ? receiptSummary(receipt) : '已办理出院', {receipt});
        }
    }
}

// 通知只保存最近一段，匹配前后快照的重叠部分以免达到上限后漏掉新消息。
function newNotices(before, after) {
    let length = Math.min(before.length, after.length);
    while (length && !before.slice(-length).every((s, i) => s === after[i])) length--;
    return after.slice(length);
}

function clinical(p, kind, choices = []) {
    dispatch({kind, i:Number(p.uid), choices});
}

let sequence = Promise.resolve();
let busy = false;
function dispatch(action, openTutorial = false) {
    const preference = ['settings','tutorial'].includes(action.kind);
    if (!preference && busy) return;
    if (!preference) busy = true;
    // 设置可能连续提交，串行调用避免较早的返回值覆盖后一次修改。
    sequence = sequence.then(async () => {
        const view = await window.__TAURI__.core.invoke('action', {a:action});
        if (preference) {
            snapshot = view;
            if (gameState.screen === 'game') {
                syncView(view);
                renderHUD();
            }
            return;
        }
        const previous = snapshot;
        const starting = ['start','reset','view'].includes(action.kind);
        const notices = newNotices(starting ? [] : previous.notices, view.notices);
        if (starting) resetPanels();
        syncView(view);
        if (action.kind === 'view' || action.kind === 'reset') {
            loadPreferences();
            gameState.screen = 'menu';
            if (snapshot.tutorial) setTutorial(false);
        } else {
            gameState.screen = view.phase === 'fail' ? 'campaign_fail' : view.phase;
        }
        closeModal();
        renderScreen();
        if (gameState.screen === 'game') {
            publishNotices(notices, action, previous);
            if (view.stats.wrong_diagnoses > previous.stats.wrong_diagnoses ||
                view.stats.wrong_treatments > previous.stats.wrong_treatments) audioEngine.triggerErrorMusic();
            if (openTutorial) openTutorialOverlay();
            const task = {physical:'physical_exam',exam:'exam_submitted',diagnosis:'diag_submitted'}[action.kind];
            if (task) notifyTutorialAction(task);
        }
    }).catch(error => {
        console.error(error);
        if (snapshot) renderScreen();
        showModal('操作未完成', escapeHtml(error.message || error), [
            {label:'知道了', action:closeModal}
        ]);
    }).finally(() => { if (!preference) busy = false; });
    return sequence;
}

function saveSettings() {
    dispatch({kind:'settings', settings:{...gameState.settings, tutorialPromptSeen:gameState.tutorialPromptSeen}});
}

function setTutorial(enabled) {
    dispatch({kind:'tutorial', enabled});
}

dispatch({kind:'view'});
// 页面点击关闭缩写弹窗
document.addEventListener('click', (e) => {
    if (!e.target.closest('.abbrev-tip') && !e.target.closest('.abbrev-popover')) {
        closeAbbrevPopover();
    }
});
document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
        if (document.querySelector('.abbrev-popover')) {
            closeAbbrevPopover();
        } else if (document.querySelector('.modal-backdrop')) {
            closeModal();
        }
        return;
    }
    if (event.key !== 'Tab') return;
    const modal = document.querySelector('.modal-panel');
    if (!modal) return;
    const focusable = Array.from(modal.querySelectorAll(
        'button:not(:disabled), input:not(:disabled), [href], [tabindex]:not([tabindex="-1"])'
    )).filter(element => !element.classList.contains('hidden'));
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
    }
});
