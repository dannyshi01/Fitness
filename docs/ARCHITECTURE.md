# 技術架構

怎麼蓋、怎麼部署、怎麼維運。要做什麼、做到哪見 [`ROADMAP.md`](ROADMAP.md)。

## 1. 總覽
```
瀏覽器 ── 下載網頁 ──────────> Cloudflare Workers(只放 public/ 靜態檔)
   │
   └── supabase-js ─ HTTPS ──> Supabase
                                ├─ PostgREST(資料庫自動產生的 API,/rest/v1/…)
                                ├─ Auth(Email + 密碼)
                                └─ Storage(私有 bucket:圖片、影片)
```
- 程式碼只有前端(HTML / CSS / JS,無框架、無 build)。
- 沒有自己寫的後端。後端能力由 Supabase 託管服務提供。

### 為什麼 CRUD 不用自己寫 API
Supabase 會依資料表自動產生 REST API(PostgREST)。前端用 `supabase-js` 帶著登入後的 JWT 直接呼叫,例如 `from("exercises").upsert(row)` 實際是對 `/rest/v1/exercises` 發請求。

「誰能讀寫什麼」由資料庫的 **RLS(Row Level Security)** 決定,而不是由 API 程式碼判斷:每張表都有 `user_id default auth.uid()`,政策規定只有 `auth.uid() = user_id` 的列能被存取;未登入(anon)的權限已撤銷。因此即使有人拿到網頁上的 publishable key,沒登入也讀不到任何資料。

需要自己寫後端的時機:要保管祕密金鑰(第三方 API、付款)、需要跨多張表的複雜交易、要在伺服端執行不可信任前端的邏輯、需要排程或 webhook。目前都沒有。

## 2. 專案結構
```
public/                 ← 唯一會被部署、對外公開的資料夾
  index.html            頁面骨架(標記 + 載入 CSS / JS)
  css/app.css           全部樣式
  js/data.js            常數:肌群、標籤、器材、框架內容、預設動作
  js/cloud.js           Supabase 連線、資料存取、圖片 / 影片上傳、離線快取、舊資料搬遷
  js/app.js             畫面渲染、各種表單 / 彈窗、匯出入、登入流程
  favicon.ico, icons/, manifest.webmanifest
supabase/schema.sql     資料表、RLS、儲存 bucket 與政策(可重複執行)
docs/                   ROADMAP.md、ARCHITECTURE.md
wrangler.jsonc          Cloudflare 設定,assets.directory = ./public
```
腳本用傳統 `<script>` 依序載入、共用全域:`data.js` → `cloud.js` → `app.js`(順序不可調換)。`cloud.js` 是唯一碰 Supabase 的檔案,換後端只需改它。

## 3. 部署
- GitHub 的 `main` 有更新,Cloudflare Workers Builds 自動建置並部署。
- Deploy command 必須是 `npx wrangler deploy`。`wrangler versions upload` 只會產生預覽版本,正式網址不會更新。
- 正式網址(根網址)是 production;帶版本前綴的網址是預覽。兩者連到同一個 Supabase,資料是同一份。
- **只公開 `public/`**:wrangler 預設會把 `assets.directory` 下所有檔案都上傳,且不會自動排除 `.git`。若 directory 設成專案根目錄,`.git`、`docs/`、`supabase/` 都可能被公開。所以網頁檔案全放在 `public/`,以資料夾當白名單。
  - 驗證:部署後開 `/.git/HEAD`、`/docs/ROADMAP.md`、`/supabase/schema.sql`,都應該是找不到。
  - 本機檢查上傳清單:`npx wrangler deploy --dry-run`。

## 4. 資料模型
| 資料表 | 欄位 |
|---|---|
| `exercises` | `id, user_id, name, cats[](肌群), tags[], equip, source, source_url, notes, image_path, video_paths[], created_at` |
| `menus` | `id, user_id, name, notes, grp(群組), position(排序), created_at` |
| `tag_defs` | `id, user_id, name, color, position`(標籤顏色;預設標籤只有被改色時才寫入) |
| `menu_items` | `id, menu_id, user_id, exercise_id, sets, reps, weight(重量區間或 RPE), position` |

- `grp`、`weight` 是後加的欄位(見 `schema.sql` 最後一段);App 只在有用到或欄位已存在時才送,所以還沒執行 SQL 時其他儲存仍可運作。
- `sets` / `reps` / `weight` 是**文字**(可寫 `4-5`、`6~8`、`力竭`),顯示時數字或範圍才補「組 / 下」。
- 框架(10 個身體區域)是唯讀常數,寫在 `js/data.js`,不進資料庫。
- 前端物件:動作 `{id,name,cats,tags,equip,source,sourceUrl,videoUrl,imagePath,imageData,videos:[{path,url}],notes,createdAt}`;菜單 `{id,name,notes,items:[{id,exId,sets,reps}],createdAt}`。

## 5. 權限與儲存
- 每張表開啟 RLS;政策為 `for all to authenticated using ((select auth.uid()) = user_id) with check (...)`;anon 權限撤銷。
- Storage 兩個**私有** bucket:`exercise-images`、`exercise-videos`。路徑 `<user_id>/<exId>-<時間戳>-<隨機碼>.<副檔名>`,政策限制只能存取自己 user_id 資料夾。
- 讀取使用簽名網址(有效 6 小時),不使用公開網址。
- 影片:每支上限 50MB、每個動作最多 10 支(App 內限制)。檔名帶隨機碼並 `upsert:false`,避免同毫秒並行上傳互相覆蓋。
- 儲存失敗時會清掉本次已上傳的檔案;移除影片則在資料庫寫入成功後才刪檔。
- `schema.sql` 的影片段落會把舊的單一 `video_path` 欄位搬遷到 `video_paths`;`exToRow` 只在有影片或有異動時才送 `video_paths`,所以欄位尚未建立時其他儲存仍可運作。

## 6. 認證
- Email + 密碼,公開註冊已關閉,只有一個帳號。publishable key 可放前端;**絕不放 service_role / secret key**。
- **忘記密碼(不靠寄信)**:Supabase 內建寄信額度很低(約每小時 2 封),且 Site URL 預設是 localhost,重設連結常常無法使用。改在 Supabase 的 SQL Editor 執行:
  ```sql
  update auth.users
  set encrypted_password = extensions.crypt('新密碼', extensions.gen_salt('bf')),
      email_confirmed_at = coalesce(email_confirmed_at, now()),
      updated_at = now()
  where email = '你的信箱'
  returning id, email;
  ```
  `bf` 是 bcrypt;salt 由 `gen_salt` 隨機產生並存在雜湊結果裡。**不要刪除使用者重建**:資料表用 `on delete cascade`,會連資料一起清掉;新帳號也會有不同 user_id,看不到舊資料。

## 7. 資料流與離線
- 登入後 `loadAll()` 讀取全部動作與菜單,為圖片 / 影片產生簽名網址,並寫入 localStorage 快取(`fitness_cache_v1`)。
- 儲存動作:先上傳新檔案 → upsert 資料列 → 刪除被移除的檔案。
- 離線或讀取失敗:顯示快取並出現唯讀橫幅,不能儲存。
- 舊版資料(`fitness_data_v3/v2/v1`)在首次登入且雲端為空時搬上雲端;雲端有資料時不會覆蓋。沒有舊資料則放入預設動作庫(以 `fitness_seeded_<uid>` 標記)。
- 匯入:先寫入新資料,成功後才刪除舊資料。

## 8. 額度與限制(免費方案,數字為估計,以官方為準)
| 項目 | 額度 | 備註 |
|---|---|---|
| Supabase 儲存 | 約 1GB | 約 150 支 25 秒短片;圖片已壓縮(最長邊 720px) |
| Supabase 流量 | 約 5GB / 月 | 影片被重複播放會吃流量 |
| 單檔上限 | 50MB | App 與 bucket 都設限 |
| 專案閒置 | 久未使用會被暫停 | 暫停後需到後台手動恢復 |
| Cloudflare | 靜態資產免費 | 個人用量遠低於上限 |

超過額度時的退路:影片改放 Cloudflare R2(無流量費),`cloud.js` 的上傳 / 簽名網址函式是唯一要改的地方。

## 9. 備份
- 匯出 JSON:包含動作、菜單與**內嵌圖片**,**不含影片**。
- 影片只存在 Supabase Storage。重要影片請另外保留原檔。
- 想要完整備份:Supabase 後台可匯出資料庫與下載 Storage 檔案。

## 10. 測試
- 目前的自動化測試(Playwright + 模擬 Supabase,約 88 項檢查)放在開發環境,**尚未放進 repo**,見 ROADMAP 的 P3。
- 它涵蓋:登入 / 登出、動作與菜單 CRUD、標籤篩選、多影片上傳 / 移除 / 失敗清理、舊資料搬遷、離線唯讀、匯出入。
- 無法在沙盒中驗證的部分:真實 Supabase 的 RLS 行為、線上網站內容。上線後用下面的檢查補上:
  ```bash
  # 未登入應該讀不到資料(回 [] 或 401/403,不能出現資料列)
  curl -s "$SUPA_URL/rest/v1/exercises?select=id" -H "apikey: $SUPA_KEY"
  ```

## 11. 已知風險與技術債
| 風險 | 說明 | 對策 |
|---|---|---|
| 外部 CDN | `supabase-js` 從 jsdelivr 載入;被擋或離線,整個登入失效(已加錯誤訊息) | 改為放進 `public/js/` 自行託管 |
| 登入失效處理 | token 過期或被撤銷時顯示離線,而不是回登入畫面 | ROADMAP P3 |
| 離線 + token 過期 | 可能退回登入畫面而不是顯示快取 | ROADMAP P3 |
| 啟動流程 | `getSession` 失敗未完整包覆 | ROADMAP P3 |
| 預覽與正式共用資料 | 預覽版本的壞 bug 會影響正式資料 | 重大改版前先匯出備份 |
| 歷史紀錄 | 舊版文件曾含個人 email,且 `.git` 曾可能被公開 | 已移除並改用 `public/`;若在意,視為已外洩而更換 email 的使用方式 |
