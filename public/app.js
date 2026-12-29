'use strict';

const $ = id => document.getElementById(id);
const $$ = selector => [...document.querySelectorAll(selector)];

// 所有來自資料庫 / Excel 的內容，放進 HTML 前都必須經過 esc()
const esc = value => String(value ?? '').replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let currentBatch = null;
let allRecords = [];
let allKeywords = [];
let batches = [];

// ---------------- 共用 ----------------
async function api(url, { method = 'GET', body } = {}) {
    const options = { method, headers: { 'X-Requested-With': 'fetch' } };
    if (body instanceof FormData) {
        options.body = body;
    } else if (body !== undefined) {
        options.headers['Content-Type'] = 'application/json';
        options.body = JSON.stringify(body);
    }
    const res = await fetch(url, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
        if (res.status === 401 && url !== '/api/login' && url !== '/api/auth/change-password') showLogin();
        throw new Error(data.error || `請求失敗（${res.status}）`);
    }
    return data;
}

function setMessage(id, text, type) {
    const el = $(id);
    el.textContent = text;
    el.classList.remove('success', 'error', 'info');
    if (type) el.classList.add(type);
}

let toastTimer;
function toast(text, type = 'success', duration = 4000) {
    setMessage('toast', text, type);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => setMessage('toast', ''), duration);
}

// 包住事件處理，錯誤一律顯示給使用者
const run = fn => async (...args) => {
    try {
        await fn(...args);
    } catch (error) {
        console.error(error);
        toast(error.message, 'error', 6000);
    }
};

// ---------------- 登入 / 帳號 ----------------
function showLogin() {
    $('mainPage').classList.add('hidden');
    $('loginPage').classList.remove('hidden');
}

// 只控制畫面顯示；實際權限由伺服器把關
const PERMISSION_LABELS = {
    view_results: '查看績效結果',
    view_bonus: '查看獎金分配',
    view_records: '查看工單明細',
    export: '匯出報表',
    upload: '上傳與匯入資料',
    settings: '修改權重與重新計算',
    lists: '管理關鍵字與設備類型',
    admin: '系統管理與使用者權限'
};
let me = { permissions: [], sso: false };
const can = permission => me.permissions.includes(permission);

function showMain(status) {
    me = status;
    $('loginPage').classList.add('hidden');
    $('mainPage').classList.remove('hidden');
    $('userInfo').textContent = status.username;
    $('currentUsername').value = status.username;
    // local：只有帳號密碼登入者能改密碼；account：分頁內至少有一張卡片可用
    const allowed = { local: !status.sso, account: !status.sso || can('admin') };
    $$('[data-perm]').forEach(el => { el.hidden = !(allowed[el.dataset.perm] ?? can(el.dataset.perm)); });
    // 沒有上傳權限的人在第一個分頁只看得到歷史紀錄
    document.querySelector('[data-tab="upload"]').textContent = can('upload') ? '📤 上傳資料' : '🗂️ 歷史紀錄';
}

$('loginForm').addEventListener('submit', async event => {
    event.preventDefault();
    try {
        await api('/api/login', { method: 'POST', body: { username: $('loginUsername').value, password: $('loginPassword').value } });
        $('loginPassword').value = '';
        setMessage('loginMessage', '');
        await init();
    } catch (error) {
        setMessage('loginMessage', error.message, 'error');
    }
});

$('passwordForm').addEventListener('submit', async event => {
    event.preventDefault();
    const oldPassword = $('oldPassword').value;
    const newPassword = $('newPassword').value;
    if (newPassword !== $('confirmPassword').value) {
        return setMessage('changePasswordMessage', '新密碼與確認密碼不符', 'error');
    }
    try {
        await api('/api/auth/change-password', { method: 'POST', body: { oldPassword, newPassword } });
        ['oldPassword', 'newPassword', 'confirmPassword'].forEach(id => { $(id).value = ''; });
        setMessage('changePasswordMessage', '密碼修改成功', 'success');
    } catch (error) {
        setMessage('changePasswordMessage', error.message, 'error');
    }
});

// ---------------- 分頁 ----------------
function showTab(name) {
    $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
    $$('.panel').forEach(p => p.classList.toggle('active', p.id === `panel-${name}`));
    if (name === 'settings') run(loadDeviceReference)();
}
function showBatch() {
    if (can('view_results')) showTab('results');
    else if (can('view_records')) showTab('records');
}
$$('.tab').forEach(tab => tab.addEventListener('click', () => showTab(tab.dataset.tab)));

// ---------------- 上傳與歷史 ----------------
const uploadZone = $('uploadZone');
const fileInput = $('fileInput');

uploadZone.addEventListener('click', () => fileInput.click());
uploadZone.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
});
uploadZone.addEventListener('dragover', e => { e.preventDefault(); uploadZone.classList.add('dragover'); });
uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('dragover'));
uploadZone.addEventListener('drop', e => {
    e.preventDefault();
    uploadZone.classList.remove('dragover');
    if (e.dataTransfer.files.length) uploadFile(e.dataTransfer.files[0]);
});
fileInput.addEventListener('change', () => {
    if (fileInput.files.length) uploadFile(fileInput.files[0]);
    fileInput.value = '';
});

async function uploadFile(file) {
    setMessage('uploadMessage', '上傳中…', 'info');
    try {
        const form = new FormData();
        form.append('file', file);
        const data = await api('/api/upload', { method: 'POST', body: form });
        setMessage('uploadMessage', data.message, 'success');
        currentBatch = data.uploadBatch;
        await loadHistory();
        await Promise.all([loadResults(), loadRecords()]);
        showBatch();
        toast(data.message);
    } catch (error) {
        setMessage('uploadMessage', `上傳失敗：${error.message}`, 'error');
    }
}

// SQLite 的 CURRENT_TIMESTAMP 是 UTC
const formatTime = value => new Date(`${String(value).replace(' ', 'T')}Z`).toLocaleString('zh-TW', { hour12: false });

async function loadHistory() {
    batches = await api('/api/batches');
    renderHistory();
}

function renderHistory() {
    $('historyList').innerHTML = batches.map(b => `
        <button type="button" class="history-item ${b.upload_batch === currentBatch ? 'current' : ''}" data-batch="${esc(b.upload_batch)}">
            <span class="filename">${esc(b.original_filename || '未命名檔案')}</span>
            <span class="meta">${esc(formatTime(b.created_at))}　${esc(b.record_count)} 筆工單</span>
        </button>`).join('') || '<p class="empty">尚無歷史紀錄</p>';

    const current = batches.find(b => b.upload_batch === currentBatch);
    $('batchLabel').textContent = current ? `目前批次：${current.original_filename || formatTime(current.created_at)}` : '';
}

$('historyList').addEventListener('click', run(async e => {
    const item = e.target.closest('[data-batch]');
    if (!item) return;
    currentBatch = item.dataset.batch;
    renderHistory();
    await Promise.all([loadResults(), loadRecords()]);
    showBatch();
}));

// ---------------- 績效結果 ----------------
const MEDALS = ['🥇', '🥈', '🥉'];
async function loadResults() {
    if (!can('view_results')) return;
    const results = currentBatch ? await api(`/api/results/${currentBatch}`) : [];
    const sum = key => results.reduce((total, r) => total + (r[key] || 0), 0);
    const stats = [
        ['總工單數', sum('ticket_count')],
        ['總服務工時', sum('total_hours').toFixed(1)],
        ['平均複雜度', results.length ? (sum('avg_complexity') / results.length).toFixed(1) : '0.0'],
        ['工程人員數', results.length]
    ];
    $('statsGrid').innerHTML = stats.map(([label, value]) =>
        `<div class="card"><div class="label">${label}</div><div class="value">${esc(value)}</div></div>`).join('');

    $('resultsTable').innerHTML = results.map(r => {
        const diffClass = r.ratio_diff > 0 ? 'positive' : r.ratio_diff < 0 ? 'negative' : '';
        return `
        <tr class="${r.ranking <= 3 ? 'rank-top' : ''}">
            <td class="num" title="第 ${esc(r.ranking)} 名">${MEDALS[r.ranking - 1] || esc(r.ranking)}</td>
            <td>${esc(r.engineer)}</td>
            <td class="num"><strong>${esc(r.final_score)}</strong></td>
            <td class="num">${esc(r.ticket_count)}</td>
            <td class="num">${(r.total_hours || 0).toFixed(1)}</td>
            <td class="num">${(r.avg_complexity || 0).toFixed(1)}</td>
            <td class="num">${esc(r.high_complexity_count)}</td>
            ${can('view_bonus') ? `<td class="num"><strong>${esc(r.bonus_ratio)}%</strong></td>
            <td class="num">${esc(r.ticket_only_ratio)}%</td>
            <td class="num ${diffClass}">${r.ratio_diff > 0 ? '+' : ''}${esc(r.ratio_diff)}%</td>` : ''}
        </tr>`;
    }).join('') || `<tr><td colspan="${can('view_bonus') ? 10 : 7}" class="empty">尚無資料，請先上傳維護記錄單</td></tr>`;
}

// ---------------- 工單明細 ----------------
async function loadRecords() {
    if (!can('view_records')) return;
    if (!currentBatch) {
        allRecords = [];
    } else {
        [allRecords, allKeywords] = await Promise.all([api(`/api/records/${currentBatch}`), api('/api/keywords')]);
    }
    fillSelect('filterEngineer', allRecords.map(r => r.engineer));
    fillSelect('filterWorkType', allRecords.map(r => r.work_type));
    applyFilters();
}

function fillSelect(id, values) {
    const select = $(id);
    const previous = select.value;
    const unique = [...new Set(values.filter(Boolean).map(String))].sort();
    select.innerHTML = '<option value="">全部</option>' +
        unique.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
    select.value = unique.includes(previous) ? previous : '';
}

// 依目前關鍵字清單找出匹配項目（規則與後端 calculateKeywordScore 相同）
function findMatches(text) {
    const source = String(text || '');
    const upper = source.toUpperCase();
    const covered = new Set();
    const scored = new Set();
    const matches = [];
    [...allKeywords].sort((a, b) => b.keyword.length - a.keyword.length).forEach(kw => {
        const key = String(kw.keyword).toUpperCase();
        if (!key || scored.has(key)) return;
        for (let i = upper.indexOf(key); i !== -1; i = upper.indexOf(key, i + 1)) {
            const range = Array.from({ length: key.length }, (_, n) => i + n);
            if (range.some(n => covered.has(n))) continue;
            range.forEach(n => covered.add(n));
            scored.add(key);
            matches.push({ start: i, end: i + key.length, label: `${kw.keyword}(${String(kw.level)[0]})` });
            break;
        }
    });
    return matches;
}

// 逐段跳脫後再加上標示，避免在已跳脫的字串上切割
function highlight(text, matches) {
    const source = String(text || '');
    if (!source) return '-';
    let html = '';
    let last = 0;
    [...matches].sort((a, b) => a.start - b.start).forEach(m => {
        html += esc(source.slice(last, m.start)) + `<mark>${esc(source.slice(m.start, m.end))}</mark>`;
        last = m.end;
    });
    return html + esc(source.slice(last));
}

const levelClass = level => level === '高' ? 'high' : level === '中' ? 'mid' : 'low';
const badge = level => `<span class="badge badge-${levelClass(level)}">${esc(level)}</span>`;

function detailHtml(r) {
    const d = r.complexityDetails || {};
    const info = d.levelDetails || {};
    const percent = w => Math.round((w || 0) * 100);
    const factors = [
        ['技術關鍵字', d.keywordScore, d.keywordWeight, d.keywordWeighted],
        ['處理工時', d.hoursScore, d.hoursWeight, d.hoursWeighted],
        ['設備類型', d.deviceScore, d.deviceWeight, d.deviceWeighted],
        ['非例行加分', d.routineScore, d.routineWeight, d.routineWeighted]
    ];
    const matched = ['高', '中', '低'].filter((_, i) => [info.hasHigh, info.hasMid, info.hasLow][i]);
    return `
        <div class="detail">
            <div class="factors">${factors.map(([name, score, weight, weighted]) => `
                <div class="factor">
                    <small>${name}（${percent(weight)}%）</small>
                    ${esc(score ?? 0)} × ${esc(weight ?? 0)} = <strong>${esc(weighted ?? 0)}</strong>
                </div>`).join('')}
            </div>
            <p>加權總分 <strong>${esc(d.total ?? 0)}</strong>，換算為 min(加權總分 ÷ ${esc(d.normalizationFactor || 25)} × 100, 100) = <strong>${esc(d.normalized ?? 0)}</strong>（目前設定）。儲存分數：<strong>${esc(r.complexity_score)}</strong></p>
            <p>匹配的關鍵字等級：${matched.length ? matched.join('、') + '專業度' : '無'}</p>
            <p>判定原因：${esc(info.levelReason || '無')}</p>
        </div>`;
}

function applyFilters() {
    const engineer = $('filterEngineer').value;
    const level = $('filterComplexity').value;
    const workType = $('filterWorkType').value;
    const search = $('filterKeyword').value.trim().toLowerCase();

    const rows = allRecords.filter(r =>
        (!engineer || String(r.engineer) === engineer) &&
        (!level || r.complexity_level === level) &&
        (!workType || String(r.work_type) === workType) &&
        (!search || String(r.process_description || '').toLowerCase().includes(search)));

    $('recordCount').textContent = `共 ${rows.length} 筆`;
    $('recordsTable').innerHTML = rows.map(r => {
        const matches = findMatches(r.process_description);
        return `
        <tr>
            <td><button type="button" class="toggle" data-id="${esc(r.id)}" aria-expanded="false" title="顯示計算明細">▶</button></td>
            <td>${esc(r.task_id || '-')}</td>
            <td>${r.call_date ? esc(new Date(r.call_date).toLocaleDateString('zh-TW')) : '-'}</td>
            <td>${esc(r.engineer)}</td>
            <td class="wrap-cell">${esc(r.work_type || '-')}</td>
            <td class="num">${esc(r.total_hours ?? '-')}</td>
            <td class="num"><strong>${esc(r.complexity_score)}</strong></td>
            <td>${badge(r.complexity_level)}</td>
            <td class="wrap-cell">${esc(matches.map(m => m.label).join(', ') || '-')}</td>
            <td class="desc">${highlight(r.process_description, matches)}</td>
        </tr>`;
    }).join('') || '<tr><td colspan="10" class="empty">沒有符合的工單</td></tr>';
}

// 明細在展開時才產生
$('recordsTable').addEventListener('click', e => {
    const button = e.target.closest('.toggle');
    if (!button) return;
    const row = button.closest('tr');
    const open = button.getAttribute('aria-expanded') === 'true';
    if (open) {
        row.nextElementSibling.remove();
    } else {
        const record = allRecords.find(r => String(r.id) === button.dataset.id);
        row.insertAdjacentHTML('afterend', `<tr class="detail-row"><td colspan="10">${detailHtml(record)}</td></tr>`);
    }
    button.setAttribute('aria-expanded', String(!open));
    button.textContent = open ? '▶' : '▼';
});

['filterEngineer', 'filterComplexity', 'filterWorkType'].forEach(id => $(id).addEventListener('change', applyFilters));
$('filterKeyword').addEventListener('input', applyFilters);

// ---------------- 權重 ----------------
const INDICATORS = {
    ticket_count: ['工單完成數', '該工程師完成的工單數量。同批次內做最小值-最大值正規化，越多分數越高。'],
    total_hours: ['總服務工時', '該工程師所有工單工時合計。正規化後越多分數越高。'],
    avg_complexity: ['平均案件複雜度', '該工程師工單複雜度分數的平均（組成比重見「複雜度公式權重」）。正規化後越高分數越高。'],
    high_complexity_count: ['高複雜度案件數', '等級為「高」的工單數量。正規化後越多分數越高。'],
    non_routine_ratio: ['非例行工作比例', '工作類別不含「例行」的工單比例。正規化後越高分數越高。'],
    diversity: ['服務多樣性', '不同工作類別數加上不同工作內容數。正規化後越高分數越高。'],
    efficiency: ['平均案件工時效率', '以 2.5 小時為理想值：max(0, 100 − |平均工時 − 2.5| ÷ 2.5 × 50)。']
};
const COMPLEXITY = { keyword: '技術關鍵字', hours: '處理工時', device: '設備類型', routine: '非例行加分' };

function weightInputs(containerId, weights, label) {
    $(containerId).innerHTML = weights.map(w => `
        <label class="weight-item">
            <span>${esc(label(w.name))}</span>
            <input type="number" data-name="${esc(w.name)}" value="${Math.round(w.weight * 100)}" min="0" max="100" step="5">
            <span>%</span>
        </label>`).join('');
}

async function loadWeights() {
    const [weights, complexity] = await Promise.all([api('/api/weights'), api('/api/complexity-weights')]);
    const label = name => INDICATORS[name]?.[0] || name;
    weightInputs('weightForm', weights, label);
    const order = Object.keys(COMPLEXITY);
    complexity.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
    weightInputs('complexityWeightForm', complexity, name => COMPLEXITY[name] || name);
    $('indicatorExplanation').innerHTML = weights.map(w =>
        `<dt>${esc(label(w.name))}</dt><dd>${esc(INDICATORS[w.name]?.[1] || '')}</dd>`).join('');
}

// 驗證總和後回傳權重物件
function readWeights(containerId, title) {
    const weights = {};
    $$(`#${containerId} input`).forEach(input => { weights[input.dataset.name] = Number(input.value) / 100; });
    const values = Object.values(weights);
    const total = values.reduce((a, b) => a + b, 0);
    if (values.some(v => !(v >= 0 && v <= 1)) || Math.abs(total - 1) > 0.01) {
        throw new Error(`${title}總和應為 100%，目前為 ${Math.round(total * 100)}%`);
    }
    return weights;
}

const putWeights = (url, weights) => api(url, { method: 'PUT', body: { weights } });

async function saveWeights() {
    await putWeights('/api/weights', readWeights('weightForm', '績效權重'));
    toast('績效權重已儲存');
}

async function saveComplexityWeights() {
    await putWeights('/api/complexity-weights', readWeights('complexityWeightForm', '複雜度權重'));
    toast('複雜度權重已儲存，重新計算後才會反映到既有分數');
}

async function recalculate() {
    if (!currentBatch) throw new Error('請先上傳資料');
    // 兩組權重都通過驗證才儲存與重算
    const performance = readWeights('weightForm', '績效權重');
    const complexity = readWeights('complexityWeightForm', '複雜度權重');
    await putWeights('/api/weights', performance);
    await putWeights('/api/complexity-weights', complexity);
    await api(`/api/recalculate/${currentBatch}`, { method: 'POST' });
    await Promise.all([loadResults(), loadRecords()]);
    showBatch();
    toast('已重新計算');
}

async function loadDeviceReference() {
    const types = await api('/api/device-types');
    $('deviceTypeReferenceList').innerHTML = types.map(t =>
        `<li>${esc(t.device_name)}：<strong>${esc(t.score)} 分</strong></li>`).join('') || '<li>目前無設備類型設定</li>';
}

// ---------------- 批次選取（關鍵字 / 設備類型共用） ----------------
function updateSelection(checkSelector, buttonId, allId) {
    const checks = $$(checkSelector);
    const count = checks.filter(c => c.checked).length;
    $(buttonId).textContent = `🗑️ 刪除選取 (${count})`;
    $(buttonId).disabled = count === 0;
    $(allId).checked = count > 0 && count === checks.length;
    $(allId).indeterminate = count > 0 && count < checks.length;
    checks.forEach(c => c.closest('.tag')?.classList.toggle('selected', c.checked));
}
const updateKeywordSelection = () => updateSelection('.kw-check', 'kwBatchDeleteBtn', 'kwSelectAll');
const updateDeviceSelection = () => updateSelection('.dt-check', 'dtBatchDeleteBtn', 'dtSelectAll');

async function batchDelete(checkSelector, url, noun, reload) {
    const ids = $$(`${checkSelector}:checked`).map(c => Number(c.value));
    if (!ids.length || !confirm(`確定要刪除選取的 ${ids.length} 個${noun}？此動作無法復原。`)) return;
    await api(url, { method: 'POST', body: { ids } });
    await reload();
    toast(`已刪除 ${ids.length} 個${noun}`);
}

async function importFile(input, url, noun, reload) {
    const file = input.files[0];
    input.value = '';
    if (!file || !confirm(`匯入將新增或更新${noun}，是否繼續？`)) return;
    const form = new FormData();
    form.append('file', file);
    const result = await api(url, { method: 'POST', body: form });
    let message = `匯入完成：新增 ${result.imported} 筆、更新 ${result.updated} 筆`;
    if (result.errors?.length) {
        message += `\n錯誤 ${result.errors.length} 筆：\n${result.errors.slice(0, 10).join('\n')}`;
    }
    await reload();
    toast(message, result.errors ? 'error' : 'success', result.errors ? 15000 : 4000);
}

// ---------------- 關鍵字 ----------------
async function loadKeywords() {
    allKeywords = await api('/api/keywords');
    const groups = { '高專業度': 'keywords-high', '中專業度': 'keywords-mid', '低專業度': 'keywords-low' };
    for (const [level, id] of Object.entries(groups)) {
        $(id).innerHTML = allKeywords.filter(k => k.level === level).map(k => `
            <span class="tag">
                <label>
                    <input type="checkbox" class="kw-check" value="${esc(k.id)}">
                    ${esc(k.keyword)}
                    <span class="score-label">${esc(k.score)}</span>
                </label>
                <button type="button" data-delete-keyword="${esc(k.id)}" title="刪除">✕</button>
            </span>`).join('') || '<span class="hint">尚無關鍵字</span>';
    }
    updateKeywordSelection();
}

$('panel-keywords').addEventListener('click', run(async e => {
    const button = e.target.closest('[data-delete-keyword]');
    if (!button || !confirm('確定要刪除此關鍵字？')) return;
    await api(`/api/keywords/${button.dataset.deleteKeyword}`, { method: 'DELETE' });
    await loadKeywords();
}));
$('panel-keywords').addEventListener('change', e => {
    if (e.target.id === 'kwSelectAll') $$('.kw-check').forEach(c => { c.checked = e.target.checked; });
    if (e.target.id === 'kwSelectAll' || e.target.classList.contains('kw-check')) updateKeywordSelection();
});

$('addKeywordForm').addEventListener('submit', run(async e => {
    e.preventDefault();
    const keyword = $('newKeyword').value.trim();
    if (!keyword) throw new Error('請輸入關鍵字');
    const level = $('newKeywordLevel').value;
    const score = { '高專業度': 25, '中專業度': 10, '低專業度': 2 }[level];
    await api('/api/keywords', { method: 'POST', body: { keyword, level, score } });
    $('newKeyword').value = '';
    await loadKeywords();
}));

$('importKeywordFile').addEventListener('change', run(e => importFile(e.target, '/api/keywords/import', '關鍵字', loadKeywords)));

// ---------------- 設備類型 ----------------
async function loadDeviceTypes() {
    const types = await api('/api/device-types');
    $('deviceTypesList').innerHTML = types.map(t => `
        <tr>
            <td class="narrow"><input type="checkbox" class="dt-check" value="${esc(t.id)}" aria-label="選取"></td>
            <td>${esc(t.device_name)}</td>
            <td><input type="number" class="score" data-id="${esc(t.id)}" value="${esc(t.score)}" min="0" max="100" aria-label="分數"></td>
            <td class="num">
                <button type="button" class="btn btn-sm btn-primary" data-save="${esc(t.id)}" hidden>💾 儲存</button>
                <button type="button" class="btn btn-sm" data-delete-device="${esc(t.id)}">刪除</button>
            </td>
        </tr>`).join('') || '<tr><td colspan="4" class="empty">目前無設備類型</td></tr>';
    updateDeviceSelection();
}

const reloadDevices = () => Promise.all([loadDeviceTypes(), loadDeviceReference()]);

$('panel-device-types').addEventListener('input', e => {
    if (e.target.matches('input.score[data-id]')) {
        e.target.closest('tr').querySelector('[data-save]').hidden = false;
    }
});
$('panel-device-types').addEventListener('change', e => {
    if (e.target.id === 'dtSelectAll') $$('.dt-check').forEach(c => { c.checked = e.target.checked; });
    if (e.target.id === 'dtSelectAll' || e.target.classList.contains('dt-check')) updateDeviceSelection();
});
$('panel-device-types').addEventListener('click', run(async e => {
    const save = e.target.closest('[data-save]');
    const remove = e.target.closest('[data-delete-device]');
    if (save) {
        const input = save.closest('tr').querySelector('input.score');
        if (input.value === '' || !input.checkValidity()) throw new Error('請輸入有效的分數（0-100）');
        await api(`/api/device-types/${save.dataset.save}`, { method: 'PUT', body: { score: Number(input.value) } });
        await reloadDevices();
        toast('分數已更新');
    } else if (remove) {
        if (!confirm('確定要刪除此設備類型嗎？之後的計算將不再使用它。')) return;
        await api(`/api/device-types/${remove.dataset.deleteDevice}`, { method: 'DELETE' });
        await reloadDevices();
    }
}));

$('addDeviceForm').addEventListener('submit', run(async e => {
    e.preventDefault();
    const device_name = $('newDeviceName').value.trim();
    await api('/api/device-types', { method: 'POST', body: { device_name, score: Number($('newDeviceScore').value) } });
    $('newDeviceName').value = '';
    $('newDeviceScore').value = '';
    await reloadDevices();
}));

$('importDeviceFile').addEventListener('change', run(e => importFile(e.target, '/api/device-types/import', '設備類型', reloadDevices)));

// ---------------- 從維護記錄系統匯入 ----------------
let sjdcRange = null; // 預覽當下的區間，匯入以它為準

async function setupSjdc() {
    const { configured, url } = await api('/api/sjdc/status');
    $('sjdcOff').hidden = configured;
    $('sjdcBody').hidden = !configured;
    $('sjdcUrl').value = url;
    $('sjdcToken').value = '';
    $('sjdcToken').placeholder = configured ? '已設定（留空則沿用）' : '貼上金鑰';
    document.querySelector('[data-action="sjdc-test"]').disabled = !configured;
    document.querySelector('[data-action="sjdc-remove"]').disabled = !configured;
    if ($('sjdcFrom').value) return;
    // 預設上一個自然季
    const now = new Date();
    const quarterStart = Math.floor(now.getMonth() / 3) * 3;
    const iso = date => date.toLocaleDateString('sv-SE');
    $('sjdcFrom').value = iso(new Date(now.getFullYear(), quarterStart - 3, 1));
    $('sjdcTo').value = iso(new Date(now.getFullYear(), quarterStart, 0));
}

['sjdcFrom', 'sjdcTo'].forEach(id => $(id).addEventListener('change', () => {
    $('sjdcPreview').hidden = true;
    setMessage('sjdcMessage', '');
}));

$('sjdcForm').addEventListener('submit', async event => {
    event.preventDefault();
    $('sjdcPreview').hidden = true;
    setMessage('sjdcMessage', '查詢中…', 'info');
    try {
        const range = { from: $('sjdcFrom').value, to: $('sjdcTo').value };
        const info = await api('/api/sjdc/preview', { method: 'POST', body: range });
        if (!info.rowCount) {
            return setMessage('sjdcMessage', '此區間沒有資料，請先到維護記錄系統同步', 'error');
        }
        sjdcRange = range;
        setMessage('sjdcMessage', '');
        $('sjdcSummary').textContent = `${info.rowCount} 筆（${info.tasks} 件任務），任務日期 ${info.firstDate}～${info.lastDate}。`
            + `最後同步 ${info.lastSynced || '—'}` + (info.noForm ? `；另有 ${info.noForm} 件沒有紀錄單，不列入` : '');
        $('sjdcPeople').innerHTML = info.people.map(p => `
            <label class="check"><input type="checkbox" value="${esc(p.name)}" checked> ${esc(p.name)}<span class="count">${esc(p.rows)}</span></label>`).join('');
        $('sjdcIssues').hidden = !info.issues.length;
        $('sjdcIssues').querySelector('summary').textContent = `資料檢查：${info.issues.length} 項需確認`;
        $('sjdcIssues').querySelector('ul').innerHTML = info.issues.map(i => `<li>${esc(i.id)}　${esc(i.text)}</li>`).join('');
        $('sjdcPreview').hidden = false;
    } catch (error) {
        setMessage('sjdcMessage', error.message, 'error');
    }
});

async function sjdcImport() {
    const who = $$('#sjdcPeople input:checked').map(input => input.value);
    if (!who.length) throw new Error('請至少勾選一位人員');
    const button = document.querySelector('[data-action="sjdc-import"]');
    button.disabled = true;
    setMessage('sjdcMessage', '匯入中…', 'info');
    try {
        const data = await api('/api/sjdc/import', { method: 'POST', body: { ...sjdcRange, who } });
        setMessage('sjdcMessage', data.message, 'success');
        currentBatch = data.uploadBatch;
        await loadHistory();
        await Promise.all([loadResults(), loadRecords()]);
        showBatch();
        toast(data.message);
    } catch (error) {
        setMessage('sjdcMessage', `匯入失敗：${error.message}`, 'error');
    } finally {
        button.disabled = false;
    }
}

async function sjdcTest(prefix = '') {
    setMessage('sjdcConfigMessage', '測試中…', 'info');
    try {
        await api('/api/sjdc/test', { method: 'POST' });
        setMessage('sjdcConfigMessage', `${prefix}連線成功`, 'success');
    } catch (error) {
        setMessage('sjdcConfigMessage', `${prefix}${error.message}`, 'error');
    }
}

$('sjdcConfigForm').addEventListener('submit', async event => {
    event.preventDefault();
    try {
        await api('/api/sjdc/config', { method: 'PUT', body: { url: $('sjdcUrl').value, token: $('sjdcToken').value } });
        $('sjdcPreview').hidden = true;
        await setupSjdc();
        await sjdcTest('已儲存，');
    } catch (error) {
        setMessage('sjdcConfigMessage', error.message, 'error');
    }
});

async function sjdcRemove() {
    if (!confirm('移除後無法從維護記錄系統匯入，確定？')) return;
    await api('/api/sjdc/config', { method: 'DELETE' });
    $('sjdcPreview').hidden = true;
    await setupSjdc();
    setMessage('sjdcConfigMessage', '已移除連線設定', 'success');
}

// ---------------- 分頁圖示 ----------------
// 換掉網址參數，讓瀏覽器立刻重抓圖示
const refreshFavicon = () => { $('favicon').href = `/favicon?v=${Date.now()}`; };

$('faviconForm').addEventListener('submit', async event => {
    event.preventDefault();
    try {
        const form = new FormData();
        form.append('icon', $('faviconFile').files[0]);
        await api('/api/favicon', { method: 'POST', body: form });
        $('faviconForm').reset();
        refreshFavicon();
        setMessage('faviconMessage', '已更新分頁圖示', 'success');
    } catch (error) {
        setMessage('faviconMessage', error.message, 'error');
    }
});

async function faviconReset() {
    await api('/api/favicon', { method: 'DELETE' });
    refreshFavicon();
    setMessage('faviconMessage', '已還原預設', 'success');
}

// ---------------- M365 使用者與權限 ----------------
let users = [];
$('permList').innerHTML = Object.entries(PERMISSION_LABELS).map(([key, label]) =>
    `<label class="check"><input type="checkbox" value="${key}"${key.startsWith('view_') && key !== 'view_bonus' ? ' checked' : ''}> ${label}</label>`).join('');

async function loadUsers() {
    const data = await api('/api/users');
    users = data.users;
    $('ssoStatus').textContent = data.ssoEnabled
        ? '名單內的人通過 M365 驗證後直接登入。Cloudflare Access 政策也要允許同一個 Email。'
        : 'M365 登入尚未啟用（伺服器未設定 Cloudflare Access），名單可先建立。';
    $('usersList').innerHTML = users.map(u => `
        <tr>
            <td>${esc(u.email)}</td>
            <td>${esc(u.permissions.map(p => PERMISSION_LABELS[p] || p).join('、') || '僅能登入')}</td>
            <td class="num">
                <button type="button" class="btn btn-sm" data-edit-user="${esc(u.email)}">編輯</button>
                <button type="button" class="btn btn-sm btn-danger" data-delete-user="${esc(u.email)}">移除</button>
            </td>
        </tr>`).join('') || '<tr><td colspan="3" class="empty">尚未加入任何人</td></tr>';
}

$('userForm').addEventListener('submit', async event => {
    event.preventDefault();
    try {
        const permissions = $$('#permList input:checked').map(c => c.value);
        await api('/api/users', { method: 'PUT', body: { email: $('userEmail').value, permissions } });
        $('userForm').reset();
        await loadUsers();
        setMessage('userMessage', '已儲存', 'success');
    } catch (error) {
        setMessage('userMessage', error.message, 'error');
    }
});

$('usersList').addEventListener('click', run(async e => {
    const edit = e.target.closest('[data-edit-user]');
    if (edit) {
        const user = users.find(u => u.email === edit.dataset.editUser);
        $('userEmail').value = user.email;
        $$('#permList input').forEach(c => { c.checked = user.permissions.includes(c.value); });
        setMessage('userMessage', '修改後按「儲存使用者」', 'info');
        return;
    }
    const remove = e.target.closest('[data-delete-user]');
    if (!remove || !confirm(`確定要移除 ${remove.dataset.deleteUser}？`)) return;
    await api(`/api/users/${encodeURIComponent(remove.dataset.deleteUser)}`, { method: 'DELETE' });
    await loadUsers();
}));

// ---------------- 按鈕動作 ----------------
const actions = {
    'favicon-reset': faviconReset,
    'sjdc-test': () => sjdcTest(),
    'sjdc-remove': sjdcRemove,
    'sjdc-import': sjdcImport,
    'logout': async () => {
        // M365 登入要連 Cloudflare Access 一起登出
        if (me.sso) return location.assign('/cdn-cgi/access/logout');
        await api('/api/logout', { method: 'POST' });
        location.reload();
    },
    'recalculate': recalculate,
    'export-report': () => {
        if (!currentBatch) throw new Error('請先上傳資料');
        location.href = `/api/export/${currentBatch}`;
    },
    'refresh-records': async () => {
        if (!currentBatch) throw new Error('請先選擇一個批次');
        await loadRecords();
    },
    'clear-filters': () => {
        ['filterEngineer', 'filterComplexity', 'filterWorkType', 'filterKeyword'].forEach(id => { $(id).value = ''; });
        applyFilters();
    },
    'save-weights': saveWeights,
    'save-complexity': saveComplexityWeights,
    'keyword-template': () => { location.href = '/api/keywords/template'; },
    'keyword-export': () => { location.href = '/api/keywords/export'; },
    'keyword-import': () => $('importKeywordFile').click(),
    'keyword-batch-delete': () => batchDelete('.kw-check', '/api/keywords/batch-delete', '關鍵字', loadKeywords),
    'device-template': () => { location.href = '/api/device-types/template'; },
    'device-export': () => { location.href = '/api/device-types/export'; },
    'device-import': () => $('importDeviceFile').click(),
    'device-batch-delete': () => batchDelete('.dt-check', '/api/device-types/batch-delete', '設備類型', reloadDevices)
};
document.addEventListener('click', run(async e => {
    const button = e.target.closest('[data-action]');
    if (button) await actions[button.dataset.action]();
}));

// ---------------- 啟動 ----------------
const init = run(async () => {
    const status = await api('/api/auth/status');
    if (!status.authenticated) {
        if (status.unauthorizedEmail) {
            setMessage('loginMessage', `${status.unauthorizedEmail} 尚未授權使用本系統，請聯絡管理員`, 'error');
        }
        return showLogin();
    }
    showMain(status);
    // 各項設定分開處理錯誤，任一項失敗都不能讓歷史紀錄和結果跟著不載入
    const loaders = [loadWeights, loadKeywords, reloadDevices];
    if (can('upload')) loaders.push(setupSjdc);
    if (can('admin')) loaders.push(loadUsers);
    await Promise.all(loaders.map(load => run(load)()));
    currentBatch = (await api('/api/latest-batch')).batch;
    await loadHistory();
    await Promise.all([loadResults(), loadRecords()]);
});

init();
