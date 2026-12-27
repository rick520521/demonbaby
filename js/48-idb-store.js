/* =========================================================================
   放置天堂：神話開端 — IndexedDB 主存檔後端 (v4.61-idb-migration, patch 25)
   目的：localStorage 每站只有 ~5MB，存檔 99.7% 告急。瀏覽器不給調大，
   但 IndexedDB 配額是看手機剩餘空間（通常 GB 級），所以把大檔搬過去。

   做法（沿用 js/00-data.js 早就留好的 fableStore 插槽，電腦版就是用它寫檔案）：
   1. 本檔在 <head>、js/00 之前載入，提供 window.fableStore；js/00 的
      var _FS 會抓到它，之後所有 _lsGet/_lsSet/_itemReadRaw/_itemWriteRaw
      都走這裡，遊戲其餘程式不用改。沒有 sign 方法：匯出／匯入維持網頁版
      SIG1 可攜格式（js/13 的 desktopExport/desktopImport 只認有 sign 的
      真・桌面 Host；見 js/13 的對應修改）。
   2. 同步記憶體鏡像＋非同步 IndexedDB：IndexedDB 只能非同步讀寫，但遊戲
      到處都是同步讀取，所以 get() 讀記憶體（同步），set() 先寫記憶體再排隊
      寫 IndexedDB。開機時從 IndexedDB 讀回全部大檔填滿鏡像。
   3. 雙寫過渡＋驗證後切換：沒切換前 set() 同時寫 localStorage（行為與舊版
      完全一致）；js/00 既有的 _migrateToFileStore 迴圈會在首次載入時把
      localStorage 全部 key 同步複製進來。驗證流程（開機後跑、每次開機重試
      直到完成）逐項比對 localStorage 大檔與 IndexedDB：一致就刪 localStorage
      那份，不一致或缺失就從 localStorage 值重寫 IndexedDB（自癒），全部
      對上才立旗標 fb5_idb_primary_v1，之後大檔只走 IndexedDB。
   4. 只搬大檔：12 格角色 lineage_idle_save_N 與共用倉庫
      lineage_idle_warehouse(_classic)（可含 _bak）。其餘小設定、鎖、旗標
      全部留在 localStorage，行為不變；直接繞過抽象層的 49 處也全部是小
      key／鎖，不用動（見 README 稽核表）。
   5. 關頁保險：beforeunload/pagehide/visibilitychange-hidden 時，把還沒寫進
      IndexedDB 的髒大檔同步寫回 localStorage（緊急副本）；下次開機驗證時
      若 IndexedDB 較舊，會從 localStorage 值自癒重寫。另有每 30 秒定期刷出。
   6. 降級：如果 IndexedDB 打不開（無痕／舊瀏覽器），整個後端退回純
      localStorage，遊戲行為與舊版完全一致，只是 5MB 問題還在。
   注意：_FS 存在時 _lzSet 寫「明文 JSON」（不壓縮，與電腦版同），所以
   IndexedDB 裡每格約數百 KB～1MB，總計數 MB——對 GB 級配額不算什麼。
   ========================================================================= */
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.fableStore) return; // 桌面版已有 Host 注入的 fableStore，不覆蓋
  if (window.__fb5IdbStoreInstalled) return;
  window.__fb5IdbStoreInstalled = true;

  var DB_NAME = 'myth_lineage_idb_v1';
  var STORE_NAME = 'kv';
  var FLAG_PRIMARY = 'fb5_idb_primary_v1';   // '1'＝大檔已驗證進 IndexedDB、localStorage 大檔已刪
  var FLAG_QUOTA = 'fb5_idb_quota_cache_v1'; // navigator.storage.estimate() 快取（JSON）
  var BIG_RE = /^lineage_idle_(save_\d+|warehouse(_classic)?)(_bak)?$/;
  var FLUSH_DEBOUNCE_MS = 1000;
  var FLUSH_INTERVAL_MS = 30000;

  var mem = {};            // 大檔記憶體鏡像 key -> string（只放 String，用 hasOwnProperty 判斷存在）
  var dirty = {};          // 待寫 IndexedDB 的大檔 key -> true
  var readyDone = false;
  var readyResolve = null;
  var readyPromise = new Promise(function (res) { readyResolve = res; });
  var dbPromise = null;
  var degraded = false;    // IndexedDB 不可用 → 純 localStorage 模式
  var writeChain = Promise.resolve();
  var flushTimer = null;
  var verifyScheduled = false;

  function isBig(k) { return BIG_RE.test(String(k)); }
  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function lsRemove(k) { try { window.localStorage.removeItem(k); } catch (e) {} }
  function lsHas(k) { try { return window.localStorage.getItem(k) != null; } catch (e) { return false; } }
  function isPrimary() { try { return window.localStorage.getItem(FLAG_PRIMARY) === '1'; } catch (e) { return false; } }

  // ---------- IndexedDB 底層（寫法比照 recovery-boot.js 的影子存檔） ----------
  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (typeof window.indexedDB === 'undefined') { reject(new Error('瀏覽器不支援 IndexedDB')); return; }
      try {
        var req = window.indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = function (ev) {
          var db = ev.target.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { dbPromise = null; reject(req.error || new Error('IndexedDB 開啟失敗')); };
        req.onblocked = function () { dbPromise = null; reject(new Error('IndexedDB 被其他分頁阻擋')); };
      } catch (e) { dbPromise = null; reject(e); }
    });
    return dbPromise;
  }
  function idbPut(id, value) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx;
        try { tx = db.transaction(STORE_NAME, 'readwrite'); } catch (e) { reject(e); return; }
        tx.objectStore(STORE_NAME).put({ id: id, value: value, updatedAt: Date.now() });
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error || new Error('IndexedDB 寫入失敗')); };
        tx.onabort = function () { reject(tx.error || new Error('IndexedDB 交易中止（可能空間不足）')); };
      });
    });
  }
  function idbDelete(id) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx;
        try { tx = db.transaction(STORE_NAME, 'readwrite'); } catch (e) { reject(e); return; }
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error || new Error('IndexedDB 刪除失敗')); };
        tx.onabort = function () { reject(tx.error || new Error('IndexedDB 交易中止')); };
      });
    });
  }
  function idbGetAll() {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx;
        try { tx = db.transaction(STORE_NAME, 'readonly'); } catch (e) { reject(e); return; }
        var req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = function () { resolve(req.result || []); };
        req.onerror = function () { reject(req.error || new Error('IndexedDB 讀取失敗')); };
      });
    });
  }

  // ---------- 寫入排程：debounce＋串行，避免 saveGame 連打時重複寫大檔 ----------
  function scheduleFlush() {
    if (flushTimer) return;
    flushTimer = setTimeout(function () { flushTimer = null; flushDirty(); }, FLUSH_DEBOUNCE_MS);
  }
  function flushDirty() {
    if (degraded) return Promise.resolve(false);
    var keys = Object.keys(dirty);
    if (!keys.length) return Promise.resolve(true);
    keys.forEach(function (k) { delete dirty[k]; });
    var chain = writeChain;
    keys.forEach(function (k) {
      chain = chain.then(function () {
        if (!Object.prototype.hasOwnProperty.call(mem, k)) return idbDelete(k); // 已被 remove() 刪掉
        return idbPut(k, mem[k]);
      }).catch(function () { dirty[k] = true; }); // 失敗留待下次 flush／定期刷出重試
    });
    writeChain = chain.then(function () { return true; }).catch(function () { return false; });
    return writeChain;
  }
  function queueWrite(k) { dirty[k] = true; scheduleFlush(); }

  // ---------- 關頁緊急副本：髒大檔同步寫回 localStorage（下次開機驗證自癒） ----------
  function emergencyFlush() {
    if (degraded) return;
    Object.keys(dirty).forEach(function (k) {
      try {
        if (Object.prototype.hasOwnProperty.call(mem, k)) window.localStorage.setItem(k, mem[k]);
        else window.localStorage.removeItem(k);
      } catch (e) {}
    });
  }

  // ---------- 驗證＋切換：localStorage 大檔逐項對上 IndexedDB 才刪、才立旗標 ----------
  function verifyAndSwitch() {
    if (degraded || verifyScheduled) return;
    verifyScheduled = true;
    writeChain.then(function () { return idbGetAll(); }).then(function (rows) {
      var idbMap = {};
      rows.forEach(function (r) { if (r && typeof r.id === 'string') idbMap[r.id] = r.value; });
      var lsBig = [];
      try {
        for (var i = 0; i < window.localStorage.length; i++) {
          var k = window.localStorage.key(i);
          if (k && isBig(k)) lsBig.push(k);
        }
      } catch (e) {}
      var allMatch = true;
      lsBig.forEach(function (k) {
        var lsVal = lsGet(k);
        if (lsVal == null) return;
        if (idbMap[k] === lsVal) { lsRemove(k); return; } // 對上：刪 localStorage 那份
        allMatch = false; // 缺失或較舊：從 localStorage 值重寫 IndexedDB（自癒），這份先留著
        mem[k] = lsVal; queueWrite(k);
      });
      if (allMatch) {
        // 全部對上（不一致的上面已自癒重寫，不立旗標等下次驗證）：確認已無殘留大檔才立旗標
        var stillThere = false;
        try {
          for (var j = 0; j < window.localStorage.length; j++) {
            var k2 = window.localStorage.key(j);
            if (k2 && isBig(k2)) { stillThere = true; break; }
          }
        } catch (e) {}
        if (!stillThere) lsSet(FLAG_PRIMARY, '1');
      }
    }).catch(function () {}).then(function () { verifyScheduled = false; });
  }

  // ---------- 開機水合：IndexedDB → 記憶體鏡像（只補 mem 沒有的，不蓋掉已寫入的新值） ----------
  function hydrate() {
    idbGetAll().then(function (rows) {
      rows.forEach(function (r) {
        if (r && typeof r.id === 'string' && typeof r.value === 'string' &&
            !Object.prototype.hasOwnProperty.call(mem, r.id)) mem[r.id] = r.value;
      });
    }).catch(function () { degraded = true; }).then(function () {
      readyDone = true;
      if (readyResolve) readyResolve(true);
      if (!degraded) { verifyAndSwitch(); scheduleFlush(); }
    });
  }

  // ---------- fableStore 介面（遊戲只認這幾個同步方法；另加 keys/ready 供備份面板用） ----------
  function storeGet(k) {
    k = String(k);
    if (!isBig(k)) return lsGet(k);
    if (Object.prototype.hasOwnProperty.call(mem, k)) return mem[k];
    return lsGet(k); // 未水合或降級時讀 localStorage（過渡期／緊急副本）
  }
  function storeSet(k, v) {
    k = String(k); v = String(v);
    if (!isBig(k)) return lsSet(k, v);
    mem[k] = v;
    if (!isPrimary()) lsSet(k, v); // 過渡期雙寫；切換後不再寫 localStorage
    queueWrite(k);
    return true;
  }
  function storeRemove(k) {
    k = String(k);
    if (!isBig(k)) { lsRemove(k); return true; }
    delete mem[k];
    queueWrite(k); // flushDirty 看到 mem 沒有就改發 idbDelete
    lsRemove(k);
    return true;
  }
  function storeHas(k) {
    k = String(k);
    if (!isBig(k)) return lsHas(k);
    // 只認記憶體／IndexedDB，不認 localStorage 備援：js/00 的 _migrateToFileStore
    // 靠 has() 判斷要不要複製，認了 localStorage 就永遠不會複製進來。
    return Object.prototype.hasOwnProperty.call(mem, k);
  }
  function storeKeys() {
    var out = [], seen = {};
    try {
      for (var i = 0; i < window.localStorage.length; i++) {
        var k = window.localStorage.key(i);
        if (k && !seen[k]) { seen[k] = true; out.push(k); }
      }
    } catch (e) {}
    Object.keys(mem).forEach(function (k) { if (!seen[k]) { seen[k] = true; out.push(k); } });
    return out;
  }
  function storeEstimateQuota() {
    try {
      if (window.navigator && window.navigator.storage && typeof window.navigator.storage.estimate === 'function') {
        return window.navigator.storage.estimate().then(function (est) {
          try { window.localStorage.setItem(FLAG_QUOTA, JSON.stringify({ quota: est.quota || 0, usage: est.usage || 0, at: Date.now() })); } catch (e) {}
          return est;
        }).catch(function () { return null; });
      }
    } catch (e) {}
    return Promise.resolve(null);
  }
  function storeQuotaCache() {
    try {
      var raw = window.localStorage.getItem(FLAG_QUOTA);
      if (!raw) return null;
      var o = JSON.parse(raw);
      if (o && typeof o.quota === 'number') return o;
    } catch (e) {}
    return null;
  }

  var store = {
    _isIdbStore: true,
    get: storeGet,
    set: storeSet,
    remove: storeRemove,
    has: storeHas,
    keys: storeKeys,
    ready: readyPromise,
    estimateQuota: storeEstimateQuota,
    quotaCache: storeQuotaCache,
    flush: flushDirty,
    verify: verifyAndSwitch,
    emergencyFlush: emergencyFlush
  };
  Object.defineProperty(store, 'readyDone', { get: function () { return readyDone; } });
  Object.defineProperty(store, 'degraded', { get: function () { return degraded; } });
  Object.defineProperty(store, 'isPrimary', { get: function () { return isPrimary(); } });
  window.fableStore = store;

  // 定期刷出＋關頁緊急副本（best-effort；寫不進 IndexedDB 也不影響遊戲進行）
  try {
    if (typeof window.addEventListener === 'function') {
      window.addEventListener('pagehide', function () { emergencyFlush(); });
      window.addEventListener('beforeunload', function () { emergencyFlush(); });
      if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('visibilitychange', function () { if (document.hidden) { emergencyFlush(); flushDirty(); } });
      }
    }
    if (typeof setInterval === 'function') setInterval(function () { flushDirty(); if (!isPrimary()) verifyAndSwitch(); }, FLUSH_INTERVAL_MS);
  } catch (e) {}

  hydrate();
})();
