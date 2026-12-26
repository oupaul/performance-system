const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// 資料庫固定放在程式所在目錄，新建檔案僅擁有者可讀寫
process.umask(0o077);
const dbDir = path.join(__dirname, 'db');
if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
}

const db = new Database(path.join(dbDir, 'performance.db'));

// 確保 admins 表存在
db.exec(`
    CREATE TABLE IF NOT EXISTS admins (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
`);

const existingAdmin = db.prepare('SELECT id FROM admins WHERE username = ?').get('admin');

if (existingAdmin) {
    console.log('管理員帳號已存在，密碼維持不變。');
} else {
    // 密碼優先使用環境變數 ADMIN_PASSWORD（不回顯），否則自動產生隨機密碼
    const fromEnv = Boolean(process.env.ADMIN_PASSWORD);
    const password = fromEnv ? process.env.ADMIN_PASSWORD : crypto.randomBytes(8).toString('hex');

    db.prepare('INSERT INTO admins (username, password_hash) VALUES (?, ?)')
      .run('admin', bcrypt.hashSync(password, 10));

    console.log('============================================================');
    console.log('✅ 管理員帳號已建立');
    console.log('   帳號: admin');
    console.log('   密碼: ' + (fromEnv ? '（使用 ADMIN_PASSWORD 環境變數的值）' : password));
    console.log('⚠️  密碼只顯示這一次，請記下並於首次登入後修改。');
    console.log('============================================================');
}

db.close();
