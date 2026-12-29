# M365 單一登入設定（經 Cloudflare Access）

以下 `<team>` 是 Zero Trust 的 team name，`<系統網址>` 是對外網域。
client secret 只貼到 Cloudflare 後台，不要寫進任何檔案或對話。

## 1. Entra ID 註冊應用程式（需 M365 管理員）
1. [Entra 系統管理中心](https://entra.microsoft.com) → 應用程式註冊 → 新增註冊。
2. 名稱自訂（例如 `Cloudflare Access`）；帳戶類型選「僅此組織目錄」。
3. 重新導向 URI（Web）：`https://<team>.cloudflareaccess.com/cdn-cgi/access/callback`
4. 記下「應用程式 (用戶端) 識別碼」與「目錄 (租用戶) 識別碼」。
5. 憑證及祕密 → 新增用戶端密碼，複製「值」（只顯示一次）。記下到期日，到期前要換新。
6. API 權限 → Microsoft Graph → 委派：`openid`、`profile`、`email`、`User.Read`，並授與管理員同意。

## 2. Cloudflare 加入登入方式
1. Zero Trust → Integrations → Identity providers → Add new → Microsoft Entra ID。
2. 貼上用戶端識別碼、租用戶識別碼、用戶端密碼，儲存後按 Test。
3. Access → Applications → 本系統 → Authentication：只勾 Entra ID。
4. Access 政策要允許每一位使用者的 Email。
5. 同一頁記下本應用程式的 **Application Audience (AUD) Tag**。

## 3. 伺服器設定
```bash
sudo tee /etc/systemd/system/performance-system.service.d/sso.conf <<'EOF'
[Service]
Environment=CF_ACCESS_TEAM_DOMAIN=<team>.cloudflareaccess.com
Environment=CF_ACCESS_AUD=<AUD Tag>
EOF
sudo systemctl daemon-reload && sudo systemctl restart performance-system
```
兩個變數沒設時，M365 登入停用，只能用帳號密碼。

## 4. 加入使用者
用管理員帳號密碼登入 →「帳號」分頁 → M365 使用者與權限，填 Email、勾權限。
Email 需與 M365 登入後傳回的一致。要能進入系統，Cloudflare 政策和系統名單**兩邊都要有**。

## 權限
| 權限 | 範圍 |
|---|---|
| 查看績效結果 | 排名與分數 |
| 查看獎金分配 | 獎金比例、純工單分配、差異（畫面與匯出） |
| 查看工單明細 | 工單內容與複雜度明細 |
| 匯出報表 | 需同時有「查看績效結果」；沒有的欄位與工作表不會匯出 |
| 上傳與匯入資料 | Excel 上傳、從維護記錄系統匯入 |
| 修改權重與重新計算 | |
| 管理關鍵字與設備類型 | 新增、刪除、匯入匯出 |
| 系統管理與使用者權限 | 使用者名單、系統連線、分頁圖示。**可替任何人（含自己）加權限** |

本機帳號密碼登入者擁有全部權限。
