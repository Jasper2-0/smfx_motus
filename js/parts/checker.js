// checker.js — part 6a "CHECKER": a fly-through of six nested checkerboard layers, each zooming
// from one size to the next every 8 frames, then the layers drop out and the deadlines zoom
// shows. Port of checker.s as the demo assembles it (STANDALONE = 1, PACKEDSTUFF = 0, SHAKE = 1:
// no shake, OPTIMIZED_SIZE = 0, motus.s's CHECKER_* constants).
//
// The whole frame is drawn in checker_vbl, into the screen the handler has just made the next
// one to show. Its work, all on memory as the original does it (the RAM dumps gate it):
// - doSizeStuff: each layer's stripe size and the distance to its first stripe edge;
// - preparePointersIntoSourceScanLines: per layer, a source line from 16 pre-shifted versions of
//   68 line patterns (80 bytes normal + 80 inverted), offset by the layer's x;
// - populateDrawListStruct + the depacked tree code at $3000 (treecode.crk): merges the six
//   layers' stripe edges down the screen into runs; each run of lines has a mask (which layers
//   are in an "inverted" stripe) and goes into the 64-byte struct for that mask at $2000+64*mask
//   (screen pointer, fill-jump offset from myHaxList); new masks append to drawListPointers;
// - the depacked draw code at $7f00 (drawcode.crk): for each mask, its jump-table entry advances
//   the sources whose layer is inverted, then 10 blocks build the mask's line (32 px each) at its
//   first run;
// - copyUniqueLinesNew2: copies each mask's line over all its runs, in 4 columns of 40 bytes.
import { DATA_ADDR } from '../data-index.js';

const w16 = (v) => (v << 16) >> 16;
const u16 = (v) => v & 0xffff;
const lo = (x, w) => ((x & ~0xffff) | u16(w)) | 0;
const swap = (x) => ((x >>> 16) | (x << 16)) | 0;
const LAYERS = [0, 1, 2, 5, 3, 4];                                    // the variables' order in memory = depth
const SIZE_AT = [0x1ff2, 0x1ff4, 0x1ff6, 0x1ff8, 0x1ffa, 0x1ffc];     // checker_size0..5 equ $2000-14..-4
const STRUCTS = 0x2000; const TREE = 0x3000; const DRAW = 0x7f00; const GEN_OFFSET = 0x67a8;
const HEIGHT8 = 199 * 8;                                               // EFFECT_HEIGHT*8

// EVIDENCE: motus.show [PROVEN]
export class Checker {
  constructor(m, { sabotage = '' } = {}) {
    this.m = m; const D = m.data; const w = (l) => D.word(l); const L = (l) => D.long(l);
    const per = (fmt) => [0, 1, 2, 3, 4, 5].map((k) => fmt(k));
    this.movement = D.words('movement');
    this.colors = D.words('checkerColors', -512);                     // colors2, from 512 bytes before it
    this.offList = D.words('offList'); this.thresholds = D.words('thresholds'); this.colorTable = D.words('colorTable');
    this.deadLineCols = D.words('checker_vbl .deadLineCols');
    this.OFF = per((k) => L(`OFF${k}`));
    this.start = [23, 30, 41, 88, 150, 56].map((p) => p * 8);         // c0pos.. c3pos, c4pos, c5pos (checker.s)
    this.s = {
      real: per((k) => L(`real_checker_size${k}`)), yoffChecker: per((k) => w(`yoff_checker${k}`)),
      yoffSource: per((k) => w(`yoff_source_checker${k}`)), xoffSource: per((k) => w(`xoff_source_checker${k}`)),
      yoff: per((k) => w(`checker_yoff${k}`)), xoff: per((k) => w(`checker_xoff${k}`)), disabled: per((k) => w(`check_layer_disabled${k}`)),
      ySrc: w('yoff_source'), xSrc: w('xoff_source'),
      moveoff: w('doZoom .moveoff'), skipwaiter: w('doZoom .skipwaiter'), zoomsteps: w('doZoom .zoomsteps'), waiter: w('doZoom .waiter'),
      layerdisable: w('doZoom .layerdisable'), skiptt: w('doZoom .skiptt'), steps: w('current_checker_cycle_steps'),
      colorOffSet: w('colorOffSet'), offListOff: w('offListOff'), localOff: w('doColors .localOff'), waiterrr: w('doColors .waiterrr'),
      fixPaletteTimes: w('checker_vbl .fixPaletteTimes'), fadeWaiter: w('checker_vbl .fadeWaiter'), fadeWaiter2: w('checker_vbl .fadeWaiter2'),
      deadLineOff: w('checker_vbl .deadLineOff'), deadLineWaiter: w('checker_vbl .deadLineWaiter'), animdelay: w('checker_vbl .animdelay'),
      fadeStep: w('fadeStep'), doAnim: w('doAnim'), vblvar: w('vblvar'), checkerMask: w('checkerMask'),
      effect: 0, c466: 0,
    };
    this.list = DATA_ADDR.drawListPointers; this.scanlinePointers = DATA_ADDR.scanlinePointers;
    this.sabotage = sabotage;
    if (sabotage === 'checker') this.start[0] += 8;
  }
  size(k) { return u16(this.m.rw(SIZE_AT[k])); }
  setSize(k, v) { this.m.ww(SIZE_AT[k], v); }

  // ---------------------------------------------------------------- precalcChecker
  // In the rotozoom's main line, 14 frames of CPU; two of its tables go into the screens' lower
  // part (screen1/2 + $8000), which the rotozoom's open bottom border shows. Each step runs in
  // the VBL it started in (OBSERVED, trace-pc.sh precalcchk: `at` = [VBL, cycle] of its entry),
  // and the two screen writes race the beam (per-write cycles from 68000 timings, HYPOTHESIS).
  *precalc(until) {
    const m = this.m; const P = (this.p = {}); const mem = m.mem;
    P.xpos = m.screen1 + 0x8000;
    P.sizePal = m.screen2 + 0x8000;
    let d0 = m.screen2 + 0x10000;
    P.hax = d0; d0 += 2048; P.v16 = d0; d0 += 179200; P.fade = d0; d0 += 1911 * 2; P.table = d0;
    m.crank('linescrk', P.v16 + 27200 * 2);                           // 6885
    yield* until(6886); m.crank('tablecrk', P.table);
    yield* until(6887);
    this.makeFadeTable();
    this.doZoom();
    for (let k = 0; k < 6; k++) { this.s.disabled[k] = 0; this.setSize(k, 337 * 8); this.s.yoff[k] = 0; this.s.xoff[k] = 32; }
    this.shiftChecker16Places();                                       // 6887 .. 6897
    yield* until(6897);
    this.raced(P.xpos, 22 * 16 * 8, () => this.genXposList(), (o) => 139556 + 40 + (o >> 3) * 32 + (o >> 7) * 22 + ((o >> 2) & 1) * 12 + 12);
    m.crank('treecodecrk', TREE);                                     // copySmallestNumber
    yield* until(6899);
    m.crank('drawcodecrk', DRAW);                                     // copyDrawCode, and its two patches
    m.wl(DRAW + 2, DATA_ADDR.ppiss); m.wl(DRAW + 0x24 + 2, DATA_ADDR.dlp);
    mem.set(m.data.u8('myHaxList').subarray(0, 2048), P.hax);
    m.ww(GEN_OFFSET, 0x4e75);
    this.raced(P.sizePal, 2560, () => this.generateColors(), (o) => 144168 + 30 + (o >> 1) * 26);
    for (let k = 0; k < 64; k++) m.ww(STRUCTS + 64 * k, 0);           // initDrawListStruct
    m.wl(DATA_ADDR.ppiss, DATA_ADDR.preparePointersIntoSourceScanLines); m.wl(DATA_ADDR.dlp, this.list);
  }
  // run fn, which writes [addr, addr + len); a byte at offset o went in at cycle time(o)
  raced(addr, len, fn, time) {
    const m = this.m; m.raceBegin(); fn();
    m.raceEnd((y, b, i) => { const o = m.latched + y * 160 + b * 8 + i - addr; return o >= 0 && o < len ? time(o) : null; });
  }
  makeFadeTable() {
    const m = this.m; const c = (x) => (x - 1 > 0 ? x - 1 : 1);
    for (let r = 0; r < 8; r++) for (let g = 0; g < 8; g++) for (let b = 0; b < 8; b++) m.ww(this.p.fade + 512 * r + 32 * g + 2 * b, (c(r) << 8) + (c(g) << 4) + c(b));
  }
  // 68 lines of 80 bytes -> 16 versions, each shifted one more pixel right: per line 80 normal
  // bytes and 80 inverted, each half shifted as one 640-bit row with zeros coming in
  shiftChecker16Places() {
    const mem = this.m.mem; const P = this.p; let src = P.v16 + 27200 * 2; let dst = P.v16;
    for (let l = 0; l < 68; l++) {
      mem.copyWithin(dst, src, src + 80);
      for (let i = 0; i < 80; i++) mem[dst + 80 + i] = ~mem[src + i];
      src += 80; dst += 160;
    }
    let a0 = P.v16;
    for (let v = 0; v < 15 * 68 * 2; v++) {
      let x = 0;
      for (let i = 0; i < 80; i++) { const b = mem[a0 + i]; mem[dst + i] = (b >> 1) | (x << 7); x = b & 1; }
      a0 += 80; dst += 80;
    }
  }
  genXposList() {
    const m = this.m; let a0 = this.p.xpos; let d0 = 20 + 2 * 9;
    for (let g = 0; g < 22; g++) { let d6 = d0; for (let j = 0; j < 16; j++) { m.wl(a0, d6); m.wl(a0 + 4, d6); a0 += 8; d6 += 80 * 2 * 68; } d0 -= 2; }
  }
  generateColors() {
    const m = this.m; let a0 = this.p.sizePal; let d0 = 0;
    for (let i = 0; this.thresholds[i] >= 0; i++) {
      const d7 = this.thresholds[i] >> 2; const d6 = this.colorTable[i];
      do { m.ww(a0, d6); a0 += 2; d0 += 2; } while (d7 > d0);
    }
  }
  // init_checker's install, after one VBL's wait (OBSERVED: VBL 6902; first run 6903)
  // effect_vbl_counter: motus.s sets CHECKER_EFFECT_VBL before init_checker, and the rotozoom's
  // handler, still installed for one more VBL, counts it down once
  install() { this.s.effect = 56 + 8 * 160 - 1; this.m.vblHandler = (f) => this.vbl(f); }

  // ---------------------------------------------------------------- doSizeStuff
  doZoom() {
    const m = this.m; const s = this.s;
    if (--s.zoomsteps >= 0) {
      for (const k of LAYERS) { s.real[k] = (s.real[k] + this.OFF[k]) | 0; this.setSize(k, u16((s.real[k] >> 16) * 8)); }
      return;
    }
    // .cycle (`cmp.l #colors,a0` compares a register the music player left: never equal)
    s.colorOffSet = u16(s.colorOffSet + 2);
    s.zoomsteps = s.steps - 1;
    for (const k of LAYERS) { this.setSize(k, this.start[k]); s.real[k] = ((this.start[k] >> 3) << 16) | (s.real[k] & 0xffff); }
    const shift = (arr, first) => { const old = LAYERS.map((k) => arr[k]); for (let i = 0; i < 5; i++) arr[LAYERS[i + 1]] = old[i]; arr[0] = first; return old; };
    const oldY = shift(s.yoffSource, s.ySrc);
    for (let i = 0; i < 5; i++) s.yoffChecker[LAYERS[i + 1]] = oldY[i];
    s.yoffChecker[0] = s.yoffSource[0];
    shift(s.xoffSource, s.xSrc);
    for (let k = 0; k < 6; k++) s.xoff[k] = s.xoffSource[k];
    shift(s.disabled, 1);
    if (--s.waiter < 0) { s.disabled[0] = 0; if (--s.layerdisable < 0) s.doAnim = -1; }
    if (--s.skipwaiter < 0 && --s.skiptt >= 0) s.disabled[0] = 0;
    s.ySrc = this.movement[s.moveoff >> 1]; s.xSrc = this.movement[(s.moveoff >> 1) + 1];
    s.moveoff += 4; if (s.moveoff === 500 * 4) s.moveoff = 0;
  }
  doSizeStuff() {
    const s = this.s; let d7 = 0;
    this.doZoom();
    for (let k = 0, d6 = 64; k < 6; k++, d6 <<= 1) {
      if (s.disabled[k] !== 0) continue;
      this.setSize(k, 337 * 8); s.yoff[k] = 0; s.xoff[k] = 32; d7 ^= d6;
    }
    for (let k = 0, d6 = 64; k < 6; k++, d6 <<= 1) {
      if (s.disabled[k] === 0) continue;
      const d1 = w16(this.size(k)); let d0 = w16(-(u16(d1) >>> 1) + s.yoffChecker[k] + 100 * 8);
      if (d0 <= 0) do { d7 ^= d6; d0 = w16(d0 + d1); } while (d0 < 0);
      d0 &= 0x7ff8;
      while (d1 <= d0) { d0 -= d1; d7 ^= d6; }
      if (d0 === 0) { d7 ^= d6; d0 += d1; }
      s.yoff[k] = d0;
    }
    s.checkerMask = d7;
  }
  preparePointers() {
    const m = this.m; const s = this.s; const P = this.p; let d7 = s.checkerMask; const a = [];
    for (let k = 0, d6 = 64; k < 6; k++, d6 <<= 1) {
      let ak = P.v16; const size = this.size(k);
      ak = (ak + m.rl(P.table + w16(size >>> 1))) | 0;
      let d0 = s.xoff[k];
      if (w16(d0) <= 0) do { d7 ^= d6; d0 = u16(d0 + size); } while (w16(d0) <= 0);
      ak = (ak + m.rl(P.xpos + w16(d0))) | 0;
      a.push(ak);
    }
    s.checkerMask = d7;
    a.forEach((v, i) => m.wl(this.scanlinePointers + 4 * i, v));
    this.ptrs = a; this.prepD0 = 0;
    return a;
  }

  // ---------------------------------------------------------------- the run lists ($3000)
  // determineSmallestNumber6: the distances to each layer's next stripe edge; the smallest (all
  // that tie) is a run of lines in the current mask, then those layers flip and start over
  populate() {
    const m = this.m; const s = this.s; const P = this.p;
    let d7 = (s.checkerMask | 0x2000) & 0xffff; let a7 = m.screenpointer2 + 160; let a6 = this.list;
    const reload = [0, 1, 2, 3, 4, 5].map((k) => w16(this.size(k)));
    const d = s.yoff.map(w16); let d6 = HEIGHT8;
    const mark = (K, run) => {
      const a0 = P.hax + u16(run); const a4 = w16(d7); let a5 = w16(m.rw(a4));
      d[K] = a5;
      if (a5 === 0) { a5 = a4 + 2; m.ww(a6, d7); a6 += 2; }
      m.wl(a5, a7); a5 += 4; m.ww(a5, m.rw(a0)); a5 += 2;
      m.ww(a4, a5); a7 = (a7 + m.rw(a0 + 2)) | 0;
    };
    for (let guard = 0; ; guard++) {
      if (guard > 4000) throw new Error('checker: run merge does not end');
      const min = Math.min(...d); const group = []; for (let k = 0; k < 6; k++) if (d[k] === min) group.push(k);
      d6 = w16(d6 - min);
      if (d6 <= 0) { mark(group[0], w16(min + d6)); break; }
      for (let k = 0; k < 6; k++) if (!group.includes(k)) d[k] = w16(d[k] - min);
      mark(group[0], min);
      for (const k of group) { d[k] = reload[k]; d7 ^= 64 << k; }
    }
    m.ww(a6, 0);
    this.treeD5 = d[5];
  }

  // ---------------------------------------------------------------- the draw code ($7f00)
  scanLineCode() {
    const m = this.m; const mem = m.mem;
    const p = this.preparePointers();                                  // jsr (ppiss)
    const save = [p[0], p[1], p[2], p[3], p[4], p[5]];
    save.forEach((v, i) => m.wl(0x8790 + 4 * i, v));                  // save0..save5
    // registers as the code finds them: d0-d4/d6 the pointers, d5 the tree's, d7 the mask
    const R = new Int32Array(8);
    R[0] = p[0]; R[1] = p[1]; R[2] = p[2]; R[3] = p[3]; R[4] = p[4]; R[6] = p[5];
    R[5] = (0x000f0000 | u16(this.treeD5)) | 0; R[7] = this.s.checkerMask;
    for (let li = this.list; ; li += 2) {
      const st = w16(m.rw(li)); if (st === 0) break;
      // a[0..3], a[5], a[6]: the six sources (a4 is where the line goes)
      const a = [save[0], save[1], save[2], save[3], 0, save[4], save[5]];
      const a4 = m.rl(st + 2);
      // the mask's jump-table entry: `lea $50(An),An` for each inverted source, then jmp $7f30
      let pc = GEN_OFFSET + st + 8;
      for (;;) {
        const op = u16(m.rw(pc));
        if (op === 0x4ef8) break;
        const n = (op - 0x41e8) / 0x201;
        if (!Number.isInteger(n) || n < 0 || n > 6 || n === 4) throw new Error(`checker: jump table op ${op.toString(16)} at ${pc.toString(16)}`);
        a[n] = (a[n] + w16(m.rw(pc + 2))) | 0; pc += 4;
      }
      let a5 = a[5]; let a6 = a[6];
      for (let k = 0; k < 10; k++) {
        R[3] = m.rl(a[3]); a[3] += 4;
        if (R[3] === 0) {
          R[3] = -1; R[7] = -1; R[0] = lo(R[0], m.rw(a5)); R[4] = lo(R[4], m.rw(a5 + 2)); a5 += 4;
          a[0] += 4; a[1] += 4; a[2] += 4; a6 += 4;
        } else {
          R[0] = m.rl(a[0]) & R[3]; a[0] += 4; R[7] = m.rl(a5); a5 += 4; R[0] |= R[7];
          R[1] = m.rl(a[1]); a[1] += 4; R[2] = m.rl(a[2]); a[2] += 4; R[1] &= R[2];
          R[6] = m.rl(a6); a6 += 4; R[1] |= R[6];
          R[2] = ~R[2] | R[6]; R[3] = ~R[3] | R[7];
          R[4] = lo(R[4], R[0]); R[5] = lo(R[5], R[1]); R[6] = lo(R[6], R[2]); R[7] = lo(R[7], R[3]);
          R[0] = swap(R[0]); R[1] = swap(R[1]); R[2] = swap(R[2]); R[3] = swap(R[3]);
        }
        for (let i = 0; i < 8; i++) m.ww(a4 + 16 * k + 2 * i, R[i]);
      }
    }
  }
  copyUniqueLinesNew2() {
    const m = this.m; const mem = m.mem;
    for (let li = this.list; ; li += 2) {
      const st = w16(m.rw(li)); if (st === 0) break;
      const end = w16(m.rw(st));
      for (const col of [120, 80, 40, 0]) {
        const first = m.rl(st + 2) + col; const line = mem.slice(first, first + 40);
        for (let e = st + 2; ; e += 6) {
          const a6 = m.rl(e); const k = 200 - w16(m.rw(e + 4)) / 6;
          for (let y = k - 1; y >= 0; y--) mem.set(line, a6 + y * 160 + col);
          if (u16(e + 6) === u16(end)) break;
        }
      }
    }
  }

  fixPalette() {
    const m = this.m; const c = (k) => m.rw(this.p.sizePal + (this.size(k) >>> 2));
    const P = m.palette;
    P[1] = c(0); P[2] = P[3] = c(1); P[4] = P[5] = c(2); P[6] = P[7] = c(5);
    P[8] = P[10] = P[12] = P[14] = c(3); P[9] = P[11] = P[13] = P[15] = c(4);
  }
  doColors() {
    const s = this.s; const P = this.m.palette;
    if (--s.waiterrr < 0) {
      s.localOff = this.offList[s.offListOff >> 1];
      s.offListOff -= 2;
      if (s.offListOff < 0) { s.waiterrr = 34; s.offListOff = 26; }    // CHECKER_FLASH_INTERVAL_VBL: motus.s
    }
    const i = (512 - w16(s.colorOffSet) + s.localOff) >> 1; const c = this.colors;
    P[1] = c[i]; P[2] = c[i + 1]; P[3] = c[i + 1]; P[4] = P[5] = c[i + 2]; P[6] = P[7] = c[i + 3];
    P[8] = P[10] = P[12] = P[14] = c[i + 4]; P[9] = P[11] = P[13] = P[15] = c[i + 5];
  }

  // ---------------------------------------------------------------- checker_vbl
  vbl(frame) {
    const m = this.m; const s = this.s;
    s.vblvar++; s.c466++; s.effect--;
    frame.borders = 'closed';
    frame.at(29 + 1, (p) => { p[0] = 0x111; });                       // timer_b_open_curtain_check
    frame.at(29 + 200, (p) => { p[0] = 0; });                         // timer_b_close_curtain_stable (motus.s)
    m.setBase(m.screenpointer); m.swapscreens();
    m.palette[0] = 0;
    if (--s.fixPaletteTimes > 0) this.fixPalette(); else this.doColors();
    if (s.doAnim !== 0) {
      m.palette[1] = this.deadLineCols[s.deadLineOff >> 1];
      if (--s.deadLineWaiter < 0) { s.deadLineWaiter = 1; s.deadLineOff -= 2; if (s.deadLineOff < 0) s.deadLineOff = 0; }
    }
    if (s.fadeStep > 0) {
      for (let k = 1; k < 16; k++) {
        let d0 = m.readColor(k) & 0x777;
        for (let i = 0; i <= s.fadeStep; i++) d0 = u16(m.rw(this.p.fade + 2 * d0));
        m.palette[k] = d0;
      }
    }
    m.musicTick();
    // resetDrawListStructNew
    for (let i = 0; i < 50; i++) { const st = w16(m.rw(this.list + 2 * i)); if (st === 0) break; m.ww(st, 0); }
    this.doSizeStuff();
    this.preparePointers();
    this.populate();
    this.scanLineCode();
    this.copyUniqueLinesNew2();
    if (s.doAnim !== 0 && --s.animdelay < 0) this.deadlines.displayPic1bpl();
    if (--s.fadeWaiter < 0) {
      s.fadeWaiter = 4;                                                // CHECKER_FADEOUT_VBLSKIP_PER_STEP: motus.s
      if (++s.fadeStep > 7) s.fadeStep = 7;
      if (--s.fadeWaiter2 < 0) { s.fadeWaiter = 32000; s.fadeStep = 0; }
    }
  }
}
