# 維護記錄單績效評比系統

多因子複雜度評分的績效評比系統，支援權重調整、關鍵字管理、Excel 報表匯出。

## 系統需求

- Ubuntu 24.04
- Node.js 18+
- npm

## 安裝步驟

### 1. 安裝 Node.js (如尚未安裝)

```bash
# 使用 NodeSource 安裝 Node.js 20
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs

# 驗證安裝
node -v
npm -v
```

### 2. 安裝 better-sqlite3 編譯依賴

```bash
sudo apt-get install -y build-essential python3
```

### 3. 安裝專案依賴

```bash
cd performance-system
npm install
```

### 4. 啟動系統

```bash
npm start
```

### 5. 開啟瀏覽器

```
http://localhost:3000
```

## 功能說明

### 📤 上傳資料
- 支援 .xlsx 格式（上限 10 MB）
- 自動解析欄位並計算複雜度
- 保留歷史批次紀錄

### 📈 績效結果
- 多維度績效評分
- 獎金分配建議
- 與純工單數分配的差異比較

### 📋 工單明細
- 每筆工單的複雜度分數
- 匹配的技術關鍵字
- 依複雜度排序

### ⚙️ 權重設定
- 7 個可調整的指標權重
- 即時重新計算績效

### 🏷️ 關鍵字管理
- 高/中/低專業度關鍵字
- 新增/刪除關鍵字

### 👤 帳號
- 修改密碼、設定維護記錄系統連線
- 自訂瀏覽器分頁圖示（PNG / ICO，上限 256 KB，存於 `db/favicon`，隨備份保留）

## M365 單一登入與權限
透過 Cloudflare Access 串接 Microsoft Entra ID，並可逐人勾選權限。設定步驟見 [docs/M365-SSO.md](docs/M365-SSO.md)。

介面右上角可切換深色模式，未手動切換時跟隨系統設定。

## 從維護記錄系統匯入

1. 在維護記錄系統的「管理」頁按「產生金鑰」並複製（只顯示一次）。
2. 在本系統「帳號」分頁的「維護記錄系統連線」填網址、貼上金鑰，按「儲存並測試」。
3. 「上傳資料」分頁即可選區間、勾人員匯入。取的是依任務日期的已完成任務，按指派人員計算。

- 設定存在 `db/sjdc-api.json`（不進版控，更新時保留），金鑰不會回傳到瀏覽器。
- 兩套系統跨主機時請使用 HTTPS 或限定內網，金鑰與客戶資訊都經過網路。

## 安全性設定

| 環境變數 | 用途 |
|---------|------|
| `ADMIN_PASSWORD` | 首次建立管理員時的密碼（未設定則隨機產生；安裝腳本顯示在終端機，直接 `npm start` 則印在輸出） |
| `SESSION_SECRET` | Session 金鑰（未設定則自動產生於 `db/.session-secret`） |
| `COOKIE_SECURE=1` | 全程使用 HTTPS 時設定 |
| `TRUST_PROXY=1` | 位於反向代理之後時設定，登入限制才能辨識真實來源 IP |

- 系統本身只提供 HTTP；跨不受信任的網路使用時，請在前面加上 HTTPS 反向代理。
- 同一來源與帳號 15 分鐘內登入失敗 5 次會暫時鎖定。
- 以腳本呼叫 POST / PUT / DELETE API 時，需帶 `X-Requested-With: fetch` 標頭。

## 預設權重配置 (V3)

| 指標 | 權重 |
|-----|-----|
| 平均案件複雜度 | 35% |
| 工單完成數 | 15% |
| 高複雜度案件數 | 15% |
| 總服務工時 | 15% |
| 非例行工作比例 | 10% |
| 服務多樣性 | 5% |
| 平均案件工時效率 | 5% |

## 複雜度計算公式

```
複雜度分數 = 技術關鍵字(40%) + 處理工時(30%) + 設備類型(20%) + 非例行加分(10%)
```

### 技術關鍵字分數
- 高專業度 (25分): DNS, DHCP, VPN, SQL, 防火牆, 還原, VM, 故障排除...
- 中專業度 (10分): NAS, Outlook, M365, 備份, 權限, Switch, AP...
- 低專業度 (2分): 密碼重設, 印表機, 簽名檔, 例行維護...

### 複雜度等級
- 高: > 60 分
- 中: 30-60 分
- 低: < 30 分

## API 端點

| 方法 | 路徑 | 說明 |
|-----|-----|-----|
| POST | /api/upload | 上傳 Excel 檔案 |
| PUT / DELETE | /api/sjdc/config | 儲存／移除連線設定 |
| POST | /api/sjdc/test | 測試連線 |
| GET | /api/users | 使用者名單（需系統管理權限） |
| PUT / DELETE | /api/users | 新增修改／移除使用者 |
| GET | /favicon | 分頁圖示（不需登入） |
| POST / DELETE | /api/favicon | 上傳／還原分頁圖示 |
| POST | /api/sjdc/preview | 查詢維護記錄系統可匯入的資料 |
| POST | /api/sjdc/import | 匯入勾選人員 |
| GET | /api/results/:batch | 取得績效結果 |
| GET | /api/records/:batch | 取得工單明細 |
| GET | /api/weights | 取得權重設定 |
| PUT | /api/weights | 更新權重設定 |
| POST | /api/recalculate/:batch | 重新計算績效 |
| GET | /api/keywords | 取得關鍵字列表 |
| POST | /api/keywords | 新增關鍵字 |
| DELETE | /api/keywords/:id | 刪除關鍵字 |
| GET | /api/export/:batch | 匯出 Excel 報表 |
| GET | /api/batches | 取得歷史批次 |

## 目錄結構

```
performance-system/
├── server.js          # 主程式
├── sjdc.js            # 維護記錄系統 API 連線
├── package.json       # 依賴設定
├── public/
│   ├── index.html     # 前端頁面
│   ├── app.css        # 樣式
│   └── app.js         # 前端邏輯
├── uploads/           # 上傳檔案暫存
└── db/
    └── performance.db # SQLite 資料庫
```

## 常見問題

### Q: better-sqlite3 安裝失敗？
```bash
sudo apt-get install -y build-essential python3
npm rebuild better-sqlite3
```

### Q: 如何重置資料庫？
```bash
rm db/performance.db
npm start  # 會自動重建
```

### Q: 如何修改預設權重？
編輯 `server.js` 中的 `defaultWeights` 陣列，或透過網頁介面調整。

## 維運腳本（Ubuntu / systemd）

| 腳本 | 用途 | 用法 |
|------|------|------|
| `deploy.sh` | **一鍵佈署**：安裝依賴、建立並啟動 systemd 服務、設定開機自啟 | `./deploy.sh` 或 `PORT=8080 ./deploy.sh` |
| `update.sh` | **一鍵更新**：自動備份 → `git pull` → `npm install` → 重啟服務 | `./update.sh` |
| `backup.sh` | **一鍵備份**：打包 `db/` 與 `uploads/` 至 `backups/`，自動保留最近 10 份 | `./backup.sh` |
| `restore.sh` | **一鍵還原**：從備份還原（還原前會先自動安全備份現有資料） | `./restore.sh` 或 `./restore.sh backups/backup_xxx.tar.gz` |

首次部署：

```bash
git clone <repo-url> performance-system
cd performance-system
chmod +x *.sh
./deploy.sh
```

> ⚠️ 備份檔含個資與資料庫，請妥善保管，勿外傳或上傳公開空間。

### 設備類型資料救援

若「設備類型管理」的資料異常消失，可用此工具從各 db 副本與備份中找回：

```bash
# 1) 先掃描，看哪一份最完整（唯讀，不會修改任何資料）
node recover-device-types.js

# 2) 還原最完整的一份到目前使用中的資料庫
node recover-device-types.js --apply

# 或指定還原目標（例如正式環境的 db）
node recover-device-types.js --apply --target /opt/perfom-dev/db/performance.db
```

還原採 `INSERT ... ON CONFLICT` 更新分數，不會刪除既有資料；完成後重啟服務並 `Ctrl+F5`。

## License

MIT
