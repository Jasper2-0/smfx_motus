// tapetext.js — part 9a "TAPE TEXT" (tapetext.s, STANDALONE = 1, PREPTAPETEXT = 1, OPT_A7 = 1,
// OPT_SMC = 0): a strip of tape with text on it zooms in and turns, a texture-mapped quad (two
// triangles, mapper.js) into a 128-wide canvas, c2p'd at 2 pixels a texel and every line doubled.
//
// Its precalc (precalcLocal: the pointers, the div tables) runs in the greetings' main loop.
// Rendered in the main line, one pass after another (~1.3 frames each): when each began and
// wrote its base is OBSERVED (pacing-data.js tapetext).
import { DATA_ADDR } from '../data-index.js';
import { initDivTable, initDivTablePivot, drawTriangle } from './mapper.js';

const sw = (v) => (v << 16) >> 16;
const u16 = (v) => v & 0xffff;
const swap = (x) => ((x >>> 16) | (x << 16)) | 0;
const muls = (a, b) => Math.imul(sw(a), sw(b));
const TABS = 0x606;                                                     // generateOptimizedTabs: lea $606,a0

// EVIDENCE: motus.show [PROVEN]
export class Tapetext {
  constructor(m, { sabotage = '' } = {}) {
    this.m = m; this.sabotage = sabotage; this.on = { pointers: true, divTables: true };
  }
  pointers() {
    if (!this.on.pointers) return;
    const m = this.m; const P = (this.p = {});
    P.tapeBuffer = m.screen1 + 0x8000;
    let d0 = m.screen2 + 0x10000; P.texture = d0; d0 += 0x11000; P.canvas = d0; d0 += 0x10000 - 0x1000;
    d0 += 0x60000; P.divtable = d0; d0 += 0x10000; P.pic = d0;
    this.on.pointers = false;
  }
  // init_greetings' .precalcLocal (OBSERVED: VBL 10031, the pivot table done by 10084)
  precalcLocal() {
    if (!this.on.divTables) return;
    this.pointers();
    initDivTable(this.m, this.p.divtable); initDivTablePivot(this.m, DATA_ADDR.divTablePivot);
    this.on.divTables = false;
  }

  // ---------------------------------------------------------------- init_tapetext (VBL 11184)
  init() {
    const m = this.m; const D = m.data; const P = this.p; const mem = m.mem;
    m.screenpointer = m.screen1; m.screenpointer2 = m.screen2;
    m.openCurtainCol = 0x777;
    m.crank('tapetextcrk', P.tapeBuffer);
    m.crank('tapecrk', P.pic);
    this.planarToChunky();
    this.generateOptimizedTabs();
    mem.set(D.u8('tapeGeometry'), DATA_ADDR.currentVertices_tape);
    mem.set(D.u8('myTable2'), DATA_ADDR.myTable2);
    this.clearCanvas();
    for (const s of [m.screen1, m.screen2]) mem.fill(0, s + 200 * 160, s + 240 * 160);
    this.pal = D.words('tapeTextPal'); this.zoom = D.words('myZoomTable'); this.sin = D.words('_sintable512');
    this.s = {
      X: 0, Y: 0, Z: 0, zoomOff: D.word('myZoomOffset'), skipZoom: D.word('calculateRotatedProjection .skipZoom'),
      palOff: D.word('tapeTextPalOff'), fadeC: D.word('tapetext_vbl .fadeC'), vblcount: 0, effect: 130 + 25, leave: 0, c466: 0,   // TAPETEXT_EFFECT_FRAMES: motus.s
    };
    if (this.sabotage === 'tapetext') this.s.zoomOff += 2;
    this.mapper = { texture: P.texture, divtable: P.divtable, pivot: DATA_ADDR.divTablePivot, textMap: DATA_ADDR.myTable2, canvas: P.canvas, smcExtra: 2, track: null };
  }
  install() { this.m.vblHandler = (f) => this.vbl(f); }
  // planarToChunky_text: 128 x 128 of the tape picture as colour*8 + 6, each row followed by 128
  // bytes of 6 and the 16 KiB before the texture filled with 6 (its rows, backwards)
  planarToChunky() {
    const m = this.m; const mem = m.mem; const P = this.p; let a0 = P.tapeBuffer; let a1 = P.texture; let a2 = P.texture;
    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 8; x++) {
        const p = [m.rw(a0), m.rw(a0 + 2), m.rw(a0 + 4), m.rw(a0 + 6)].map(u16); a0 += 8;
        for (let b = 15; b >= 0; b--) {
          const c = ((p[0] >> b) & 1) | (((p[1] >> b) & 1) << 1) | (((p[2] >> b) & 1) << 2) | (((p[3] >> b) & 1) << 3);
          mem[a1++] = (c << 3) + 6;
        }
      }
      mem.fill(6, a1, a1 + 128); a1 += 128; a2 -= 128; mem.fill(6, a2, a2 + 128);
    }
  }
  // generateOptimizedTabs: at $606 + $800a + 8b the long TAB1[a]|TAB2[b], 4 before it TAB3[a]|TAB4[b]
  generateOptimizedTabs() {
    const m = this.m; const T = [1, 2, 3, 4].map((k) => m.data.u8(`TAB${k}`)); const L = (t, i) => (t[4 * i] << 24) | (t[4 * i + 1] << 16) | (t[4 * i + 2] << 8) | t[4 * i + 3];
    for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) {
      const at = TABS + 0x800 * a + 8 * b;
      m.wl(at, L(T[0], a) | L(T[1], b)); m.wl(at - 4, L(T[2], a) | L(T[3], b));
    }
  }
  clearCanvas() { const P = this.p; this.m.mem.fill(6, P.canvas, P.canvas + 292 * 56 + 32); }

  // ---------------------------------------------------------------- tapetext_vbl
  vbl(frame) {
    const m = this.m; const s = this.s;
    s.c466++; s.vblcount++;
    m.palette[0] = 0;
    frame.borders = 'closed';
    frame.at(29 + 1, (p) => { p[0] = m.curtainCol; }); frame.at(29 + 200, (p) => { p[0] = 0; });   // the stable curtain (motus.s)
    if (--s.fadeC < 0) {
      s.fadeC = 5; s.palOff -= 32; if (s.palOff < 0) s.palOff = 0;
      const o = s.palOff >> 1; for (let i = 1; i < 16; i++) m.palette[i] = this.pal[o + i];
    }
    if (--s.effect < 0) s.leave = -1;
    m.musicTick();
  }

  // ---------------------------------------------------------------- tapetext_mainloop, one pass
  render() {
    this.clearCanvas();
    this.project();
    let a0 = DATA_ADDR.trianglePointers;
    a0 = drawTriangle(this.m, this.mapper, a0);
    drawTriangle(this.m, this.mapper, a0);
  }
  // the pass's end: c2p and copyLines into screenpointer2, the line clear, the base write
  finish() {
    const m = this.m; this.c2p(); this.copyLines();
    m.mem.fill(0, m.screenpointer2 + 56, m.screenpointer2 + 112);
  }
  endPass() {
    const m = this.m; const d0 = m.screenpointer2; m.setBase(d0); m.screenpointer2 = m.screenpointer; m.screenpointer = d0;
    return this.s.vblcount > 119 || this.s.leave !== 0;
  }
  project() {
    const m = this.m; const s = this.s; const S = (o) => this.sin[o >> 1]; const C = (o) => this.sin[(256 + o) >> 1];
    const iA = s.X & 0x3fe; const iB = s.Y & 0x3fe; const iC = s.Z & 0x3fe;
    s.zoomOff += 2;
    if (s.zoomOff > 78 * 2) { s.zoomOff = 78 * 2; s.X = 0; s.skipZoom = -1; } else s.X = u16(s.X + 26);
    const sinA = S(iA); const cosA = C(iA); const sinB = S(iB); const cosB = C(iB); const sinC = S(iC); const cosC = C(iC);
    const a0 = sw(swap(muls(cosA, cosB))); const a1 = sw(swap(muls(sinA, cosB))); const a2 = sw(sinB) >> 1;
    let d7 = muls(sinA, cosC); let d0 = muls(cosA, sinB); d0 = (d0 << 1) | 0; d0 = swap(d0); d0 = muls(d0, sinC); d0 = (d0 + d7) | 0; const a3 = sw(swap(d0));
    d7 = muls(-cosA, cosC); d0 = muls(sinA, sinB); d0 = (d0 << 1) | 0; d0 = swap(d0); d0 = muls(d0, sinC); d0 = (d0 + d7) | 0; const a4 = sw(swap(d0));
    const yz = sw(swap(muls(-cosB, sinC)));
    const factor = this.zoom[s.zoomOff >> 1];
    let v = DATA_ADDR.currentVertices_tape; let pt = DATA_ADDR.point1_t;
    for (let i = 0; i < 4; i++) {
      const x = m.rw(v); const y = m.rw(v + 2); const z = m.rw(v + 4); v += 6;
      let d3 = (muls(a0, x) + muls(a1, y) + muls(a2, z)) | 0; d3 = swap(d3);
      if (s.skipZoom === 0) { d3 = swap(muls(factor, d3)); d3 = sw(d3 + d3); }
      m.ww(pt, d3 + 51);
      d3 = (muls(a3, x) + muls(a4, y) + muls(yz, z)) | 0; d3 = swap(d3);
      if (s.skipZoom === 0) { d3 = swap(muls(factor, d3)); d3 = sw(d3 + d3); }
      m.ww(pt + 2, d3 + 33);
      pt += 8;
    }
  }
  // c2p_2to4_optimized: per canvas row, word pairs (a, b) as addresses: (a).l | -4(b).l, movep'd —
  // 16 at x bytes 32.., 7 at 96..; the row's last 18 words unread
  c2p() {
    const m = this.m; const mem = m.mem; const P = this.p;
    const offs = [0, 1, 8, 9, 16, 17, 24, 25, 32, 33, 40, 41, 48, 49, 56, 57];
    for (let r = 0; r < 75; r++) {
      let a0 = P.canvas + 128 * r; const row = m.screenpointer2 + 320 * r;
      const put = (base, o) => {
        const wa = sw(m.rw(a0)); const wb = sw(m.rw(a0 + 2)); a0 += 4;
        const v = m.rl(wa >>> 0) | m.rl((wb - 4) >>> 0); const a = base + o;
        mem[a] = v >>> 24; mem[a + 2] = v >>> 16; mem[a + 4] = v >>> 8; mem[a + 6] = v;
      };
      for (const o of offs) put(row + 32, o);
      for (const o of offs.slice(0, 7)) put(row + 96, o);
    }
  }
  // preshiftTape (run by tapelint2's main line): the tape picture's 15 more copies, each one
  // pixel further right — per row and plane, its 12 words as one word chain, X cleared first
  preshiftTape() {
    const m = this.m; let a0 = this.p.pic; let a1 = a0 + 107 * 12 * 8;
    for (let row = 0; row < 107 * 15; row++) {
      for (let pl = 0; pl < 4; pl++) {
        let x = 0;
        for (let k = 0; k < 12; k++) { const v = u16(m.rw(a0 + 2 * pl + 8 * k)); m.ww(a1 + 2 * pl + 8 * k, (v >>> 1) | (x << 15)); x = v & 1; }
      }
      a0 += 96; a1 += 96;
    }
  }
  copyLines() {
    const mem = this.m.mem; let a6 = this.m.screenpointer2 + 16;
    for (let r = 0; r < 75; r++) { mem.copyWithin(a6 + 160, a6, a6 + 112); a6 += 320; }
  }
}
