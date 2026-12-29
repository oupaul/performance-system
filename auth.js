// M365 單一登入（經 Cloudflare Access）與權限
const crypto = require('crypto');

// 可勾選的權限；本機帳號密碼登入者擁有全部
const PERMISSIONS = ['view_results', 'view_bonus', 'view_records', 'export', 'upload', 'settings', 'lists', 'admin'];

// 路由需要的權限，比對「方法 + /api 之後的路徑」。null 代表登入即可；沒列到的一律要 admin
const RULES = [
    [/^GET \/(batches|latest-batch|weights|complexity-weights|keywords|device-types)$/, null],
    [/^GET \/results\/[^/]+$/, 'view_results'],
    [/^GET \/records\/[^/]+$/, 'view_records'],
    [/^GET \/export\/[^/]+$/, 'export'],
    [/^(POST \/upload|GET \/sjdc\/status|POST \/sjdc\/(preview|import))$/, 'upload'],
    [/^(PUT \/(weights|complexity-weights)|POST \/recalculate\/[^/]+)$/, 'settings'],
    [/^GET \/(keywords|device-types)\/(template|export)$/, 'lists'],
    [/^(POST|PUT|DELETE) \/(keywords|device-types)(\/[^/]+)?$/, 'lists']
];

function requiredPermission(method, path) {
    const rule = RULES.find(([pattern]) => pattern.test(`${method} ${path}`));
    return rule ? rule[1] : 'admin';
}

// Cloudflare Access 會在每個請求附上簽章過的 JWT；驗過簽章、簽發者、對象與期限才採信其中的 email
function accessVerifier({ teamDomain, aud }) {
    if (!teamDomain || !aud) return null;
    const issuer = (teamDomain.includes('://') ? teamDomain : `https://${teamDomain}`).replace(/\/+$/, '');
    let keys = new Map();
    let fetchedAt = 0;

    async function publicKey(kid) {
        // 金鑰會輪替：遇到不認得的 kid 才重抓，且最多一分鐘一次
        if (!keys.has(kid) && Date.now() - fetchedAt > 60 * 1000) {
            fetchedAt = Date.now();
            const res = await fetch(`${issuer}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(5000) });
            if (!res.ok) throw new Error(`取得 Access 金鑰失敗 (${res.status})`);
            const body = await res.json();
            keys = new Map(body.keys.map(jwk => [jwk.kid, crypto.createPublicKey({ key: jwk, format: 'jwk' })]));
        }
        return keys.get(kid);
    }

    const decode = part => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

    // 回傳小寫 email；任何不符都回傳 null
    return async function verify(token) {
        try {
            const [header, payload, signature, extra] = String(token || '').split('.');
            if (!signature || extra !== undefined) return null;
            const { alg, kid } = decode(header);
            if (alg !== 'RS256') return null;
            const key = await publicKey(kid);
            if (!key || !crypto.verify('RSA-SHA256', Buffer.from(`${header}.${payload}`), key,
                Buffer.from(signature, 'base64url'))) return null;
            const claims = decode(payload);
            const now = Date.now() / 1000;
            if (claims.iss !== issuer || ![].concat(claims.aud).includes(aud)) return null;
            if (!(claims.exp > now) || claims.nbf > now + 60) return null;
            return typeof claims.email === 'string' && claims.email ? claims.email.toLowerCase() : null;
        } catch (error) {
            console.warn('Access 憑證驗證失敗:', error.message);
            return null;
        }
    };
}

module.exports = { PERMISSIONS, requiredPermission, accessVerifier };
