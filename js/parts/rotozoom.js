// rotozoom.js — part 5c "C2P ROTOZOOM": the plasma's three bars slide out to the left (pre-shifted
// copies), three rotozoom bars grow in from the right 4 pixels at a time, the gaps between them
// close, and the panel comes in. Port of c2protoz.s as the demo assembles it (STANDALONE = 1:
// the plasma's saved bars as the source, flash3pal, the stable curtain of motus.s).
//
// The c2p is self-modifying code: per frame do0/do4/do8/do12 (and, full-screen, the generated
// rotosmc code) write the texture offsets of one texel row into the displacement words of a c2p
// loop, and fixRotoSMC plants a jmp after the blocks a bar has grown to. The port keeps those
// displacements as data (#texels) and runs the loop each variant assembles to (#bar).
//
// Rendered in the main line, an iteration each time $466 reaches 2. When its base write and its
// beam-racing routines ran is OBSERVED per iteration (pacing-data.js): moveRotoBars changes the
// bars' palettes, which the timers read mid-frame; drawPictureRoto writes the displayed screen.
import { TOP_NORMAL } from '../st/display.js';
import { DATA_ADDR } from '../data-index.js';
import { RACE } from '../race-data.js';

const w16 = (v) => (v << 16) >> 16;
const u16 = (v) => v & 0xffff;
const muls = (a, b) => Math.imul(w16(a), w16(b));
const ror8 = (x) => ((x >>> 8) | (x << 24)) | 0;
const swap = (x) => ((x >>> 16) | (x << 16)) | 0;
const lo = (x, w) => ((x & ~0xffff) | u16(w)) | 0;                    // move.w into a long register

// EVIDENCE: motus.show [PROVEN]
export class Rotozoom {
  constructor(m, { sabotage = '' } = {}) {
    this.m = m; const D = m.data; const w = (l) => D.word(l);
    this.sin = D.words('sine_tbl3');
    this.fade = D.words('fadeToTransitionTable');
    this.barPal = [D.words('moveBarPal'), D.words('moveBarPal2'), D.words('moveBarPal3')];
    this.tabFull = D.words('open_lower_border4 .tabFull'); this.tab = D.words('open_lower_border4 .tab');
    const longs = (name, from = 0) => { const b = D.u8(name, from); const out = []; for (let i = 0; i + 4 <= b.length; i += 4) out.push((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]); return out; };
    this.masks = longs('clearLinesHorizontal .masks');
    const byAddr = new Map(Object.entries(DATA_ADDR).map(([k, v]) => [v, k]));
    this.routList = longs('rotoRoutList', -52).map((a) => byAddr.get(a) ?? null);
    this.routListTab = Int16Array.from(D.words('removePanelLamelsRotozoom .routListTab'));
    this.s = {
      frameCounter: w('_frameCounter'), fadeOff: w('fadeTransitionOff'), fadeww: w('rotozoom_vbl .fadeww'), remove: w('rotozoom_vbl .remove'),
      tbOff: w('open_lower_border4 .off'), tboc3framewait: 0, tbwait: 0, effect: 0, c466: 0,
      scrubOff: w('scrubLowerPart .off'),
      clWaiter: w('clearLinesHorizontal .waiter'), maskOffset: w('clearLinesHorizontal .maskOffset'), skipNumber: w('clearLinesHorizontal .skipNumber'),
      pbList: [w('movePlasmaBars .routListOff1'), w('movePlasmaBars .routListOff2'), w('movePlasmaBars .routListOff3')],
      pbBlock: [w('movePlasmaBars .blockOff1'), w('movePlasmaBars .blockOff2'), w('movePlasmaBars .blockOff3')],
      pbWait: [w('movePlasmaBars .wait1'), w('movePlasmaBars .wait2'), w('movePlasmaBars .wait3')], stopWaiter: w('movePlasmaBars .stopWaiter'),
      done: [w('moveRotoBars .roto1done'), w('moveRotoBars .roto2done'), w('moveRotoBars .roto3done')],
      waiter: [w('rotobar1waiter'), w('rotobar2waiter'), w('rotobar3waiter')], rotobarsdone: w('rotobarsdone'),
      palOff: [w('moveBarsPalOff'), w('moveBarsPalOff2'), w('moveBarsPalOff3')],
      loopOff: [w('c2pLoopOff'), w('c2pLoopOff2'), w('c2pLoopOff3')], blockOff: [w('c2pBlockOff'), w('c2pBlockOff2'), w('c2pBlockOff3')],
      dpWaiter: w('drawPictureRoto .waiter'), dpEven: w('drawPictureRoto .even'), drawOff: w('drawOffRoto'),
      flip: w('removePanelLamelsRotozoom .flip'), first: w('doC2P2 .first'),
    };
    this.on = { movePlasmaBars: true, scrubLowerPart: true, clearLinesHorizontal: true, moveRotoBars: true, drawPictureRoto: true, removePanel: true };
    this.saved = null; this.loopVals = { d1: 0, d4: 0, a1: 0, a2: 0 }; this.palRace = null;
    if (sabotage === 'rotozoom') this.s.frameCounter += 8;
  }

  // ---------------------------------------------------------------- init_rotozoom (VBL 5938)
  init() {
    const m = this.m; const P = (this.p = {}); const mem = m.mem;
    m.screenpointer = m.screen1; m.screenpointer2 = m.screen2;
    let d1 = m.screen2 + 0x9000 + 9216;
    P.dbl = d1; P.chunky = d1; d1 += 3500; P.smc = d1; d1 += 1586; P.ul3 = d1; d1 += 3360; P.update = d1;
    let d0 = m.screen2 + 0x10000; P.lookup = d0; d0 += 0x40000; P.text1 = d0; d0 += 0x20000; P.text2 = d0; d0 += 0x20000; P.panel4 = d0;
    // generateC2PLookupTable: 4 texels (4 bits each) -> one movep long of 8 pixels
    const T = [1, 2, 3, 4].map((k) => this.m.data.u8(`TAB${k}`)); const L = (b, i) => (b[4 * i] << 24) | (b[4 * i + 1] << 16) | (b[4 * i + 2] << 8) | b[4 * i + 3];
    let a4 = P.lookup;
    for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) { const d2 = (L(T[1], b) + L(T[0], a)) | 0; for (let c = 0; c < 16; c++) { const e = (L(T[2], c) + d2) | 0; for (let d = 0; d < 16; d++) { m.wl(a4, (L(T[3], d) + e) | 0); a4 += 4; } } }
    m.crank('texture', P.chunky);
    m.crank('panelroto', P.panel4);
    this.generateTextureTables();
    // generateDoubleScanlines and generateRotoCode: code; its bytes land in memory like any other
    const cp2 = this.m.data.u8('cp2'); let a = P.dbl;
    for (let i = 0; i < 96; i++) { mem.set(cp2, a); a += 24; }
    mem[a] = 0x4e; mem[a + 1] = 0x75;
    const smc = this.m.data.u8('smccode'); a = P.smc;
    for (let i = 0, d6 = 0; i < 24; i++, d6 += 24) {
      for (let j = 0; j < 4; j++) {
        mem.set(smc.subarray(0, 8), a); a += 8;
        if (j === 2) { mem[a] = 0x54; mem[a + 1] = 0x42; a += 2; }
        mem.set(smc.subarray(8, 10), a); m.ww(a + 2, d6 + 2 + 4 * j); a += 4;
        mem.set(smc.subarray(12, 16), a); a += 4;
      }
    }
    mem[a] = 0x4e; mem[a + 1] = 0x75;
    this.preShiftPlasmaBar();
    m.crank('ul3', P.ul3);
    this.rotozpal = Int16Array.from(this.m.data.words('flash3pal').subarray(0, 16));
    this.s.tbwait = 670;                                               // ROTO_UNDERLINE_WAIT: motus.s
    this.s.tboc3framewait = 180 - 6;
  }
  generateTextureTables() {
    const m = this.m; const P = this.p; let a0 = P.chunky; let a1 = P.text1; let a3 = a1 + 0x10000; let a2 = P.text2; let a4 = a2 + 0x10000;
    for (let i = 0; i < 2048; i++) {
      for (let k = 0; k < 8; k++) {
        let d0 = u16(m.mem[a0++] << 6);
        m.ww(a2 + 4 * k + 2, d0); m.ww(a4 + 4 * k + 2, d0);
        d0 = u16(d0 << 4);
        m.ww(a2 + 4 * k, d0); m.ww(a4 + 4 * k, d0);
        const v = ((d0 << 4) + P.lookup) | 0; m.wl(a1, v); m.wl(a3, v); a1 += 4; a3 += 4;
      }
      a2 += 32; a4 += 32;
    }
  }
  preShiftPlasmaBar() {
    const m = this.m;
    this.plasmaBarList = [m.screen1 + 32000, m.screen1 + 32000 + 9216, m.screen1 + 32000 + 2 * 9216, m.screen2 + 32000];
    for (let k = 0; k < 3; k++) this.doShift(this.plasmaBarList[k], this.plasmaBarList[k + 1]);
  }
  // doShift: every 96-byte row, each plane 4 pixels to the left
  doShift(src, dst) {
    const m = this.m;
    for (let plane = 0; plane < 4; plane++) for (let r = 0; r < 96; r++) {
      const a0 = src + 2 * plane + r * 96; const a1 = dst + 2 * plane + r * 96;
      for (let i = 0; i < 12; i++) { const cur = m.rw(a0 + 8 * i) & 0xffff; const nxt = i < 11 ? m.rw(a0 + 8 * i + 8) & 0xffff : 0; m.ww(a1 + 8 * i, (cur << 4) | (nxt >>> 12)); }
    }
  }
  // install rotozoom_vbl (VBL 5984, after one VBL's wait)
  start() { this.s.effect = 899; this.s.c466 = 0; this.m.vblHandler = (f) => this.vbl(f); }    // ROTO_EFFECT_VBL: motus.s

  // ---------------------------------------------------------------- the main loop, one pass
  firstHalf() {
    const s = this.s;
    if (this.on.movePlasmaBars) this.movePlasmaBars();
    if (!this.on.movePlasmaBars && this.on.scrubLowerPart) this.scrubLowerPart();
    this.doRotoZoom();
    if (s.rotobarsdone !== 0) {
      this.barsPhase = true;
      this.doC2P(0); this.doC2P(1); this.doC2P(2);
      if (this.on.clearLinesHorizontal) this.clearLinesHorizontal();
      this.doubleLines();
      return (cyc) => { if (this.on.moveRotoBars) this.moveRotoBars(cyc); };
    }
    this.barsPhase = false;
    const m = this.m; const race = RACE.rotozoom[m.vbl];               // OBSERVED: rendering into the screen on display
    if (race) m.raceBegin();
    this.doC2PFast();
    if (this.on.clearLinesHorizontal) this.clearLinesHorizontal();
    this.doubleLines();
    // c2p row r is bitmap row 5 + 2r; its 16-pixel block 8 + i gets its even bytes after 2i + 1
    // halves of 92 cycles each and its odd bytes after 2i + 2 (68000 timings: the 2288 cycles the trace shows a row take are 24 x 92 + 80);
    // clearLinesHorizontal and doubleLines come after the c2p's last row
    if (race) {
      m.raceEnd((y, b, i) => {                                          // movep: even bytes, then odd
        const r = (y - 5) / 2;
        return Number.isInteger(r) && r >= 0 && r < 96 && b >= 8 ? race[r] + 92 * (2 * (b - 8) + (i & 1) + 1) - 12 + 4 * (i >> 1) : race[95] + 2288;
      });
    }
    return (cyc) => { if (this.on.drawPictureRoto) this.drawPictureRoto(cyc); };
  }
  endPass() {
    const m = this.m; m.setBase(m.screenpointer2); m.swapscreens();
    return this.s.effect < 0;                                          // tst.w effect_vbl_counter; blt .next
  }

  doRotoZoom() {
    const s = this.s; const sin = (o) => this.sin[o >> 1];
    let d0 = u16(s.frameCounter - 8); s.frameCounter = d0;
    const M = 4094; let d6 = d0;
    let d1 = d0 & M; let d2 = u16(sin(d1)); let d3 = u16(sin(d1));
    d3 = u16(d3 * 4); d1 = d3; d3 = u16(d3 * 2); d3 = u16(d3 + d1);
    d2 = u16(d2 * 4); d1 = d2; d2 = u16(d2 * 2); d2 = u16(d2 + d1); d2 = u16(d2 + 0x800);
    const center = [d2, d3];
    d0 = u16(d0 * 3) & M;
    d1 = u16(sin(1024 + d0)); d0 = u16(sin(d0));
    d2 = u16(-d1); d3 = d0; let d4 = d0; let d5 = d1;
    d6 = u16(d6 * 8) & M; d6 = u16(sin(1024 + d6)); d6 = u16(w16(d6) >> 6); d6 = u16(d6 + 0x380);
    d2 = muls(d6, d2); d3 = muls(d6, d3); d4 = muls(d6, d4); d5 = muls(d6, d5);
    d3 = (d3 * 2) | 0; d5 = (d5 * 2) | 0;
    d2 = swap(d2); d3 = swap(d3); d4 = swap(d4); d5 = swap(d5);
    d6 = w16(center[0]); let d7 = w16(center[1]);
    d6 = lo(d6, w16(d6) >> 1);
    d0 = d2; d1 = d3; const a4 = d4; const a5 = d5;
    d0 = muls(d0, 50); d1 = muls(d1, 50);
    d6 = (d6 + d0) | 0; d7 = (d7 + d1) | 0;
    d4 = muls(d4, 50); d5 = muls(d5, 50);
    d6 = (d6 - d4) | 0; d7 = (d7 - d5) | 0;
    d4 = a4; d5 = a5;
    d7 &= 0xffff; d7 = ror8(d7); this.vIntPos = u16(d7); d7 = lo(d7, d6); this.uvPos = d7 >>> 0;
    d3 &= 0xffff; d3 = ror8(d3); this.vIntInc = u16(d3); d3 = lo(d3, d2); this.uvInc = d3 >>> 0;
    d5 &= 0xffff; d5 = ror8(d5); d0 = lo(d0, d5); d5 = lo(d5, d4); d3 = d5; d4 = lo(d4, d0);
    // the texel offsets of one row, as do0..do12 and rotosmc write them into the c2p's displacements
    let u = this.uvPos; let v = this.vIntPos & 0xff; const T = (this.T = new Int32Array(100));
    for (let i = 0; i < 100; i++) {
      T[i] = u16((((u & 0xff00) | v) & 0x7ffe) * 2);
      const sum = u + (d3 >>> 0); const X = sum > 0xffffffff ? 1 : 0; u = sum >>> 0;
      v = (v + (d4 & 0xff) + X) & 0xff;
    }
    this.orgOffset = (((this.uvPos & 0xff00) | (this.vIntPos & 0xff)) & 0x7ffe);
  }
  // the c2p's per-row state, from Rotuv_pos / Rotv_int_pos (row 0: no offset)
  #rowStart() { return { d1: this.vIntPos & 0xff, d4: this.uvPos, a1: this.p.text1 + 0x10000, a2: this.p.text2 + 0x10000 }; }
  #step(st) {
    const sum = st.d4 + this.uvInc; const X = sum > 0xffffffff ? 1 : 0; st.d4 = sum >>> 0;
    st.d1 = (st.d1 + (this.vIntInc & 0xff) + X) & 0xff;
    const d0 = ((st.d4 & 0xff00) | st.d1) & 0x7ffe;
    const d5 = w16(u16(u16(this.orgOffset - d0) * 2));
    st.a1 = this.p.text1 + 0x10000 + d5; st.a2 = this.p.text2 + 0x10000 + d5;
  }
  // one half block (8 pixels, one movep.l); kind 'full' | 'pre4' | 'pre12'
  #half(st, d0row, a0, kind, t) {
    const m = this.m; const T = this.T; let d0;
    const addw = (x, a) => lo(x, x + m.rw(a)); const addb = (x, a) => ((x & ~0xff) | ((x + m.mem[a]) & 0xff)) | 0;
    if (kind === 'full') {
      d0 = m.rl(st.a1 + w16(T[t])); d0 = addw(d0, st.a2 + w16(T[t + 1])); d0 = addw(d0, st.a2 + w16(u16(T[t + 2] + 2))); d0 = addb(d0, st.a2 + w16(T[t + 3]));
    } else if (kind === 'pre4') {
      d0 = lo(d0row, m.rw(st.a2 + w16(u16(T[0] + 2)))); d0 = addb(d0, st.a2 + w16(T[1]));
    } else {
      d0 = d0row & 0xffff0000; d0 = addw(d0, st.a2 + w16(T[0])); d0 = addw(d0, st.a2 + w16(u16(T[1] + 2))); d0 = addb(d0, st.a2 + w16(T[2]));
    }
    const v = m.rl(d0 & 0xffffff);
    m.mem[a0] = v >>> 24; m.mem[a0 + 2] = v >>> 16; m.mem[a0 + 4] = v >>> 8; m.mem[a0 + 6] = v;
  }
  // the halves a bar's loop variant runs: [screen offset, kind, first texel]
  #layout(variant, k) {
    const out = []; const anchor = (base) => { for (let h = 0; h < 2 * k; h++) out.push([8 + 8 * (h >> 1) + (h & 1), 'full', base + 4 * h]); };
    if (variant === 0) { out.push([1, 'pre4', 0]); anchor(2); }              // c2ploop4
    else if (variant === 1) { out.push([1, 'full', 0]); anchor(4); }         // c2ploop8
    else if (variant === 2) { out.push([0, 'pre12', 0], [1, 'full', 3]); anchor(7); }   // c2ploop12
    else { out.push([0, 'full', 0], [1, 'full', 4]); anchor(8); }           // c2ploop0
    return out;
  }
  #rows(st, a0, n, halves, wantD0) {
    for (let r = 0; r < n; r++) {
      const d0row = wantD0 ? this.m.rl(st.a1) : 0;
      for (const [off, kind, t] of halves) this.#half(st, d0row, a0 + off, kind, t);
      a0 += 320; this.#step(st);
    }
  }
  doC2P(b) {
    const m = this.m; const s = this.s;
    if (s.waiter[b] >= 0) return;
    const variant = s.loopOff[b] >> 2; const k = s.blockOff[b] / 48;
    const screenOff = 88 - 8 * k;                                      // fixRotoSMC's c2pScreenOff
    const a0 = m.screenpointer2 + (5 + 64 * b) * 160 + 64 + screenOff;
    let st;
    if (b === 0) st = this.#rowStart();
    else if (b === 1 && s.waiter[0] >= 0) { st = this.#rowStart(); for (let i = 0; i < 32; i++) this.#step(st); }   // doC2P2 .first
    else st = { ...this.loopVals };
    this.#rows(st, a0, 32, this.#layout(variant, k), true);
    this.loopVals = st;
    if (variant === 0 || variant === 2) {                              // c2ploop4/12: mask the first block
      const mask = variant === 0 ? 0x000f000f : 0x0fff0fff;
      for (let y = 0; y < 32; y++) { const a = a0 + y * 320; m.wl(a, m.rl(a) & mask); m.wl(a + 4, m.rl(a + 4) & mask); }
    }
  }
  doC2PFast() {
    const halves = []; for (let h = 0; h < 24; h++) halves.push([8 * (h >> 1) + (h & 1), 'full', 4 * h]);
    this.#rows(this.#rowStart(), this.m.screenpointer2 + 64 + 5 * 160, 96, halves, false);
  }
  doubleLines() {
    const mem = this.m.mem; let a6 = this.m.screenpointer2 + 5 * 160 + 64;
    for (let r = 0; r < 96; r++) { mem.copyWithin(a6 + 160, a6, a6 + 96); a6 += 320; }
  }

  moveRotoBars(cyc) {
    const m = this.m; const s = this.s; const before = [...s.palOff];
    for (let b = 0; b < 3; b++) {
      if (s.done[b] === 0) continue;
      if (--s.waiter[b] >= 0) continue;
      s.loopOff[b] += 4;
      if (s.loopOff[b] !== 16) continue;
      s.loopOff[b] = 0; s.blockOff[b] += 48;
      s.palOff[b] -= 32; if (s.palOff[b] < 0) s.palOff[b] = 0;
      if (s.blockOff[b] !== 12 * 48) continue;
      s.blockOff[b] = 11 * 48; s.loopOff[b] = 12; s.done[b] = 0;
    }
    // the timers read moveBarsPalOff mid-frame: lines before this one saw the old offsets
    if (before.some((v, i) => v !== s.palOff[i])) this.palRace = { vbl: m.vbl, line: cyc >> 9, old: before };
    if (s.done[0] + s.done[1] + s.done[2] !== 0) return;
    this.on.moveRotoBars = false; s.rotobarsdone = 0;
    // movem.l $ffff8240,d0-d7: the registers as the bars' timers left them by this line (OBSERVED
    // cycle): the handler's palette, then each band (and the closing colour 0) the beam has passed
    const regs = Array.from(m.palette); const line = cyc >> 9;
    [[1, 0], [67, 1], [135, 2]].forEach(([row, k]) => {
      if (29 + row + 34 >= line) return;
      if (k === 0) regs[0] = 0x111;
      for (let i = 1; i < 16; i++) regs[i] = this.barPal[k][(before[k] >> 1) + i];
    });
    if (29 + 200 + 34 < line) regs[0] = 0;
    for (let k = 0; k < 16; k++) this.rotozpal[k] = m.readColor(k, regs[k]);
    this.rotozpal[0] = 0;
  }

  copyPlasmaBars(a0, a1, d0) {
    const mem = this.m.mem; let a2 = a0 + 160; const k = d0 >> 3;
    for (let r = 0; r < 32; r++) {
      a1 += w16(d0);
      for (let i = k; i < 12; i++) { mem.copyWithin(a0, a1, a1 + 8); mem.copyWithin(a2, a1, a1 + 8); a0 += 8; a2 += 8; a1 += 8; }
      mem.fill(0, a0, a0 + 8); mem.fill(0, a2, a2 + 8); a0 += 8; a2 += 8;
      a0 += w16(d0) + 320 - 96 - 8; a2 += w16(d0) + 320 - 96 - 8;
    }
  }
  movePlasmaBars() {
    const m = this.m; const s = this.s;
    for (let b = 0; b < 3; b++) this.copyPlasmaBars(m.screenpointer2 + (5 + 64 * b) * 160, this.plasmaBarList[s.pbList[b] >> 2] + b * 32 * 8 * 12, s.pbBlock[b]);
    for (let b = 0; b < 3; b++) {
      if (--s.pbWait[b] >= 0) continue;
      s.pbList[b] += 4;
      if (s.pbList[b] !== 16) continue;
      s.pbList[b] = 0; s.pbBlock[b] += 8;
      if (s.pbBlock[b] <= 11 * 8) continue;
      if (b < 2) s.pbWait[b] = 32000; else s.stopWaiter = 3;
    }
    if (--s.stopWaiter < 0) this.on.movePlasmaBars = false;
  }
  scrubLowerPart() {
    const m = this.m; const s = this.s; const mem = m.mem;
    const a0 = m.screenpointer + 200 * 160; const a1 = m.screenpointer2 + 200 * 160;
    if (s.scrubOff === 0) {
      mem.fill(0, a0, a0 + 224); mem.fill(0, a1, a1 + 224);
      mem.copyWithin(a0 + 224, this.p.ul3, this.p.ul3 + 3360); mem.copyWithin(a1 + 224, this.p.ul3, this.p.ul3 + 3360);
      s.scrubOff += 22 * 160; return;
    }
    const o = w16(s.scrubOff); mem.fill(0, a0 + o, a0 + o + 1440); mem.fill(0, a1 + o, a1 + o + 1440);
    s.scrubOff += 9 * 160;
    if (s.scrubOff > 63 * 160) this.on.scrubLowerPart = false;
  }
  clearLinesHorizontal() {
    const m = this.m; const s = this.s;
    let a0 = m.screenpointer2 + 65 * 160 + 64; let a1 = a0 + 320; let a2 = a1 + 66 * 160 + 96; let a3 = a2 + 320;
    const n = Math.min(s.skipNumber, 12);
    for (let i = 0; i < n; i++) { m.mem.fill(0, a0, a0 + 8); m.mem.fill(0, a1, a1 + 8); a0 += 8; a1 += 8; a2 -= 8; a3 -= 8; m.mem.fill(0, a2, a2 + 8); m.mem.fill(0, a3, a3 + 8); }
    const d0 = this.masks[s.maskOffset >> 2]; const d1 = this.masks[(s.maskOffset >> 2) + 1];
    const and = (a, v) => m.wl(a, m.rl(a) & v);
    and(a0, d0); and(a0 + 4, d0); and(a1, d0); and(a1 + 4, d0);
    and(a2 - 4, d1); and(a2 - 8, d1); and(a3 - 4, d1); and(a3 - 8, d1);
    if (s.rotobarsdone !== 0) return;
    if (--s.clWaiter >= 0) return;
    s.maskOffset -= 8; if (s.maskOffset >= 0) return;
    s.maskOffset = 3 * 8;
    if (--s.skipNumber >= 0) return;
    s.skipNumber = 0; this.on.clearLinesHorizontal = false;
  }
  // drawPictureRoto: 6 lines of the panel into both screens, every other 6; it runs while the
  // beam is on the displayed one (OBSERVED entry cycle): lines the beam has passed show next frame
  drawPictureRoto(cyc) {
    const m = this.m; const s = this.s;
    if (--s.dpWaiter > 0) return;
    const d0 = u16(s.drawOff); const y0 = (d0 / 160) | 0;
    let a0 = this.p.panel4 + w16(y0 << 6);
    m.raceBegin();
    for (let j = 0; j < 6; j++) {
      const o = d0 + j * 160;
      for (const scr of [m.screenpointer, m.screenpointer2]) m.mem.copyWithin(scr + o, a0, a0 + 64);
      a0 += 64;
    }
    // when each block was written: 68000 timings from the OBSERVED entry cycle — ~322 cycles to
    // the first movem (divs taken as 140), then per 32 bytes a movem read (76) and two writes (76
    // each), 8 cycles a long. HYPOTHESIS: the divs and wait states; the frames gate it.
    const scrOf = m.latched === m.screenpointer ? 76 : 152;
    m.raceEnd((y, b) => {
      const j = y - y0; if (j < 0 || j > 5 || b > 7) return null;
      return cyc + 322 + 228 * (2 * j + (b >> 2)) + scrOf + 8 + 16 * (b & 3);
    });
    if (s.dpEven >= 0) {
      s.drawOff = w16(s.drawOff + 160 * 12);
      if (s.drawOff > 160 * 200) { s.dpEven = -s.dpEven; s.drawOff = 160 * 186; }
    } else {
      s.drawOff = w16(s.drawOff - 160 * 12);
      if (s.drawOff < 0) this.on.drawPictureRoto = false;
    }
  }

  removePanelLamelsRotozoom() {
    const m = this.m; const s = this.s; const T = this.routListTab;
    let a6 = (s.flip < 0 ? m.screen1 : m.screen2) + 4 * 160;
    const rows = { 'removePanelLamelsRotozoom .clear1': [6, 7], 'removePanelLamelsRotozoom .clear2': [4, 5, 8, 9], 'removePanelLamelsRotozoom .clear3': [2, 3, 10, 11], 'removePanelLamelsRotozoom .clear4': [0, 1, 12, 13] };
    for (let k = 0; k < 14; k++) {
      if (s.flip < 0) T[k] = w16(T[k] - 4);
      const name = this.routList[13 + (w16(T[k]) >> 2)];
      if (name === 'removePanelLamelsRotozoom .noClear2') this.on.removePanel = false;
      else if (rows[name]) for (const r of rows[name]) m.mem.fill(0, a6 + r * 160, a6 + r * 160 + 64);
      else if (name !== 'removePanelLamelsRotozoom .noClear') throw new Error(`rotozoom: routList ${name}`);
      a6 += 160 * 14;
    }
    s.flip = -s.flip;
  }

  // ---------------------------------------------------------------- rotozoom_vbl
  vbl(frame) {
    const m = this.m; const s = this.s; const vbl = m.vbl;
    s.c466++; s.effect--;
    m.palette[0] = 0;
    const at = (row, fn) => frame.at(29 + row, fn);
    frame.borders = 'closed';
    if (--s.tbwait < 0) {
      frame.borders = 'bottom';
      at(1, (p) => { p[0] = 0x111; });                                 // tboc3
      at(200, (p) => {                                                 // open_lower_border4
        p[0] = 0;
        const row = this.tab[s.tbOff >> 1] >> 1;
        for (let i = 0; i < 15; i++) p[1 + i] = this.tabFull[row + i];
        if (s.tbOff === 30 * 2 && --s.tboc3framewait >= 0) return;
        s.tbOff -= 2;
        if (s.tbOff < 0) { s.tbwait = 32000; s.tbOff = 65 * 2; }
      });
    } else if (!this.on.movePlasmaBars) {
      at(1, (p) => { p[0] = m.curtainCol; }); at(200, (p) => { p[0] = 0; });   // the stable curtain (motus.s)
    } else {
      // timer_b_open_curtain_stable_horbars, _horbars2/3_rotoz: each bar's palette
      const band = (k, row) => (p) => {
        if (k === 0) p[0] = 0x111;
        const r = this.palRace; const off = r && r.vbl === vbl && row + 29 + 34 <= r.line ? r.old[k] : s.palOff[k];
        for (let i = 1; i < 16; i++) p[i] = this.barPal[k][(off >> 1) + i];
      };
      at(1, band(0, 1)); at(67, band(1, 67)); at(135, band(2, 135));
      at(200, (p) => { p[0] = 0; });
    }
    for (let i = 0; i < 16; i++) m.palette[i] = this.rotozpal[i];
    if (--s.fadeww < 0) {
      for (let i = 0; i < 16; i++) m.palette[i] = this.fade[(s.fadeOff >> 1) + i];
      s.fadeOff -= 32; if (s.fadeOff < 0) s.fadeOff = 0;
    }
    if (--s.remove < 0 && this.on.removePanel) this.removePanelLamelsRotozoom();
    m.musicTick();
  }
}
