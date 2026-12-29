# HANDOFF（目前狀態，每次覆寫成最新）

## 更新時間 / 使用工具
2026-12-26 / Claude Code

## 系統概況
維護記錄單績效評比系統：上傳工單 Excel → 單筆複雜度評分 → 工程師績效排名與獎金分配比例。
- 後端：`server.js`（Express + better-sqlite3，session 登入）
- 前端：`public/index.html`、`public/app.css`、`public/app.js`（原生 JS）
- 佈署：Ubuntu + systemd（`deploy.sh`、`update.sh`、`backup.sh`、`restore.sh`）

## 目前目標
安全性檢查與版面重做（已佈署，使用者已確認新版面）。

## 已完成
已在 `master`（commit `c6488f7`）：
- XSS：前端一律跳脫 + CSP 禁止行內腳本
- 登入失敗限制、登入後換發 session、改密碼登出其他裝置、CSRF 自訂標頭
- 上傳限 `.xlsx` / 10 MB、輸入驗證、不回傳內部錯誤、資料庫與備份僅擁有者可讀
- 相依套件升級（`multer` 2.x、`overrides`），當時 `npm audit` 為 0
- 版面重做；工單明細公式改用實際權重；權重總和錯誤時不重算

驗證：在 macOS 以假資料測過 API 與瀏覽器操作。**尚未**用真實資料或在 Ubuntu 上測試。

- 全新部署時四個安裝腳本會呼叫 `create-admin.js`，隨機密碼顯示在終端機；修正 `deploy.sh` 在全新機器上中途退出的問題。以替身指令在 macOS 模擬過，**尚未**在全新 Ubuntu 或 Windows 上實測。

## 進行中
「從維護記錄系統匯入」功能已 commit 並推送 `master`。
- 來源是另一個專案（`../SJDC/app`）的唯讀 API `/api/v1/performance-tasks`；連線設定在「帳號」分頁填寫，存於 `db/sjdc-api.json`（金鑰只寫不讀）。
- 上傳與匯入共用 `importRows()`；評分公式未改。
- 驗證：在測試機以同一批資料比對，API 匯入與 Excel 上傳的績效結果、工單明細一致；無頭瀏覽器操作過匯入畫面。
- 舊正式機已更新程式（重啟後歷史紀錄恢復顯示）；匯入連線尚未設定。

## 下一步（依優先順序）
1. 確認新主機可用後停用舊主機服務；確認管理員密碼已更換
2. 其他人要使用時，在 Cloudflare 的 `performance-owner` 政策加入信箱
3. 修正：重算舊批次後它會變成「最新批次」（`server.js` 的 `calculatePerformance` 與 `/api/latest-batch`）
4. Excel 公式／富文字儲存格會被讀成 `[object Object]`（`/api/upload`）

## 卡點與待確認問題
- 四項複雜度權重的實際影響力與標示比例不一致：原始分數上限不同（60/20/20/10），預設權重下最多貢獻 24/6/4/1。會影響獎金，是否調整由使用者決定。
- README 的等級門檻寫「低: < 30」，程式是 ≤ 30。

## M365 登入、權限、深色模式（2026-12-29）
- 程式完成（`auth.js`、`theme.js`、「帳號」分頁的使用者名單）；已 commit、程式部署到新主機。
- 本機以假的 Access 簽章服務測過偽造憑證、名單外、越權呼叫，以及無頭瀏覽器畫面。**尚未**接真的 Entra ID／Cloudflare 測試。
- 待辦：照 `docs/M365-SSO.md` 設定 Entra ID、Cloudflare、伺服器環境變數。
- 注意：新增 API 路由時要在 `auth.js` 的 `RULES` 指定權限，否則只有系統管理者能用。

## 自訂分頁圖示（2026-12-27）
- 「帳號」分頁可上傳 PNG / ICO（256 KB，依檔案內容判斷），存於 `db/favicon`；`/favicon` 不需登入。
- 本機測過 API 與瀏覽器操作；已部署到新主機。更新 `server.js` 後需重啟服務。

## 主機遷移（2026-12-26）
- 已部署到新主機（Ubuntu 24.04、系統 Node 20，同機有其他正式服務，未升級 Node）。服務以一般管理帳號執行，目錄在該帳號家目錄下的 `performance-system`，port 9996。
- 資料已還原：9 批（含併回的 2025-12-24 那批）、2810 筆工單，完整性檢查通過。
- 對外經 Cloudflare Tunnel 提供 HTTPS；服務以 systemd drop-in `security.conf` 設定 `COOKIE_SECURE=1`、`TRUST_PROXY=1`，內網直連已關閉。已驗證登入限制能取得實際來源 IP。
- 2026-12-27 已加 Cloudflare Access（應用程式 `performance`，僅允許使用者本人信箱，24 小時）；http 會轉到 https。
- 待辦：停用舊主機服務；設定「維護記錄系統連線」。
- `public/app.js` 啟動載入已修正：任一設定載入失敗不再讓歷史紀錄空白（本機模擬匯入 API 404 驗證過）。

## 歷史資料調查（2026-12-26，遷移前的舊主機）
- 正式機資料庫有 8 批（2026-06-26 至 12-26），完好。
- 2025-12 的 22 批（每批 351 筆，未比對內容）只在 `/root` 下的舊備份目錄；推測 6/26 重裝時換了新資料庫。
- 2025-12-24 至 2026-06-26 之間，`performance-system` 各複本查無紀錄；使用者表示以 `performance-system` 為準。
- 使用者已併回 2025-12-24 那一批。歷史清單只顯示最近 20 批。

## 注意事項
- `update.sh`／`restore.sh` 原以 `systemctl list-unit-files | grep -q` 偵測服務，在 `pipefail` 下會因 SIGPIPE（141）誤判為沒有服務而不重啟；已改查 `LoadState`。
- repo 已改為私有；主機上以一般帳號 `git pull` 需要另外設定唯讀 deploy key。
- 舊主機的工作目錄是 `/root/performance-system`，新主機在服務帳號家目錄；更新前以 `systemctl show -p WorkingDirectory performance-system` 確認。
- `public/app.js` 的 `findMatches` 複製了後端 `calculateKeywordScore` 的比對規則，改一邊要改另一邊。
- CSP 不允許行內 `<script>`、`onclick=`、`style=`；新增介面請寫在 `app.js` / `app.css`。
- 呼叫 POST/PUT/DELETE API 需帶 `X-Requested-With: fetch`。
- 服務若以 root 佈署，一般帳號執行 `backup.sh` 會讀不到資料庫。
- 伺服器若還停在改寫前的舊歷史，`git pull` 會拒絕合併：確認沒有本機內容修改後，`git fetch` 再 `git reset --hard origin/master`（`db/`、`uploads/`、`backups/` 不受影響）。
- `.sh` 檔在版控中需保持可執行（100755）。
