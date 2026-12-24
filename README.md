# AI 輔助自然科實驗探究與評量系統

規格見 [系統規格.md](系統規格.md)。

## 目前進度：第 5 階段（搬到共用 Supabase）程式完成，待部署

2026-12-19 起改寫成和「闖關系統」共用同一個 Supabase（science-quest-tokyo）：學生只要在闖關系統綁定座號一次，兩個系統都認得；名單、升年級、畢業只在闖關系統維護。原本的 GAS 版（`src/`）保留不動，切換前兩邊可並行。

| 部分 | 位置 | 說明 |
|---|---|---|
| 資料表 | 闖關系統 `supabase/migrations/20261219000000_lab.sql` | `lab_experiments`、`lab_attempts`、`lab_uploads`、`lab_upload_tickets`、`lab_settings`、`lab_ai_usage`、`lab_audit`；都有 `org_id`、開 RLS、只給 service_role |
| 後端 API | 闖關系統 `supabase/functions/lab/` | Edge Function `lab`；名單只讀；找場域規則和闖關共用 `_shared/identity.ts` |
| 照片中繼站 | 本資料夾 `relay/Relay.gs` | 小型 Apps Script，照片存學校雲端硬碟；只認 `lab` 簽發的憑證（HMAC） |
| 網頁 | 本資料夾 `web/` | React＋TypeScript＋Tailwind，GitHub Pages；Google 登入 |
| 舊版 GAS | 本資料夾 `src/` | 第 1～4 階段的版本，切換後停用 |

### 和 GAS 版的差異

| 項目 | GAS 版 | Supabase 版 |
|---|---|---|
| 登入 | 教師帳密／學生選座號＋密碼 | 全部 Google 登入（學校帳號）；學生座號沿用闖關系統的綁定 |
| 名單、班級、教師帳號 | 本系統自己管 | 闖關系統管（本系統只讀）；學生沒綁定會提示先去闖關系統 |
| 照片 | 存雲端硬碟 | 一樣存雲端硬碟（經中繼站），資料庫只記檔案 id |
| AI 金鑰 | 指令碼屬性，可在畫面輸入 | Supabase secret（畫面只顯示有沒有設定） |
| 新功能 | — | 老師「以學生身分測試」；學生看不到老師 email |
| 尚未搬 | 影片（≤10 秒）上傳 | 之後再做（只能人工批改） |

### 部署步驟（要你自己做，我沒有動到正式環境）

1. **資料表**：在闖關系統資料夾 `npx supabase db push --linked --yes`
2. **中繼站**：到 script.google.com 用學校帳號新建專案，貼上 `relay/Relay.gs`、`relay/appsscript.json` → 執行一次 `setup()`（授權雲端硬碟）→ 從執行記錄複製 `RELAY_SECRET` → 部署為網頁應用程式（執行身分：我；存取：任何人）→ 複製 `/exec` 網址
3. **後端 secrets 與部署**（闖關系統資料夾）：
   ```
   npx supabase secrets set ANTHROPIC_API_KEY=你的金鑰 LAB_RELAY_URL=中繼站/exec網址 LAB_RELAY_SECRET=上一步的密鑰 --project-ref pgwpmbskbrjbibiuaqnd
   npx supabase functions deploy lab --project-ref pgwpmbskbrjbibiuaqnd --use-api --yes
   ```
4. **網頁**：把本資料夾推到新的 GitHub repo（`.github/workflows/pages.yml` 會建置 `web/`）；repo 的 Settings → Pages 選 GitHub Actions；Settings → Variables 加 `SUPABASE_URL`、`SUPABASE_ANON_KEY`（和闖關系統相同）、`QUEST_URL`（闖關系統網址）
5. **Google 登入轉址**：Supabase 後台 Authentication → URL Configuration → Redirect URLs 加上新網站網址
6. 用老師帳號登入 →「🤖 AI 設定」看金鑰、中繼站都是綠色 → 按「測試連線」；建一個實驗，用「以學生身分測試」走一遍上傳

### 本機開發與測試

```
cd web
npm install
npm run dev:mock   # 假資料模式：PGlite＋闖關系統的 lab 後端＋假中繼站＋假 AI，不用部署
npm run dev        # 連正式 Supabase（要有 web/.env.local，見 .env.example）
npm run build
npm run lint
```

- 後端測試：闖關系統資料夾 `npx vitest run tests/lab`（23 項）
- 中繼站與後端簽章互通：本資料夾 `node test/relay.test.mjs`
- 舊 GAS 版測試：`node test/run-tests.js`

---

# GAS 版（第 1～4 階段，保留作歷史紀錄）

## 第 4 階段完成（AI 批改）

### 第 4 階段

| 功能 | 狀態 |
|---|---|
| 照片步驟可選批改方式：人工批改／AI 立即批改／AI 初評＋老師覆核 | ✅ |
| AI 立即批改：有把握就直接發佈給學生；信心低於門檻（預設 0.6）或有「無法判讀」→ 進老師待批改清單 | ✅ |
| 規準：老師自訂，或按「📋 載入系統預設規準」再修改；可設寬鬆度（嚴格／一般／寬鬆）與標準答案數據（學生看不到） | ✅ |
| 🧪 試批：在編輯器用範例照片看 AI 會怎麼判，不用先存檔 | ✅ |
| 老師批改畫面顯示 AI 建議（分數、信心、讀到的數據、需覆核原因）並預先帶入；可按「🤖 請 AI 批改」 | ✅ |
| 失敗處理：AI 忙碌自動重試 2 次；金鑰錯、拒答、超過每日上限 → 改由老師批改，學生不會卡住 | ✅ |
| 管理員「🤖 AI 設定」：API 金鑰（只存在指令碼屬性）、模型、每日上限、信心門檻、測試連線、今日／本月用量 | ✅ |
| 學生看到「🤖 AI 已批改」標示與 AI 評語 | ✅ |

> AI 用 Claude API（預設模型 `claude-sonnet-5-5`，可在 AI 設定改）。分數一律由系統依「正確」項目計算，不採用 AI 自己算的分數。

### 第 3 階段

| 功能 | 狀態 |
|---|---|
| 教師：編輯器新增「📷 照片上傳」步驟——拍照提示、張數 1～3、批改後可重傳 0～3 次、評分規準（項目／檢查內容／配分） | ✅ |
| 學生：手機直接拍照或選照片，上傳前自動壓縮（長邊 1600px），橫拍會提示 | ✅ |
| 學生：老師批改前可換照片（取代同一次）；批改後未全對且有次數可重傳；送出後仍可補傳 | ✅ |
| 學生：看每一次的照片、各項結果（正確／需修正／無法判讀）、評語、得分 | ✅ |
| 教師：「📷 照片批改」頁——依實驗／狀態篩選、待批改數、實驗清單直接點「N 待批改」 | ✅ |
| 教師：批改畫面——照片旋轉／放大、規準按鈕、各項評語、看前幾次批改、即時算分 | ✅ |
| 教師：鍵盤 1／2／3 選結果、Enter 發佈並下一位；存草稿（學生看不到）、勾選批次發佈 | ✅ |
| 計分：照片分數算進總分；發佈後自動重算已送出作答的總分 | ✅ |
| 照片存雲端硬碟 `實驗評量系統照片/實驗/學校/班級/`，檔名 `班級_座號_姓名_步驟n_第n次.jpg` | ✅ |

### 第 2 階段

| 功能 | 狀態 |
|---|---|
| 教師：實驗清單（狀態、指派班級、已送出／作答中人數）、開放／關閉、複製、刪除（有人送出就不能刪） | ✅ |
| 教師：從範本建立（內建「實驗 5-1 物體受熱後溫度上升的比較」，題目為自編） | ✅ |
| 教師：編輯器——基本資料、開放時段、依序／自由解鎖、指派班級 | ✅ |
| 教師：說明頁、題目頁（單選 2～6 選項、正解、解析、配分）、步驟排序 | ✅ |
| 教師：題目頁可附折線參考圖（填數據自動畫圖、即時預覽） | ✅ |
| 學生：我的實驗清單（進度條、未開始／作答中／已送出） | ✅ |
| 學生：步驟分頁（綠＝完成、藍＝目前、灰＝鎖定）、說明頁勾選已閱讀 | ✅ |
| 學生：作答自動暫存、缺題擋下、送出前確認 | ✅ |
| 學生：學習分析（各頁得分、總分、前後測變化、逐題對錯＋正解＋解析） | ✅ |
| 安全：學生端拿不到正解與解析；送出後不能再改；後端也檢查解鎖順序 | ✅ |

### 第 1 階段（登入與名單）

| 功能 | 狀態 |
|---|---|
| 資料表自動建立（`setup()`） | ✅ |
| 管理員：新增／停用教師、重設教師密碼 | ✅ |
| 教師：帳密登入、Google 登入、修改密碼、錯 5 次鎖 15 分鐘 | ✅ |
| 教師：建立班級、設定登入方式、改名、刪除 | ✅ |
| 教師：貼上名單匯入（合併／取代）、重設密碼、列印帳號卡、複製表格 | ✅ |
| 學生：選學校→班級→座號（姓名遮蔽）＋密碼登入，首次強制改密碼 | ✅ |
| 學生：Google 帳號登入（班級設定為 Google 時） | ✅ |

## 檔案

```
src/                 ← 貼到 Apps Script 專案的檔案
  appsscript.json    專案設定
  Code.gs            網頁入口
  Db.gs              試算表存取、setup()
  Auth.gs            密碼、登入、session
  Teacher.gs         班級、名單、教師帳號
  Experiment.gs      實驗編輯、學生作答、計分分析
  Upload.gs          照片上傳、雲端硬碟存檔、人工批改
  Ai.gs              AI 批改（Claude API）、試批、AI 設定與用量
  Templates.gs       內建實驗範本
  index.html         畫面
  styles.html        樣式
  app.html           前端程式
test/
  gas-mock.js        模擬 GAS 環境
  run-tests.js       後端測試（node test/run-tests.js）
  build-preview.js   產生本機預覽頁 test/preview.html
```

## 部署步驟

1. 到 <https://script.google.com> → 新專案，命名「實驗評量系統」。
2. 左側「專案設定」⚙️ → 勾選「在編輯器中顯示 appsscript.json」。
3. 把 `src/` 的檔案逐一建立並貼上內容：
   - `.gs` 檔：新增「指令碼」，名稱不含副檔名（例如 `Db`）。
   - `.html` 檔：新增「HTML」，名稱不含副檔名（`index`、`styles`、`app`）。
   - `appsscript.json`：直接覆蓋。
4. 上方函式選單選 `setup` → 執行 → 授權。
5. 「執行紀錄」會顯示 **admin 的初始密碼** 和資料庫試算表網址，請記下。
6. 右上「部署」→「新增部署作業」→ 類型「網頁應用程式」：
   - 執行身分：**我**
   - 存取權：**任何人**
7. 取得網址：
   - 學生：`.../exec`
   - 教師：`.../exec?page=teacher`
8. 用 admin 登入 → 先改密碼 → 「教師帳號」新增老師。

> 之後改了程式碼：「部署」→「管理部署作業」→ 編輯 → 版本選「新版本」，網址不變。

> **從第 2 階段升級到第 3 階段**：在 Apps Script 新增指令碼 `Upload`（貼上 `src/Upload.gs`），並更新 `Experiment.gs`、`app.html`、`index.html`、`styles.html`。
> 照片會存在部署者的雲端硬碟，第一次需要授權：在編輯器選 `setup` 再執行一次，按「允許」存取雲端硬碟，然後部署新版本。

> **從第 3 階段升級到第 4 階段**：在 Apps Script 新增指令碼 `Ai`（貼上 `src/Ai.gs`），並更新 `Upload.gs`、`Experiment.gs`、`app.html`、`index.html`、`styles.html`，部署新版本。
> 第一次呼叫外部網址需要授權：在編輯器執行一次 `setup`，按「允許」（連線到外部服務）。
> 接著用 admin 登入 →「🤖 AI 設定」→ 貼上 API 金鑰（到 <https://platform.claude.com> 的 Console 建立）→ 儲存 →「🔌 測試連線」。
> 沒設金鑰時，AI 模式的照片會自動進老師待批改清單，系統照常可用。

### 使用 clasp（選用，免手動貼上）

```powershell
npm install -g @google/clasp
```

```powershell
clasp login
```

```powershell
clasp create --type webapp --title "實驗評量系統" --rootDir src
```

```powershell
clasp push
```

> `clasp create` 可能會覆蓋 `src/appsscript.json`，push 前請確認內容和本專案版本一致（時區 Asia/Taipei、webapp 設定）。

## Google 帳號登入的限制

Apps Script 只有在**同一個 Google Workspace 網域**內（例如全校都是 `@xxx.edu.tw`，且部署者也是該網域帳號）才拿得到使用者 Email。
不符合時 Google 登入會顯示「無法取得 Google 帳號」，請改用「座號＋密碼」。

## 安全設計

- 學生、教師身分都由後端 session token 判斷（6 小時過期），不放在網址。
- 密碼以 SHA-256＋隨機 salt 儲存；初始密碼只在產生當下顯示一次。
- 每位老師只能存取自己的班級；管理員可看全部。
- 座號下拉選單的姓名中間字遮蔽，避免名單外洩。
- 所有新增、修改、刪除都寫入 `AuditLog` 工作表（AI 批改也會記錄）。
- AI 金鑰只存在 Apps Script「指令碼屬性」，畫面上只顯示末 4 碼；學生端拿不到評分檢查內容與標準答案數據。

## 本機測試

```powershell
node test/run-tests.js
```

```powershell
node test/build-preview.js
```

產生的 `test/preview.html` 可直接用瀏覽器開，內含示範帳號（admin / admin123、teacher1 / teacher123、810 班 1～3 號密碼 pass01～pass03，1 號會被要求先改密碼），並預先開放一個「實驗 5-1」給 810 班，重新整理即重置。
