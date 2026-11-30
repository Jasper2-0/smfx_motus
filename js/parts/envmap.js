// envmap.js — part 7 "OMGOMG MOTUS" (envmap.s as the demo assembles it: STANDALONE = 1,
// C2P_1PX = 0, OPT_MULS = 0, ENVMAP = 0, OPT_SMC_ENVMAP = 0). A texture-mapped 24-vertex object
// (the OMG picture as its environment) rotates over the OMG picture, rendered in the main loop
// every 2 VBLs into a 128 x 76 canvas and c2p'd into the screen, sliding down until it is gone;
// then envmap_out_vbl fades the picture out band by band on the tune's sync byte and draws the
// next part's split.
//
// Its precalc runs in the deadlines' main loop (envmap_go is -1 from the start: OBSERVED from
// VBL 8239 to 8376). The object's data (faces, vertices, normals, projected points) and the
// code the routines patch (textMap's displacements, the generated c2p) live in memory at their
// run-time addresses, as in the original, so RAM dumps compare them.
import { DATA_ADDR } from '../data-index.js';
import { initDivTable, initDivTablePivot, drawTriangle } from './mapper.js';

const sw = (v) => (v << 16) >> 16;
const u16 = (v) => v & 0xffff;
const setW = (r, v) => ((r & ~0xffff) | (v & 0xffff)) | 0;
const setB = (r, v) => ((r & ~0xff) | (v & 0xff)) | 0;
const swap = (x) => ((x >>> 16) | (x << 16)) | 0;
const muls = (a, b) => Math.imul(sw(a), sw(b));
// divu.w: quotient low, remainder high; by zero (a trap the system returns from) or on
// overflow the destination is left as it was
const divu = (d, s) => { s &= 0xffff; if (s === 0) return d; const n = d >>> 0; const q = Math.floor(n / s); if (q > 0xffff) return d; return (((n - q * s) << 16) | q) | 0; };
const divsQ = (d, s) => { s = sw(s); const q = Math.trunc((d | 0) / s); if (q > 32767 || q < -32768) return d; return ((((d | 0) - q * s) & 0xffff) << 16) | (q & 0xffff); };

// EVIDENCE: motus.show [PROVEN]
export class Envmap {
  constructor(m, { sabotage = '' } = {}) {
    this.m = m; this.sabotage = sabotage;
    this.on = { initPointers: true, precalc: true, initDivTable: true, clearCanvas: true, project: true, c2p: true, clearrr: true, drawTriangles: true };
  }
  initPointers() {
    if (!this.on.initPointers) return;
    const m = this.m; const P = (this.p = {});
    P.omg = m.screen1 + 0x8000;
    let d0 = m.screen2 + 0x10000 + 0x10000;
    P.texture = d0; let d1 = d0 + 0x11000; P.c2p = d1; d1 += 20000; P.canvas = d1;
    d0 += 0x20000;
    P.tab = [d0, d0 + 0x10000, d0 + 0x20000, d0 + 0x30000]; d0 += 0x40000;
    P.maskLeft = d0; P.maskRight = d0 + 1280; P.spandata = d0 + 2560;
    d0 += 0x10000; P.divtable = d0;
    this.on.initPointers = false;
  }

  // ---------------------------------------------------------------- precalc_envmap
  precalc() {
    if (!this.on.precalc) return;
    const m = this.m; const D = m.data;
    this.initPointers();
    m.crank('omgcrk', this.p.omg);
    initDivTable(m, this.p.divtable); initDivTablePivot(m, DATA_ADDR.divTablePivot_env);
    this.planarToChunkyText();
    this.generateC2P();
    this.calc1pxTabLower();
    this.state();                                                      // the data the part runs on, in memory
    this.clearCanvas();
    this.genMaskLeftRight();
    this.on.precalc = false;
    void D;
  }
  state() {
    const m = this.m; const D = m.data; const w = (l) => D.word(l);
    m.mem.set(D.u8('envObject'), DATA_ADDR.number_of_faces);
    m.mem.set(D.u8('envPointsA'), DATA_ADDR.points0a);
    for (let i = 0; i < 128; i++) { m.ww(DATA_ADDR.textMap + 4 * i, 0x1d28); m.ww(DATA_ADDR.textMap + 2 + 4 * i, 1); }   // move.b $1(a0),-(a6)
    this.sin = D.words('_sintable512');
    this.ymove = D.words('ymove');
    this.fadePall = D.words('fadePall'); this.omgoutpal = D.words('omgoutpal');
    this.outList = (() => { const b = D.u8('outPalList'); const o = []; for (let i = 0; i + 4 <= b.length; i += 4) o.push((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]); return o; })();
    const sm = D.u8('stepXmod');
    this.s = {
      stepX: (sm[2] << 8) | sm[3], X: w('_currentStepX_env'), Y: w('_currentStepY_env'), Z: w('_currentStepZ_env'),
      yTop: w('yTop'), yBot: w('yBot'), canvasY: D.long('canvas_y_offset'), waiter: w('envmap_mainloop .waiter'),
      fadePallOff: w('fadePallOff'), envOut: w('envmap_out_vbl .env_out'), outPalPtr: 0, staticCol: 0x300,
      outOff: [0, 1, 2, 3, 4, 5, 6, 7].map((k) => w(`out${k}off`)), outWaiter: [0, 1, 2, 3, 4, 5, 6, 7].map((k) => w(`out${k}offwaiter`)),
      effect: 0, c466: 0, staticDone: false,
    };
    if (this.sabotage === 'envmap') this.s.Z += 2;
    this.mapper = { texture: this.p.texture, divtable: this.p.divtable, pivot: DATA_ADDR.divTablePivot_env, textMap: DATA_ADDR.textMap, canvas: this.p.canvas, smcExtra: 0, track: this.s };
  }
  // planarToChunky_text_envmap: the OMG picture (x 32..287) as a 256 x 256 texture of colour*4,
  // rows 0..199, then rows 0..55 again but from x 0; the 4 KiB before it cleared and
  // 12,800 bytes of zeros after
  planarToChunkyText() {
    const m = this.m; const mem = m.mem; const P = this.p;
    mem.fill(0, P.texture - 0x1000, P.texture);                       // 4096/4/4/4/4 = 16 times 64 longs
    let a1 = P.texture;
    const rows = (n, a0) => {
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < 16; x++) {
          const p = [m.rw(a0), m.rw(a0 + 2), m.rw(a0 + 4), m.rw(a0 + 6)].map(u16); a0 += 8;
          for (let b = 15; b >= 0; b--) {
            const c = ((p[0] >> b) & 1) | (((p[1] >> b) & 1) << 1) | (((p[2] >> b) & 1) << 2) | (((p[3] >> b) & 1) << 3);
            mem[a1++] = c * 4;
          }
        }
        a0 += 160 - 128;
      }
    };
    rows(200, P.omg + 128 + 16);
    rows(56, P.omg + 128);                                             // `jmp .height`: past the add.w #16,a0
    mem.fill(0, a1, a1 + 100 * 128);
  }
  // generatec2p_envmap: the code bytes (template from out.tos) and the layout c2p() runs
  generateC2P() {
    const m = this.m; const t = m.data.u8('generatec2p_envmap .template'); let a0 = this.p.c2p;
    const body = t.subarray(0, 24); const movep = t.subarray(24, 28); const [l16, l64, l48] = [t.subarray(28, 32), t.subarray(32, 36), t.subarray(36, 40)];
    const put = (b) => { m.mem.set(b, a0); a0 += b.length; };
    const op = (d) => { put(body); put(movep); m.ww(a0 - 2, d); };
    const rows = []; let d6 = 8;
    const short = (n) => { for (let r = 0; r < n; r++) { put(l16); let d = d6; const ops = []; for (let i = 0; i < 3; i++) { op(d); ops.push(u16(d)); d += 1; op(d); ops.push(u16(d)); d += 7; } put(l64); rows.push({ skip: 16, ops, after: 64 }); d6 += 160; } };
    short(6);
    d6 -= 8;
    for (let r = 0; r < 58; r++) { let d = d6; const ops = []; for (let i = 0; i < 5; i++) { op(d); ops.push(u16(d)); d += 1; op(d); ops.push(u16(d)); d += 7; } put(l48); rows.push({ skip: 0, ops, after: 48 }); d6 += 160; }
    d6 += 8;
    short(7);
    m.ww(a0, 0x4e75);
    this.c2pRows = rows;
  }
  calc1pxTabLower() {
    const m = this.m; const masks = [[0x80808080, 0x40404040], [0x20202020, 0x10101010], [0x08080808, 0x04040404], [0x02020202, 0x01010101]];
    for (let n = 0; n < 4; n++) {
      const T = m.data.u8(`TAB${n + 1}`); const L = (i) => (T[4 * i] << 24) | (T[4 * i + 1] << 16) | (T[4 * i + 2] << 8) | T[4 * i + 3];
      for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) m.wl(this.p.tab[n] + 0x400 * a + 4 * b, (L(a) & masks[n][0]) | (L(b) & masks[n][1]));
    }
  }
  genMaskLeftRight() {
    const m = this.m; let a0 = this.p.maskLeft;
    for (let d0 = 0; d0 < 160; d0 += 8) { let d1 = 0xffff; for (let i = 0; i < 16; i++) { m.ww(a0, d0); m.ww(a0 + 2, d1); a0 += 4; d1 >>>= 1; } }
    a0 = this.p.maskRight;
    for (let d0 = 0; d0 < 160; d0 += 8) { let d1 = sw(0x8000); for (let i = 0; i < 16; i++) { m.ww(a0, d0); m.ww(a0 + 2, d1); a0 += 4; d1 = sw(d1) >> 1; } }
  }
  // clearCanvas_envmap_opt: rows yTop..yBot of the canvas, 104 of their 128 bytes
  clearCanvas() {
    if (!this.on.clearCanvas) return;
    const s = this.s; const h = sw(s.yBot - s.yTop);
    const a6 = this.p.canvas + sw(s.yTop << 7) - sw((75 - h) << 7);
    for (let k = 75 - h; k <= 75; k++) this.m.mem.fill(0, a6 + 128 * k, a6 + 128 * k + 104);
  }

  // ---------------------------------------------------------------- init_envmap (VBL 8509)
  init() {
    const m = this.m;
    m.openCurtainCol = 0x777;                                          // timer_b_open_curtain+2
    m.syncByte = 0;                                                    // move.b #0,musicPlayer+$b8
    this.s.effect = 550 + 165 + 19;                                    // OMG_EFFECT_VBL: motus.s, before init_envmap
    m.vblHandler = (f) => this.vbl(f);
  }
  vbl(frame) {
    const m = this.m; const s = this.s;
    s.c466++;
    frame.borders = 'closed';
    frame.at(29 + 1, (p) => { p[0] = m.curtainCol; }); frame.at(29 + 200, (p) => { p[0] = 0; });   // the stable curtain (motus.s)
    m.musicTick();
    if (m.syncByte !== 0) { m.syncByte = 0; s.stepX = u16(s.stepX + 54); }
    s.stepX = u16(s.stepX - 1);
    if (sw(s.stepX) < 15) s.stepX = 15;
  }

  // ---------------------------------------------------------------- envmap_mainloop, one pass
  // returns false once effect_vbl_counter runs out (`blt .end`)
  render() {
    const m = this.m; const s = this.s;
    if (--s.effect < 0) return false;
    this.clearCanvas();
    if (this.on.project) this.project();
    s.yTop = 75; s.yBot = 0;                                           // move.l #75<<16,yTop
    let a0 = DATA_ADDR.destFaces; const n = sw(m.rw(DATA_ADDR.number_of_faces));
    for (let f = 0; f < n; f++) {
      const flag = sw(m.rw(a0) - 1); m.ww(a0, flag); a0 += 2;
      if (flag < 0) { a0 += 12; continue; }
      a0 = drawTriangle(m, this.mapper, a0);
    }
    s.yTop -= 2; if (s.yTop < 0) s.yTop = 0;
    return true;
  }
  // the pass's end: c2p_1to1 into screenpointer2 — still the screen on display in the frame the
  // pass began, but the c2p ends the render, which runs into the next frame (OBSERVED: its end,
  // pacing-data.js marks.done, is 1..2 VBLs after the start), so it lands after that frame
  finish() {
    const m = this.m;
    if (this.on.c2p) this.c2p();
    if (!(this.s.canvasY > 0)) m.mem.fill(0, m.screenpointer2, m.screenpointer2 + 40);
  }
  // after the wait for $466 >= 2: the base write and the slide; true when the object is gone
  endPass() {
    const m = this.m; const s = this.s;
    const d0 = m.screenpointer2; m.setBase(d0); m.screenpointer2 = m.screenpointer; m.screenpointer = d0;
    const sum = s.waiter + 0x8800; s.waiter = u16(sum);
    if (sum <= 0xffff) return false;
    s.canvasY = (s.canvasY + 160) | 0;
    if (s.canvasY !== 32160) return false;
    this.on.clearCanvas = false; this.on.project = false; this.on.c2p = false;
    m.setBase(m.screen1);
    m.vblHandler = (f) => this.outVbl(f);
    s.effect = 500;
    m.syncByte = 0;
    return true;
  }

  calculateRotation() {
    const s = this.s; const S = (o) => this.sin[o >> 1]; const C = (o) => this.sin[(256 + o) >> 1];
    s.X = u16(s.X + s.stepX); s.Y = u16(s.Y + 11); s.Z = u16(s.Z + 9);
    const iA = s.X & 0x3fe; const iB = s.Y & 0x3fe; const iC = s.Z & 0x3fe;
    const sinA = S(iA); const cosA = C(iA); const sinB = S(iB); const cosB = C(iB); const sinC = S(iC); const cosC = C(iC);
    const R = {};
    R.a0 = sw(swap(muls(cosA, cosB)));
    R.a1 = sw(swap(muls(sinA, cosB)));
    R.a2 = sw(sinB) >> 1;
    let d7 = muls(sinA, cosC); let d0 = muls(cosA, sinB); d0 = (d0 * 2) | 0; d0 = swap(d0); d0 = muls(d0, sinC); d0 = (d0 + d7) | 0; R.a3 = sw(swap(d0));
    d7 = muls(-cosA, cosC); d0 = muls(sinA, sinB); d0 = (d0 * 2) | 0; d0 = swap(d0); d0 = muls(d0, sinC); d0 = (d0 + d7) | 0; R.a4 = sw(swap(d0));
    R.yy = R.a4;
    R.yz = sw(swap(muls(-cosB, sinC)));
    d7 = muls(sinA, sinC); d0 = muls(cosA, sinB); d0 = (d0 * 2) | 0; d0 = swap(d0); d0 = muls(d0, cosC); d7 = (d7 - d0) | 0; R.zx = sw(swap(d7));
    d7 = -muls(cosA, sinC) | 0; d0 = muls(sinA, sinB); d0 = (d0 * 2) | 0; d0 = swap(d0); d0 = muls(d0, cosC); d7 = (d7 - d0) | 0; R.zy = sw(swap(d7));
    R.zz = sw(swap(muls(cosB, cosC)));
    return R;
  }
  // calculateRotatedProjection_envmap: the visible faces' vertices to screen x, y and texture u, v
  project() {
    const m = this.m; const s = this.s; const R = this.calculateRotation();
    this.cullFaces(R);
    let yo = 0; if (s.canvasY >= 0) yo = sw(divsQ(s.canvasY, 80));
    const textY = this.ymove[yo >> 1];
    let a4 = DATA_ADDR.currentNormals; let a5 = DATA_ADDR.currentVertices; let a6 = DATA_ADDR.points;
    const n = sw(m.rw(DATA_ADDR.number_of_vertices_env));
    for (let i = 0; i < n; i++) {
      const flag = sw(m.rw(a5) - 1); m.ww(a5, flag); a5 += 2;
      if (flag < 0) { a4 += 6; a6 += 8; a5 += 6; continue; }
      const x = m.rw(a5); const y = m.rw(a5 + 2); const z = m.rw(a5 + 4); a5 += 6;
      let d3 = (muls(R.a0, x) + muls(R.a1, y) + muls(R.a2, z)) | 0; m.ww(a6, swap(d3) + 43); a6 += 2;
      let d0 = (muls(R.a3, x) + muls(R.yy, y) + muls(R.yz, z)) | 0; m.ww(a6, swap(d0) + 37); a6 += 2;
      const nx = m.rw(a4); const ny = m.rw(a4 + 2); const nz = m.rw(a4 + 4); a4 += 6;
      d3 = (muls(R.a0, nx) + muls(R.a1, ny) + muls(R.a2, nz)) | 0; d3 >>= 1; m.ww(a6, (swap(d3) + (138 << 7)) & 0xff80); a6 += 2;
      d0 = (muls(R.a3, nx) + muls(R.yy, ny) + muls(R.yz, nz)) | 0; d0 >>= 1; m.ww(a6, (swap(d0) + textY) & 0xff80); a6 += 2;
    }
  }
  cullFaces(R) {
    const m = this.m; const d5 = 31 * -1024;
    const d6 = sw(swap(muls(R.zx, d5))); const a5 = sw(swap(muls(R.zy, d5))); const d4 = sw(swap(muls(R.zz, d5)));
    let a0 = DATA_ADDR.sourceFaces; let a1 = DATA_ADDR.destFaces;
    const n = sw(m.rw(DATA_ADDR.number_of_faces));
    for (let f = 0; f < n; f++) {
      const d0 = sw(m.rw(a0) - d6); const d1 = sw(m.rw(a0 + 2) - a5); const d2 = sw(m.rw(a0 + 4) - d4); a0 += 6;
      const dot = (muls(d0, m.rw(a0)) + muls(d1, m.rw(a0 + 2)) + muls(d2, m.rw(a0 + 4))) | 0; a0 += 6;
      if (dot < 0) { a0 += 12; a1 += 14; continue; }
      for (let k = 0; k < 3; k++) { m.ww(m.rl(a0), 1); a0 += 4; }
      m.ww(a1, 1); a1 += 14;
    }
  }

  // c2p_1to1: the generated code — per canvas word (2 pixels) a table long, 4 ORed, movep'd
  c2p() {
    const m = this.m; const mem = m.mem; let a4 = this.p.canvas; const a2 = (m.screenpointer2 + this.s.canvasY) | 0;
    const hi = this.p.tab.map((t) => t & 0xffff0000);
    for (const row of this.c2pRows) {
      a4 += row.skip;
      for (const d of row.ops) {
        let v = 0;
        for (let k = 0; k < 4; k++) { v |= m.rl((hi[k] | u16(m.rw(a4))) >>> 0); a4 += 2; }
        const a = (a2 + sw(d)) >>> 0; mem[a] = v >>> 24; mem[a + 2] = v >>> 16; mem[a + 4] = v >>> 8; mem[a + 6] = v;
      }
      a4 += row.after;
    }
  }

  // ---------------------------------------------------------------- envmap_out_vbl
  outVbl(frame) {
    const m = this.m; const s = this.s; const at = (row, fn) => frame.at(29 + row, fn);
    s.c466++;
    m.setBase(m.screen1);
    frame.borders = 'closed';
    m.palette[0] = 0;
    if (--s.envOut >= 0) {
      // timer_b_envmap_out .. out8: each band's palette from omgoutpal at its offset
      const rows = [26, 26, 26, 24, 20, 26, 26, 25];
      const quick = [false, true, false, true, false, true, false, true];   // PALOUT_DELAY_SLOW 1 / QUICK 0
      let r = 1;
      for (let k = 0; k < 8; k++) {
        at(r, (p) => {
          const o = s.outOff[k] >> 1; for (let i = 0; i < 16; i++) p[i] = this.omgoutpal[o + i];
          if (--s.outWaiter[k] >= 0) return;
          s.outWaiter[k] = quick[k] ? 0 : 1; s.outOff[k] -= 32;
          if (k === 4) { if (s.outOff[k] < 7 * 32) s.outOff[k] = 7 * 32; } else if (s.outOff[k] < 0) s.outOff[k] = 0;
        });
        r += rows[k];
      }
      at(r, (p) => { p[0] = 0; });
    } else {
      if (!s.staticDone) { s.effect = 27; s.staticDone = true; }      // then nop'd out
      this.staticTimers(frame);
      if (this.on.clearrr) this.clearrr();
      if (this.on.drawTriangles) this.drawTriangles();
    }
    m.musicTick();
    if (m.syncByte !== 0) {
      m.syncByte = 0;
      const a1 = this.outList[s.outPalPtr];
      if (a1 === -1) s.envOut = 15;
      else {
        const k = [0, 1, 2, 3, 4, 5, 6, 7].find((i) => DATA_ADDR[`out${i}offwaiter`] === a1);
        s.outWaiter[k] = 1; s.outPalPtr++;
        if (this.outList[s.outPalPtr] === -1) s.envOut = 15;
      }
    }
  }
  // timer_b_open_curtain_static and its chain (the greetings' intro runs it too)
  staticTimers(frame) {
    const s = this.s; const at = (row, fn) => frame.at(29 + row, fn);
    frame.borders = 'closed';
    at(1, (p) => { p[0] = 0x777; });                                  // timer_b_open_curtain_static
    at(99, (p) => { p[8] = 0x300; });                                  // _static_col_pre
    at(103, (p) => { p[0] = s.staticCol; });                           // _static_col
    at(123, (p) => { p[0] = 0x777; });                                 // _static_col2
    at(179, (p) => { for (let i = 0; i < 16; i++) p[i] = 0x777; });    // _envmap_out_post
    at(200, (p) => { p[0] = 0; });                                     // _envmap_out8
  }
  clearrr() {
    const m = this.m; let a0 = m.screen1 + 160 * 98;
    m.mem.fill(0, a0, a0 + 640); a0 += 640;
    for (let i = 0; i < 20 * 20; i++) { m.wl(a0, 0); m.wl(a0 + 4, 0xffff); a0 += 8; }
    m.mem.fill(0, a0, a0 + 78 * 160);
    this.on.clearrr = false;
  }
  drawTriangles() {
    const m = this.m; const s = this.s; const P = DATA_ADDR.points0a;
    const at = { p0: P, pa: DATA_ADDR.pointsa, p1: DATA_ADDR.points1a, p2: DATA_ADDR.points2a };
    s.staticCol = this.fadePall[s.fadePallOff >> 1];
    s.fadePallOff -= 2; if (s.fadePallOff < 0) s.fadePallOff = 0;
    const tri = (a) => { this.drawTrianglea(m.rl(a), m.rl(a + 4), m.rl(a + 8)); this.drawLinesA(); };
    tri(at.pa);
    if (sw(m.rw(at.p0 + 2) - 1) < 98) m.ww(at.p0 + 2, 98); else m.ww(at.p0 + 2, m.rw(at.p0 + 2) - 1);
    tri(at.p0);
    if (sw(m.rw(at.pa + 10) + 4) > 170) m.ww(at.pa + 10, 170); else m.ww(at.pa + 10, m.rw(at.pa + 10) + 4);
    tri(at.p2);
    if (sw(m.rw(at.p2 + 10) + 4) > 170) { m.ww(at.p2 + 10, 170); this.on.drawTriangles = false; return; }
    m.ww(at.p2 + 10, m.rw(at.p2 + 10) + 4);
    tri(at.p1);
    if (sw(m.rw(at.p1 + 2) - 1) < 98) m.ww(at.p1 + 2, 98); else m.ww(at.p1 + 2, m.rw(at.p1 + 2) - 1);
  }
  // drawTrianglea: points as (x << 16 | y) longs; spans into spandata (start offset, then x
  // pairs per line, -1 at the end)
  drawTrianglea(d0, d1, d2) {
    const m = this.m;
    for (;;) {
      let d4 = 0;
      if (sw(d1) < sw(d0)) { [d0, d1] = [d1, d0]; d4 = -1; }
      if (sw(d2) < sw(d1)) { [d1, d2] = [d2, d1]; d4 = -1; }
      if (d4 === 0) break;
    }
    let a0 = this.p.spandata;
    const span = (A0, xa, xb, dy) => {
      let d6 = sw(dy);
      const step = (dx) => { let v = sw(dx); v = (v << 8) | 0; v = divsQ(v, d6); v = sw(v); return (v << 8) | 0; };
      return { d6, step };
    };
    void span;
    if (sw(d0) === sw(d1)) {
      if (d1 < d0) [d0, d1] = [d1, d0];                                // cmp.l: by x, then y
      const A0 = d0; const A1 = d1; const A2 = d2;
      let d6 = sw(setW(sw(A2), A2 - A0)); d6 = sw(d6);
      let s4 = sw(setW(0, (A2 >> 16) - (A0 >> 16))); s4 = (s4 << 8) | 0; s4 = sw(divsQ(s4, d6)); s4 = (s4 << 8) | 0;
      let s3 = sw(setW(0, (A2 >> 16) - (A1 >> 16))); s3 = (s3 << 8) | 0; s3 = sw(divsQ(s3, d6)); s3 = (s3 << 8) | 0;
      d6 -= 1;
      if (d6 < 0) { m.wl(a0, -1); return; }
      m.ww(a0, Math.imul(sw(A0), 160)); a0 += 2;
      let x0 = A0 & 0xffff0000; let x1 = A1 & 0xffff0000;
      for (let i = 0; i <= d6; i++) { m.ww(a0, x0 >>> 16); m.ww(a0 + 2, x1 >>> 16); a0 += 4; x0 = (x0 + s4) | 0; x1 = (x1 + s3) | 0; }
      m.wl(a0, -1);
      return;
    }
    if (d2 < d1) [d1, d2] = [d2, d1];
    const A0 = d0; const A1 = d1; const A2 = d2;
    let d6 = sw(sw(A1) - sw(A0));
    let s4 = sw(setW(0, (A1 >> 16) - (A0 >> 16))); s4 = (s4 << 8) | 0; s4 = sw(divsQ(s4, d6)); s4 = (s4 << 8) | 0;
    let s3 = sw(setW(0, (A2 >> 16) - (A0 >> 16))); s3 = (s3 << 8) | 0; s3 = sw(divsQ(s3, d6)); s3 = (s3 << 8) | 0;
    d6 -= 1;
    if (d6 < 0) { m.wl(a0, -1); return; }
    m.ww(a0, Math.imul(sw(A0), 160)); a0 += 2;
    let x0 = A0 & 0xffff0000; let x1 = x0;
    for (let i = 0; i <= d6; i++) { m.ww(a0, x0 >>> 16); m.ww(a0 + 2, x1 >>> 16); a0 += 4; x0 = (x0 + s4) | 0; x1 = (x1 + s3) | 0; }
    m.wl(a0, -1);
  }
  // drawLinesA: each span as left mask, solid words, right mask, into plane 3 of screen1
  drawLinesA() {
    const m = this.m; const P = this.p; let a5 = m.screen1 + 6; let a1 = P.spandata;
    a5 += sw(m.rw(a1)); a1 += 2;
    for (;;) {
      const d4 = sw(m.rw(a1)); if (d4 < 0) return;
      const d3x = sw(m.rw(a1 + 2)); a1 += 4;
      let a6 = a5;
      const L = P.maskLeft + sw(d4 * 4); const d6 = sw(m.rw(L)); a6 += d6; const d5 = m.rw(L + 2);
      const Rr = P.maskRight + sw(d3x * 4); const d7 = sw(m.rw(Rr) - d6); const d3 = m.rw(Rr + 2);
      const n = d7 >> 3;                                               // hLines: 2 entries per 8 bytes
      if (n === 0) { m.ww(a6, m.rw(a6) | (d5 & d3)); }
      else if (n === 16) { throw new Error('envmap: zhlineCode16'); }
      else {
        m.ww(a6, m.rw(a6) | d5);
        for (let i = 1; i < n; i++) m.ww(a6 + 8 * i, -1);
        m.ww(a6 + 8 * n, m.rw(a6 + 8 * n) | d3);
      }
      a5 += 160;
    }
  }
}
