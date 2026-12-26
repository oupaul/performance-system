// 向維護記錄系統拉取任務資料。token 只留在伺服器端，不經過瀏覽器
const fs = require('fs');
const path = require('path');

// 網頁上的連線設定存在 db/（不進版控、更新時保留），僅服務帳號可讀
const FILE = path.join(__dirname, 'db', 'sjdc-api.json');

function config() {
    try {
        const { url, token } = JSON.parse(fs.readFileSync(FILE, 'utf8'));
        return url && token ? { url, token } : null;
    } catch (error) {
        if (error.code !== 'ENOENT') console.error('sjdc-api.json 讀取失敗:', error.message);
        return null;
    }
}

const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });

// 金鑰留空代表沿用；換網址時必須重新輸入，避免舊金鑰被送到別的主機
function save({ url, token }) {
    let parsed;
    try { parsed = new URL(String(url || '').trim()); } catch { throw fail(400, '網址格式不正確'); }
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
        throw fail(400, '網址需以 http:// 或 https:// 開頭，且不含帳號密碼');
    }
    const old = config();
    let key = String(token || '').trim();
    if (!key && old && old.url === parsed.origin) key = old.token;
    if (!key) throw fail(400, '請貼上維護記錄系統產生的金鑰');
    if (!/^[\x21-\x7e]{32,200}$/.test(key)) throw fail(400, '金鑰格式不正確，請完整複製');
    fs.writeFileSync(FILE, JSON.stringify({ url: parsed.origin, token: key }), { mode: 0o600 });
    fs.chmodSync(FILE, 0o600);
}

function remove() {
    fs.rmSync(FILE, { force: true });
}

// 用一天的查詢確認網址與金鑰可用
async function test() {
    await fetchTasks({ from: '2000-01-01', to: '2000-01-01' });
}
const isDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

async function fetchTasks({ from, to, who = [] }) {
    const cfg = config();
    if (!cfg) throw fail(400, '尚未設定維護記錄系統連線');
    if (!isDate(from) || !isDate(to) || from > to) throw fail(400, '請選擇正確的起迄日');
    const url = new URL('/api/v1/performance-tasks', cfg.url);
    url.searchParams.set('from', from);
    url.searchParams.set('to', to);
    for (const name of who) url.searchParams.append('who', String(name));
    let response;
    try {
        response = await fetch(url, {
            headers: { Authorization: `Bearer ${cfg.token}` },
            redirect: 'error',
            signal: AbortSignal.timeout(30000)
        });
    } catch (error) {
        console.error('sjdc fetch failed:', error.cause?.code || error.message);
        throw fail(502, '連不到維護記錄系統，請確認網址與服務狀態');
    }
    if (response.status === 401) throw fail(502, '金鑰不正確，請到維護記錄系統重新產生');
    if (response.status === 404) throw fail(502, '維護記錄系統尚未產生金鑰，或網址不正確');
    const data = await response.json().catch(() => null);
    if (!response.ok || !data || !Array.isArray(data.rows)) {
        throw fail(502, `維護記錄系統回應異常（${response.status}）`);
    }
    return data;
}

module.exports = { config, save, remove, test, fetchTasks };
