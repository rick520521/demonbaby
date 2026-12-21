// 放置天堂：神話開端 — 百科全書無頭啟動橋接層
// 目的：安全載入上層 ../js/*.js 遊戲資料檔，不啟動任何戰鬥迴圈／音效／DOM 副作用。
(function () {
  window.WIKI_MODE = true;

  // 攔截遊戲模組在載入期註冊的背景 timer（待 wiki-app.js 啟動後還原）
  const _origSetInterval = window.setInterval;
  const _bootIntervals = [];
  window.setInterval = function () {
    if (window._WIKI_BOOT_DONE) return _origSetInterval.apply(window, arguments);
    _bootIntervals.push(arguments);
    return 0;
  };
  window._wikiRestoreTimers = function () {
    window._WIKI_BOOT_DONE = true;
    window.setInterval = _origSetInterval;
  };

  // 提供遊戲資料檔初始化期可能讀取的最小狀態物件
  window.state = {
    running: false, ticks: 0, inTick: false, ff: false,
    prideClimb: false, riftRun: false, storyBattle: false
  };
  window.mapState = {
    current: 'town_talking', mobs: [null, null, null, null, null],
    spawnAt: [null, null, null, null, null], targetIdx: -1
  };
  window.player = {
    cls: 'knight', avatar: '男騎士', lv: 100, exp: 0, gold: 0,
    hp: 1000, mhp: 1000, mp: 500, mmp: 500, dead: false, classicMode: false,
    base: { str: 20, dex: 12, con: 14, int: 12, wis: 12, cha: 12 },
    alloc: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
    inv: [], eq: {}, skills: [], grantedSkills: [],
    buffs: { haste: 0, brave: 0, blue: 0, cautious: 0, elfcookie: 0, poly: 0, shield: 0, sk_magic_shield: 0 },
    statuses: {}, cds: {}, d: {}, allies: [], pets: [],
    cards: {}, equipDex: {}, miscDex: {}, relicDex: {}, bossRespawnAt: {}
  };

  // 常用安全空實作（避免擴充模組載入期或 window.onload 找不到全域函式）
  const noop = function () {};
  ['logSys', 'logCombat', 'updateUI', 'renderTabs', 'renderMobs', 'saveGame', 'calcStats',
   'recomputeStats', 'playSelfFx', 'renderStatusEffects', 'closeModal', 'openModal',
   'syncMapSelectors', 'changeMap', 'rebuildMiscBookIndex', 'rebuildEquipBookIndex',
   'rebuildCardBookIndex', 'rebuildRelicBookIndex', 'applySherineTheme',
   'migrateSaves', '_applyVfxPref', 'wireBuffEnders'].forEach(fn => {
    if (typeof window[fn] !== 'function') window[fn] = noop;
  });
  window.uid = window.uid || function () { return 'w_' + Math.random().toString(36).slice(2, 9); };
  window.roll = window.roll || function (a) { return a; };
  window.shopPrice = window.shopPrice || function (p) { return p || 0; };
  window.sherineWorldActive = window.sherineWorldActive || function () { return false; };
  window.isSiegeArea = window.isSiegeArea || function () { return false; };
  window.hasMastery = window.hasMastery || function () { return false; };

  // 供模組查圖示用：自動將相對 assets/... 轉成 ../assets/...
  window.wikiAssetUrl = function (u) {
    if (!u || typeof u !== 'string') return '';
    if (/^(https?:|data:|\/|\.\.\/)/.test(u)) return u;
    return '../' + u.replace(/^\.\//, '');
  };
  window.getIconUrl = function (d) {
    if (!d) return '';
    if (d.img) return window.wikiAssetUrl(d.img);
    const n = d.n || '';
    if (!n) return '';
    if (d.type === 'wpn') return '../assets/icons/weapons/' + encodeURIComponent(n) + '.png';
    if (d.type === 'arm') return '../assets/icons/armors/' + encodeURIComponent(n) + '.png';
    if (d.type === 'acc') return '../assets/icons/accessories/' + encodeURIComponent(n) + '.png';
    return '../assets/icons/items/' + encodeURIComponent(n) + '.png';
  };
})();
