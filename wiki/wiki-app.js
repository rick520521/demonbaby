/* 放置天堂：神話開端 — 百科全書核心引擎（11 大分頁＋雙向掉落＋AND/OR 篩選＋鍛造解說） */
(function () {
  if (typeof window._wikiRestoreTimers === 'function') window._wikiRestoreTimers();

  const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmtNum = n => (Number(n) || 0).toLocaleString('zh-Hant');
  const fmtGold = n => {
    n = Number(n) || 0;
    if (n >= 1e8) return (n / 1e8).toFixed(n % 1e8 === 0 ? 0 : 1) + ' 億';
    if (n >= 1e4) return (n / 1e4).toFixed(n % 1e4 === 0 ? 0 : 1) + ' 萬';
    return fmtNum(n);
  };
  const CLS_NAMES = {
    royal: '王族', knight: '騎士', elf: '妖精', mage: '法師',
    dark: '黑暗妖精', dragon: '龍騎士', illusion: '幻術士', warrior: '戰士', fencer: '劍士'
  };
  const CLS_ORDER = ['royal', 'knight', 'elf', 'mage', 'dark', 'dragon', 'illusion', 'warrior', 'fencer'];
  const SLOT_NAMES = {
    wpn: '武器', shield: '盾牌/臂甲', helm: '頭盔', armor: '盔甲', shin: '脛甲',
    tshirt: 'T恤', cloak: '斗篷', gloves: '手套', boots: '長靴', amulet: '項鍊',
    ear: '耳環', ring: '戒指', belt: '腰帶', eye: '魔眼', totem: '圖騰', doll: '魔法娃娃', arrow: '箭矢'
  };

  function gradeOfRate(pct) {
    const r = Number(pct) || 0;
    if (r >= 15) return { label: '高', cls: 'w-b-high', rank: 4 };
    if (r >= 3)  return { label: '中', cls: 'w-b-mid',  rank: 3 };
    if (r >= 0.5) return { label: '低', cls: 'w-b-low',  rank: 2 };
    return { label: '極低', cls: 'w-b-rare', rank: 1 };
  }

  function itemIcon(it) {
    if (!it) return '';
    return typeof getIconUrl === 'function' ? getIconUrl(it) : '';
  }

  function mobIcon(m) {
    if (!m) return '';
    const n = m.n || '';
    if (typeof ANIM_MANIFEST !== 'undefined' && ANIM_MANIFEST) {
      const k = 'assets/anim/' + n;
      const ent = ANIM_MANIFEST[k];
      if (ent) {
        if (ent['idle_'] > 0) return '../assets/anim/' + encodeURIComponent(n) + '/idle_0.png';
        if (ent['d5/idle_'] > 0) return '../assets/anim/' + encodeURIComponent(n) + '/d5/idle_0.png';
        if (ent['d0/idle_'] > 0) return '../assets/anim/' + encodeURIComponent(n) + '/d0/idle_0.png';
      }
    }
    return '../assets/icons/monsters/' + encodeURIComponent(n) + '.png';
  }

  function reqText(req) {
    if (!req || req === 'all') return '全職業';
    return String(req).split(',').map(k => CLS_NAMES[k.trim()] || k.trim()).join('、');
  }

  // ==================== 資料索引建構（一次性快取） ====================
  const IDX = {
    maps: [],          // [{ key, name, region, mobs: [mobId] }]
    mapNameByKey: {},
    mobMaps: {},       // mobName -> Set<mapKey>
    mobByName: {},     // mobName -> { id, mob }
    dropRows: [],      // [{ mobName, mobLv, mobBoss, itemId, itemName, rate, grade, maps: [mapName] }]
    itemDrops: {},     // itemId -> [{ mobName, mobLv, grade, rank }]
    itemCraft: {},     // itemId -> [{ npcName, townName }]
    craftGroups: [],   // [{ town, npcId, npcName, npcTitle, npcDesc, recipes: [{ resultId, resultName, cnt, gold, req: [{id,cnt}], desc }] }]
    skillBookDrop: {}, // skillId -> [{ bookId, bookName, sources: [...] }]
    sets: {}           // setKey -> { name, items: [{id,it}] }
  };

  function buildIndexes() {
    const db = (typeof DB !== 'undefined' && DB) ? DB : { items: {}, mobs: {}, maps: {}, skills: {}, npcs: {} };

    // 1. 地圖名稱表
    if (typeof MAP_CATEGORIES !== 'undefined' && MAP_CATEGORIES) {
      Object.keys(MAP_CATEGORIES).forEach(cat => {
        (MAP_CATEGORIES[cat] || []).forEach(e => {
          if (e && e.v && e.t) IDX.mapNameByKey[e.v] = e.t;
        });
      });
    }
    if (typeof MAP_REGIONS !== 'undefined' && Array.isArray(MAP_REGIONS)) {
      MAP_REGIONS.forEach(reg => {
        (reg.maps || []).forEach(e => {
          if (e && e.v && e.t) IDX.mapNameByKey[e.v] = e.t;
        });
      });
    }
    if (typeof DOMINANCE_FLOORS !== 'undefined' && Array.isArray(DOMINANCE_FLOORS)) {
      DOMINANCE_FLOORS.forEach(f => { if (f && f.mapId) IDX.mapNameByKey[f.mapId] = f.name || f.mapId; });
    }
    if (typeof ABYSS_MAPS !== 'undefined' && Array.isArray(ABYSS_MAPS)) {
      ABYSS_MAPS.forEach(m => { if (m && m.mapId) IDX.mapNameByKey[m.mapId] = m.name || m.mapId; });
    }
    Object.assign(IDX.mapNameByKey, {
      antaras_lair: '安塔瑞斯棲息地（固定點・30分冷卻）',
      fafurion_lair: '法利昂棲息地（固定點・30分冷卻）',
      valakas_lair: '巴拉卡斯棲息地（固定點・30分冷卻）',
      sandworm_lair: '風木沙漠・沙蟲巢穴',
      zeros_lair: '龍之谷深處・傑羅斯領域',
      dark_dragon_1f: '闇龍地監 1 樓',
      dark_dragon_2f: '闇龍地監 2 樓',
      rasta_silent_hall: '沉默的拉斯塔巴德・迴廊',
      rasta_giltas_throne: '沉默的拉斯塔巴德・吉爾塔斯王座（每日 1 次）',
      elder_room: '拉斯塔巴德・長老之室',
      cursed_dark_elf_sanctuary: '受詛咒的黑暗妖精聖地',
      collapsed_elder_council_hall: '崩壞的長老會議廳',
      ant_queen_raid: '巨蟻女皇的黃金巢穴（副本）'
    });

    // 2. 地圖與怪物反查
    Object.keys(db.mobs || {}).forEach(id => {
      const m = db.mobs[id];
      if (!m || !m.n) return;
      if (!IDX.mobByName[m.n]) IDX.mobByName[m.n] = { id, mob: m };
    });
    Object.keys(db.maps || {}).forEach(mk => {
      const list = db.maps[mk];
      if (!Array.isArray(list) || !list.length) return;
      const uniq = [...new Set(list.filter(id => db.mobs[id]))];
      if (!uniq.length) return;
      const mName = IDX.mapNameByKey[mk] || mk;
      IDX.maps.push({ key: mk, name: mName, mobs: uniq });
      uniq.forEach(mid => {
        const m = db.mobs[mid];
        if (!m || !m.n) return;
        if (!IDX.mobMaps[m.n]) IDX.mobMaps[m.n] = new Set();
        IDX.mobMaps[m.n].add(mk);
      });
    });
    // 補充觸發型怪物地圖
    if (!IDX.mobMaps['林德拜爾']) IDX.mobMaps['林德拜爾'] = new Set(['wild_egg']);
    IDX.mapNameByKey['wild_egg'] = '任一野外地圖（攜帶幼龍蛋 20% 觸發）';
    if (!IDX.mobMaps['卡瑞']) IDX.mobMaps['卡瑞'] = new Set(['zone_31']);
    if (!IDX.mobMaps['巨大飛龍王']) IDX.mobMaps['巨大飛龍王'] = new Set(['dragon_valley']);
    IDX.maps.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));

    // 3. 掉落雙向索引（普通 MOB_DROPS + 天堂R BOSS 技能書）
    const seenDrop = new Map(); // mobName|itemId -> row
    const addDropRow = (mobName, itemId, ratePct, mapHint) => {
      const it = db.items[itemId];
      if (!it) return;
      const key = mobName + '|' + itemId;
      const info = IDX.mobByName[mobName];
      const lv = (info && info.mob && info.mob.lv) || 0;
      const isBoss = !!(info && info.mob && info.mob.boss);
      const g = gradeOfRate(ratePct);
      let row = seenDrop.get(key);
      if (!row) {
        const mks = IDX.mobMaps[mobName] ? [...IDX.mobMaps[mobName]] : [];
        const mapNames = mks.map(k => IDX.mapNameByKey[k] || k);
        if (mapHint && !mapNames.includes(mapHint)) mapNames.push(mapHint);
        row = {
          mobName, mobLv: lv, mobBoss: isBoss,
          itemId, itemName: it.n || itemId,
          rate: ratePct, grade: g, maps: mapNames
        };
        seenDrop.set(key, row);
        IDX.dropRows.push(row);
      } else {
        if (ratePct > row.rate) { row.rate = ratePct; row.grade = g; }
        if (mapHint && !row.maps.includes(mapHint)) row.maps.push(mapHint);
      }
    };

    if (typeof MOB_DROPS !== 'undefined' && MOB_DROPS) {
      Object.keys(MOB_DROPS).forEach(mobName => {
        (MOB_DROPS[mobName] || []).forEach(ent => {
          if (Array.isArray(ent) && ent[0]) addDropRow(mobName, ent[0], Number(ent[1]) || 0);
        });
      });
    }
    if (typeof lrGetMapBossSkillDrops === 'function') {
      IDX.maps.forEach(mp => {
        mp.mobs.forEach(mid => {
          const m = db.mobs[mid];
          if (!m || !m.boss) return;
          try {
            const list = lrGetMapBossSkillDrops(mp.key, m) || [];
            list.forEach(d => {
              if (d && d.itemId) addDropRow(m.n, d.itemId, (Number(d.rate) || 0) * 100, mp.name);
            });
          } catch (e) {}
        });
      });
    }

    IDX.dropRows.forEach(r => {
      if (!IDX.itemDrops[r.itemId]) IDX.itemDrops[r.itemId] = [];
      IDX.itemDrops[r.itemId].push({ mobName: r.mobName, mobLv: r.mobLv, grade: r.grade, rank: r.grade.rank });
    });
    Object.keys(IDX.itemDrops).forEach(id => {
      IDX.itemDrops[id].sort((a, b) => b.rank - a.rank || a.mobLv - b.mobLv);
    });

    // 4. 套裝索引
    Object.keys(db.items || {}).forEach(id => {
      const it = db.items[id];
      if (it && it.set) {
        if (!IDX.sets[it.set]) IDX.sets[it.set] = { key: it.set, items: [] };
        IDX.sets[it.set].items.push({ id, it });
      }
    });

    // 5. 技能書對應技能索引
    Object.keys(db.items || {}).forEach(id => {
      const it = db.items[id];
      if (!it || !it.learn) return;
      if (!IDX.skillBookDrop[it.learn]) IDX.skillBookDrop[it.learn] = [];
      IDX.skillBookDrop[it.learn].push({ bookId: id, bookName: it.n || id });
    });

    // 6. NPC 所在村莊表 & 製作菜單索引
    const npcTownMap = {};
    const npcMeta = {};
    const townLabels = {
      town_talking: '說話之島', town_gludio: '古魯丁村', town_kent: '肯特村',
      town_silver: '銀騎士村', town_woodbec: '風木村', town_elf: '妖精森林',
      town_giran: '奇岩城鎮', town_heine: '海音城鎮', town_werldern: '威頓村',
      town_oren: '歐瑞村', town_aden: '亞丁城鎮', town_ivory: '象牙塔入口',
      town_silent: '沉默洞穴', town_pride_entrance: '傲慢之塔入口',
      town_elder_hall: '長老會議廳', town_behemoth: '貝希摩斯村', town_silveria: '希爾黛斯/妖魔堡'
    };
    Object.keys(db.npcs || {}).forEach(tk => {
      const arr = db.npcs[tk];
      if (!Array.isArray(arr)) return;
      const tLabel = townLabels[tk] || IDX.mapNameByKey[tk] || tk;
      arr.forEach(npc => {
        if (!npc || !npc.id) return;
        npcTownMap[npc.id] = tLabel;
        npcMeta[npc.id] = npc;
      });
    });

    const pushGroup = (town, npcId, npcName, npcTitle, npcDesc, recipes) => {
      if (!recipes || !recipes.length) return;
      const clean = [];
      recipes.forEach(r => {
        const resId = r.result || r.id || r.itemId;
        const it = db.items[resId];
        const resName = (it && it.n) || r.name || resId || '未知成品';
        const reqs = [];
        (r.req || r.mats || r.materials || []).forEach(q => {
          if (!q || !q.id) return;
          if (q.id === 'gold') return;
          reqs.push({ id: q.id, cnt: q.cnt || q.qty || 1 });
        });
        let gold = r.gold || 0;
        (r.req || []).forEach(q => { if (q && q.id === 'gold') gold += (q.cnt || 0); });
        clean.push({ resultId: resId, resultName: resName, cnt: r.cnt || 1, gold, req: reqs, desc: r.desc || r.tag || '' });
        if (resId) {
          if (!IDX.itemCraft[resId]) IDX.itemCraft[resId] = [];
          if (!IDX.itemCraft[resId].some(x => x.npcName === npcName)) {
            IDX.itemCraft[resId].push({ npcName, townName: town });
          }
        }
      });
      if (clean.length) IDX.craftGroups.push({ town, npcId, npcName, npcTitle, npcDesc, recipes: clean });
    };

    if (typeof CRAFT_RECIPES !== 'undefined' && CRAFT_RECIPES) {
      Object.keys(CRAFT_RECIPES).forEach(nid => {
        const meta = npcMeta[nid] || {};
        const town = npcTownMap[nid] || '各城鎮工坊';
        pushGroup(town, nid, meta.n || nid, meta.title || '製作', meta.d || '', CRAFT_RECIPES[nid]);
      });
    }
    if (typeof HEKTOR_RECIPES !== 'undefined' && Array.isArray(HEKTOR_RECIPES)) {
      pushGroup('傲慢之塔入口', 'npc_hektor', '赫克托爾', '燃燒的炎魔要塞工匠',
        (npcMeta.npc_hektor && npcMeta.npc_hektor.d) || '鍛造古代魔神四件套、覺醒版本、英雄／傳說技能自選箱與炎魔變身符。', HEKTOR_RECIPES);
    }
    if (typeof UBUNI_RECIPES !== 'undefined' && Array.isArray(UBUNI_RECIPES)) {
      pushGroup('傲慢之塔入口', 'npc_ubuni', '烏布尼', '地下神殿聖物製作',
        (npcMeta.npc_ubuni && npcMeta.npc_ubuni.d) || '合成地下神殿移動卷軸、狂信徒→魔神十字架與神話神盾埃癸斯。', UBUNI_RECIPES);
    }
    if (typeof ROAN_RECIPES !== 'undefined' && Array.isArray(ROAN_RECIPES)) {
      pushGroup('傲慢之塔入口', 'npc_roan', '羅安', '覺醒的殘渣製作',
        (npcMeta.npc_roan && npcMeta.npc_roan.d) || '鍛造死神支配套裝神話飾品、夢幻支配者傳送符與七階娃娃。', ROAN_RECIPES);
    }
    if (typeof LUDA_RECIPES !== 'undefined' && Array.isArray(LUDA_RECIPES)) {
      pushGroup('長老會議廳', 'npc_luda', '盧達', '拉斯塔巴德聖物匠師',
        (npcMeta.npc_luda && npcMeta.npc_luda.d) || '鍛造拉斯塔巴德聖物 0～5 階、吉爾塔斯變身戒指與神話技能自選箱。', LUDA_RECIPES);
    }
    if (typeof AQWK_CRAFT_RECIPES !== 'undefined' && Array.isArray(AQWK_CRAFT_RECIPES)) {
      pushGroup('奇岩城鎮', 'npc_antqueen_raid', '沙丘探勘隊長・安托萬', '女皇／飛龍王秘寶鍛造',
        '以巨蟻女皇甲殼／黃金蜂蠟與巨大飛龍王鱗片鍛造女皇與飛龍王專屬秘寶。', AQWK_CRAFT_RECIPES);
    }
    if (typeof KELUYA_ESSENCE_EXCHANGES !== 'undefined' && Array.isArray(KELUYA_ESSENCE_EXCHANGES)) {
      pushGroup('威頓村', 'npc_keluya_ex', '客盧亞（分解精華兌換）', '武器分解工坊',
        '分解武器提煉精華，兌換神話武器鍛造核心素材。', KELUYA_ESSENCE_EXCHANGES);
    }
  }

  // ==================== 導覽與狀態 ====================
  const NAV_ITEMS = [
    { id: 'home',        group: 'main', ico: '🏠', label: '首頁簡介', short: '首頁' },
    { id: 'classes',     group: 'main', ico: '🛡️', label: '職業與任務', short: '職業' },
    { id: 'skills',      group: 'main', ico: '📘', label: '魔法與技能', short: '技能' },
    { id: 'items',       group: 'main', ico: '⚔️', label: '道具裝備', short: '裝備' },
    { id: 'mobs',        group: 'main', ico: '👹', label: '怪物地圖', short: '怪物' },
    { id: 'craft',       group: 'main', ico: '⚒️', label: '製作菜單', short: '製作' },
    { id: 'collections', group: 'main', ico: '📚', label: '收藏圖鑑', short: '收藏' },
    { id: 'pets',        group: 'main', ico: '🐾', label: '寵物圖鑑', short: '寵物' },
    { id: 'morphs',      group: 'extra', ico: '🦋', label: '變身＆鍛造系統', short: '變身' },
    { id: 'guides',      group: 'extra', ico: '📜', label: '系統公式＆攻略', short: '攻略' },
    { id: 'drops',       group: 'tool',  ico: '🔍', label: '掉落雙向查詢', short: '掉落', highlight: true }
  ];

  const S = {
    page: 'home',
    q: '',
    // classes
    selClass: 'knight',
    // skills
    skCls: 'all', skGrade: 'all',
    // items
    itCat: 'all', itSub: 'all', itPage: 1,
    advOpen: false, advMode: 'AND', advClasses: new Set(), advAttrs: new Set(), advRelicOnly: false,
    // mobs
    mobMap: 'ALL', mobBossOnly: false, mobPage: 1,
    // craft
    craftTown: 'all',
    // collections
    colTab: 'equip', colSub: '',
    // pets
    petTab: 'book', petTier: 'all',
    // morphs
    morphTab: 'list', morphTier: 'all', morphRole: 'all',
    // drops
    dropSort: 'rank', dropDir: -1
  };

  function renderNav() {
    const side = document.getElementById('wiki-side-nav');
    const mob = document.getElementById('wiki-mob-nav');
    if (side) {
      let html = '';
      const addGroup = (title, grp) => {
        if (title) html += `<div class="wiki-nav-group">${title}</div>`;
        NAV_ITEMS.filter(x => x.group === grp).forEach(x => {
          html += `<button type="button" class="wiki-nav-btn${x.highlight ? ' highlight' : ''}${S.page === x.id ? ' active' : ''}" onclick="WikiApp.go('${x.id}')"><span class="wiki-nav-ico">${x.ico}</span><span>${x.label}</span></button>`;
        });
      };
      addGroup('', 'main');
      addGroup('神話開端專屬', 'extra');
      addGroup('進階工具', 'tool');
      side.innerHTML = html;
    }
    if (mob) {
      mob.innerHTML = NAV_ITEMS.map(x =>
        `<button type="button" class="wiki-mob-btn${S.page === x.id ? ' active' : ''}" onclick="WikiApp.go('${x.id}')"><span class="m-ico">${x.ico}</span><span>${x.short}</span></button>`
      ).join('');
    }
  }

  function setHeader(title, badge) {
    const t = document.getElementById('wiki-page-title');
    const b = document.getElementById('wiki-page-badge');
    if (t) t.textContent = title;
    if (b) { b.textContent = badge || ''; b.classList.toggle('hidden', !badge); }
  }

  // ==================== 1. 首頁簡介 ====================
  function renderHome() {
    setHeader('首頁簡介', '即時同步遊戲資料庫');
    const db = DB || {};
    const itemCnt = Object.keys(db.items || {}).length;
    const skCnt = Object.keys(db.skills || {}).length;
    const mobCnt = Object.keys(db.mobs || {}).length;
    const morphCnt = typeof lrGetAllSelectableMorphs === 'function' ? lrGetAllSelectableMorphs().length : 0;
    const petCnt = typeof PET_BOOK !== 'undefined' ? Object.keys(PET_BOOK).length : 0;
    const quick = [
      ['classes', '🛡️', '職業與任務', '9 大職業・試煉主線'],
      ['skills',  '📘', '魔法與技能', `${skCnt} 種全職業技能`],
      ['items',   '⚔️', '道具裝備', `${itemCnt} 件・進階篩選`],
      ['mobs',    '👹', '怪物地圖', `${IDX.maps.length} 張地圖・BOSS`],
      ['craft',   '⚒️', '製作菜單', `${IDX.craftGroups.length} 位工坊 NPC`],
      ['collections', '📚', '收藏圖鑑', '4 大收集冊加成'],
      ['pets',    '🐾', '寵物圖鑑', `${petCnt} 種・誘捕育成`],
      ['morphs',  '🦋', '變身＆鍛造', `${morphCnt} 種變身・升階重鑄`],
      ['guides',  '📜', '系統公式', '速度/負重/隱藏王'],
      ['drops',   '🔍', '掉落雙向查詢', '怪 ↔ 道具模糊查', true]
    ];
    return `
      <section class="w-hero">
        <div class="w-hero-ico">📖</div>
        <h1>放置天堂：神話開端 百科全書</h1>
        <p>本百科直接讀取遊戲本體核心資料庫即時生成，涵蓋 <b>9 大職業（含劍士）</b>、<b>158+ 高階技能</b>、<b>神話鍛造與強化系統</b>、<b>變身圖鑑</b>、<b>隱藏 BOSS 觸發條件</b>與<b>雙向掉落查詢</b>（掉落機率採「高／中／低／極低」分級顯示）。</p>
        <div class="w-quick-grid">
          ${quick.map(([id, ico, lbl, sub, gold]) => `
            <button type="button" class="w-quick-card${gold ? ' gold' : ''}" onclick="WikiApp.go('${id}')">
              <span class="q-ico">${ico}</span>
              <span>${lbl}</span>
              <span class="q-sub">${sub}</span>
            </button>`).join('')}
        </div>
        <div class="w-stats-strip">
          <span>道具裝備 <b>${fmtNum(itemCnt)}</b></span>
          <span>技能魔法 <b>${fmtNum(skCnt)}</b></span>
          <span>怪物頭目 <b>${fmtNum(mobCnt)}</b></span>
          <span>變身外觀 <b>${fmtNum(morphCnt)}</b></span>
          <span>掉落條目 <b>${fmtNum(IDX.dropRows.length)}</b></span>
        </div>
      </section>`;
  }

  // ==================== 2. 職業與任務 ====================
  const CLASS_PROFILES = {
    royal:    { icon: '👑', name: '王族 (Royal)', av: '王子', tags: ['血盟領袖', '王者光環', '組隊增益'], desc: '血盟核心與團隊指揮，自帶「王者威儀」全隊物理增傷，並依存活傭兵／寵物數量疊加額外輸出。', quests: ['Lv.15 傑羅試煉：收集紅色頭巾與任務物，換取王族專屬武器與魔法書', 'Lv.30 艾莉亞試煉：取得村民證物與王族徽章', 'Lv.45 瑪沙試煉：收集守護者印記，解鎖王族高階技能', 'Lv.50 試煉：前往大洞穴／魔族神殿完成最終王族試煉'] },
    knight:   { icon: '⚔️', name: '騎士 (Knight)', av: '男騎士', tags: ['高坦度', '勇綠爆發', '反擊屏障'], desc: '攻守兼備的近戰王者，勇敢藥水 ×1.33 二段加速，擁有衝擊之暈、反擊屏障與生存防禦轉傷精通。', quests: ['Lv.15 瑞奇試煉：打倒黑騎士取得契約書換取騎士裝備', 'Lv.30 傑瑞德試煉：通過地下試煉房考驗', 'Lv.45 騎士范德試煉：收集古代遺物換取騎士面甲／長劍', 'Lv.50 試煉：擊敗魔族神殿目標換取死亡騎士級神兵'] },
    elf:      { icon: '🏹', name: '妖精 (Elf)', av: '女妖精', tags: ['四屬性精靈', '弓箭／火劍', '精靈餅乾'], desc: '靈活多變的遠近雙修職業，四屬性（火／水／風／地）路線鮮明；火妖主近戰暴擊、風妖主遠距暴擊、水妖主治癒續航、地妖主防禦轉攻。', quests: ['Lv.15 瑪勒巴試煉：收集精靈羽翼素材', 'Lv.30 達克馬勒試煉：探索妖精森林深處', 'Lv.45 瑪夏試煉：完成四屬性精靈共鳴試煉', 'Lv.50 試煉：大洞穴隱遁者村莊 20% 觸發「魔族暗殺團」取得密封情報書'] },
    mage:     { icon: '🔮', name: '法師 (Mage)', av: '女法師', tags: ['最高施速', '範圍爆發', '究光／聖結界'], desc: '擁有全職最快基礎施法速度（48/分）與最強單體／範圍法術，兼具聖結界、究極光裂術、召喚與終極返生術。', quests: ['Lv.15 吉倫試煉：取得食屍鬼與骷髏材料', 'Lv.30 塔拉斯試煉：解鎖法師專屬高魔攻裝備', 'Lv.45 歐林／神秘岩石試煉：取得法師神秘道具', 'Lv.50 試煉：大洞穴隱遁者村莊 20% 觸發「魔族暗殺團」取得間諜報告書'] },
    dark:     { icon: '🗡️', name: '黑暗妖精 (Dark Elf)', av: '女黑暗妖精', tags: ['雙刀／鋼爪', '行走加速', '致命雙擊'], desc: '極致爆發的刺客職業，雙刀／鋼爪高機率觸發雙擊與爆擊，搭配行走加速（+25% 攻速）與暗影閃避。', quests: ['Lv.15 康試煉：沉默洞穴基礎暗殺試煉', 'Lv.30 倫得試煉：取得暗黑妖精徽章', 'Lv.45 布魯迪卡試煉：解鎖雙刀／鋼爪進階秘技', 'Lv.50 試煉：深入拉斯塔巴德完成暗殺者試煉'] },
    dragon:   { icon: '🐉', name: '龍騎士 (Dragon Knight)', av: '男龍騎士', tags: ['鎖鏈劍', '四龍覺醒', '血之渴望'], desc: '揮舞鎖鏈劍的龍血戰士，可開啟四大龍覺醒強化屬性與攻速，「血之渴望」提供二段加速（與勇水互斥）。', quests: ['Lv.15～45 貝希摩斯長老試煉：解鎖龍騎士專屬鎖鏈劍與護甲', 'Lv.50 試煉：完成魔族神殿挑戰，開放高階龍血技'] },
    illusion: { icon: '✨', name: '幻術士 (Illusionist)', av: '女幻術士', tags: ['奇古獸必中', '最高施速', '立方領域'], desc: '以奇古獸打出無視閃避的魔法普攻，基礎施法速度與法師並列第一（48/分），並可展開四大立方領域支援全隊。', quests: ['Lv.15～45 希爾黛斯長老試煉：解鎖奇古獸與幻術立方', 'Lv.50 試煉：完成魔族神殿任務換取高階奇古獸'] },
    warrior:  { icon: '🪓', name: '戰士 (Warrior)', av: '男戰士', tags: ['雙持雙斧', '超高血量', '亡命之徒'], desc: '天生最高血量成長與雙持單手斧輸出，搭配體能強化、護甲身軀與亡命之徒，愈戰愈勇。', quests: ['Lv.15～45 戰士導師試煉：解鎖雙持雙斧與泰坦被動', 'Lv.50 試煉：完成魔族神殿挑戰'] },
    fencer:   { icon: '⚜️', name: '劍士 (Fencer)', av: '男劍士', tags: ['單手劍 70 APM', '劍氣連斬專屬', '成長經驗+10%'], desc: '《神話開端》第 9 職業！單手劍基礎攻速高達 70/分，專屬觸發「劍氣連斬」，並擁有「成長（經驗+10%）」「肆虐」「艾斯帕達領域」與全套高階劍技。', quests: ['Lv.15～50 劍士試煉：解鎖專屬劍技與高階單手劍精通', '高階技能書：可由傳說／神話自選箱與高階頭目取得（註：英雄箱無劍士書，請打傳說／神話）'] },
    common:   { icon: '📜', name: '全職業共通＆終局任務', av: '', tags: ['主線劇情', '隱藏觸發', '終局副本'], desc: '涵蓋主線章節推進、卡瑞四道具、幼龍蛋喚風龍、巨蟻女皇巢穴、侵蝕六龍與反王的逆襲。', quests: ['主線劇情：透過主線面板依章節挑戰劇情頭目（反王肯恩等）獲得大量獎勵', '卡瑞觸發：同時攜帶「飛龍的爪子／蜥蜴的角／水晶球／妖魔戰士護身符」於龍之谷地監 6F 20% 遇見卡瑞', '風龍林德拜爾：背包持有「頑皮／淘氣幼龍蛋」於任一野外地圖 20% 喚出', '巨大飛龍王：龍之谷連續討伐 10～20 隻 BOSS 飛龍必定覺醒降臨'] }
  };

  function renderClasses() {
    setHeader('職業與任務', '9 大職業＋試煉主線');
    const keys = [...CLS_ORDER, 'common'];
    const cur = CLASS_PROFILES[S.selClass] || CLASS_PROFILES.knight;
    const apmRow = (cur.av && typeof ATK_APM !== 'undefined' && ATK_APM[cur.av]) ? ATK_APM[cur.av] : null;
    const castT = (cur.av && typeof CAST_TICKS !== 'undefined' && CAST_TICKS[cur.av]) ? CAST_TICKS[cur.av] : null;

    return `
      <div class="w-grid-3">
        ${keys.map(k => {
          const c = CLASS_PROFILES[k];
          return `
            <div class="w-card${S.selClass === k ? ' w-card-gold' : ''}" style="cursor:pointer;" onclick="WikiApp.set('selClass','${k}')">
              <div style="font-size:15px;font-weight:800;color:#f8fafc;">${c.icon} ${c.name}</div>
              <div class="w-stat-list" style="margin-top:6px;">${c.tags.map(t => `<span class="w-badge">${t}</span>`).join('')}</div>
              <div class="w-desc">${c.desc}</div>
            </div>`;
        }).join('')}
      </div>
      <div class="w-detail-box">
        <h3 style="margin:0 0 8px;color:#fde68a;font-size:17px;">${cur.icon} ${cur.name} — 詳情與試煉任務</h3>
        <p style="margin:0 0 10px;color:#cbd5e1;font-size:13.5px;">${cur.desc}</p>
        ${apmRow ? `
          <div class="w-stat-list" style="margin-bottom:12px;">
            <span class="w-stat-chip">單手劍 <b>${apmRow['單手劍']}</b>/分</span>
            <span class="w-stat-chip">雙手劍 <b>${apmRow['雙手劍']}</b>/分</span>
            <span class="w-stat-chip">匕首 <b>${apmRow['匕首']}</b>/分</span>
            <span class="w-stat-chip">弓 <b>${apmRow['弓']}</b>/分</span>
            <span class="w-stat-chip">魔杖 <b>${apmRow['魔杖']}</b>/分</span>
            <span class="w-stat-chip">雙刀/鋼爪 <b>${apmRow['雙刀']}/${apmRow['鋼爪']}</b></span>
            <span class="w-stat-chip">鎖鏈/雙斧/奇古 <b>${apmRow['鎖鏈劍']}/${apmRow['雙斧']}/${apmRow['奇古獸']}</b></span>
            ${castT ? `<span class="w-stat-chip">基礎施法 <b>${(600 / castT).toFixed(0)}</b> 次/分 (${(castT / 10).toFixed(2)}s)</span>` : ''}
          </div>` : ''}
        <div class="w-guide-sec" style="margin-bottom:0;">
          <h3 style="font-size:14px;">📋 試煉與關鍵任務路線</h3>
          <ul>${cur.quests.map(q => `<li>${q}</li>`).join('')}</ul>
        </div>
      </div>`;
  }

  // ==================== 3. 魔法與技能 ====================
  function renderSkills() {
    const db = DB || {};
    const lrMap = {};
    if (typeof LINEAGE_R_SKILL_REGISTRY !== 'undefined' && Array.isArray(LINEAGE_R_SKILL_REGISTRY)) {
      LINEAGE_R_SKILL_REGISTRY.forEach(r => { if (r && r.skId) lrMap[r.skId] = r; });
    }
    const kw = S.q.trim().toLowerCase();
    const list = Object.keys(db.skills || {}).map(id => {
      const sk = db.skills[id];
      const lr = lrMap[id] || null;
      const clsList = [];
      if (lr && lr.cls) clsList.push(lr.cls);
      if (sk.reqR != null) clsList.push('royal');
      if (sk.reqK != null) clsList.push('knight');
      if (sk.reqE != null) clsList.push('elf');
      if (sk.reqM != null) clsList.push('mage');
      if (sk.reqD != null) clsList.push('dark');
      if (sk.reqDr != null) clsList.push('dragon');
      if (sk.reqI != null) clsList.push('illusion');
      if (sk.reqW != null) clsList.push('warrior');
      if (sk.reqF != null) clsList.push('fencer');
      const grade = (lr && lr.grade) || (sk.mythic ? '神話' : (sk.legend ? '傳說' : '基礎'));
      return { id, sk, lr, clsList: [...new Set(clsList)], grade };
    }).filter(x => {
      if (!x.sk || !x.sk.n) return false;
      if (S.skCls !== 'all' && !x.clsList.includes(S.skCls)) return false;
      if (S.skGrade !== 'all' && x.grade !== S.skGrade) return false;
      if (kw) {
        const hay = `${x.sk.n} ${x.sk.desc || ''} ${x.sk.d || ''} ${x.id} ${x.grade}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    setHeader('魔法與技能', `共 ${list.length} 項`);
    const grades = ['all', '基礎', '一般', '高級', '稀有', '英雄', '傳說', '神話', '唯一'];

    return `
      <div class="w-pills">
        <button class="w-pill${S.skCls === 'all' ? ' active' : ''}" onclick="WikiApp.set('skCls','all')">全部職業</button>
        ${CLS_ORDER.map(c => `<button class="w-pill${S.skCls === c ? ' active' : ''}" onclick="WikiApp.set('skCls','${c}')">${CLS_NAMES[c]}</button>`).join('')}
      </div>
      <div class="w-pills">
        ${grades.map(g => `<button class="w-pill gold${S.skGrade === g ? ' active' : ''}" onclick="WikiApp.set('skGrade','${g}')">${g === 'all' ? '全部階級' : g}</button>`).join('')}
      </div>
      <div class="w-grid-3">
        ${list.slice(0, 120).map(({ id, sk, lr, clsList, grade }) => {
          const books = IDX.skillBookDrop[id] || (lr && lr.bookId ? [{ bookId: lr.bookId, bookName: (DB.items[lr.bookId] && DB.items[lr.bookId].n) || lr.bookId }] : []);
          const dropHints = [];
          books.forEach(b => {
            const ds = IDX.itemDrops[b.bookId] || [];
            ds.slice(0, 3).forEach(d => dropHints.push(`${d.mobName}(${d.grade.label})`));
          });
          if (grade === '英雄') dropHints.push('赫克托爾・英雄自選箱');
          if (grade === '傳說') dropHints.push('赫克托爾・傳說自選箱');
          if (grade === '神話') dropHints.push('盧達・神話自選箱');
          const ico = '../assets/icons/skills/' + encodeURIComponent(sk.n) + '.png';
          const badgeCls = grade === '神話' || grade === '唯一' ? 'w-b-mythic' : (grade === '傳說' ? 'w-b-legend' : (grade === '英雄' ? 'w-b-low' : ''));
          return `
            <div class="w-card">
              <div class="w-item-head">
                <img class="w-ico" src="${ico}" alt="" onerror="this.style.visibility='hidden'" />
                <div style="min-width:0;flex:1;">
                  <div class="w-item-title">${esc(sk.n)}</div>
                  <div class="w-item-sub">
                    <span class="w-badge ${badgeCls}">${esc(grade)}</span>
                    ${sk.tier ? `<span class="w-badge">第 ${sk.tier} 階</span>` : ''}
                    ${sk.mp ? `<span class="w-badge">MP ${sk.mp}</span>` : ''}
                    ${sk.cd ? `<span class="w-badge">CD ${sk.cd}s</span>` : ''}
                  </div>
                </div>
              </div>
              <div class="w-desc">${esc(sk.desc || sk.d || '（詳見遊戲內技能說明）')}</div>
              <div class="w-meta-line">
                職業：${clsList.length ? clsList.map(c => CLS_NAMES[c] || c).join('、') : '通用'}
                ${dropHints.length ? `<br>📍 取得：${esc([...new Set(dropHints)].slice(0, 4).join(' ／ '))}` : ''}
              </div>
            </div>`;
        }).join('')}
      </div>
      ${list.length > 120 ? `<div class="w-pager">目前顯示前 120 筆（共 ${list.length} 筆），請使用上方搜尋或篩選縮小範圍。</div>` : ''}`;
  }

  // ==================== 4. 道具裝備（含 AND/OR 進階篩選） ====================
  const ADV_ATTR_GROUPS = [
    { title: '基本屬性', attrs: [['str', '力量 STR'], ['dex', '敏捷 DEX'], ['con', '體質 CON'], ['int', '智力 INT'], ['wis', '精神 WIS'], ['cha', '魅力 CHA']] },
    { title: '戰鬥能力', attrs: [['dmgBonus', '額外傷害'], ['hit', '命中'], ['meleeDmg', '近戰傷害'], ['rangedDmg', '遠距傷害'], ['magicDmg', '魔法傷害'], ['sp', '魔攻 SP'], ['atkSpdPct', '攻速%'], ['ignHardSkin', '無視硬皮']] },
    { title: '生存與抗性', attrs: [['ac', '防禦 AC'], ['dr', '傷害減免 DR'], ['mr', '魔防 MR'], ['er', '迴避 ER'], ['mhp', '最大 HP'], ['mmp', '最大 MP'], ['hpR', '回血'], ['mpR', '回魔'], ['weightCap', '負重上限']] },
    { title: '屬性與特殊', attrs: [['resFire', '火抗'], ['resWater', '水抗'], ['resWind', '風抗'], ['resEarth', '地抗'], ['mythic', '神話階'], ['legend', '傳說階'], ['relic', '遺物']] }
  ];

  function itemHasAttr(it, key) {
    if (key === 'sp') return !!(it.sp || it.extraMp);
    if (key === 'ignHardSkin') return !!(it.ignHardSkin || it.hardSkinIgnorePct);
    if (key === 'mythic' || key === 'legend' || key === 'relic') return !!it[key];
    return Number(it[key]) > 0 || (key === 'ac' && Number(it.ac) !== 0);
  }

  function itemStatsChips(it) {
    const out = [];
    if (it.type === 'wpn' && (it.dmgS || it.dmgL)) out.push(`攻擊 <b>${it.dmgS || 0}/${it.dmgL || 0}</b>`);
    if (it.ac) out.push(`AC <b>${it.ac > 0 ? '-' + it.ac : '+' + Math.abs(it.ac)}</b>`);
    if (it.dmgBonus) out.push(`額傷 <b>+${it.dmgBonus}</b>`);
    if (it.hit) out.push(`命中 <b>+${it.hit}</b>`);
    if (it.meleeDmg) out.push(`近傷 <b>+${it.meleeDmg}</b>`);
    if (it.rangedDmg) out.push(`遠傷 <b>+${it.rangedDmg}</b>`);
    if (it.magicDmg) out.push(`魔傷 <b>+${it.magicDmg}</b>`);
    if (it.sp || it.extraMp) out.push(`SP <b>+${it.sp || it.extraMp}</b>`);
    if (it.dr) out.push(`DR <b>+${it.dr}</b>`);
    if (it.mr) out.push(`MR <b>+${it.mr}</b>`);
    if (it.er) out.push(`ER <b>+${it.er}</b>`);
    if (it.mhp) out.push(`HP <b>+${it.mhp}</b>`);
    if (it.mmp) out.push(`MP <b>+${it.mmp}</b>`);
    if (it.hpR) out.push(`回血 <b>+${it.hpR}</b>`);
    if (it.mpR) out.push(`回魔 <b>+${it.mpR}</b>`);
    if (it.atkSpdPct) out.push(`攻速 <b>${it.atkSpdPct > 0 ? '+' : ''}${it.atkSpdPct}%</b>`);
    if (it.weightCap) out.push(`負重 <b>+${it.weightCap}</b>`);
    ['str', 'dex', 'con', 'int', 'wis', 'cha'].forEach(k => { if (it[k]) out.push(`${k.toUpperCase()} <b>+${it[k]}</b>`); });
    if (it.safe != null && (it.type === 'wpn' || it.type === 'arm' || it.type === 'acc')) out.push(`安定 <b>+${it.safe}</b>`);
    return out;
  }

  function renderItems() {
    const db = DB || {};
    const kw = S.q.trim().toLowerCase();
    const cats = [
      ['all', '全部'], ['wpn', '武器'], ['arm', '防具'], ['acc', '飾品'],
      ['misc', '雜項與材料'], ['relic', '遺物'], ['sets', '套裝組合']
    ];

    if (S.itCat === 'sets') {
      const setList = Object.values(IDX.sets).filter(g => !kw || g.key.toLowerCase().includes(kw) || g.items.some(x => (x.it.n || '').toLowerCase().includes(kw)));
      setHeader('道具裝備 — 套裝組合', `${setList.length} 套`);
      return `
        <div class="w-pills">${cats.map(([k, l]) => `<button class="w-pill${k === 'sets' ? ' gold' : ''}${S.itCat === k ? ' active' : ''}" onclick="WikiApp.set('itCat','${k}',true)">${l}</button>`).join('')}</div>
        <div class="w-grid-2">
          ${setList.map(g => `
            <div class="w-card w-card-gold">
              <div class="w-item-title" style="color:#fde68a;">✨ 套裝：${esc(g.key)}（${g.items.length} 件）</div>
              <div class="w-stat-list" style="margin-top:8px;">
                ${g.items.map(x => `<span class="w-stat-chip">${esc(x.it.n)}</span>`).join('')}
              </div>
              <div class="w-desc">${esc(g.items.find(x => x.it.d)?.it.d || '')}</div>
            </div>`).join('')}
        </div>`;
    }

    const allItems = Object.keys(db.items || {}).map(id => ({ id, it: db.items[id] })).filter(x => x.it && x.it.n);
    const filtered = allItems.filter(({ id, it }) => {
      if (S.itCat === 'wpn' && it.type !== 'wpn') return false;
      if (S.itCat === 'arm' && it.type !== 'arm') return false;
      if (S.itCat === 'acc' && it.type !== 'acc') return false;
      if (S.itCat === 'misc' && (it.type === 'wpn' || it.type === 'arm' || it.type === 'acc')) return false;
      if (S.itCat === 'relic' && !it.relic) return false;
      if (S.advRelicOnly && !it.relic) return false;
      if (S.itSub !== 'all' && it.slot !== S.itSub && it.type !== S.itSub) return false;
      if (S.advClasses.size > 0) {
        if (it.req && it.req !== 'all') {
          const rlist = String(it.req).split(',').map(s => s.trim());
          if (![...S.advClasses].some(c => rlist.includes(c))) return false;
        }
      }
      if (S.advAttrs.size > 0) {
        const arr = [...S.advAttrs];
        const ok = S.advMode === 'AND' ? arr.every(k => itemHasAttr(it, k)) : arr.some(k => itemHasAttr(it, k));
        if (!ok) return false;
      }
      if (kw) {
        const hay = `${it.n} ${it.d || ''} ${id}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    const perPage = 24;
    const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
    if (S.itPage > totalPages) S.itPage = 1;
    const pageRows = filtered.slice((S.itPage - 1) * perPage, S.itPage * perPage);
    setHeader('道具裝備', `顯示 ${pageRows.length} / ${filtered.length} 件`);

    const subSlots = S.itCat === 'arm' ? ['helm', 'armor', 'shin', 'tshirt', 'cloak', 'gloves', 'boots', 'shield']
      : (S.itCat === 'acc' ? ['amulet', 'ear', 'ring', 'belt', 'eye', 'totem', 'doll'] : []);

    return `
      <div class="w-pills">
        ${cats.map(([k, l]) => `<button class="w-pill${k === 'sets' ? ' gold' : ''}${S.itCat === k ? ' active' : ''}" onclick="WikiApp.setItemCat('${k}')">${l}</button>`).join('')}
        <button class="w-btn${S.advOpen ? ' w-btn-primary' : ''}" style="margin-left:auto;" onclick="WikiApp.toggleAdv()">🎛️ 進階屬性篩選${S.advAttrs.size + S.advClasses.size + (S.advRelicOnly ? 1 : 0) > 0 ? ` (${S.advAttrs.size + S.advClasses.size + (S.advRelicOnly ? 1 : 0)})` : ''}</button>
      </div>
      ${subSlots.length ? `
        <div class="w-pills">
          <button class="w-pill${S.itSub === 'all' ? ' active' : ''}" onclick="WikiApp.set('itSub','all',true)">全部部位</button>
          ${subSlots.map(s => `<button class="w-pill${S.itSub === s ? ' active' : ''}" onclick="WikiApp.set('itSub','${s}',true)">${SLOT_NAMES[s] || s}</button>`).join('')}
        </div>` : ''}
      ${S.advOpen ? `
        <div class="w-adv-panel">
          <div class="w-toolbar" style="margin-bottom:8px;">
            <span style="font-size:12px;font-weight:700;color:#fde68a;">屬性條件：</span>
            <button class="w-btn${S.advMode === 'AND' ? ' w-btn-primary' : ''}" onclick="WikiApp.set('advMode','AND',true)">AND（全部符合）</button>
            <button class="w-btn${S.advMode === 'OR' ? ' w-btn-primary' : ''}" onclick="WikiApp.set('advMode','OR',true)">OR（任一符合）</button>
            <label style="font-size:12px;display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
              <input type="checkbox" ${S.advRelicOnly ? 'checked' : ''} onchange="WikiApp.toggleRelicOnly()" /> 只顯示遺物
            </label>
            <button class="w-btn" style="margin-left:auto;" onclick="WikiApp.clearAdv()">清除篩選</button>
          </div>
          <div class="w-adv-group-title">限定職業（OR 多選）</div>
          <div class="w-adv-checks">
            ${CLS_ORDER.map(c => `<label><input type="checkbox" ${S.advClasses.has(c) ? 'checked' : ''} onchange="WikiApp.toggleAdvSet('advClasses','${c}')" />${CLS_NAMES[c]}</label>`).join('')}
          </div>
          ${ADV_ATTR_GROUPS.map(g => `
            <div class="w-adv-group-title">${g.title}</div>
            <div class="w-adv-checks">
              ${g.attrs.map(([k, l]) => `<label><input type="checkbox" ${S.advAttrs.has(k) ? 'checked' : ''} onchange="WikiApp.toggleAdvSet('advAttrs','${k}')" />${l}</label>`).join('')}
            </div>`).join('')}
        </div>` : ''}
      <div class="w-grid-3">
        ${pageRows.map(({ id, it }) => {
          const chips = itemStatsChips(it);
          const wt = (typeof ITEM_WEIGHTS !== 'undefined' && ITEM_WEIGHTS[it.n]) || 0;
          const drops = IDX.itemDrops[id] || [];
          const crafts = IDX.itemCraft[id] || [];
          const tierBadge = it.mythic ? '<span class="w-badge w-b-mythic">神話</span>'
            : (it.relic ? '<span class="w-badge w-b-relic">遺物</span>'
            : (it.legend ? '<span class="w-badge w-b-legend">傳說</span>' : ''));
          return `
            <div class="w-card">
              <div class="w-item-head">
                <img class="w-ico" src="${itemIcon(it)}" alt="" onerror="this.style.visibility='hidden'" />
                <div style="min-width:0;flex:1;">
                  <div class="w-item-title">${esc(it.n)}</div>
                  <div class="w-item-sub">${tierBadge} <span class="w-badge">${SLOT_NAMES[it.slot] || (it.type === 'wpn' ? '武器' : '道具')}</span> <span style="opacity:.65;">${esc(id)}</span></div>
                </div>
              </div>
              ${chips.length ? `<div class="w-stat-list">${chips.map(c => `<span class="w-stat-chip">${c}</span>`).join('')}</div>` : ''}
              ${it.d ? `<div class="w-desc">${esc(it.d)}</div>` : ''}
              <div class="w-meta-line">
                職業：${esc(reqText(it.req))} ｜ 重量：${wt}${it.p ? ` ｜ 價格：${fmtGold(it.p)}` : ''}
                ${crafts.length ? `<br>⚒️ 製作：${crafts.slice(0, 3).map(c => `${esc(c.npcName)}（${esc(c.townName)}）`).join('、')}` : ''}
                ${drops.length ? `<br>🎁 掉落：${drops.slice(0, 3).map(d => `${esc(d.mobName)}<span class="w-badge ${d.grade.cls}" style="margin-left:2px;">${d.grade.label}</span>`).join(' ')}${drops.length > 3 ? ` <a href="javascript:void(0)" onclick="WikiApp.jumpDrop('${esc(it.n).replace(/'/g, "\\'")}')">+${drops.length - 3} 更多</a>` : ''}` : ''}
              </div>
            </div>`;
        }).join('')}
      </div>
      <div class="w-pager">
        <button class="w-btn" ${S.itPage <= 1 ? 'disabled' : ''} onclick="WikiApp.page('itPage',-1)">◀ 上一頁</button>
        <span>第 ${S.itPage} / ${totalPages} 頁（共 ${filtered.length} 件）</span>
        <button class="w-btn" ${S.itPage >= totalPages ? 'disabled' : ''} onclick="WikiApp.page('itPage',1)">下一頁 ▶</button>
      </div>`;
  }

  // ==================== 5. 怪物地圖 ====================
  function renderMobs() {
    const db = DB || {};
    const kw = S.q.trim().toLowerCase();
    let pool = [];
    if (S.mobMap === 'ALL') {
      pool = Object.keys(db.mobs || {}).map(id => ({ id, m: db.mobs[id] })).filter(x => x.m && x.m.n && x.m.race !== '建築');
    } else {
      const mp = IDX.maps.find(x => x.key === S.mobMap);
      pool = mp ? mp.mobs.map(id => ({ id, m: db.mobs[id] })).filter(x => x.m) : [];
    }
    pool = pool.filter(({ id, m }) => {
      if (S.mobBossOnly && !m.boss) return false;
      if (kw && !`${m.n} ${id} ${m.race || ''}`.toLowerCase().includes(kw)) return false;
      return true;
    }).sort((a, b) => (b.m.boss ? 1 : 0) - (a.m.boss ? 1 : 0) || (a.m.lv || 0) - (b.m.lv || 0));

    const perPage = 24;
    const totalPages = Math.max(1, Math.ceil(pool.length / perPage));
    if (S.mobPage > totalPages) S.mobPage = 1;
    const rows = pool.slice((S.mobPage - 1) * perPage, S.mobPage * perPage);
    setHeader('怪物地圖', `顯示 ${rows.length} / ${pool.length} 隻`);

    return `
      <div class="w-toolbar">
        <select class="w-select" style="max-width:340px;" onchange="WikiApp.set('mobMap',this.value,true)">
          <option value="ALL" ${S.mobMap === 'ALL' ? 'selected' : ''}>所有怪物（不分地圖・${Object.keys(db.mobs || {}).length}）</option>
          ${IDX.maps.map(mp => `<option value="${esc(mp.key)}" ${S.mobMap === mp.key ? 'selected' : ''}>${esc(mp.name)} (${mp.mobs.length})</option>`).join('')}
        </select>
        <label style="font-size:13px;display:inline-flex;align-items:center;gap:5px;cursor:pointer;">
          <input type="checkbox" ${S.mobBossOnly ? 'checked' : ''} onchange="WikiApp.toggleMobBoss()" /> 👑 只顯示 BOSS
        </label>
      </div>
      <div class="w-grid-2">
        ${rows.map(({ id, m }) => {
          const drops = IDX.dropRows.filter(r => r.mobName === m.n).sort((a, b) => b.grade.rank - a.grade.rank);
          const maps = IDX.mobMaps[m.n] ? [...IDX.mobMaps[m.n]].map(k => IDX.mapNameByKey[k] || k) : [];
          let special = '';
          if (m.n === '林德拜爾') special = '⚡ 攜帶幼龍蛋於野外 20% 豁免觸發';
          else if (m.n === '卡瑞') special = '⚡ 攜帶四任務道具於龍監 6F 20% 觸發';
          else if (m.n === '魔族暗殺團') special = '⚡ 50 級試煉於大洞穴 20% 觸發';
          else if (m.n === '巨大飛龍王') special = '⚡ 龍之谷連殺 10～20 隻飛龍 100% 喚醒';
          else if (['安塔瑞斯', '法利昂', '巴拉卡斯'].includes(m.n)) special = '⏳ 固定點三龍窟擊殺後 30 分鐘重生冷卻';
          return `
            <div class="w-card${m.boss ? ' w-card-gold' : ''}">
              <div class="w-item-head">
                <img class="w-mob-img" src="${mobIcon(m)}" alt="" onerror="this.style.visibility='hidden'" />
                <div style="min-width:0;flex:1;">
                  <div class="w-item-title">${m.boss ? '👑 ' : ''}${esc(m.n)} <span style="font-size:11.5px;color:#94a3b8;">Lv.${m.lv || 1}</span></div>
                  <div class="w-item-sub">
                    ${m.boss ? '<span class="w-badge w-b-boss">BOSS</span>' : ''}
                    ${m.beh ? `<span class="w-badge">${esc(m.beh)}</span>` : ''}
                    ${m.race ? `<span class="w-badge">${esc(m.race)}</span>` : ''}
                    ${m.e && m.e !== 'none' ? `<span class="w-badge">屬性:${esc(m.e)}</span>` : ''}
                    ${m.hard ? '<span class="w-badge w-b-low">硬皮</span>' : ''}
                  </div>
                  <div class="w-stat-list" style="margin-top:5px;">
                    <span class="w-stat-chip">HP <b>${fmtNum(m.hp)}</b></span>
                    <span class="w-stat-chip">AC <b>${m.ac || 0}</b></span>
                    <span class="w-stat-chip">MR <b>${m.mr || 0}%</b></span>
                    <span class="w-stat-chip">EXP <b>${fmtNum(m.exp)}</b></span>
                  </div>
                </div>
              </div>
              ${special ? `<div style="font-size:12px;color:#fde68a;margin:4px 0;">${special}</div>` : ''}
              ${maps.length ? `<div class="w-meta-line">📍 出沒：${esc(maps.slice(0, 4).join('、'))}${maps.length > 4 ? ` 等 ${maps.length} 處` : ''}</div>` : ''}
              ${drops.length ? `
                <div class="w-meta-line">
                  🎁 掉落（${drops.length}）：
                  <div class="w-stat-list" style="margin-top:4px;">
                    ${drops.slice(0, 10).map(d => `<span class="w-stat-chip">${esc(d.itemName)} <span class="w-badge ${d.grade.cls}">${d.grade.label}</span></span>`).join('')}
                    ${drops.length > 10 ? `<a href="javascript:void(0)" class="w-stat-chip" onclick="WikiApp.jumpDrop('${esc(m.n).replace(/'/g, "\\'")}')">查看全部 ${drops.length} 項 →</a>` : ''}
                  </div>
                </div>` : ''}
            </div>`;
        }).join('')}
      </div>
      <div class="w-pager">
        <button class="w-btn" ${S.mobPage <= 1 ? 'disabled' : ''} onclick="WikiApp.page('mobPage',-1)">◀ 上一頁</button>
        <span>第 ${S.mobPage} / ${totalPages} 頁（共 ${pool.length} 隻）</span>
        <button class="w-btn" ${S.mobPage >= totalPages ? 'disabled' : ''} onclick="WikiApp.page('mobPage',1)">下一頁 ▶</button>
      </div>`;
  }

  // ==================== 6. 製作菜單 ====================
  function renderCraft() {
    const db = DB || {};
    const kw = S.q.trim().toLowerCase();
    const towns = ['all', ...new Set(IDX.craftGroups.map(g => g.town))];
    const groups = IDX.craftGroups.filter(g => S.craftTown === 'all' || g.town === S.craftTown).map(g => {
      if (!kw) return g;
      const npcHit = `${g.npcName} ${g.town} ${g.npcTitle} ${g.npcDesc}`.toLowerCase().includes(kw);
      const recs = npcHit ? g.recipes : g.recipes.filter(r =>
        `${r.resultName} ${r.desc} ${r.req.map(q => (db.items[q.id] && db.items[q.id].n) || q.id).join(' ')}`.toLowerCase().includes(kw)
      );
      return recs.length ? { ...g, recipes: recs } : null;
    }).filter(Boolean);

    const totalRec = groups.reduce((a, g) => a + g.recipes.length, 0);
    setHeader('製作菜單', `${groups.length} 位工匠・${totalRec} 條配方`);

    return `
      <div class="w-pills">
        ${towns.map(t => `<button class="w-pill${S.craftTown === t ? ' active' : ''}" onclick="WikiApp.set('craftTown','${esc(t)}')">${t === 'all' ? '全部村莊' : esc(t)}</button>`).join('')}
      </div>
      <div style="display:flex;flex-direction:column;gap:14px;">
        ${groups.map(g => `
          <div class="w-card">
            <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
              <div>
                <span class="w-badge w-b-mid">📍 ${esc(g.town)}</span>
                <strong style="font-size:16px;color:#fde68a;margin-left:6px;">${esc(g.npcName)}</strong>
                <span style="font-size:12px;color:#94a3b8;margin-left:6px;">${esc(g.npcTitle)}</span>
              </div>
              <span class="w-badge">${g.recipes.length} 配方</span>
            </div>
            ${g.npcDesc ? `<div class="w-desc" style="margin-bottom:10px;">${esc(g.npcDesc)}</div>` : ''}
            <div class="w-grid-2">
              ${g.recipes.map(r => {
                const it = db.items[r.resultId];
                return `
                  <div style="padding:9px 11px;border-radius:9px;background:#0f172a;border:1px solid #24324d;">
                    <div style="display:flex;align-items:center;gap:8px;">
                      ${it ? `<img class="w-ico" style="width:30px;height:30px;flex:0 0 30px;" src="${itemIcon(it)}" alt="" onerror="this.style.visibility='hidden'" />` : ''}
                      <div style="font-weight:800;font-size:13.5px;color:#f8fafc;">${esc(r.resultName)}${r.cnt > 1 ? ` ×${r.cnt}` : ''}</div>
                    </div>
                    <div class="w-stat-list" style="margin-top:6px;">
                      ${r.req.map(q => `<span class="w-stat-chip">${esc((db.items[q.id] && db.items[q.id].n) || q.id)} <b>×${fmtNum(q.cnt)}</b></span>`).join('')}
                      ${r.gold ? `<span class="w-stat-chip" style="border-color:rgba(245,158,11,0.45);">💰 <b>${fmtGold(r.gold)}</b> 金幣</span>` : ''}
                    </div>
                    ${r.desc ? `<div style="font-size:11.5px;color:#94a3b8;margin-top:4px;">${esc(r.desc)}</div>` : ''}
                  </div>`;
              }).join('')}
            </div>
          </div>`).join('')}
      </div>`;
  }

  // ==================== 7. 收藏圖鑑 ====================
  function renderCollections() {
    const db = DB || {};
    const kw = S.q.trim().toLowerCase();
    const tabs = [['equip', '🗡️ 裝備收集冊'], ['misc', '🧰 道具收集冊'], ['card', '🎴 卡片收集冊'], ['relic', '🏺 遺物收集冊']];
    setHeader('收藏圖鑑', '4 大收集冊與全收集加成');

    let body = '';
    if (S.colTab === 'equip' && typeof EQUIP_CATEGORIES !== 'undefined') {
      const cats = EQUIP_CATEGORIES;
      if (!S.colSub || !cats.some(c => c.key === S.colSub)) S.colSub = cats[0].key;
      const bonus = (typeof EQUIP_CAT_BONUS !== 'undefined' && EQUIP_CAT_BONUS[S.colSub]) || null;
      const ids = ((typeof EQUIP_CAT_ITEMS !== 'undefined' && EQUIP_CAT_ITEMS[S.colSub]) || []).filter(id => !kw || ((db.items[id] && db.items[id].n) || '').toLowerCase().includes(kw));
      body = `
        <div class="w-pills">${cats.map(c => `<button class="w-pill${S.colSub === c.key ? ' active' : ''}" onclick="WikiApp.set('colSub','${c.key}')">${esc(c.label || c.name || c.key)} (${((typeof EQUIP_CAT_ITEMS !== 'undefined' && EQUIP_CAT_ITEMS[c.key]) || []).length})</button>`).join('')}</div>
        ${bonus ? `<div class="w-card w-card-gold" style="margin-bottom:12px;">🏆 全收集完成加成：<b>${esc(bonus.label || `${bonus.stat} +${bonus.val}`)}</b></div>` : ''}
        <div class="w-grid-4">${ids.map(id => { const it = db.items[id] || { n: id }; return `<div class="w-card" style="padding:9px 10px;display:flex;align-items:center;gap:8px;"><img class="w-ico" style="width:28px;height:28px;flex:0 0 28px;" src="${itemIcon(it)}" alt="" onerror="this.style.visibility='hidden'" /><span style="font-size:12.5px;font-weight:700;">${esc(it.n)}</span></div>`; }).join('')}</div>`;
    } else if (S.colTab === 'misc' && typeof MISC_CATEGORIES !== 'undefined') {
      const cats = MISC_CATEGORIES;
      if (!S.colSub || !cats.some(c => c.key === S.colSub)) S.colSub = cats[0].key;
      const bonus = (typeof MISC_CAT_BONUS !== 'undefined' && MISC_CAT_BONUS[S.colSub]) || null;
      const ids = ((typeof MISC_CAT_ITEMS !== 'undefined' && MISC_CAT_ITEMS[S.colSub]) || []).filter(id => !kw || ((db.items[id] && db.items[id].n) || '').toLowerCase().includes(kw));
      body = `
        <div class="w-pills">${cats.map(c => `<button class="w-pill${S.colSub === c.key ? ' active' : ''}" onclick="WikiApp.set('colSub','${c.key}')">${esc(c.label || c.name || c.key)} (${((typeof MISC_CAT_ITEMS !== 'undefined' && MISC_CAT_ITEMS[c.key]) || []).length})</button>`).join('')}</div>
        ${bonus ? `<div class="w-card w-card-gold" style="margin-bottom:12px;">🏆 全收集完成加成：<b>${esc(bonus.label || `${bonus.stat} +${bonus.val}`)}</b></div>` : ''}
        <div class="w-grid-4">${ids.slice(0, 160).map(id => { const it = db.items[id] || { n: id }; return `<div class="w-card" style="padding:9px 10px;display:flex;align-items:center;gap:8px;"><img class="w-ico" style="width:28px;height:28px;flex:0 0 28px;" src="${itemIcon(it)}" alt="" onerror="this.style.visibility='hidden'" /><span style="font-size:12.5px;font-weight:700;">${esc(it.n)}</span></div>`; }).join('')}</div>`;
    } else if (S.colTab === 'card' && typeof CARD_REGIONS !== 'undefined') {
      const regs = CARD_REGIONS;
      if (!S.colSub || !regs.some(r => r.key === S.colSub)) S.colSub = regs[0].key;
      const reg = regs.find(r => r.key === S.colSub) || regs[0];
      const mobs = ((typeof CARD_REGION_MOBS !== 'undefined' && CARD_REGION_MOBS[S.colSub]) || []).filter(n => !kw || n.toLowerCase().includes(kw));
      body = `
        <div class="w-pills">${regs.map(r => `<button class="w-pill${S.colSub === r.key ? ' active' : ''}" onclick="WikiApp.set('colSub','${r.key}')">${esc(r.name || r.key)} (${((typeof CARD_REGION_MOBS !== 'undefined' && CARD_REGION_MOBS[r.key]) || []).length})</button>`).join('')}</div>
        ${reg && reg.bonus ? `<div class="w-card w-card-gold" style="margin-bottom:12px;">🏆 地區完成加成（普／銀／金）：<b>${esc(JSON.stringify(reg.bonus))}</b></div>` : ''}
        <div class="w-grid-4">${mobs.map(n => `<div class="w-card" style="padding:9px 11px;font-size:13px;font-weight:700;">🎴 ${esc(n)}</div>`).join('')}</div>`;
    } else {
      const ids = Object.keys(db.items || {}).filter(id => db.items[id] && db.items[id].relic && (!kw || (db.items[id].n || '').toLowerCase().includes(kw)));
      body = `<div class="w-grid-3">${ids.map(id => { const it = db.items[id]; return `<div class="w-card"><div class="w-item-head"><img class="w-ico" src="${itemIcon(it)}" alt="" onerror="this.style.visibility='hidden'" /><div><div class="w-item-title" style="color:#67e8f9;">${esc(it.n)}</div><div class="w-desc">${esc(it.d || '')}</div></div></div></div>`; }).join('')}</div>`;
    }

    return `
      <div class="w-pills">${tabs.map(([k, l]) => `<button class="w-pill${S.colTab === k ? ' active' : ''}" onclick="WikiApp.setColTab('${k}')">${l}</button>`).join('')}</div>
      ${body}`;
  }

  // ==================== 8. 寵物圖鑑 ====================
  function renderPets() {
    setHeader('寵物圖鑑', '圖鑑・誘捕餌料・成長公式');
    const pets = (typeof PET_BOOK !== 'undefined' && PET_BOOK) ? Object.values(PET_BOOK) : [];
    const kw = S.q.trim().toLowerCase();
    const tabs = [['book', '🐾 寵物圖鑑'], ['lure', '🍖 捕捉與誘餌'], ['formula', '📊 成長公式']];

    let body = '';
    if (S.petTab === 'book') {
      const tiers = [['all', '全部階級'], [0, '一般型態'], [1, '高等進化'], [2, '特殊／神龍']];
      const list = pets.filter(p => (S.petTier === 'all' || String(p.tier || 0) === String(S.petTier)) && (!kw || (p.n || '').toLowerCase().includes(kw)));
      body = `
        <div class="w-pills">${tiers.map(([k, l]) => `<button class="w-pill${String(S.petTier) === String(k) ? ' active' : ''}" onclick="WikiApp.set('petTier','${k}')">${l}</button>`).join('')}</div>
        <div class="w-grid-3">
          ${list.map(p => `
            <div class="w-card">
              <div class="w-item-title">🐾 ${esc(p.n)} <span class="w-badge">${(typeof PET_KIND_LABEL !== 'undefined' && PET_KIND_LABEL[p.kind]) || p.kind || ''}</span></div>
              <div class="w-stat-list" style="margin-top:6px;">
                <span class="w-stat-chip">基礎 HP <b>${p.hp || 0}</b></span>
                <span class="w-stat-chip">基礎 MP <b>${p.mp || 0}</b></span>
                <span class="w-stat-chip">APM <b>${p.apm || 0}</b></span>
                ${p.evolveTo ? `<span class="w-stat-chip">進化 → <b>${esc(p.evolveTo)}</b></span>` : ''}
              </div>
              ${p.skill ? `<div class="w-desc">固有技：${esc(typeof p.skill === 'string' ? p.skill : (p.skill.n || ''))}</div>` : ''}
            </div>`).join('')}
        </div>`;
    } else if (S.petTab === 'lure') {
      const lures = (typeof PET_LURES !== 'undefined' && PET_LURES) ? Object.entries(PET_LURES) : [];
      body = `
        <div class="w-card w-guide-sec">
          <h3>🍖 寵物誘捕與保管規則</h3>
          <ul>
            <li>使用誘捕道具後獲得 <b>600 秒</b>誘捕狀態；期間擊殺對應動物即可收服至寵物保管所（上限 <b>32 隻</b>，同時最多出戰 <b>4 隻</b>，依魅力 CHA 決定）。</li>
            <li>裝備遺物「馴獸師的飼料袋」可視為常駐全部誘捕狀態，不消耗誘餌。</li>
          </ul>
        </div>
        <div class="w-table-wrap"><table class="w-table">
          <thead><tr><th>誘捕狀態</th><th>對應收服寵物</th><th>目標怪物</th></tr></thead>
          <tbody>
            ${lures.map(([k, v]) => `<tr><td><b>${esc(v.n || k)}</b></td><td>${esc(v.pet || '')}</td><td>${esc((v.mobs || []).join('、'))}</td></tr>`).join('')}
          </tbody>
        </table></div>`;
    } else {
      const gs = (typeof _PET_G !== 'undefined' && _PET_G) ? Object.entries(_PET_G) : [];
      body = `
        <div class="w-card w-guide-sec">
          <h3>📊 寵物成長係數（_PET_G）</h3>
          <ul>
            <li>組隊狩獵經驗不拆分：每隻未倒地出戰寵物皆獲得完整玩家份額（不受玩家 Lv.100 封頂影響）。</li>
            <li>王族「統御光環」會依存活傭兵＋寵物數量疊加額外輸出（最高 8 層）。</li>
          </ul>
          <div class="w-table-wrap" style="margin-top:10px;"><table class="w-table">
            <thead><tr><th>成長型態</th><th>初始攻 (atk0)</th><th>每級攻 (atkG)</th><th>每級技 (skillG)</th><th>每級命 (hitG)</th></tr></thead>
            <tbody>${gs.map(([k, v]) => `<tr><td><b>${esc(k)}</b></td><td>${v.atk0}</td><td>${v.atkG}</td><td>${v.skillG}</td><td>${v.hitG}</td></tr>`).join('')}</tbody>
          </table></div>
        </div>`;
    }
    return `<div class="w-pills">${tabs.map(([k, l]) => `<button class="w-pill${S.petTab === k ? ' active' : ''}" onclick="WikiApp.set('petTab','${k}')">${l}</button>`).join('')}</div>${body}`;
  }

  // ==================== 9. 變身＆鍛造系統（專屬亮點） ====================
  function renderMorphs() {
    setHeader('變身＆鍛造系統', '完整變身表＋四大鍛造強化解說');
    const tabs = [['list', '🦋 變身全覽與卷軸規則'], ['forge', '🔥 鍛造與進階強化解說']];
    if (S.morphTab === 'forge') {
      const qSteps = typeof QUALITY_UPGRADE_STEPS !== 'undefined' ? QUALITY_UPGRADE_STEPS : [];
      const rSteps = typeof RELIC_BREAKTHROUGH_STEPS !== 'undefined' ? RELIC_BREAKTHROUGH_STEPS : [];
      const refTiers = typeof REFORGE_TIER_ORDER !== 'undefined' ? REFORGE_TIER_ORDER : [];
      return `
        <div class="w-pills">${tabs.map(([k, l]) => `<button class="w-pill${S.morphTab === k ? ' active' : ''}" onclick="WikiApp.set('morphTab','${k}')">${l}</button>`).join('')}</div>
        <div class="w-card w-guide-sec">
          <h3>🔨 1. 品質升階（奇岩・侏儒鍛造壇・布倫）</h3>
          <ul>
            <li>五階品質增幅：<b>普通 (+0%) → 優良 (+50%) → 精良 (+100%) → 完美 (+200%) → 大師 (+500%)</b>。</li>
            <li><b>保底機制</b>：全域升階累計失敗滿 <b>${typeof QUALITY_PITY_THRESHOLD !== 'undefined' ? QUALITY_PITY_THRESHOLD : 8} 次</b>，下一次 <b>100% 必成</b>！</li>
            <li>支援使用保護卷軸防降階（金幣直購 1 億，持城 8 折＝8,000 萬）。</li>
          </ul>
          ${qSteps.length ? `<div class="w-table-wrap"><table class="w-table"><thead><tr><th>目標階</th><th>成功率</th><th>金幣費用</th></tr></thead><tbody>${qSteps.map((s, i) => `<tr><td><b>${(typeof QUALITY_TIER_NAMES !== 'undefined' && QUALITY_TIER_NAMES[i + 1]) || ('階 ' + (i + 1))}</b></td><td>${Math.round((s.rate || s.successRate || 0) * 100)}%</td><td>${fmtGold(s.gold || 0)}</td></tr>`).join('')}</tbody></table></div>` : ''}
        </div>
        <div class="w-card w-guide-sec">
          <h3>🎲 2. 裝備詞綴重鑄（奇岩重鑄所・朵林）</h3>
          <ul>
            <li>七大詞綴稀有度：${refTiers.map(k => `<span class="w-badge">${(typeof REFORGE_TIER_META !== 'undefined' && REFORGE_TIER_META[k] && REFORGE_TIER_META[k].label) || k}</span>`).join(' ')}。</li>
            <li>武器可依職業選擇重鑄專精方向（物理近戰／遠距／魔攻），洗出高階額傷、爆擊、無視硬皮或雙屬性詞綴。</li>
          </ul>
        </div>
        <div class="w-card w-guide-sec">
          <h3>⭐ 3. 遺物突破（奇岩・遺物突破祭壇・賽菈）</h3>
          <ul>
            <li>遺物突破最高 <b>★★★（3 星）</b>，武器每星額外放大基礎威力（+25% / +50% / +100%），防具／飾品可解鎖並 100% 重置專屬突破詞綴。</li>
            <li><b>保底機制</b>：累計失敗滿 <b>${typeof RELIC_PITY_THRESHOLD !== 'undefined' ? RELIC_PITY_THRESHOLD : 10} 次</b>，下一次突破 100% 必成。</li>
          </ul>
          ${rSteps.length ? `<div class="w-table-wrap"><table class="w-table"><thead><tr><th>目標星數</th><th>成功率</th><th>金幣費用</th></tr></thead><tbody>${rSteps.map((s, i) => `<tr><td><b>${(typeof RELIC_STAR_LABELS !== 'undefined' && RELIC_STAR_LABELS[i + 1]) || ((i + 1) + '★')}</b></td><td>${Math.round((s.rate || s.successRate || 0) * 100)}%</td><td>${fmtGold(s.gold || 0)}</td></tr>`).join('')}</tbody></table></div>` : ''}
        </div>
        <div class="w-card w-guide-sec">
          <h3>💎 4. 遺物石工坊（分解／篩選／鑲嵌）</h3>
          <ul>
            <li>可將多餘遺物轉化為<b>遺物石</b>並鑲嵌到對應部位裝備，繼承遺物詞綴與能力；支援在工坊內依部位／詞綴篩選快速鑲嵌。</li>
            <li><b>不計入負重</b>：鑲嵌的遺物石本身重量為 0，不會增加裝備重量。</li>
          </ul>
        </div>
        <div class="w-card w-guide-sec">
          <h3>⚡ 5. 神話武器鍛造＆魔眼融合路線</h3>
          <ul>
            <li><b>神話武器（威頓・客盧亞）</b>：四龍英雄武器 → 強化 +10 傳說武器 → 搭配<b>奧里哈魯根金屬板、黑色米索莉金屬板、遺物席琳結晶</b>與龍心鍛造 10 把神話武器；多餘武器可於客盧亞分解換取精華。</li>
            <li><b>龍之魔眼（威頓・米米）</b>：四龍魔眼解封 → 融合「誕生／形象／生命魔眼」→ 進一步結合副本專屬材料鍛造<b>黑龍之魔眼／光龍之魔眼／絕對魔眼</b>。</li>
          </ul>
        </div>`;
    }

    const kw = S.q.trim().toLowerCase();
    const all = typeof lrGetAllSelectableMorphs === 'function' ? lrGetAllSelectableMorphs() : [];
    const tiers = [['all', '全部'], ['common', '常規'], ['control', '控制戒專屬'], ['hero', '英雄'], ['legend', '傳說'], ['dom', '支配'], ['mythic', '神話'], ['unique', '唯一']];
    const list = all.filter(({ f }) => {
      if (S.morphTier === 'control' && !f.controlOnly) return false;
      else if (S.morphTier !== 'all' && S.morphTier !== 'control') {
        const ti = typeof lrMorphTierInfo === 'function' ? lrMorphTierInfo(f) : { key: 'common' };
        if (S.morphTier === 'common' ? !['common', 'rare', 'gold'].includes(ti.key) : ti.key !== S.morphTier) return false;
      }
      if (S.morphRole !== 'all' && typeof lrMorphWeaponRole === 'function') {
        const r = lrMorphWeaponRole(f);
        if (r !== S.morphRole && r !== 'any') return false;
      }
      if (kw && !`${f.n} ${f.tierLabel || ''}`.toLowerCase().includes(kw)) return false;
      return true;
    });

    return `
      <div class="w-pills">${tabs.map(([k, l]) => `<button class="w-pill${S.morphTab === k ? ' active' : ''}" onclick="WikiApp.set('morphTab','${k}')">${l}</button>`).join('')}</div>
      <div class="w-card w-card-purple w-guide-sec">
        <h3>🦋 變身與卷軸最新規則（v4.33）</h3>
        <ul>
          <li><b>取消隨機變身</b>：手動使用變形卷軸一律開啟固定選擇選單，並記憶為自動變身預設；勾選「變形卷軸」會自動補捲維持上次選擇（套裝變身中或武器不符時自動暫停、絕不燒捲）。</li>
          <li><b>變形控制戒指（裝備或背包持有皆生效）</b>：解鎖克特、死亡騎士、黑暗騎士、銀／金／白金騎士、反王肯恩、烈焰的死亡騎士、夏納與真夏納（覺醒）。</li>
          <li><b>覺醒的英雄變形卷軸</b>：售價 <b>100 萬金幣</b>、維持 <b>30 分鐘</b>，免戒指免等級變身「英雄級以下」所有變身（需符武器類型；無防相消與經驗加成）。</li>
          <li><b>神話變形卷軸</b>：商店不售、限定高等 BOSS（侵蝕四龍／光闇龍／炎魔真身／吉爾塔斯／支配塔頂樓與覺醒王）稀有掉落；維持 <b>30 分鐘</b>，免戒指／信物／等級變身<b>全遊戲所有變身（含唯一級）</b>！</li>
        </ul>
      </div>
      <div class="w-pills">
        ${tiers.map(([k, l]) => `<button class="w-pill${S.morphTier === k ? ' active' : ''}" onclick="WikiApp.set('morphTier','${k}')">${l}</button>`).join('')}
        <button class="w-pill gold${S.morphRole === 'all' ? ' active' : ''}" onclick="WikiApp.set('morphRole','all')">全武器</button>
        <button class="w-pill gold${S.morphRole === 'melee' ? ' active' : ''}" onclick="WikiApp.set('morphRole','melee')">⚔️ 近戰</button>
        <button class="w-pill gold${S.morphRole === 'ranged' ? ' active' : ''}" onclick="WikiApp.set('morphRole','ranged')">🏹 遠距</button>
        <button class="w-pill gold${S.morphRole === 'magic' ? ' active' : ''}" onclick="WikiApp.set('morphRole','magic')">🔮 魔法</button>
      </div>
      <div class="w-grid-3">
        ${list.map(({ f }) => {
          const ti = typeof lrMorphTierInfo === 'function' ? lrMorphTierInfo(f) : { label: '常規' };
          const role = typeof lrMorphWeaponRole === 'function' ? lrMorphWeaponRole(f) : 'any';
          const wm = typeof lrMorphWeaponRoleMeta === 'function' ? lrMorphWeaponRoleMeta(role, f) : { icon: '✨', short: '全武' };
          const spd = typeof lrPolyFormSpeedLines === 'function' ? lrPolyFormSpeedLines(f, player) : [];
          const bonus = typeof lrPolyFormBonusLines === 'function' ? lrPolyFormBonusLines(f) : [];
          return `
            <div class="w-card">
              <div class="w-item-title">${esc(f.n)} <span style="font-size:11.5px;color:#94a3b8;">Lv.${f.lv || 1}</span></div>
              <div class="w-item-sub" style="margin-top:3px;">
                <span class="w-badge">${esc(ti.label)}</span>
                <span class="w-badge">${wm.icon} ${wm.short}</span>
                ${f.controlOnly ? '<span class="w-badge w-b-mid">控制戒</span>' : ''}
                ${f.domOnly ? '<span class="w-badge w-b-high">支配戒</span>' : ''}
                ${f.giltasOnly ? '<span class="w-badge w-b-mythic">吉爾塔斯戒</span>' : ''}
              </div>
              ${spd.length ? `<div class="w-desc" style="color:#7dd3fc;">⚡ ${esc(spd.join('・'))}</div>` : ''}
              ${bonus.length ? `<div class="w-stat-list" style="margin-top:5px;">${bonus.map(b => `<span class="w-stat-chip">${esc(b)}</span>`).join('')}</div>` : ''}
              ${f.sourceHint ? `<div class="w-meta-line">📍 ${esc(f.sourceHint)}</div>` : ''}
            </div>`;
        }).join('')}
      </div>`;
  }

  // ==================== 10. 系統公式＆攻略 ====================
  function renderGuides() {
    setHeader('系統公式＆攻略', '速度上限・負重・BOSS 機率與冷卻');
    return `
      <div class="w-card w-guide-sec">
        <h3>⚡ 1. 攻速、移速與施法速度硬上限（v4.32）</h3>
        <ul>
          <li><b>攻擊速度上限</b>：最高 <b>240 APM</b>（最小攻擊間隔 <b>0.25 秒</b>，雙持副手同步套用）。</li>
          <li><b>移動速度上限</b>：最高 <b>250%</b>（出怪延遲倍率下限 <code>0.40×</code>）。</li>
          <li><b>施法速度下限</b>：攻擊魔法最小間隔 <b>0.35 秒（3.5 tick）</b>、輔助魔法 <b>0.40 秒（4.0 tick）</b>。</li>
          <li><b>加速藥水倍率</b>：綠水／加速術 <code>×1.33</code>；勇敢藥水 <code>×1.33</code>；精靈餅乾 <code>×1.15</code>；行走加速 <code>×1.25</code>；龍騎士血之渴望 <code>×1.33</code>（與勇水互斥）。</li>
        </ul>
      </div>
      <div class="w-card w-guide-sec">
        <h3>⚖️ 2. 負重規則（v4.34 對齊正版天堂）</h3>
        <ul>
          <li><b>負重上限公式</b>：<code>(floor((3 × STR + 2 × CON) / 5) + 1) × 150 + 額外負重上限</code>（負重強化法術 <code>+180</code>、精靈重力／降低負重 <code>+80</code>、腰帶強化每階 <code>+20</code>）。</li>
          <li><b>計重範圍</b>：只計算身上穿戴的 22 格裝備本體；<b>背包道具與鑲嵌的遺物石皆為 0 重</b>。</li>
          <li><b>溫和懲罰</b>：<code>50%～81%</code> 仍正常回血回魔；<code>82%～99%</code> 攻速 <b>-10%</b>；<code>100%+</code> 攻速 <b>-20%</b>（<b>不再停止回血回魔，也不再阻斷自動施法</b>，並於介面與系統欄跳出紅字警告）。</li>
        </ul>
      </div>
      <div class="w-card w-card-gold w-guide-sec">
        <h3>👑 3. BOSS 出現機率、30 分鐘冷卻與觸發豁免（v4.33）</h3>
        <ul>
          <li><b>野外／一般地監 BOSS 遭遇率</b>：基礎 <b>0.1%</b>（遺物「山羊惡魔的雙足」提升為基準 ×3 ＝ 0.3%）；長老之室 <b>0.8%</b>；支配之塔 <b>1%（頂樓 2%）</b>；地下神殿／炎魔要塞 <b>1%～1.5%（玉座 3%）</b>；沙蟲／傑羅斯／沉默廳 <b>2%</b>；<b>龍之谷保留 10%</b>（方便連斬飛龍喚巨大飛龍王）。</li>
          <li><b>固定點三龍窟 30 分鐘冷卻</b>：安塔瑞斯／法利昂／巴拉卡斯棲息地擊殺後進入 <b>30 分鐘真實時間冷卻</b>（寫入存檔，切圖／重登／離線均無法繞過）；有鑰匙／入場道具的軍王之室、祭壇、聖地、崩壞廳維持 5 秒。</li>
          <li><b>觸發條件豁免（高機率 20%～100%）</b>：
            <ul>
              <li>持有「頑皮／淘氣幼龍蛋」於任一野外地圖 → <b>20%</b> 喚出風龍 <b>林德拜爾</b></li>
              <li>同時攜帶「飛龍的爪子／蜥蜴的角／水晶球／妖魔戰士護身符」於龍監 6F → <b>20%</b> 遇見 <b>卡瑞</b></li>
              <li>50 級妖精／法師試煉於大洞穴隱遁者村莊 → <b>20%</b> 出現 <b>魔族暗殺團</b></li>
              <li>龍之谷連續討伐 10～20 隻 BOSS 飛龍 → <b>100%</b> 喚醒 <b>巨大飛龍王</b></li>
            </ul>
          </li>
        </ul>
      </div>
      <div class="w-card w-guide-sec">
        <h3>🔋 4. 席琳世界、省電掛機與存檔修復</h3>
        <ul>
          <li><b>席琳的世界</b>：Lv.40 以上可於席琳神殿開啟，強化怪物能力並大幅提升祝福率與稀有掉落。</li>
          <li><b>省電模式＋60 秒黑屏掛機</b>：關閉粒子、光暈與動態特效；閒置 60 秒自動蓋上黑屏遮罩，戰鬥、喝水與拾取照常運作，向右滑動解鎖。</li>
          <li><b>舊存檔修復</b>：登入選角畫面「返回」下方提供 <b>修復舊存檔</b> 按鈕，會先唯讀掃描並自動建立快照備份，修復重複 UID、舊版遺物與異常裝備欄位。</li>
        </ul>
      </div>`;
  }

  // ==================== 11. 掉落雙向查詢 ====================
  function renderDrops() {
    const kw = S.q.trim().toLowerCase();
    let rows = IDX.dropRows;
    if (kw) {
      rows = rows.filter(r =>
        r.mobName.toLowerCase().includes(kw) ||
        r.itemName.toLowerCase().includes(kw) ||
        r.itemId.toLowerCase().includes(kw) ||
        r.maps.some(m => m.toLowerCase().includes(kw))
      );
    }
    rows = [...rows].sort((a, b) => {
      let d = 0;
      if (S.dropSort === 'mob') d = a.mobName.localeCompare(b.mobName, 'zh-Hant');
      else if (S.dropSort === 'item') d = a.itemName.localeCompare(b.itemName, 'zh-Hant');
      else if (S.dropSort === 'lv') d = a.mobLv - b.mobLv;
      else d = a.grade.rank - b.grade.rank || a.mobLv - b.mobLv;
      return d * S.dropDir;
    });
    const shown = rows.slice(0, 150);
    setHeader('掉落雙向查詢', `命中 ${rows.length} 筆（顯示前 ${shown.length}）`);

    const db = DB || {};
    return `
      <div class="w-card" style="margin-bottom:12px;padding:10px 14px;font-size:12.5px;color:#cbd5e1;">
        💡 在右上角搜尋框輸入 <b>怪物名稱、道具名稱或地圖名</b> 即可即時雙向查詢；點擊表頭可排序。掉落機率統一採 <b>高／中／低／極低</b> 分級（含 158 種高階頭目技能書與神話變身卷軸）。
      </div>
      <div class="w-table-wrap">
        <table class="w-table">
          <thead>
            <tr>
              <th class="sortable" onclick="WikiApp.sortDrop('mob')">怪物名稱 ⇅</th>
              <th class="sortable" onclick="WikiApp.sortDrop('lv')">等級 ⇅</th>
              <th class="sortable" onclick="WikiApp.sortDrop('item')">掉落道具 ⇅</th>
              <th class="sortable" onclick="WikiApp.sortDrop('rank')">掉落機率分級 ⇅</th>
              <th>出沒地圖</th>
            </tr>
          </thead>
          <tbody>
            ${shown.map(r => {
              const it = db.items[r.itemId];
              return `
                <tr>
                  <td><b>${r.mobBoss ? '👑 ' : ''}${esc(r.mobName)}</b></td>
                  <td>Lv.${r.mobLv || '?'}</td>
                  <td>
                    <div style="display:flex;align-items:center;gap:7px;">
                      ${it ? `<img class="w-ico" style="width:24px;height:24px;flex:0 0 24px;" src="${itemIcon(it)}" alt="" onerror="this.style.visibility='hidden'" />` : ''}
                      <span>${esc(r.itemName)}</span>
                    </div>
                  </td>
                  <td><span class="w-badge ${r.grade.cls}">${r.grade.label}</span></td>
                  <td style="font-size:12px;color:#94a3b8;">${esc(r.maps.slice(0, 2).join('、'))}${r.maps.length > 2 ? ` +${r.maps.length - 2}` : ''}</td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
      ${rows.length > 150 ? `<div class="w-pager">為維持效能僅顯示前 150 筆（共命中 ${rows.length} 筆），請輸入更精確的關鍵字。</div>` : ''}`;
  }

  // ==================== 路由與控制 ====================
  function render() {
    renderNav();
    const host = document.getElementById('wiki-content');
    if (!host) return;
    let html = '';
    try {
      if (S.page === 'home') html = renderHome();
      else if (S.page === 'classes') html = renderClasses();
      else if (S.page === 'skills') html = renderSkills();
      else if (S.page === 'items') html = renderItems();
      else if (S.page === 'mobs') html = renderMobs();
      else if (S.page === 'craft') html = renderCraft();
      else if (S.page === 'collections') html = renderCollections();
      else if (S.page === 'pets') html = renderPets();
      else if (S.page === 'morphs') html = renderMorphs();
      else if (S.page === 'guides') html = renderGuides();
      else if (S.page === 'drops') html = renderDrops();
      else html = renderHome();
    } catch (e) {
      html = `<div class="w-card w-card-rose">⚠️ 渲染此頁面時發生例外：${esc(e && e.message ? e.message : String(e))}</div>`;
    }
    host.innerHTML = html;
  }

  window.WikiApp = {
    go(id) {
      S.page = NAV_ITEMS.some(x => x.id === id) ? id : 'home';
      if (location.hash !== '#' + S.page) { try { history.replaceState(null, '', '#' + S.page); } catch (e) {} }
      window.scrollTo(0, 0);
      render();
    },
    set(key, val, resetPage) {
      S[key] = val;
      if (resetPage) { S.itPage = 1; S.mobPage = 1; }
      render();
    },
    setItemCat(cat) { S.itCat = cat; S.itSub = 'all'; S.itPage = 1; render(); },
    setColTab(tab) { S.colTab = tab; S.colSub = ''; render(); },
    toggleAdv() { S.advOpen = !S.advOpen; render(); },
    toggleRelicOnly() { S.advRelicOnly = !S.advRelicOnly; S.itPage = 1; render(); },
    toggleAdvSet(field, key) {
      if (S[field].has(key)) S[field].delete(key); else S[field].add(key);
      S.itPage = 1; render();
    },
    clearAdv() { S.advClasses.clear(); S.advAttrs.clear(); S.advRelicOnly = false; S.itPage = 1; render(); },
    toggleMobBoss() { S.mobBossOnly = !S.mobBossOnly; S.mobPage = 1; render(); },
    page(field, delta) { S[field] = Math.max(1, (S[field] || 1) + delta); window.scrollTo(0, 0); render(); },
    sortDrop(col) {
      if (S.dropSort === col) S.dropDir *= -1;
      else { S.dropSort = col; S.dropDir = col === 'rank' ? -1 : 1; }
      render();
    },
    jumpDrop(keyword) {
      S.q = keyword;
      const inp = document.getElementById('wiki-global-search');
      if (inp) inp.value = keyword;
      const clr = document.getElementById('wiki-search-clear');
      if (clr) clr.classList.toggle('hidden', !keyword);
      this.go('drops');
    },
    _idx: IDX,
    _state: S
  };

  function boot() {
    buildIndexes();
    const h = (location.hash || '').replace(/^#/, '');
    if (h && NAV_ITEMS.some(x => x.id === h)) S.page = h;

    const inp = document.getElementById('wiki-global-search');
    const clr = document.getElementById('wiki-search-clear');
    let timer = null;
    if (inp) {
      inp.addEventListener('input', () => {
        clearTimeout(timer);
        if (clr) clr.classList.toggle('hidden', !inp.value);
        timer = setTimeout(() => {
          S.q = inp.value;
          S.itPage = 1; S.mobPage = 1;
          if (S.page === 'home' && S.q.trim()) S.page = 'drops';
          render();
        }, 140);
      });
    }
    if (clr && inp) {
      clr.addEventListener('click', () => {
        inp.value = ''; S.q = ''; clr.classList.add('hidden'); render();
      });
    }
    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
