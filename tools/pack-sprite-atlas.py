#!/usr/bin/env python3
"""
放置天堂：神話開端 — 動畫逐幀 PNG 打包無損 WebP 雪碧圖工具 (v4.52+)

功能：
  1. 將 assets/anim、assets/morphanim、assets/classanim 下的連續編號 PNG 幀打包為無損 WebP 雪碧圖（硬上限 2048×2048）。
  2. 同尺寸分頁＋核心動作(idle/spawn/attack/walk)排最前；classanim 依武器前綴分包，避免多載未裝備武器。
  3. 產出／增量合併 js/atlas-manifest.js（格式精簡：p=[[file,cols,fw,fh],...], s={prefix:[pageIdx,startCell,count]}）。
  4. 預設不刪除任何原始 PNG（安全無破壞）。

用法範例：
  # 試點／增量新增單隻怪物或職業：
  python tools/pack-sprite-atlas.py --targets "assets/anim/骷髏弓箭手" "assets/anim/杜賓狗" "assets/classanim/男騎士"

  # 全量打包三大動畫樹（多核心並行）：
  python tools/pack-sprite-atlas.py --all --workers 8
"""
import argparse
import concurrent.futures
import json
import math
import os
import re
import sys
import time
from collections import defaultdict
from PIL import Image

MAX_DIM = 2048
FRAME_RE = re.compile(r'^(.*?)(\d+)\.png$', re.IGNORECASE)
DIR8_RE = re.compile(r'^d[0-7]$')

# classanim 武器前綴（其餘歸入 common，例如 skill_ / death_）
CLASS_WEAPONS = (
    'unarmed', 'dagger', 'sword1', 'sword2', 'bow', 'spear', 'blunt',
    'dual', 'claw', 'chain', 'axe', 'staff', 'kiringku', 'edoryu',
    'wand', 'gauntlet', 'crossbow', 'twohand', 'onehand'
)


def seq_priority(prefix: str) -> tuple:
    """數字越小越優先（排在 atlas_0 最前面）。"""
    p = prefix.lower()
    is_layer = ('_s_' in p) or ('_w_' in p) or ('_w2_' in p) or ('effect' in p)
    if not is_layer:
        if p in ('idle_', ''):
            return (0, p)
        if p.endswith('_idle_'):
            return (0, p)
        if p == 'spawn_':
            return (1, p)
        if p == 'attack_' or p.endswith('_attack_'):
            return (2, p)
        if p == 'walk_' or p.endswith('_walk_'):
            return (3, p)
        if p == 'skill_' or p.endswith('_skill_'):
            return (4, p)
        if p == 'hurt_' or p.endswith('_hurt_'):
            return (5, p)
        if p == 'death_' or p.endswith('_death_'):
            return (6, p)
        return (7, p)
    # 影子／武器層：核心動作優先於次要動作
    if 'idle' in p or 'spawn' in p or 'attack' in p or 'walk' in p:
        return (10, p)
    return (20, p)


def class_group_of(prefix: str) -> str:
    """classanim 依武器前綴分組，避免載入未裝備武器的圖幀。"""
    low = prefix.lower()
    for w in CLASS_WEAPONS:
        if low.startswith(w + '_'):
            return w
    return 'common'


def scan_sequences(folder_abs: str):
    """掃描單一資料夾內的連續幀序列（從 0 起算，缺號即止，與 _probeFramesWin 同語意）。"""
    by_prefix = defaultdict(dict)
    try:
        entries = os.listdir(folder_abs)
    except OSError:
        return {}
    for fn in entries:
        if not fn.lower().endswith('.png'):
            continue
        m = FRAME_RE.match(fn)
        if not m:
            continue
        pfx, num_s = m.group(1), m.group(2)
        # 避免 '00.png' 這種前導零混淆，僅接受標準十進位表示
        idx = int(num_s)
        if str(idx) != num_s:
            continue
        by_prefix[pfx][idx] = os.path.join(folder_abs, fn)

    seqs = {}
    for pfx, idx_map in by_prefix.items():
        if 0 not in idx_map:
            continue
        arr = []
        i = 0
        while i in idx_map:
            arr.append(idx_map[i])
            i += 1
        if arr:
            seqs[pfx] = arr
    return seqs


def pack_single_dir(args):
    """打包單一目標資料夾（不含子資料夾），回傳 (rel_key, manifest_entry, stats)。"""
    root_abs, rel_key, is_classanim, method = args
    folder_abs = os.path.join(root_abs, *rel_key.split('/'))
    seqs = scan_sequences(folder_abs)
    if not seqs:
        return (rel_key, None, None)

    orig_bytes = 0
    total_frames = 0
    # 讀取每條序列每張圖的尺寸並按 (group, fw, fh) 分組
    # 若單條序列內萬一有不同尺寸，取該序列 max(w), max(h) 置中靠左上（實測 100% 同尺寸）
    grouped = defaultdict(list)  # (group, fw, fh) -> list of (prefix, paths)
    for pfx, paths in seqs.items():
        max_w = 0
        max_h = 0
        for fp in paths:
            orig_bytes += os.path.getsize(fp)
            with Image.open(fp) as im:
                if im.width > max_w:
                    max_w = im.width
                if im.height > max_h:
                    max_h = im.height
        if max_w <= 0 or max_h <= 0:
            continue
        grp = class_group_of(pfx) if is_classanim else 'all'
        grouped[(grp, max_w, max_h)].append((pfx, paths))
        total_frames += len(paths)

    if not grouped:
        return (rel_key, None, None)

    # 先清理舊的 atlas_*.webp 以免殘留孤兒分頁
    for fn in os.listdir(folder_abs):
        if fn.startswith('atlas_') and fn.endswith('.webp'):
            try:
                os.remove(os.path.join(folder_abs, fn))
            except OSError:
                pass

    pages_meta = []   # [[filename, cols, fw, fh], ...]
    seqs_meta = {}    # prefix -> [pageIdx, startCell, count] or [[p,s,c], ...]
    webp_bytes = 0

    # 依群組順序排（common 優先、其餘字母序），同群組內按核心優先度排
    sorted_groups = sorted(
        grouped.keys(),
        key=lambda k: (0 if k[0] in ('all', 'common') else 1, k[0], k[1], k[2])
    )
    grp_page_counter = defaultdict(int)

    for (grp, fw, fh) in sorted_groups:
        seq_list = sorted(grouped[(grp, fw, fh)], key=lambda item: seq_priority(item[0]))
        cols = max(1, MAX_DIM // fw)
        max_rows = max(1, MAX_DIM // fh)
        cap = cols * max_rows

        # 將序列排入頁緩衝區
        cur_cells = []   # list of filepaths
        cur_assign = []  # list of (pfx, startCell, count)

        def flush_page():
            nonlocal cur_cells, cur_assign, webp_bytes
            if not cur_cells:
                return
            pidx = len(pages_meta)
            gidx = grp_page_counter[grp]
            grp_page_counter[grp] += 1
            fname = f'atlas_{gidx}.webp' if grp == 'all' else f'atlas_{grp}_{gidx}.webp'
            n = len(cur_cells)
            c_used = min(n, cols)
            r_used = math.ceil(n / cols)
            sheet = Image.new('RGBA', (c_used * fw, r_used * fh), (0, 0, 0, 0))
            for ci, fp in enumerate(cur_cells):
                with Image.open(fp) as im:
                    rgba = im.convert('RGBA')
                    sheet.paste(rgba, ((ci % cols) * fw, (ci // cols) * fh))
            out_fp = os.path.join(folder_abs, fname)
            sheet.save(out_fp, 'WEBP', lossless=True, method=method)
            webp_bytes += os.path.getsize(out_fp)
            pages_meta.append([fname, c_used, fw, fh])
            for (pfx_k, sc, cnt) in cur_assign:
                if pfx_k not in seqs_meta:
                    seqs_meta[pfx_k] = [pidx, sc, cnt]
                else:
                    prev = seqs_meta[pfx_k]
                    if isinstance(prev[0], list):
                        prev.append([pidx, sc, cnt])
                    else:
                        seqs_meta[pfx_k] = [prev, [pidx, sc, cnt]]
            cur_cells = []
            cur_assign = []

        for pfx, paths in seq_list:
            n = len(paths)
            if n <= cap:
                if len(cur_cells) + n > cap:
                    flush_page()
                start_cell = len(cur_cells)
                cur_cells.extend(paths)
                cur_assign.append((pfx, start_cell, n))
            else:
                # 極端超長序列跨頁拆段
                offset = 0
                while offset < n:
                    if len(cur_cells) >= cap:
                        flush_page()
                    take = min(n - offset, cap - len(cur_cells))
                    start_cell = len(cur_cells)
                    cur_cells.extend(paths[offset:offset + take])
                    cur_assign.append((pfx, start_cell, take))
                    offset += take
                    if len(cur_cells) >= cap:
                        flush_page()
        flush_page()

    entry = {'p': pages_meta, 's': seqs_meta}
    stats = {
        'frames': total_frames,
        'pages': len(pages_meta),
        'orig_bytes': orig_bytes,
        'webp_bytes': webp_bytes,
    }
    return (rel_key, entry, stats)


def expand_targets(root_abs: str, raw_targets):
    """將輸入目標展開為具體要打包的 rel_key 清單（自動偵測 d0..d7 子資料夾）。"""
    tasks = []
    seen = set()
    for raw in raw_targets:
        norm = raw.replace('\\', '/').strip('/')
        abs_dir = os.path.join(root_abs, *norm.split('/'))
        if not os.path.isdir(abs_dir):
            print(f'[WARN] Target not found: {norm}', file=sys.stderr)
            continue
        is_class = norm.startswith('assets/classanim/')
        # 根目錄若有 png，加入任務
        has_root_png = any(fn.lower().endswith('.png') for fn in os.listdir(abs_dir))
        if has_root_png and norm not in seen:
            seen.add(norm)
            tasks.append((root_abs, norm, is_class))
        # 檢查 d0..d7 子目錄
        for sub in sorted(os.listdir(abs_dir)):
            sub_abs = os.path.join(abs_dir, sub)
            if DIR8_RE.match(sub) and os.path.isdir(sub_abs):
                sub_rel = f'{norm}/{sub}'
                if sub_rel not in seen:
                    seen.add(sub_rel)
                    tasks.append((root_abs, sub_rel, is_class))
    return tasks


def load_existing_manifest(manifest_path: str) -> dict:
    if not os.path.isfile(manifest_path):
        return {}
    txt = open(manifest_path, 'r', encoding='utf-8').read()
    m = re.search(r'const\s+ATLAS_MANIFEST\s*=\s*(\{[\s\S]*\})\s*;', txt)
    if not m:
        return {}
    return json.loads(m.group(1))


def write_manifest(manifest_path: str, data: dict):
    ordered = {k: data[k] for k in sorted(data.keys())}
    body = json.dumps(ordered, ensure_ascii=False, separators=(',', ':'))
    header = (
        '// Auto-generated by tools/pack-sprite-atlas.py (do not hand-edit)\n'
        '// Format: ATLAS_MANIFEST[dirKey] = { p: [[file, cols, fw, fh], ...], s: { prefix: [pageIdx, startCell, count] } }\n'
    )
    tmp = manifest_path + '.tmp'
    with open(tmp, 'w', encoding='utf-8', newline='\n') as f:
        f.write(header)
        f.write('const ATLAS_MANIFEST = ')
        f.write(body)
        f.write(';\n')
        f.write('if (typeof window !== "undefined") window.ATLAS_MANIFEST = ATLAS_MANIFEST;\n')
    os.replace(tmp, manifest_path)


def main():
    ap = argparse.ArgumentParser(description='Pack sprite PNG frames into lossless WebP atlases')
    ap.add_argument('--root', default=os.path.abspath(os.path.join(os.path.dirname(__file__), '..')),
                    help='Project root directory')
    ap.add_argument('--targets', nargs='*', default=[],
                    help='Relative target folders, e.g. assets/anim/骷髏弓箭手 assets/classanim/男騎士')
    ap.add_argument('--all', action='store_true',
                    help='Pack all folders under assets/anim, assets/morphanim, assets/classanim')
    ap.add_argument('--trees', nargs='*', default=['assets/anim', 'assets/morphanim', 'assets/classanim'],
                    help='Trees used with --all')
    ap.add_argument('--workers', type=int, default=max(1, min(8, (os.cpu_count() or 4))),
                    help='Parallel worker processes')
    ap.add_argument('--method', type=int, default=4, choices=range(0, 7),
                    help='WebP compression effort (0=fastest, 6=smallest, default 4)')
    ap.add_argument('--reset-manifest', action='store_true',
                    help='Start fresh manifest instead of merging existing entries')
    args = ap.parse_args()

    root_abs = os.path.abspath(args.root)
    raw_targets = list(args.targets)
    if args.all:
        for tree in args.trees:
            t_abs = os.path.join(root_abs, *tree.split('/'))
            if not os.path.isdir(t_abs):
                continue
            for name in sorted(os.listdir(t_abs)):
                if os.path.isdir(os.path.join(t_abs, name)):
                    raw_targets.append(f'{tree}/{name}')

    if not raw_targets:
        ap.error('Provide --targets ... or --all')

    tasks = [(r, k, c, args.method) for (r, k, c) in expand_targets(root_abs, raw_targets)]
    if not tasks:
        print('No valid PNG folders found.')
        return

    manifest_path = os.path.join(root_abs, 'js', 'atlas-manifest.js')
    manifest = {} if args.reset_manifest else load_existing_manifest(manifest_path)

    t0 = time.time()
    tot_frames = 0
    tot_pages = 0
    tot_orig = 0
    tot_webp = 0
    packed_dirs = 0

    if args.workers <= 1 or len(tasks) <= 2:
        results = [pack_single_dir(t) for t in tasks]
    else:
        with concurrent.futures.ProcessPoolExecutor(max_workers=args.workers) as ex:
            results = list(ex.map(pack_single_dir, tasks))

    for rel_key, entry, st in results:
        if entry is None:
            continue
        manifest[rel_key] = entry
        packed_dirs += 1
        tot_frames += st['frames']
        tot_pages += st['pages']
        tot_orig += st['orig_bytes']
        tot_webp += st['webp_bytes']

    write_manifest(manifest_path, manifest)
    dt = time.time() - t0
    saved_pct = (1 - tot_webp / tot_orig) * 100 if tot_orig > 0 else 0
    print(json.dumps({
        'packedDirs': packed_dirs,
        'totalFrames': tot_frames,
        'totalAtlasPages': tot_pages,
        'requestReduction': f'{tot_frames} -> {tot_pages} ({round(tot_frames / max(1, tot_pages), 1)}x)',
        'origPNG_MB': round(tot_orig / 1048576, 2),
        'webpLossless_MB': round(tot_webp / 1048576, 2),
        'sizeSavedPct': round(saved_pct, 1),
        'manifestEntries': len(manifest),
        'manifestKB': round(os.path.getsize(manifest_path) / 1024, 1),
        'elapsedSec': round(dt, 2),
    }, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
