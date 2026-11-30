// tapelint.js — part 9b "TAPE LINT" (tapelint2.s, STANDALONE = 1, PREPTAPE = 1, KALMS = 1,
// motus.s's TAPE* constants): the SMFX logo's outline drawn as lines frame by frame (packed
// line data, the Bellman line drawer), the tape moving in, the ST FOREVER underline in the
// opened lower border, then the tape rolled out sideways.
//
// The line drawer's unrolled step lists (bellman_init_line) are code; the port runs what each
// list's steps do — a DDA with a 16-bit accumulator and the slope from an 8 x 8 div table —
// for as many steps as the patched rts leaves. The div table and the two pointers after it (a
// longer line indexes past it) are in memory at their run-time address.
//
// The first two frames of lines are drawn in the main line, a call per frame, into screens
// while they are on display (OBSERVED: each call's entry, trace-pc lintin); a write's time is
// interpolated over the call by its order (HYPOTHESIS: a constant cost per pixel).
import { DATA_ADDR } from '../data-index.js';

const sw = (v) => (v << 16) >> 16;
const u16 = (v) => v & 0xffff;
const ror = (v) => u16((v >>> 1) | ((v & 1) << 15));
// divu.w; by zero or on overflow the destination is left as it was
const divu = (d, s) => { s &= 0xffff; if (s === 0) return d; const n = d >>> 0; const q = Math.floor(n / s); if (q > 0xffff) return d; return (((n - q * s) << 16) | q) | 0; };

// EVIDENCE: motus.show [PROVEN]
export class Tapelint {
  constructor(m, tapetext, { sabotage = '' } = {}) {
    this.m = m; this.tapetext = tapetext; this.sabotage = sabotage;
    this.on = { fixbug: true };
  }
  // ---------------------------------------------------------------- init_tapelint2 (VBL 11346)
  init() {
    const m = this.m; const D = m.data; const P = (this.p = {}); const w = (l) => D.word(l);
    m.screenpointer = m.screen1; m.screenpointer2 = m.screen2;
    let d0 = m.screen2 + 0x10000;
    P.unpacked = d0; d0 += 83602; P.lineData = d0; d0 += 166102;
    d0 += 2802 * 2 + 3842 * 2 + 3202 * 2;                                // the six step lists (code)
    P.clearLeft = d0; d0 += 3000; P.clearRight = d0; d0 += 3000; d0 += 2560;
    P.posTable = d0; d0 += 2560; P.stForever = d0;
    P.pic = this.tapetext.p.pic;
    this.tapePal = D.words('tapePal'); this.newpal = D.words('newpalFade'); this.tab = D.words('timer_b_open_lower_stable_lint .tab');
    this.posList = D.words('tapePositionList');
    this.tl = [1, 2, 3, 4, 5, 1, 2, 3, 4, 5].map((k) => D.u8(`tl${k}buff`));
    this.s = {
      c466: 0, vblcount: 0, effect: 650 + 14,                          // TAPELINT_EFFECT_FRAMES: motus.s
      palOff: w('tapePalOff'), palWaiter: w('tapePalWaiter'), newPalOff: w('newPalOff'), partWaiter: w('timer_b_tapelintpart .waiter'),
      openLower: w('lint_open_lower'), fadeSpeed: w('timer_b_open_lower_stable_lint .colorFadeSpeed'), lowWaiter: w('timer_b_open_lower_stable_lint .waiter'),
      colorHold: w('timer_b_open_lower_stable_lint .colorHold'), lowOff: w('timer_b_open_lower_stable_lint .off'),
      first: w('tapeline2_vbl .first'), waiter: w('tapeline2_vbl .waiter'), holdit: w('tapeline2_vbl .holdit'), counter: w('tapelintCounter'),
      fixTt: w('fixbugtape .tt'), moveOff: w('doTapeMove .off'), moveWww: w('doTapeMove .www'), moveTimes: w('doTapeMove .times'),
      position: w('tapePosition'), posOff: w('tapePositionListOff'), clearStuff: w('moveTapeOut .clearStuff'), lintWww: w('doLintEffect .www'),
      framePointer: 0,
    };
    if (this.sabotage === 'tapelint') this.s.lowOff -= 32;
    m.vblHandler = (f) => this.wvbl(f);
  }
  // after wait_for_vbl (11347): the palette, the tape into both screens (copyTape: its first
  // instruction writes the base; the two calls OBSERVED at cycles 6460 and 68704)
  init2() {
    const m = this.m;
    m.later((p) => { for (let i = 1; i < 16; i++) p[i] = this.tapePal[3 * 16 + i]; });
    this.copyTape(m.screenpointer, 6460);
    this.copyTape(m.screenpointer2, 68704);
  }
  // 11349 .. 11385: the line data (depacked, then copyStuff), the tables, tapeline2_vbl, the
  // underline in rows 200..243 of both screens
  init3() {
    const m = this.m; const mem = m.mem; const P = this.p; const D = m.data;
    m.crank('linedatacrk', P.unpacked);
    // copyStuff: (x + 49, y) words per point, -1 after each frame, -1 -1 at the end
    let a0 = P.unpacked; let a1 = P.lineData;
    for (;;) {
      const x = mem[a0++];
      if (x !== 0) { m.ww(a1, x + 49); m.ww(a1 + 2, mem[a0++]); a1 += 4; continue; }
      if (mem[a0++] !== 0) throw new Error('tapelint: frame end without a 0 y');
      m.ww(a1, -1); a1 += 2;
      if (m.rw(a0) === 0) break;
    }
    m.wl(a1, -1); m.wl(a1 + 4, -1);
    this.s.framePointer = P.lineData;
    // initLineDivTable: (row << 16) / col for 8 x 8 (col 0: the division traps, d2 unchanged)
    const L = DATA_ADDR.lineDivTable;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) m.ww(L + 2 * (8 * r + c), u16(divu(r << 16, c)));
    m.wl(L + 128, P.clearLeft); m.wl(L + 132, P.clearRight);
    this.clearLists = { left: this.genClear(D.words('genClearCanvasLine .leftDefs')), right: this.genClear(D.words('genClearCanvasLine .rightDefs')) };
    this.genTapePositionTable();
  }
  // 11385: tapeline2_vbl, then the underline (depacked) into rows 200..243 of both screens
  init4() {
    const m = this.m; const mem = m.mem; const P = this.p;
    m.vblHandler = (f) => this.vbl(f);
    m.crank('stForever', P.stForever);
    let a2 = P.stForever + 128;
    for (const s of [m.screen1, m.screen2]) mem.copyWithin(s + 200 * 160, a2, a2 + 44 * 160);
    for (const s of [m.screen1, m.screen2]) mem.fill(0, s + 244 * 160, s + 250 * 160);
    this.s.vblcount = 0;
  }
  genClear(defs) {
    const out = [];
    for (let i = 0; defs[i] >= 0; i += 3) { const [o, rows, words] = [u16(defs[i]), defs[i + 1], defs[i + 2]]; for (let r = 0; r < rows; r++) for (let k = 0; k < words; k++) out.push(o + 160 * r + 8 * k); }
    return out;
  }
  genTapePositionTable() {
    const m = this.m; let a0 = this.p.posTable - 2560;
    for (let g = 0, d0 = 80; g < 20; g++, d0 -= 4) for (let i = 0; i < 16; i++) { m.wl(a0, d0); m.wl(a0 + 4, i * 107 * 12 * 8); a0 += 8; }
    for (let g = 0, d0 = 0; g < 20; g++, d0 += 8) for (let i = 0; i < 16; i++) { m.wl(a0, d0); m.wl(a0 + 4, i * 107 * 12 * 8); a0 += 8; }
  }
  // copyTape: rows 5..14 cleared, 15..121 the tape (96 bytes at x 40), 122..131 cleared, into
  // a1, from cycle `cyc` of this frame (68000 timings: a cleared row 298 cycles, a copied 506)
  copyTape(a1, cyc) {
    const m = this.m; const mem = m.mem; let a0 = this.p.pic;
    m.setBase(m.screenpointer2);
    const t0 = new Map();
    m.raceBegin();
    let t = cyc + 40; let row = a1 + 5 * 160;
    const line = (copy) => { for (let i = 0; i < (copy ? 96 : 88); i++) t0.set(row + 40 + i, t + (copy ? 20 : 12) * ((i >> 2) + 1)); t += copy ? 506 : 298; row += 160; };
    for (let r = 0; r < 10; r++) { mem.fill(0, row + 40, row + 128); line(false); }
    for (let r = 0; r < 107; r++) { mem.copyWithin(row + 40, a0, a0 + 96); a0 += 96; line(true); }
    for (let r = 0; r < 10; r++) { mem.fill(0, row + 40, row + 128); line(false); }
    m.raceEnd((y, b, i) => t0.get(m.latched + y * 160 + b * 8 + i) ?? null);
  }

  // ---------------------------------------------------------------- the handlers
  tapePalette() {
    const m = this.m; const s = this.s; const o = s.palOff >> 1;
    for (let i = 1; i < 16; i++) m.palette[i] = this.tapePal[o + i];
    if (--s.palWaiter < 0) { s.palWaiter = 2; s.palOff -= 32; if (s.palOff < 0) s.palOff = 0; }
  }
  // .wvbl (init_tapelint2's)
  wvbl(frame) {
    const m = this.m; const s = this.s;
    m.palette[0] = 0; s.c466++; s.vblcount++;
    frame.borders = 'closed';
    frame.at(29 + 1, (p) => { p[0] = m.curtainCol; }); frame.at(29 + 200, (p) => { p[0] = 0; });
    this.tapePalette();
    m.musicTick();
  }
  vbl(frame) {
    const m = this.m; const s = this.s; const at = (row, fn) => frame.at(29 + row, fn);
    s.c466++; m.palette[0] = 0; s.vblcount++; s.effect--;
    frame.borders = 'closed';
    if (s.newPalOff !== 0) {
      at(1, (p) => { p[0] = 0x777; });                                // timer_b_tapelint
      at(114, (p) => {                                                 // timer_b_tapelintpart
        const o = s.newPalOff >> 1; p[1] = this.newpal[o]; p[5] = this.newpal[o + 1]; p[15] = this.newpal[o + 2];
        if (--s.partWaiter >= 0) return;
        s.partWaiter = 3; s.newPalOff -= 6; if (s.newPalOff < 0) s.newPalOff = 0;
      });
      at(199, (p) => { p[0] = 0; });
    } else {
      if (--s.holdit < 0 && s.first === 0) { s.openLower = 0; s.first = -1; }
      const open = s.openLower === 0;                                  // read by the timer, after this
      at(1, (p) => { p[0] = 0x777; });                                // timer_b_open_curtain_stable_lint
      if (open) {
        frame.borders = 'bottom';
        at(200, (p) => {                                               // timer_b_open_lower_stable_lint
          p[0] = 0; const o = s.lowOff >> 1; for (let i = 1; i < 16; i++) p[i] = this.tab[o + i];
          if (--s.lowWaiter >= 0) return;
          if (s.lowOff === 7 * 32 && --s.colorHold >= 0) return;
          if (--s.fadeSpeed >= 0) return;
          s.fadeSpeed = 3; s.lowOff -= 32;
          if (s.lowOff < 0) { s.lowOff = 0; s.openLower = -1; }
        });
      } else at(200, (p) => { p[0] = 0; });
    }
    this.tapePalette();
    m.musicTick();
    if (--s.waiter < 0) {
      const a = m.screenpointer2 + 15 * 160;
      for (const o of (s.counter >= 120 ? this.clearLists.left : this.clearLists.right)) m.ww(a + o, 0);   // clearCanvasLine
      this.doLintEffect(a);
      if (this.on.fixbug) this.fixbugtape();
      this.doTapeMove();
      s.counter++;
    }
    m.setBase(m.screenpointer2); m.swapscreens();
  }
  // tapelint3_vbl: the tape rolled out
  vbl3(frame) {
    const m = this.m; const s = this.s;
    s.c466++; m.palette[0] = 0; s.vblcount++; s.effect--;
    frame.borders = 'closed';
    frame.at(29 + 1, (p) => { p[0] = m.openCurtainCol; }); frame.at(29 + 200, (p) => { p[0] = 0; });   // timer_b_open_curtain (motus.s)
    m.musicTick();
    this.moveTapeOut();
    m.setBase(m.screenpointer2); m.swapscreens();
  }

  // ---------------------------------------------------------------- the lines
  // doLintEffect: the current frame's lines; the first frame twice, then the next each call
  doLintEffect(a1) {
    const m = this.m; const s = this.s; let a6 = s.framePointer;
    if (sw(m.rw(a6 + 4)) < 0) { s.vblcount = 0; return; }
    do { this.line(a6, a1); a6 += 4; } while (sw(m.rw(a6 + 4)) >= 0);
    if (--s.lintWww >= 0) { s.vblcount = 0; return; }
    s.framePointer = a6 + 6;
  }
  plot(a1, d6) { const m = this.m; m.ww(a1, m.rw(a1) | d6); if (this.log) this.log.push(a1); }
  // bellman_draw_line from (x0, y0) at p to (x1, y1) at p + 4, from the left end
  line(p, base) {
    const m = this.m; const tab = DATA_ADDR.lineDivTable;
    let x0 = sw(m.rw(p)); let y0 = sw(m.rw(p + 2)); let x1 = sw(m.rw(p + 4)); let y1 = sw(m.rw(p + 6));
    let dx = sw(x0 - x1);
    if (dx === 0) {                                                    // vert: from the top
      let dy = sw(y0 - y1); let y = y1; if (dy < 0) { dy = -dy; y = y0; }
      let a1 = this.rowAddr(base, y) + ((x1 & 0xfff0) >> 1); const d6 = ror16(0x8000, x1 & 15);
      for (let i = 0; i <= dy; i++) { this.plot(a1, d6); a1 += 160; }
      return;
    }
    let x, y, dy;
    if (dx > 0) { x = x1; y = y1; dy = sw(y0 - y1); } else { dx = -dx; x = x0; y = y0; dy = sw(y1 - y0); }
    const up = dy < 0; if (up) dy = -dy;
    let a1 = this.rowAddr(base, y) + ((x & 0xfff0) >> 1); let d6 = ror16(0x8000, x & 15);
    const step = up ? -160 : 160;
    if (dy === dx) {                                                   // the 45 lists
      for (let i = 0; i <= dx; i++) { this.plot(a1, d6); a1 += step; d6 = ror(d6); if (((x + i) & 15) === 15) a1 += 8; }
      return;
    }
    let d5 = 0x8000;
    if (dy > dx) {                                                     // more_than_45: dy + 1 steps down (up) the list's end
      const d4 = u16(m.rw(tab + sw(2 * (8 * dx + dy))));
      for (let i = 0; i <= dy; i++) {
        this.plot(a1, d6); a1 += step;
        const sum = d5 + d4; d5 = u16(sum);
        if (sum > 0xffff) { const c = d6 & 1; d6 = ror(d6); if (c) a1 += 8; }
      }
      return;
    }
    const d4 = u16(m.rw(tab + sw(2 * (8 * dy + dx))));                 // less_than_45: dx + 1 steps
    for (let i = 0; i <= dx; i++) {
      this.plot(a1, d6); d6 = ror(d6);
      if (((x + i) & 15) === 15) a1 += 8;
      const sum = d5 + d4; d5 = u16(sum);
      if (sum > 0xffff) a1 += step;
    }
  }
  rowAddr(base, y) { if (y < 0 || y >= 200) throw new Error(`tapelint: line at row ${y}`); return base + 160 * y; }
  // the main line's first pass: four calls, one per frame from 11388 (OBSERVED), into the two
  // screens as they were when it began
  mainCall(a1, cyc, dur) {
    const m = this.m; this.log = [];
    m.raceBegin();
    this.doLintEffect(a1);
    const t = new Map(); this.log.forEach((a, k) => { const tk = cyc + (k + 1) * dur / this.log.length; t.set(a, tk); t.set(a + 1, tk); });
    this.log = null;
    m.raceEnd((y, b, i) => t.get(m.latched + y * 160 + b * 8 + i) ?? null);
  }

  fixbugtape() {
    const m = this.m; const s = this.s;
    if (--s.fixTt < 0) this.on.fixbug = false;
    const a0 = m.screenpointer2 + 115 * 160 + 72;
    m.ww(a0, m.rw(a0) & 0xfff0); m.ww(a0 + 8, m.rw(a0 + 8) & 0x3fff); m.ww(a0 + 160, m.rw(a0 + 160) & 0xfff0);
  }
  doTapeMove() {
    const m = this.m; const s = this.s;
    if (--s.moveTimes < 0) return;
    const buf = this.tl[s.moveOff >> 2]; let k = 0;
    for (let r = 0; r < 19; r++) for (let b = 0; b < 2; b++) { m.mem.set(buf.subarray(k, k + 8), m.screenpointer2 + (51 + r) * 160 + (11 + b) * 8); k += 8; }
    if (--s.moveWww < 0) { s.moveWww = 4; s.moveOff -= 4; if (s.moveOff < 0) s.moveOff = 16; }
  }
  moveTapeOut() {
    const m = this.m; const s = this.s; const mem = m.mem; const P = this.p;
    let a0 = P.pic; let a1 = m.screenpointer2 + 15 * 160;
    if (s.clearStuff !== 0) { for (let r = 0; r < 107; r++) { mem.fill(0, a1, a1 + 32); a1 += 160; } return; }
    const d = sw(s.position * 8); let a6 = P.posTable + d; let skip; let d5; let d6;
    if (d < 0) { skip = m.rl(a6); d6 = sw(skip * 2); d5 = d6; a0 += m.rl(a6 + 4); }
    else { a1 += m.rl(a6); a0 += m.rl(a6 + 4); d5 = 0; d6 = 0; skip = 0; }
    for (let r = 0; r < 107; r++) {
      a0 += d6;
      // jmp .here(pc,d0): skip d0 bytes of 24 two-byte move.l's (d0/2 longs), then 6 longs of 0
      const n = 24 - (skip >> 1);
      for (let i = 0; i < n; i++) { m.wl(a1, m.rl(a0)); a0 += 4; a1 += 4; }
      for (let i = 0; i < 6; i++) { m.wl(a1, 0); a1 += 4; }
      a1 += d5; a1 += 160 - 96 - 8 - 8 - 8;
    }
    s.position = this.posList[s.posOff >> 1];
    if (s.position === -192) { s.clearStuff = -1; return; }
    s.posOff += 2;
  }
}

function ror16(v, n) { for (let i = 0; i < n; i++) v = ror(v); return v; }
