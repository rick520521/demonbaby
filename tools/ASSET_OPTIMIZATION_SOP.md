# 放置天堂：神話開端 — 新增圖片／動畫資源必要 SOP

每次新增怪物動畫、職業動畫、變身動畫、背景圖、起始立繪或大型介面圖片時，**必須**依下列步驟處理，避免散裝 PNG 造成首次進戰鬥請求爆量與 GitHub Pages 體積膨脹。

---

## 一、新增「動畫序列」（怪物 / 寵物 / 職業 / 變身）

1. **放入原始逐幀 PNG**
   - 怪物／8 方向寵物：`assets/anim/<名稱>/`（或 `d0/`~`d7/`）
   - 職業動畫：`assets/classanim/<職業外型>/`
   - 變身動畫：`assets/morphanim/<變身名>/`
   - 檔名須從 `0` 連續編號（例如 `idle_0.png`, `idle_1.png`, ...），同序列保持等寬等高。
2. **註冊名單（若有新怪物／變身）**
   - 更新 `js/09-vfx-render.js` 中對應 Set（`MOB_ANIM_NAMES`、`MOB_ANIM_8DIR`、`MOB_ANIM_SPRITE_SHADOW`、`MOB_ANIM_WEAPON_FX`、`MORPH_BATTLE_ANIM` 等）。
3. **執行無損 WebP 雪碧圖增量打包**
   ```bash
   python tools/pack-sprite-atlas.py --targets "assets/anim/<新怪物名>"
   ```
   - 單張上限 `2048×2048`（iOS Safari / 舊 Android GPU 安全上限）、`lossless=True`（100% 像素無損，體積縮小 40~60%）。
   - 自動增量合併更新 `js/atlas-manifest.js`，不影響其他既有資料夾。
   - 若為全量重包：`python tools/pack-sprite-atlas.py --all --workers 8`。
4. **更新快取版本參數**
   - 修改 `index.html` 中 `js/atlas-manifest.js?v=...` 與 `sw.js` 的 `SW_VERSION`，確保線上玩家自動拉取新索引。
5. **保留靜態首幀、勿保留多餘散裝幀（正式全量切換後）**
   - 圖鑑／NPC／初始預覽會用到 `idle_0.png`（8 方向怪為 `d6/idle_0.png`、`d5/idle_0.png`，若有影子層則留 `idle_s_0.png` / `d6/idle_s_0.png`）。
   - 全量清理時僅保留上述靜態首幀，其餘動畫幀皆由 `atlas_*.webp` 供應。

---

## 二、新增「靜態大圖」（地圖背景 / 登入圖 / 起始角色立繪 / 活動海報）

1. **優先轉為 WebP**（特別是單檔 > 50 KB 之圖片）
   - 背景／立繪可用 Pillow 轉為 `.webp`（`quality=85~90` 或透明像素圖用 `lossless=True`）。
   - 同步更新程式碼中引用的 `.webp` 副檔名路徑，移除舊 `.png` / `.jpg`。
2. **避免在啟動頁同步預載非必要大圖或音效**
   - 音效與次要畫面資源應採首次互動或進場惰性載入。

---

## 三、本機驗證與三處同步（推版前必做）

1. 語法檢查：`node --check js/atlas-manifest.js js/09-vfx-render.js sw.js`
2. 本機瀏覽器實測：確認 `0` console error、`0` pageerror、`0` HTTP ≥ 400、新增動畫 `atlas_*.webp` 回傳 `200` 且畫面正常（必要時可用 `window.__atlasOff = true` 做對照回歸測試）。
3. 確認同步規則：
   - **純電腦版**：同步 `js/atlas-manifest.js`、對應 `atlas_*.webp`、`js/09-vfx-render.js` 與 `index.html`（**嚴禁複製** `css/mobile.css`、`js/47-mobile-ui.js`、`manifest.json`、`sw.js`、`pwa-manager.js`）。
   - **GitHub repo**：自手機雙 UI 主版同步，**嚴禁 stage `db.js`**，推版前確認版本號（`GAME_VERSION`、`<title>`、`#login-version`、`SW_VERSION`）已更新。
