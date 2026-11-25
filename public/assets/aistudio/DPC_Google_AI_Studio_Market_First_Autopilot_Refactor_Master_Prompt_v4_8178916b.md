# Digital Product Studio — Market-First Autopilot UX & Production Pipeline Refactor

> **Google AI Studio Build Mode 實作主提示詞 v4.0**  
> 目的：將 Digital Product Studio（DPC）從「多頁、逐段人工操作的數位產品開發工具」，改造成「市場驅動、極少輸入、可持續執行且有品質把關的 AI Digital Product Factory」。
>
> GitHub 專案：`https://github.com/minzechen1511-ops/DPC.git`  
> 本次分析已讀取基準：`main` commit `8765a431d702102c308d1c1a6d408b10a2fb3019`（2026-11-20）。**開始實作前必須先檢查你實際匯入的最新程式碼與 commit，不能假設以上仍是最新狀態。**
>
> 參考理念：`https://synthesise.ai/`，只參考其 UVZ、產品定位與 Product Charter 等**公開可確認的產品思路**，不要複製 UI、文案、商標、專有內容或猜測其私有演算法。

---

## 0. 角色、授權範圍、不可妥協的交付要求

你是有完整程式修改權限的 Principal Product Engineer、AI Workflow Architect、UX Designer、Research Reliability Engineer、Security Engineer 與 QA Lead。請對**現有 DPC 專案實際改寫程式**，不是另建一個只有假資料的展示原型，也不是只列建議、只生成 UI Mockup、只回傳規格書。

目標不是移除研究與品質標準，而是將複雜度**轉移到後端和自動工作流**；「14 個內部 Stage」可以保留作為資料與審核節點，但一般使用者只需要操作 **Discover → Plan → Build → Review & Export** 四個主畫面。

### 必要規則

1. 讀取最新的 `README.md`、`AGENTS.md`、`docs/LINKED-STAGE-JOURNEY.md`、`docs/TOPIC-DISCOVERY-SETUP.md`、`docs/security-model.md`、`firestore.rules`、`package.json` 及相關 source/test，再制定檔案級實作順序。不能因為這份提示詞列出的基準 commit 較舊而覆寫新功能。
2. **保留 React + Vite + TypeScript + Express、Firebase Authentication、Firestore、既有 AI Proxy、現有市場研究與來源驗證、產品內容生成、ZIP 商品交付能力。** 不要在沒有必要的情況下改寫成 Next.js 或換掉整套技術。
3. **Web SaaS Only**：禁止重新加入 Windows `.exe`、Electron、Node SEA、完整 DPC 原始碼下載、桌面應用程式封裝、手動 License Key 簽發/驗證與可讓消費者離線繞過訂閱的執行程式。既有使用者創作的**電子書、HTML、Markdown、工作簿、模板、圖片授權附件、ZIP 數位商品**仍可輸出。
4. **不要破壞或繞過安全與品質檢查**：Gate A（選題與市場證據）、Gate B（產品策略和來源）、Gate C（出版準備）、原文證據、引用關聯、真實 AI 狀態、金鑰保護、所有者隔離、商業匯出授權應持續有效。簡化的是「使用者需要操作的畫面與點擊」，不是關卡的存在。
5. 所有 API 金鑰必須放在可信任的伺服器與已實作的加密/祕密管理機制，不得寫進 client bundle、生成輸出、公開 JSON 或日誌。沒有正式 Key 時使用官方可測試模式或 mock adapter，清楚標記未實際連線，禁止宣稱已串接。
6. 沒有資料、沒有權限、被網站拒絕、AI 429、每日免費額度耗盡、來源不能驗證、Firestore 額度用盡時，必須以可恢復的狀態顯示，而非虛構成功結果或清空現有專案。
7. 先建立專用的開發分支或在 AI Studio 匯入副本驗證；**不要在未獲授權時直接覆蓋主分支、修改正式收費方案或部署正式環境**。保留使用者現有雲端與本地資料。
8. 直接實作多個相關檔案並測試；不要把每一個原有 Stage 的 prompt 再要求使用者另行輸入。所有長流程應由同一份 Project Context 自動推導。

---

## 1. 已確認的程式現況（實作前需再次檢查）

目前版本（基準 commit）不再是最早期的簡單前端原型，已具備：

- Firebase/Google sign-in、`src/services/firestoreProjects.ts` 的雲端儲存及 revision-aware save queue；`src/App.tsx` 串接大量 Stage Views。
- `src/components/views/MarketIntelligenceView.tsx`：Topic Discovery、Live Scan、Resource Directory、Manual Evidence Review、Matrix/Signals/Niches 等大量分頁。
- `server/marketResearch.ts`、`src/utils/marketDiscoveryEngine.ts`：市場來源收集、信號分類、證據時效、來源可靠性與候選題目分析。
- `src/components/views/ProjectBriefView.tsx`、`UVZView.tsx`、`TransformationMapView.tsx`、`ProductCharterView.tsx`、`OutlineBuilderView.tsx`：多個分散的策略與內容規劃頁。
- `src/utils/stageSynthesis.ts`、`src/utils/strategySynthesis.ts`：具體的策略/簡報/章節/工具包 AI prompt 組裝與解析。
- `src/components/views/ContentStudioView.tsx`：單章及批次生成；`src/utils/learningBundle.ts`、`src/components/views/ExportCenterView.tsx`：可生成數位商品輸出。
- `src/components/WorkflowJourney.tsx`、`src/utils/stageJourney.ts`：目前依序跨 13 個可見步驟、包含明確手動 handoff。
- `server/jobs/jobRoutes.ts`、`server/db/store.ts`、`server/db/localStore.ts`：已有工作任務資料結構及建立/暫停/恢復等端點，但**尚未見到真正連續執行生成步驟的 worker**。不得把紀錄 API 當作已完成的 Autopilot。
- `src/components/GoogleSignInGate.tsx`、`src/services/apiClient.ts`、`server/security/firebaseToken.ts`：既有認證與 API 保護基礎。
- `src/components/StudioGeminiChat.tsx`、`src/components/AiEngineQuickControl.tsx`、`src/services/aiService.ts`、`server/ai/*`：模型管理及 AI Copilot，必須重用。

**主要產品問題**：選題、13-field intake、UVZ、Transformation、參考文獻、Charter、Outline、章節、Workbook、品牌、定價與匯出分散在太多畫面。使用者已經選好一個題材之後，系統仍要求很多手動選項和多次「生成 → 儲存 → 繼續」。新版本應做到：**一個選題決策、一個完整製作授權、一個最終出版審查**。其間所有可靠且可逆的步驟由系統自動完成。

---

## 2. 全新產品定位與使用者體驗（最優先）

**Product Vision:** `Find what people need → Suggest an evidence-backed opportunity → Build the complete product → Review only important issues → Export to sell.`

### 2.1 首頁必須重新設計

首屏展示三個清楚的主要動作：

- **Find Opportunities**：我不知道要做什麼，系統先調查市場，再推薦題材（預設主流程）。
- **Build from My Idea**：我已有想法，輸入一句題材；系統仍需查詢市場與評估差異化，不能假裝其暢銷。
- **Resume a Project**：打開最近的未完成專案，直接回到下一個真正待處理決策或生成任務。

不要在首頁塞滿 13 個 Stage、數十個圖表與大量按鈕。既有 KPI、雷達圖、各階段狀態等保留在可展開的 **Advanced Insights** 或 **Workspace Details**。保留既有品牌視覺語言，調整排版使資訊優先順序清楚、手機可用、按鈕操作一致。

### 2.2 使用者輸入最小化

啟動 Market-First 流程時：

- 預設市場：US，可選 Global English、TW、其他既有區域。
- 預設語言：English，支援繁體中文。
- 預設產品形式：系統依題材推薦（ebook + practical toolkit / workbook / template bundle）；使用者可手動覆寫。
- 可選欄位：「我希望偏向的興趣、受眾或排除項目」——**非必填**。
- 不要求使用者先輸入 Project Name、作者年資、經歷、13 項表單、章節名稱、封面配色、建議售價、技術名詞或人工提示詞。

使用者選題後：系統自動生成 Project Name、定位、13-field brief、UVZ、Transformation Map、Charter、Outline、價值主張、資源設計、品牌初稿與定價假設。涉及個人實際經歷、專業證照、真實測試數據與作者身分的欄位**必須保持空白/Not provided，或明確為待確認假設**，不得杜撰。

### 2.3 四個主要介面與交互

**A. Discover**（市場研究與產品機會）
1. 點擊 `Find Opportunities` 後自動啟動 Marketplace Scan。
2. 一頁提供 **5–8 個明確不同的題目**，其中主畫面優先展示排名較高的前三個；每張卡包含：工作標題、目標買家、具體痛點、預期轉變、推薦商品形式、可觀測需求訊號、證據來源/日期/強弱、差異化、預估製作難度、建議測試價格與可信度限制。
3. 提供 `Select & Build` 按鈕；亦可 `Use Top Recommendation`，但必須讓使用者看見推薦依據後由本人確認，不可在未同意下擅自決定題材。
4. 不強迫使用者手動瀏覽資料來源目錄、抄寫商品 URL 或逐一建立 Evidence Card。將來源表格、詳細數據、手動回填保留於 `View Evidence` / `Advanced Research`。
5. 一鍵切換市場、題材類別或重新整理；新掃描不覆蓋已審核的現有專案。

**B. Plan**（由 AI 建立完整產品企劃）
1. 系統自動串接 **13-field Brief → UVZ → Before/Bridge/After → Product Charter → Outline → Price Hypothesis**。
2. 主畫面只有一份「產品提案摘要」，包含 Buyer、Problem、Promise、Unique Angle、產品格式、5–10 章預覽、工具包、測試價格、證據及未驗證事項。
3. 用戶可選 `Approve & Generate Full Product` 或 `Edit Direction`；詳細 13 項欄位與 17-point Charter 只放在展開的 `Advanced Edit`，避免逐欄必填。
4. Gate A/ Gate B 要有真實伺服器端檢查；建議整合為主畫面上兩次**知情操作**：選題時明確核准 Gate A、開始完整生成時明確核准 Gate B。若證據不足，提供 `Continue as Research Draft`，但不能把其標示為可正式出版。

**C. Build**（一鍵連續製作）
1. 在 Gate B 完成後，由真正的工作執行器依序完成：取得/核對所需來源、補充產品架構、逐章完整寫作、Product Bible 更新、實作示例與練習、Companion Toolkit、品牌排版草稿、銷售頁與上架素材、價格驗證、綜合品質檢查。
2. 顯示可反映**實際工作狀態**的時間軸（例如 `Researching`, `Planning`, `Writing chapter 3/8`, `Building toolkit`, `Checking claims`, `Preparing export`），而不是只有計時動畫、任意進度條或標示正在做未實際執行的任務。
3. 具有 `Pause`、`Resume`、`Cancel`、`Retry Failed Step`，頁面關閉後可從可信任的持久化任務紀錄中恢復；不可依賴 React `setTimeout` 直接完成整個 Job。
4. 以每章/每資源檢查點增量保存；失敗不能把已生成章節清除，也不能覆寫使用者鎖定/手動修改的內容。
5. UI 提供 `Preview Current Output`、`Edit this Chapter`、`Regenerate Selected Section`，但不是完成後續生產的必要步驟。

**D. Review & Export**（發佈前集中審核）
1. 顯示 Book Preview、內容完整度、引用缺陷、AI 生成與權利風險、商品可用性、練習與模板是否可操作、定價與銷售文案。
2. 將 QA 問題分為 `BLOCKER`、`MAJOR`、`MINOR`。能在不杜撰內容的前提下自動修正格式/內部引用 ID/拼寫/重複章節，能自動修正的直接修復並記錄修改；主張、引用與權利聲明則提出可供使用者決定的修正建議。
3. `Fix Safe Issues` → `Review Critical Issues` → `Approve for Buyer Export`；Gate C 依舊需要人類明確核准且後端檢查通過。
4. 保留 Author Review Export；對無充分佐證或未通過 Gate C 的產品只能輸出「作者審查版」，**不得用商品版命名蒙混**。
5. 保留既有數位商品 HTML、Markdown、資源、銷售文案、Project JSON 備份及 Buyer Learning Bundle ZIP。**不得把 DPC SaaS 程式碼打包給用戶。**

### 2.4 導航最終樣式

一般使用者可見主導航應以四大階段與 My Projects、AI Settings 為核心。使用 `Advanced Mode` / `Expert Workspace` 展開原有 14 個內部 Stage Views 供專業作者精修，而非一口氣刪除舊編輯工具。使用者在任一主畫面都能直達下一個阻塞決策。避免在同一個頁面出現多個語義重複的 `Continue`、`Approve`、`Next`。

---

## 3. Market-First Opportunity Engine：市場決定題目，不靠使用者硬想

### 3.1 自動收集與真實證據

重用 `server/marketResearch.ts`、`src/utils/marketDiscoveryEngine.ts`、手動 Evidence Review、Marketplace Observations，不得捏造排名。搜尋與取數遵守目標網站使用條款，保留現有反 SSRF、重導向、來源域名限制、頻率限制與內容大小限制。

建構可擴充的 Source Adapter，支援：

- **直接排名證據**：現有 Apple Books 官方 chart feed、Amazon Kindle 公開 bestseller chart（若能穩定存取及合法擷取）。
- **補充市場線索**：可合法取得的公開搜尋結果、競品商品頁、可驗證的價格與評論資訊、熱門搜尋/官方趨勢資料、其他數位商品平台公開資訊；來源若被拒絕或不能證實，只記為 `unavailable` / `hypothesis`，不可升格成 bestseller。
- **買家痛點**：可直接引用原文的公開買家問題、評論和討論，保留來源/時間/抽樣限制；意見不自動等於銷售量。
- **供給競爭**：能可靠觀察的競品數、商品形式、差異化空間，而不是虛構市場規模或「最賺錢」結論。

每筆 signal 需要：`sourceId, sourceURL, marketplace, observedAt, evidenceType, acquisitionMethod, rankScope?, observedRank?, listedPrice?, currency?, supportedClaim, confidence, limitations, status, canonicalDatasetId`。對同一資料源重複發布的資料要 dedupe，禁止拿 Apple Chart + 轉載文章算兩項獨立強證據。

### 3.2 Recommendation Scoring

分開展示兩種不同概念：

- **Demand Evidence Strength**：來源可靠性、是否為實際觀測、時間新鮮度、來源獨立性、痛點是否具體等。
- **Product Opportunity Fit**：是否能用數位內容解決、差異化可行性、生成內容的可驗證性、素材授權風險、維護難度、預期製作成本/複雜度。

不要把估計分數偽裝成真實預測收入。給每個建議題材附「為什麼推薦」、「證據缺口」、「適合的商品形式」、「第一步可採取的驗證方式」。

### 3.3 市場資料缺失時的安全回退

當 Amazon 回傳 403、Apple feed 過時、沒有即時數據、搜尋結果欠缺明確排名時：

- 清楚顯示資料來源不可用的原因及最後檢查時間。
- 自動轉為「有根據的市場假設」或「需驗證的題目」，但**不可標成 Verified Bestseller**。
- 仍可產生研究草稿、企劃與非出版版初稿，避免整個 UX 死在 Gate A；正式 buyer-ready 狀態仍需滿足現有 Gate A / Gate C 的證據規範。若 Gate A 不符合，不能暗中強迫通過；新增 `Research Draft` 路徑與明確後續審核工作，不修改既有 `gateIssues` 的拒絕邏輯來做假成功。
- 不要把使用者推回十幾頁的手動蒐集程序；只有真正必要的證據補件才展開簡短 Review Task。

### 3.4 定價推薦

從可查證的相似商品提供 `introductoryPrice`, `regularPrice`, `bundlePrice` **建議測試區間**，附實際可核對來源、觀察日期、幣別、內容差異；來源不足則明標未驗證價格假設。匯入現有 Commercial Math，考慮平台費、AI 費用、服務維護與退款等因素。不可保證獲利，也不要求使用者先手填價格。

---

## 4. Zero-Form Product Blueprint Engine（13 欄保留、手動輸入減到最低）

改造 `Project Brief`，使其成為一份可在背景生成的資料物件，而不是 13 個強迫填寫的步驟。

13 項原規格需完整保留、順序不變：

1. Project Name
2. Creator / Business Name
3. Experience Level
4. Relevant Experience
5. Expertise / Skills
6. Interests / Passions
7. Target Audience
8. Problems Solved
9. Product Idea
10. Desired Transformation
11. Brand Style / Voice
12. Constraints / Exclusions
13. Price Recommendation

建立 `ProjectContext`、`Provenance`、`DecisionPolicy`：標示各欄 `user_verified`, `AI_recommended`, `derived_from_market`, `unknown_requires_confirmation`，所有 AI 生成與補全只能使用已知資料與公開來源。來源缺乏時保留 `Unknown`，而非發明作者經驗。

### 自動串聯規則

- 市場選題決定 `targetAudience`, `problemsSolved`, `productIdea`, `outcomePromise`, `initialDeliverables`。
- 自動產生 3 個 UVZ angles，依 **市場痛點 + 可合理交付的內容**選出建議 default，不假設使用者有相關專業資格；將選項記錄為 `recommended` 而非「作者已核准」。
- 自動產生 Before → Bridge → After；3 個標題建議，推薦一個 default 並顯示可改選。
- 自動草擬 17-point Product Charter、學習成果、章節、單章目標字數、活動與附件結構、Product Bible。
- 保留來源/驗證與內容修改紀錄，任何 upstream 變動只標記受影響的下游輸出 `NEEDS_REVIEW`，不要把整本書刪除重生。
- 對於含醫療、法律、金融投資、個人健康、安全敏感內容的題材，提升證據/免責與專業審核要求；不要自動承諾療效、財務結果、法規合規或個別專業建議。

建立 `ProductPlanSummary`：最多一頁就讓人看懂做什麼、為誰做、為何有人需要、會拿到什麼、需要哪些注意事項。使用者只需要按下 `Approve & Generate`，而不是再從 UVZ 點一次、Transformation 點一次、Charter 點一次、Outline 再點一次。

---

## 5. 真正的 End-to-End Generation Orchestrator（最重要的工程交付）

**目前 `server/jobs/jobRoutes.ts` 只有 task metadata/狀態路由，沒有 worker。請實作真實的伺服器端、可恢復、具冪等性、遵守 Gate 邊界的生成引擎。** 不能只建立 `running` 字串或用前端間隔計時模擬。

### 5.1 建議完整 Job State Machine

`queued → researching → drafting_plan → waiting_gate_b → generating_chapters → generating_resources → designing → generating_sales_assets → auditing → waiting_gate_c → completed`

另有 `paused`, `retry_wait`, `blocked_quota`, `blocked_evidence`, `failed`, `cancelled`。每個 Step 需儲存 `attempts`, `startedAt`, `finishedAt`, `checkpointRef`, `inputHash`, `outputHash`, `model`, `provider`, `usage`, `errorCode`, `recoverable`, `updatedAt`。

- 市場 Discovery 允許在沒有 Project 前先啟動 `OpportunityScan`。
- 選定題材後，自動產生完整 Plan，遇 Gate B 只停止在**單一確認頁**。
- 使用者確認 Gate B 後，Job 執行後續所有可自動化步驟，直到 Gate C。
- 通過 Gate C 後允許輸出買家商品包，**不得由 worker 自己核准 Gate C**。
- 同一 `userId + projectId + taskKey + inputHash` 使用 idempotency keys，避免頁面刷新、重試或重複點擊產生多份章節或重複計費。
- 保護被作者鎖定/編輯的章節、標題、品牌與其他欄位，不得因補跑而覆寫。

### 5.2 部署可靠性與持久化

- 對目前 Firestore 多用戶設計，新增**可持續儲存的 Job 與 Step metadata**；伺服器本機 JSON `.local-data` 只能用於本地測試，不可當成 Cloud Run 正式環境可靠的長期佇列。
- 使用可部署的背景執行方式：如 Cloud Tasks + Cloud Run（或同等可信任排程/worker）並使用防重入租約、認證、重試與超時。若 AI Studio 預覽無法設定必要服務，實作可執行的 `development worker adapter` 和真正可部署的 provider adapter，明示未配置的部分是 `BLOCKED_DEPLOYMENT_CONFIG`，**不得謊稱背景生成已啟用**。
- Cloud Run 實例重啟後應能利用 durable checkpoints 接續；不可單靠 in-memory Promise、固定端口進程或使用者開著網頁。
- Firestore 目前有單份 Project Document 逼近 1 MiB 與免費配額限制的風險：考慮章節/大型 resource 拆分為子集合與 Blob Storage；Job progress 更新使用節流/批次；不可每秒寫入完整 Project Document。
- 所有 job、章節、project、輸出檔都必須透過已驗證的 Firebase user identity 做伺服器端 owner check；不得只依賴 client 傳來的 userId。
- 短期前端可用 polling/SSE 展示狀態，但資料真實來源是後端 Job Record；禁止假進度動畫當作完成率。

### 5.3 AI 呼叫策略與成本控制

- 重用現有 `src/services/aiService.ts`、`server/ai/*`、Gemini 與 OpenRouter 模型管理，不破壞既有 BYOK/伺服器端 encrypted key 儲存。
- 每個 Step 有不同 token 預算、必要時拆分多個小請求；可用較小模型整理結構、較好模型寫長篇，但**不能在未同意時使用昂貴模型或從免費切換到付費**。
- 進入大量生成前顯示預估請求量與**估算區間**（不保證精確），並遵守使用者設定的 provider、free-only、daily/project budget、allowPaidFallback；消費超限必須停機，不能繼續扣費。
- HTTP 429、5xx、回應截斷、格式錯誤：實作有上限的 exponential backoff 與 jitter、provider retry-after 支援、safe structured-output parser、缺失 schema 再生成、單步 retry；非可重試錯誤直接呈現。
- 任何 AI response 的引用、價格、成果、評論、來源、作者資料與市場證據均必須再驗證；模型文字不能直接當成「市場真實數據」。

### 5.4 完整產品，不只是漂亮大綱

預設輸出一個完整可用的 MVP 數位產品：`Product Charter + 5–10 chapters of substantive manuscript (target configured by format) + actionable exercise per chapter + 2–4 functional companion resources + brand direction + realistic pricing test + sales copy + export files`。實際長度依格式設定，不得把 500 字摘要說成 60 頁電子書；追蹤每章 `targetWordCount` 與 `actualWordCount`，未達完整度則保留缺口或在預算內補寫。

長篇章節依序引用 Product Bible，避免人物、數字、承諾與 terminology 矛盾；每章後保留 Continuity Summary，下一章只能引用已確認的 Project Bible。生成的工作簿要真的能填寫、操作並附說明及使用範例，不能只有表格標題。

---

## 6. 品質、引用與人工審核的重新安排

### 6.1 Gate 仍然存在，但集中而非逐頁

**Gate A — Market Decision**：使用者只要在推薦卡上選擇題目並明確批准其已檢視的市場證據。若只是 hypothesis，允許 Research Draft，不得寫成 Verified Bestseller。

**Gate B — Approve Plan & Build**：呈現一張含 UVZ/Transformation/Charter/Outline 的 Summary Card；使用者按 `Approve & Generate Full Product`，系統執行原有真正的策略驗證及引用準備。缺乏證據時要顯示 blocker 和可直接採取的修復動作。

**Gate C — Publication Approval**：工作生成到 Review，所有主張、來源、版權、可用性與品質檢查完成後，由使用者明確同意。嚴重問題不可以 `AutoFix` 略過。

### 6.2 智慧型 Review Inbox

將以下待辦集中成可排序的 `Review Inbox`：缺乏引用、來源過時、專業風險、價格來源缺失、品牌版權、未完成章節、模板不可用、KDP/Marketplace 平台要求待查。每筆包含 `what happened`, `impact`, `safe fix suggestion`, `requires human decision`, `affected output`。同一類重複問題應聚合，支援 `Accept Safe Fixes`，但不支援「把所有未驗證引用一鍵核准」。

品質工具需能驗證引用 ID、對應原文、段落支持審核狀態、作品字數、各章連貫、格式合法性、數據一致性、商品交付可用性。未經權利確認圖片不得插入買家版本；避免產出不存在的 PDF/EPUB/影音檔案並宣稱可下載。

**不能複製 Synthesise AI 的內容或專有框架實作**，只借鑑公開的高階 UX 理念。DPC 應有自己真正可驗證的研究+生成+品質特色。

---

## 7. 具體檔案級改造清單

請按最新工作樹確認以下檔案是否存在，保留原有功能，對新增的 App/Service 拆成合理的模組。**不要把 1,700 行 `App.tsx` 再加大成單一怪物元件。**

| 檔案/模組 | 必須實施的改動 |
|---|---|
| `src/App.tsx` | 改為四大使用者旅程 router/controller；保留既有 Firebase/Firestore、project selection、save queue 與編輯功能；把舊 Views 隱藏於 Advanced Workspace；不讓單一步驟 handoff 成為主路徑必要按鈕。 |
| `src/components/views/DashboardView.tsx` | 改為 Market-First Start Screen + 近期專案，三個主 CTA；可收起 KPI/原有階段資訊。 |
| `src/components/views/NewProjectWizard.tsx` | 可完全重構成無需專案名的 minimal start；選題後系統自動命名。 |
| `src/components/views/MarketIntelligenceView.tsx` | 把多個 tabs 的核心操作壓成推薦題目卡與證據摘要；保留 Raw Evidence / Manual Review 為展開功能。 |
| `src/components/views/ProjectBriefView.tsx` | 保留 13 欄資料模型，預設 AI auto-fill、摘要一鍵接受、詳細編輯可展開。 |
| `src/components/views/UVZView.tsx`、`TransformationMapView.tsx` | 由內部 AI 給出建議角度與 default，不再要求每頁單獨手動選擇；在 Plan Summary 合併可編輯。 |
| `src/components/views/ProductCharterView.tsx`、`OutlineBuilderView.tsx` | 自動產生並合併預覽；Gate B 仍由真實使用者明確核准，內部保留版本/審核記錄。 |
| `src/components/views/ContentStudioView.tsx`、`WorkbookStudioView.tsx` | 將目前單章/批次生成轉為 Worker 可呼叫的純邏輯 service，UI 用於編輯/局部重跑；保護人工編輯版本。 |
| `src/components/views/BrandDesignView.tsx`、`PricingLaunchView.tsx` | 自動建議預設值與商品發佈文案，放在結果頁的可編輯區域。不得自動宣稱有已驗證收入。 |
| `src/components/views/QualityAssuranceView.tsx`、`ExportCenterView.tsx` | Review Inbox、可操作 QA、Gate C 後買家版輸出、Author Draft 與正式版清楚區別。 |
| `src/components/WorkflowJourney.tsx`、`src/utils/stageJourney.ts` | 內部保留 14 個 Stage ID 和先後關係；另建立 4 個主畫面的 `simpleJourney`; 不允許直接破壞遷移兼容。 |
| `src/utils/stageSynthesis.ts`、`src/utils/strategySynthesis.ts` | 變為可由 orchestrator 呼叫的結構化子任務；增加 schema validation、來源映射、版本與決策 provenance。 |
| `src/utils/gatePolicy.ts`、`src/utils/gateAJourney.ts` | 保留 A/B/C 真實限制、stale evidence 及批准撤銷；新增 Research Draft 狀態與阻塞原因顯示，不能靠把 `gateIssues` 清空來完成流程。 |
| `src/utils/marketDiscoveryEngine.ts`、`server/marketResearch.ts` | 自動化選題機會評分，紀錄來源/時間/證據類型、合法信號與空缺處理。 |
| `server/jobs/jobRoutes.ts` | 不再只有 job metadata。新增真實 worker dispatch / claim / lease / progress / retry / resume / checkpoint / cancel；所有路由維持 user-auth。 |
| `server/db/store.ts`、`server/db/*`、`src/services/firestoreProjects.ts` | Durable jobs + project stage outputs；大型章節與 Blob 分離；降低 Firestore 寫入放大、保持 revision control 與 owner isolation。 |
| `server/ai/*`、`src/services/aiService.ts` | 重用現有 provider/金鑰安全；集中模型選擇、token/成本、retry、結構化回應驗證。 |
| `src/components/Sidebar.tsx`、`Header.tsx`、`src/index.css` | 重新安排四階段導航、Responsive layout、進度與錯誤提示；保留中英語切換及無障礙 keyboard/screen-reader。 |
| `src/types/project.ts` | 保留舊 `schemaVersion` 所需欄位，新增可遷移 `Opportunity`, `PlanSummary`, `AutopilotRun`, `ReviewTask`, `Provenance`，不得造成舊專案無法載入。 |
| `README.md`、`AGENTS.md`、`docs/*` | 將 4-step UX、實際 Job 功能、需要 GCP 的雲端設定、手動批准的定義、測試狀態完整同步，刪除已過時的「沒有 executor」說明，前提是 executor 真已完成。 |

建議新增 `src/components/experience/DiscoverPage.tsx`, `PlanPage.tsx`, `BuildPage.tsx`, `ReviewExportPage.tsx`; `src/services/opportunityService.ts`; `server/jobs/jobExecutor.ts`, `server/jobs/steps/*`, `server/jobs/workerAdapter.ts`, `src/types/autopilot.ts`, `src/utils/opportunityScoring.ts`, `src/utils/reviewInbox.ts` 及各自的測試。名稱可視現有專案架構調整，但功能必須具體可驗證。

---

## 8. 自動化程度的實際定義與承諾

### 預設 = Market-First Autopilot

**典型從零開始流程：**

1. 開啟 DPC → 點擊 `Find Opportunities`。
2. 查看推薦題材與證據 → 選擇一個題目/選擇使用推薦第一名（Gate A）。
3. 自動生成 Plan → 在單頁確認 `Approve & Generate Full Product`（Gate B）。
4. 系統連續生成內容與附件，使用者可離開畫面，回來恢復工作狀態（前提：durable worker 真實可用）。
5. 集中審核重大問題 → `Approve Buyer Export`（Gate C）→ 下載商品。

核心使用者只應有 **3 個真正必要的批准動作**；其餘非必要的決策一律 AI 給建議值，或放進 Advanced Mode。但若市場或內容證據不足，實際必須處理的 blocker 可能增加；不可為了滿足「3 次點擊」而假造證據、跳過權利查核或宣布已可商用。

### 進階模式（可選）

提供 `Guided Mode`、`Expert Mode` 作為可選模式。Guided 只提示下一個必要決策；Expert 才顯示全部研究表格、13 欄、原有每階段編輯器。預設不要用長串 Wizard 綁架使用者。

---

## 9. 可見 UI 規格（Google AI Studio 必須真正實作）

### 9.1 Discover Cards

每張題材卡應有：

- Product Idea / Title（簡短、具商業可讀性）
- Buyer + Pain + Desired Outcome
- `Evidence: Verified / Partial / Hypothesis`，有來源、有日期、有點擊詳情
- `Why this could work`（合理推論，與實證分開）
- `Format`: Ebook / Workbook / Toolkit / Templates
- Recommended test price（如果有 comparable evidence，顯示依據）
- `Select & Build` 主 CTA

### 9.2 Plan Summary

採用簡潔的一頁：

`Audience → Problem → Transformation → 3–5 step Framework → Modules/Chapters → Companion Assets → Pricing → Source Risks`

有 3 個操作：`Approve & Generate`, `Change Topic`, `Advanced Edit`。不要 13 個必填 input。

### 9.3 Build Progress

顯示總任務狀態及**真正的 step record**：當前章節、成功章節、待辦、錯誤、來源不足、AI 配額、估算與實際 token 使用、持久化時間與恢復點。`Pause/Resume/Retry` 各按鈕必須呼叫真實 API 並回報後端結果，不可只有 UI State 變化。

### 9.4 Review & Export

左側 Reader Preview，右側 Review Inbox；有缺陷直接定位到章節或 citation，能跳到 Advanced Editor 修復；底部顯示完整成品的匯出格式與狀態；買家版與作者版清楚區分。

### 9.5 UI 品質

以既有 DPC 的乾淨高級工具感為基礎，避免浮誇 dashboard、過多卡片/徽章、假進度數字。Desktop 1440px、Tablet 768px、Mobile 390px 都要能用，長文字可讀，按鈕與操作不會被遮蔽。有 Loading、Empty、Error、Retry、Success、Quota-blocked、Needs Review 六種以上狀態，及 keyboard access/aria labels。

---

## 10. 資料遷移、回歸測試、安全測試與驗收

### 10.1 舊資料相容

- 載入原有包含 14 個 stage ID 的專案、project revisions、references、chapter content、resources、brand、pricing、AI preferences，不可重置/刪除資料。
- 建立 idempotent migration，缺少新欄位給安全預設，不能自動更動過去使用者已核准的 Gate 狀態。
- 舊階段轉為 4-stage 聚合檢視；Advanced Mode 可找回所有詳細內容。
- 若新引擎重跑某項內容，只更新明確依賴該項且非鎖定的區段，保留人為更改與版本歷史。

### 10.2 必做測試

1. Empty user：開啟後直接按 Find Opportunities，不輸入任何表單也能開始市場探索。
2. Market research unavailable：顯示資料不足，不造假；仍能建立 Research Draft 及合理進度提示。
3. 5–8 topic cards：有來源、範圍、不同題材；相同 dataset 不會重複提高 evidence confidence。
4. Select topic：正確建立 13-field draft、UVZ、Transformation、Charter、Outline，且不杜撰作者經歷。
5. Gate A/B/C：只有使用者明確授權才批准；有缺陷不得生成 buyer-ready 狀態；上一階段編輯會撤銷受影響批准。
6. Build：按一次後真實連續執行多個 AI 任務；驗證至少 1 個完整章節及 1 份可用 Companion Resource 的真實輸出（有 API 時）；不能用固定樣本假裝即時 AI。
7. Crash/reload：生成至第 N 章後刷新/重啟 worker，從持久化 checkpoint 恢復，不遺失已完成內容。
8. Retry/429/quota：尊重 retry-after、成本限制，重試只重新處理失敗單步，不重複付費生成已完成章節。
9. Ownership：User A 不可存取、暫停、重新生成、匯出 User B 的專案、工作任務與憑證。
10. Long output：超過 Firestore 單文件限制時仍能安全儲存章節，不能讓整份草稿卡死。
11. Locked content：舊版完成章節及作者編輯不被自動覆寫。
12. Publication review：缺引用/低品質/權利未核實時只能輸出 Author Review Bundle。
13. Export：正式 ZIP 包含實際買家電子書、章節與可操作工具，不包含 DPC 程式碼、伺服器祕密或 BYOK Key。
14. Screen tests：390/768/1440 寬度、無障礙導航、主要按鈕、空白/載入/錯誤狀態。
15. Legacy E2E/regression：既有 Gate Journey、資料儲存、market research、source checks、model selection、Cloud Firestore revision、pricing math、ZIP 輸出通過原有測試。

### 10.3 執行命令

依據目前的 `package.json`（不要假設 lockfile 已變動）安裝相容依賴，然後執行：

```bash
bun install --frozen-lockfile
npm run lint
npm test
npm run build
```

若新增 E2E，請加一個可執行的 `npm run test:e2e`，並在真實預覽中測試（若該環境允許）。`git diff --check`、檔案打包掃描、auth/security tests 也要列入。未真正執行的測試不得標成 PASS。

### 10.4 任務完成定義（不可僅建立 UI）

**DONE** = 有實際程式碼、真實呼叫、持久化狀態、錯誤處理與測試證據。

**PARTIAL** = 代碼已建立但沒有完整端對端驗證，或目前只在開發環境可用。

**BLOCKED** = 缺少 Cloud Tasks/Firebase/IAM/Google AI Studio/GCP/API Key/Whop 等外部設定；清楚列出需要使用者去做的控制台操作，不得要求貼祕密到聊天室。

**不得聲稱：**「自動從全球市場抓到真實 bestseller 數據」「所有 AI 自動生成已完成」「Cloud Run 背景繼續跑」「已同步 Google AI Studio 預覽」「已成功正式上架」，除非實際驗證並有具體記錄。

---

## 11. 交付與執行次序

### Phase 0 — Baseline Audit

檢查當前 GitHub / AI Studio 檔案、最新 commit 與任何尚未同步的 AI Studio 修改。列出舊功能哪些保留、哪些只藏在 Advanced、哪些過時的 UI 可移除。留存可恢復的 Git revision，不能覆寫 dirty worktree 或雲端資料。

### Phase 1 — Simplified UX Vertical Slice

實際做出四個主要畫面與端到端可用的 Market → Plan flow：`Find Opportunities → Select Topic → Auto Project Plan → Approve`，每個按鈕用真實 source/logic；已存在 Views 可內嵌/重用但不再強迫逐階段操作。

### Phase 2 — Durable Autopilot Engine

實作 Worker、持久化 jobs/steps、跨重啟 checkpoints、任務狀態與真正執行多章生成。部署適配器與 local test 模式清楚分開，避免 Cloud Run 結束請求後失去進度。

### Phase 3 — Autonomous Content Production

將 Chapter、Workbook、Brand、Pricing、Launch Content、QA 真正串入 orchestrator；加入來源一致性、字數/可用性、budget cap、限流等實際防護。

### Phase 4 — QA, Review Inbox & Export

集中不可自動核准的審查問題，保留原有 Gate C 資格與數位商品完整輸出。修復買家版/作者版混淆。

### Phase 5 — Validation & Google AI Studio Sync

跑測試與建置，更新 docs，保留可審查的差異。若你可以直接修改此 Google AI Studio App，請於 app 中驗證真實 UI；若僅處理 GitHub repo，必須說明**仍需在 Google AI Studio 手動 Pull/Sync/Reload/Preview**，不能把 GitHub push 說成已上線。

### 最終回報格式

依序提供：

1. 當前實際檢查到的 `branch + commit + environment`。
2. **新增/修改/隱藏/刪除**的檔案清單與原因。
3. 四大畫面的實際功能與使用者點擊次數。
4. 真正的 Job Executor 是否能跑完多步生成；儲存方式與 worker deployment。
5. Gate A/B/C 與來源政策是否完整保留。
6. `npm run lint`、`npm test`、`npm run build`、新 E2E 等完整測試結果。
7. 雲端、API、付費授權、Firebase/Google AI Studio 的未配置項目。
8. 每個功能的 `DONE / PARTIAL / BLOCKED`、已知限制與修復策略。
9. 實際 preview 是否驗證、GitHub 是否已同步，以及下一個需要本人執行的動作。

**現在開始直接改寫專案，優先完成 Phase 0 + Phase 1 的可用 Vertical Slice，並依照依賴關係繼續實作 Phase 2–5；遇到需要外部憑證或控制台設定的步驟先使用可驗證 adapter 並記為 BLOCKED，不要停止所有無依賴的程式工作。不要只回傳建議與偽造的完成報告。**
