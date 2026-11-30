// polygons.js — part 12 "POLYGONS" (polygon.s, STANDALONE = 1, SEP_UV = 0, ENVMAP_TT = 0,
// TEXTEST = 1, POLYGON_TORUS_SELECT = 1 so torus14, OUTTRO_CINEMASCOPE = 0): texture-mapped
// objects one after another — triangle, square, torus (z/normal "envmapped"), caltrops and cubes
// (per-face uv) — sorted by depth (quicksort) and drawn into a 128-wide canvas, c2p'd at 2 pixels
// a texel, every line doubled; logos put at the right between them. Its precalc runs under
// diagTrans, five colour bars stepping from the tunnel's colours to white.
//
// The objects (gfx/textmap/*.s) are data their init_* copies with its pointers relocated: their
// blocks go to memory where TOS loaded them, so the copies, and init_Cubewrap's patches of
// destFaces_Cube, run on the same addresses. The routine pointers of polygonObjectList are
// resolved by address (refusing an unknown one).
import { DATA_ADDR } from '../data-index.js';
import { initDivTable, initDivTablePivot, drawTriangle } from './mapper.js';

const sw = (v) => (v << 16) >> 16;
const u16 = (v) => v & 0xffff;
const hi = (x) => sw(x >> 16);                                          // swap; use the word
const muls = (a, b) => Math.imul(sw(a), sw(b));
const TABS = 0x606;
const ROUTINES = ['init_Triangle', 'init_Square', 'putJustDoItRight', 'init_Torus', 'clearRight', 'init_Caltrop2', 'putSMFXRight', 'init_Cubewrap', 'init_Cubewrapfix', 'putMotusRight', 'initCubeEndFix', 'dummyRout'];
const OBJECTS = ['Triangle', 'Square', 'Torus', 'Cube', 'Caltrop2'];

// EVIDENCE: motus.show [PROVEN]
export class Polygons {
  constructor(m, { sabotage = '' } = {}) { this.m = m; this.sabotage = sabotage; }

  // ---------------------------------------------------------------- init_polygons
  // to the first wait: the pointers and the caltrop texture's crank (VBL 14180..14184)
  init1() {
    const m = this.m; const P = (this.p = {});
    m.screenpointer = m.screen1; m.screenpointer2 = m.screen2;
    let d0 = m.screen2 + 0x20000; P.divtable = d0; d0 += 0x20000; P.tex1 = d0; d0 += 0x20000; P.tex2 = d0; d0 += 0x20000; P.tex3 = d0;
    let d1 = d0 + 0x12000; P.canvas = d1; d1 += 128 * 128; P.justDoIt = d1; d1 += 12800; P.smfx = d1; d1 += 6400; P.motus = d1; d1 += 8000;
    P.srcFaces = d1; d1 += 6000; P.vertices = d1; d1 += 6000; P.normals = d1; d1 += 6000; P.points = d1; d1 += 6000; P.destFaces = d1; d1 += 6000;
    P.localList = d1; d1 += 6 * 200; P.text = d1;
    this.texPtr = new Map([[DATA_ADDR.texturepointer_polygon, P.tex1], [DATA_ADDR.texturepointer_polygon2, P.tex2], [DATA_ADDR.texturepointer_polygon3, P.tex3]]);
    const D = m.data; const w = (l) => D.word(l);
    this.s = {
      c466: 0, effect: 2650 - 490, vblcount: 0, effectcount: 0, cumm: 0,       // POLYGON_EFFECT_VBL: motus.s
      // diagTrans' bars: their colour (timer_b_open1..5+2, from allYellow .. allGrey), lists
      bar: [0x352, 0x573, 0x777, 0x751, 0x621],
      waiter: [1, 2, 3, 4, 5].map((k) => w(`polyTranswaiter${k}`)), off: [0, 0, 0, 0, 0], done: [1, 1, 1, 1, 1], limit: 16, checking: true,
      objOff: 0, envmap: 0, switchTimer: w('objectSwitchTimer'), switchObject: 0, steps: [0, 0, 0], rot: [100, 100, 100],
      fadePtr: 0, fadeOff: w('polygonFadePalOff'), fadeIn: w('polygonFadePalInWaiter'), fadeOut: w('polygonFadePalOutWaiter'),
      texture: 0, nFaces: 0, nVertices: 0, yTop: 0, yBot: 75, scr: { [m.screen1]: [0, 0], [m.screen2]: [0, 0] }, wrapOff: 0, nrDraw: -1,
    };
    this.lists = [1, 2, 3, 4, 5].map((k) => D.words(`open${k}List`));
    this.sin = D.words('_sintable512'); this.pers = D.words('persTable', -200);
    this.objList = D.u8('polygonObjectList');
    m.crank('caltropTextcrk', P.text);
  }
  // the rest of the precalc (memory the screen does not show; traced: 14184..14371)
  init2() {
    const m = this.m; const P = this.p; const D = m.data; const mem = m.mem;
    this.cont = false;
    this.p2cCube(P.text + 128, P.tex2, 180);
    m.crank('cubeTextcrk', P.text); this.p2cCube(P.text + 128, P.tex1, 160);
    for (const k of [1, 2, 3, 4, 5]) this.calcFade(`cube${k}Pal`, `cubeFade${k}`);
    m.crank('torusTextcrk', P.text); this.p2cTorus(P.text + 128, P.tex3);
    this.calcFade('torusPal', 'torusFade');
    m.crank('justdoitcrk', P.justDoIt); m.crank('smfxcrk', P.smfx); m.crank('motuscrk', P.motus);
    for (const k of [1, 2, 3, 4]) this.calcFade(`caltrop${k}Pal`, `caltrop${k}Fade`);
    this.calcFade('trianglePal', 'triangleFade'); this.calcFade('squarePal', 'squareFade');
    // the objects' blocks, and the drawHLine code whose displacements the SMC loops patch
    for (const o of OBJECTS) mem.set(D.u8(`number_of_faces_${o}`), DATA_ADDR[`number_of_faces_${o}`]);
    for (const l of ['whiteFade', 'cubeHeartFade2']) mem.set(D.u8(l), DATA_ADDR[l]);   // fade tables as assembled
    for (let i = 0; i < 128; i++) { m.ww(DATA_ADDR.textMapp + 4 * i, 0x1d28); m.ww(DATA_ADDR.textMapp + 2 + 4 * i, 1); }   // move.b $1(a0),-(a6)
    this.setObject();
    initDivTable(m, P.divtable); initDivTablePivot(m, DATA_ADDR.divTablePivot_polygon);
    this.s.yTop = 0; this.s.yBot = 75;
    const T = [1, 2, 3, 4].map((k) => D.u8(`TAB${k}`)); const L = (t, i) => (t[4 * i] << 24) | (t[4 * i + 1] << 16) | (t[4 * i + 2] << 8) | t[4 * i + 3];
    for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) { const at = TABS + 0x800 * a + 8 * b; m.wl(at, L(T[0], a) | L(T[1], b)); m.wl(at - 4, L(T[2], a) | L(T[3], b)); }
    // clearCanvas_polygon: 292 x 56 + 32 bytes from the canvas, and 50 x 32 before it
    mem.fill(6, P.canvas, P.canvas + 292 * 56 + 32); mem.fill(6, P.canvas - 1600, P.canvas);
    this.mapper = { divtable: P.divtable, pivot: DATA_ADDR.divTablePivot_polygon, textMap: DATA_ADDR.textMapp, canvas: P.canvas, track: null };
    if (this.sabotage === 'polygons') this.s.steps[0] += 2;
  }
  // planarToChunky_text_polygon_cube: 16 x 16 pixels a row from 160-byte rows, colour * 8 + 6;
  // the 8 KiB before filled with 6; the first call (its .cont is static) 56 rows more from the top
  p2cCube(src, dst, rows) {
    const mem = this.m.mem; mem.fill(6, dst - 0x2000, dst);
    let a0 = src; let a1 = dst;
    const pass = (n) => { for (let y = 0; y < n; y++) { for (let g = 0; g < 16; g++) { a1 = this.p2cBlock(a0, a1); a0 += 8; } a0 += 160 - 128; } };
    pass(rows);
    if (!this.cont) { this.cont = true; a0 = src; pass(56); }
  }
  // planarToChunky_text_polygon_torus: each 16-pixel block twice, 8 a row; 128 rows, then again
  p2cTorus(src, dst) {
    const mem = this.m.mem; mem.fill(6, dst - 0x2000, dst);
    let a1 = dst;
    for (let pass = 0; pass < 2; pass++) {
      let a0 = src;
      for (let y = 0; y < 128; y++) { for (let g = 0; g < 8; g++) { a1 = this.p2cBlock(a0, a1); a1 = this.p2cBlock(a0, a1); a0 += 8; } a0 += 160 - 64; }
    }
  }
  p2cBlock(a0, a1) {
    const m = this.m; const mem = m.mem; const p = [m.rw(a0), m.rw(a0 + 2), m.rw(a0 + 4), m.rw(a0 + 6)].map(u16);
    for (let b = 15; b >= 0; b--) { const c = ((p[0] >> b) & 1) | (((p[1] >> b) & 1) << 1) | (((p[2] >> b) & 1) << 2) | (((p[3] >> b) & 1) << 3); mem[a1++] = (c << 3) + 6; }
    return a1;
  }
  // calcFade: the palette, then 8 steps (fadePalzz) towards white, into its table in memory
  calcFade(pal, table) {
    const m = this.m; let row = Array.from(m.data.words(pal)); const at = DATA_ADDR[table];
    for (let r = 0; r < 9; r++) { for (let i = 0; i < 16; i++) m.ww(at + 32 * r + 2 * i, row[i]); row = row.map((c) => step(c, 0x777)); }
  }

  // ---------------------------------------------------------------- setObject + the list's routines
  setObject() {
    const s = this.s; const L = this.objList; const b = s.objOff;
    const rw = (o) => sw((L[b + o] << 8) | L[b + o + 1]); const rl = (o) => ((L[b + o] << 24) | (L[b + o + 1] << 16) | (L[b + o + 2] << 8) | L[b + o + 3]) >>> 0;
    s.envmap = rw(0); s.switchTimer = rw(2);
    s.steps = [rw(6), rw(8), rw(10)]; s.rot = [rw(12), rw(14), rw(16)];
    const rout = rl(18); const tex = rl(22); s.fadePtr = rl(26);
    if (!this.texPtr.has(tex)) throw new Error(`polygons: texture pointer ${tex.toString(16)}`);
    s.texture = this.texPtr.get(tex);
    s.objOff += 30; if (s.objOff === 30 * 17) s.objOff = 0;
    const name = ROUTINES.find((r) => DATA_ADDR[r] === rout);
    if (!name) throw new Error(`polygons: routine ${rout.toString(16)}`);
    this[name]();
    s.fadeIn = 5; s.fadeOut = sw(s.switchTimer - 30);
  }
  initObject(o) {
    const m = this.m; const s = this.s; const P = this.p; const mem = m.mem;
    const A = (l) => { const k = l.endsWith('_end') ? `${l.slice(0, -4)}_${o}_end` : `${l}_${o}`; if (!(k in DATA_ADDR)) throw new Error(`polygons: no address ${k}`); return DATA_ADDR[k]; };
    s.nFaces = sw(m.rw(A('number_of_faces'))); s.nVertices = sw(m.rw(A('number_of_vertices')));
    const a5 = A('currentVertices'); const a6 = A('points');
    const vb = u16(A('currentVertices_end') - a5) >> 3 << 3; mem.copyWithin(P.vertices, a5, a5 + vb);
    mem.copyWithin(P.normals, A('currentNormals'), A('currentNormals') + (u16(A('currentNormals_end') - A('currentNormals')) >> 1 << 1));
    mem.copyWithin(P.points, a6, a6 + (u16(A('points_end') - a6) >> 1 << 1));
    const nS = Math.trunc((A('sourceFaces_end') - A('sourceFaces')) / 24);
    for (let f = 0; f < nS; f++) {
      const src = A('sourceFaces') + 24 * f; const dst = P.srcFaces + 24 * f;
      mem.copyWithin(dst, src, src + 12);
      for (let k = 0; k < 3; k++) m.wl(dst + 12 + 4 * k, (m.rl(src + 12 + 4 * k) - a5 + P.vertices) | 0);
    }
    const nD = Math.trunc((A('destFaces_end') - A('destFaces')) / 26);
    for (let f = 0; f < nD; f++) {
      const src = A('destFaces') + 26 * f; const dst = P.destFaces + 26 * f;
      m.ww(dst, m.rw(src));
      for (let k = 0; k < 3; k++) m.wl(dst + 2 + 4 * k, (m.rl(src + 2 + 4 * k) - a6 + P.points) | 0);
      mem.copyWithin(dst + 14, src + 14, src + 26);
    }
  }
  init_Triangle() { this.initObject('Triangle'); }
  init_Square() { this.initObject('Square'); }
  init_Torus() { this.initObject('Torus'); }
  init_Caltrop2() { this.initObject('Caltrop2'); }
  dummyRout() {}
  initCubeEndFix() { this.initObject('Cube'); this.s.vblcount = 0; }
  // init_Cubewrapfix: two faces' uv of destFaces_Cube from .res1, then the cube
  init_Cubewrapfix() {
    const m = this.m; const r = m.data.u8('init_Cubewrapfix .res1'); const d = DATA_ADDR.destFaces_Cube;
    m.mem.set(r.subarray(0, 12), d + 26 + 14); m.mem.set(r.subarray(12, 24), d + 7 * 26 + 14);
    this.initObject('Cube');
  }
  // init_Cubewrap: the cube, then (for the next time) two faces' uv copied from two others
  init_Cubewrap() {
    const m = this.m; const s = this.s; this.initObject('Cube');
    const list = m.data.words('init_Cubewrap .list'); const i = s.wrapOff >> 1; s.wrapOff += 4;
    const d = DATA_ADDR.destFaces_Cube; const a0 = d + sw(list[i]); const a1 = d + sw(list[i + 1]);
    for (let k = 0; k < 12; k += 4) { m.wl(d + 7 * 26 + 14 + k, m.rl(a0 + k)); m.wl(d + 26 + 14 + k, m.rl(a1 + k)); }
  }
  // the logos, 199 lines into both screens (from the second line), and clearRight
  putLogo(src, x, longs) {
    const m = this.m; const mem = m.mem;
    for (const scr of [m.screenpointer, m.screenpointer2]) for (let y = 0; y < 199; y++) mem.copyWithin(scr + 160 + x + 160 * y, src + 4 * longs * y, src + 4 * longs * (y + 1));
  }
  putJustDoItRight() { this.putLogo(this.p.justDoIt, 96, 16); }
  putSMFXRight() { this.putLogo(this.p.smfx, 120, 8); }
  putMotusRight() { this.putLogo(this.p.motus, 14 * 8, 10); }
  clearRight() { const m = this.m; for (const scr of [m.screenpointer, m.screenpointer2]) for (let y = 0; y < 200; y++) m.mem.fill(0, scr + 80 + 160 * y, scr + 160 + 160 * y); }

  // ---------------------------------------------------------------- diagTrans (from VBL 14185)
  installDiag() { this.m.vblHandler = (f) => this.diagVbl(f); this.m.wl(0x70, DATA_ADDR.diagTrans); }   // move.l #diagTrans,$70
  diagVbl(frame) {
    const m = this.m; const s = this.s;
    s.c466++; s.cumm++; s.vblcount++; s.effect--;
    frame.borders = 'closed';
    // timer_b_open_curtain_stable_bars_poly, timer_b_open2a..5a: colour 0 per bar, 40 lines
    // apart from line 63 (OBSERVED: trace-video VBL 14190), then the stable curtain's close
    m.palette[0] = 0;
    m.musicTick();
    for (let k = 0; k < 5; k++) {
      if (--s.waiter[k] >= 0) continue;
      s.waiter[k] = 1; s.off[k] += 2;
      if (s.off[k] > s.limit) { s.off[k] = s.limit; s.done[k] = 0; }
      s.bar[k] = this.lists[k][s.off[k] >> 1];
    }
    // checkForstuff: all five at 16 -> new waiters, on to 32
    if (s.checking && s.done.every((d) => d === 0)) {
      s.waiter = [16 + 13 * 2, 16 + 13 * 4, 16 + 13 * 3, 16 + 13 * 0, 16 + 13 * 1];   // STATIC_WAIT2
      s.checking = false; s.limit = 32;
    }
    // the fd steps run before timer B's first bar (line 63): this frame shows them
    const bars = s.bar.slice();
    for (let k = 0; k < 5; k++) frame.at(29 + 1 + 40 * k, (p) => { p[0] = bars[k]; });
    frame.at(29 + 200, (p) => { p[0] = 0; });
  }

  // ---------------------------------------------------------------- polygon_vbl (from 14378)
  install() { this.m.vblHandler = (f) => this.vbl(f); this.m.wl(0x70, DATA_ADDR.polygon_vbl); }
  vbl(frame) {
    const m = this.m; const s = this.s;
    s.c466++; s.cumm++; s.vblcount++; s.effect--;
    frame.borders = 'closed';
    frame.at(29 + 1, (p) => { p[0] = m.curtainCol; }); frame.at(29 + 200, (p) => { p[0] = 0; });   // the stable curtain (motus.s)
    s.switchTimer = sw(s.switchTimer - 1); if (s.switchTimer === 0) s.switchObject = -1;
    const at = s.fadePtr + s.fadeOff;
    for (let i = 0; i < 16; i++) m.palette[i] = m.rw(at + 2 * i);
    m.curtainCol = m.palette[0]; m.palette[0] = 0;                      // swap d0 -> timer_b_open_curtain_stable_col+2
    if (--s.fadeIn < 0) {
      s.fadeIn = 3; s.fadeOff -= 32;
      if (s.fadeOff < 0) {
        s.fadeOff = 0; s.fadeIn = 32000;
        if (s.fadePtr === DATA_ADDR.cubeFade5) for (let r = 0; r < 9; r++) { m.ww(s.fadePtr + 8 + 32 * r, 0x510); m.ww(s.fadePtr + 30 + 32 * r, 0x400); }   // patchCubePalette
      }
    }
    if (--s.fadeOut < 0) { s.fadeOut = 3; s.fadeOff += 32; if (s.fadeOff >= 32 * 8) { s.fadeOff = 32 * 8; s.fadeOut = 32000; } }
    m.musicTick();
  }

  // ---------------------------------------------------------------- polygons_mainloop, one pass
  // false once effect_vbl_counter has run out
  pass() {
    const s = this.s;
    if (s.effect < 0) return false;
    s.effectcount++;
    if (s.switchObject !== 0) { s.switchObject = 0; this.setObject(); }
    if (s.envmap === 0) this.draw(true); else this.draw(false);
    return true;
  }
  // the pass's end: c2p into screenpointer2 — on display until the last base write's next VBL,
  // so run where the original's ran, just before its own base write — and that write
  endPass() { const m = this.m; this.c2p(); const d0 = m.screenpointer2; m.setBase(d0); m.screenpointer2 = m.screenpointer; m.screenpointer = d0; }
  // doConcaveEnvmap / doConcave
  draw(envmap) {
    const m = this.m; const s = this.s; const P = this.p;
    // clearCanvas_polygon_opt: the rows last drawn, 104 bytes each
    const n = u16(s.yBot - s.yTop); if (n > 200) throw new Error(`polygons: canvas clear of ${n} rows`);
    const top = P.canvas + sw(u16(s.yTop << 7));
    for (let r = 0; r <= n; r++) m.mem.fill(6, top + 128 * r, top + 128 * r + 104);
    this.project(envmap);
    const end = this.sortFaces();
    this.quickSort(P.localList, end - 6);
    s.yTop = 75; s.yBot = 0;
    const cfg = Object.assign({}, this.mapper, { texture: s.texture, track: { yTop: s.yTop, yBot: s.yBot }, smcExtra: envmap ? 4 : 2, sepUV: !envmap, opt: !envmap });
    for (let i = 0; i <= s.nrDraw; i++) {
      const a0 = m.rl(P.localList + 6 * i + 2);
      if (envmap) drawTriangle(m, cfg, a0);
      else { const keep = m.mem.slice(a0 + 12, a0 + 24); drawTriangle(m, cfg, a0); m.mem.set(keep, a0 + 12); }   // movem.l 12(a0) around it
    }
    s.yTop = cfg.track.yTop; s.yBot = cfg.track.yBot;
  }
  // calculateRotatedProjection_polygon(Envmap): the matrix, cullFacesPolygon, the vertices
  project(envmap) {
    const m = this.m; const s = this.s; const P = this.p; const rw = (a) => sw(m.rw(a));
    for (let k = 0; k < 3; k++) s.steps[k] = sw(s.steps[k] + s.rot[k]);
    const sin = (o) => sw(this.sin[o >> 1]); const cos = (o) => sw(this.sin[(256 + o) >> 1]);
    const iA = s.steps[0] & 0x3fe; const iB = s.steps[1] & 0x3fe; const iC = s.steps[2] & 0x3fe;
    const sA = sin(iA); const cA = cos(iA); const sB = sin(iB); const cB = cos(iB); const sC = sin(iC); const cC = cos(iC);
    const xx = hi(muls(cA, cB)); const xy = hi(muls(sA, cB)); const xz = sw(sB) >> 1;
    const yx = hi((muls(hi(muls(cA, sB) * 2), sC) + muls(sA, cC)) | 0);
    const yy = hi((muls(hi(muls(sA, sB) * 2), sC) + muls(-cA, cC)) | 0);
    const yz = hi(muls(-cB, sC));
    const zx = hi((muls(sA, sC) - muls(hi(muls(cA, sB) * 2), cC)) | 0);
    const zy = hi((-muls(cA, sC) - muls(hi(muls(sA, sB) * 2), cC)) | 0);
    const zz = hi(muls(cB, cC));
    this.cull(zx, zy, zz);
    let a5 = P.vertices; let a6 = P.points; let a4 = P.normals;
    for (let v = 0; v < s.nVertices; v++) {
      const c = sw(m.rw(a5) - 1); m.ww(a5, c); a5 += 2;
      if (c < 0) { a6 += 10; a5 += 6; if (envmap) a4 += 6; continue; }
      const x = rw(a5); const y = rw(a5 + 2); const z = rw(a5 + 4); a5 += 6;
      const zp = hi((muls(zx, x) + muls(zy, y) + muls(zz, z)) | 0);
      if (envmap) {
        m.ww(a6, hi((muls(xx, x) + muls(xy, y) + muls(xz, z)) | 0) + 44);
        m.ww(a6 + 2, hi((muls(yx, x) + muls(yy, y) + muls(yz, z)) | 0) + 42);
        m.ww(a6 + 4, zp);
        const nx = rw(a4); const ny = rw(a4 + 2); const nz = rw(a4 + 4); a4 += 6;
        const e = (sum) => sw(((hi(sum) + (45 << 8)) & 0xff00)) >> 1;   // add.w #45<<8 / sub.b / asr.w
        m.ww(a6 + 6, e((muls(xx, nx) + muls(xy, ny) + muls(xz, nz)) | 0));
        m.ww(a6 + 8, e((muls(yx, nx) + muls(yy, ny) + muls(yz, nz)) | 0));
      } else {
        const pi = sw(zp * 2) / 2 + 100; if (pi < 0 || pi >= this.pers.length) throw new Error(`polygons: persTable[${zp}]`);
        const d6 = sw(this.pers[pi]);
        const px = (sum) => sw(hi(muls(hi((sum << 4) | 0), d6)) >> 3);
        m.ww(a6, px((muls(xx, x) + muls(xy, y) + muls(xz, z)) | 0) + 44);
        m.ww(a6 + 2, px((muls(yx, x) + muls(yy, y) + muls(yz, z)) | 0) + 45);
        m.ww(a6 + 4, zp);
      }
      a6 += 10;
    }
  }
  // cullFacesPolygon: a face shows if (its point - the eye) . its normal >= 0; then its three
  // vertices and its dest face get a count of 1
  cull(zx, zy, zz) {
    const m = this.m; const s = this.s; const P = this.p; const rw = (a) => sw(m.rw(a));
    const e = -31 * 1024; const cx = hi(muls(zx, e)); const cy = hi(muls(zy, e)); const cz = hi(muls(zz, e));
    for (let f = 0; f < s.nFaces; f++) {
      const a0 = P.srcFaces + 24 * f;
      const d = (muls(sw(rw(a0) - cx), rw(a0 + 6)) + muls(sw(rw(a0 + 2) - cy), rw(a0 + 8)) + muls(sw(rw(a0 + 4) - cz), rw(a0 + 10))) | 0;
      if (d < 0) continue;
      for (let k = 0; k < 3; k++) m.ww(m.rl(a0 + 12 + 4 * k), 1);
      m.ww(P.destFaces + 26 * f, 1);
    }
  }
  // sortFaces: per visible face (count - 1 >= 0) its points' z sum and pointer; the list's end
  sortFaces() {
    const m = this.m; const s = this.s; const P = this.p; let a6 = P.localList; let d6 = -1;
    for (let f = 0; f < s.nFaces; f++) {
      const a = P.destFaces + 26 * f; const c = sw(m.rw(a) - 1); m.ww(a, c);
      if (c < 0) continue;
      const a0 = a + 2; const z = m.rw(m.rl(a0) + 4) + m.rw(m.rl(a0 + 4) + 4) + m.rw(m.rl(a0 + 8) + 4);
      m.ww(a6, z); m.wl(a6 + 2, a0); a6 += 6; d6++;
    }
    s.nrDraw = d6;
    return a6;
  }
  // quickSort: on the list in memory, 6-byte records, by their signed key word
  quickSort(a0, a1) {
    const m = this.m; const key = (a) => sw(m.rw(a));
    let d0 = ((a0 + a1) >>> 1); if (d0 & 1) d0 = ((d0 & ~0xffff) | u16(d0 - 3)) >>> 0;
    const d7 = key(d0); d0 = a0; const d1 = a1;
    for (;;) {
      a0 -= 6; a1 += 6;
      do a0 += 6; while (d7 > key(a0));
      do a1 -= 6; while (d7 < key(a1));
      if (a1 >= a0) {
        const k = m.rw(a0); m.ww(a0, m.rw(a1)); m.ww(a1, k);
        const p = m.rl(a0 + 2); m.wl(a0 + 2, m.rl(a1 + 2)); m.wl(a1 + 2, p);
        a0 += 6; a1 -= 6;
      }
      if (a1 < a0) break;
    }
    if (a1 > d0) this.quickSort(d0, a1);
    if (d1 > a0) this.quickSort(a0, d1);
  }
  // c2p_2to4_optimized_polygon: the canvas rows from the lower top / higher bottom of this and
  // the screen's last pass, 21 word pairs a row as addresses: (a).l | -4(b).l, movep'd, the row's
  // first 88 bytes copied to the line below; this pass's span kept for the screen
  c2p() {
    const m = this.m; const s = this.s; const P = this.p; const mem = m.mem;
    const slot = s.scr[m.screenpointer === m.screen2 ? m.screen2 : m.screen1];
    const d7 = Math.max(sw(s.yBot), slot[1]); const d0 = Math.min(sw(s.yTop), slot[0]);
    const count = sw(d7 - d0);
    let a0 = P.canvas + sw(u16(d0 << 7)); let row = m.screenpointer2 + sw(u16(Math.imul(d0, 320))) + 160 * 16;
    const offs = [0, 1, 8, 9, 16, 17, 24, 25, 32, 33, 40, 41, 48, 49, 56, 57, 64, 65, 72, 73, 80];
    for (let r = 0; r <= count; r++) {
      for (const o of offs) {
        const wa = sw(m.rw(a0)); const wb = sw(m.rw(a0 + 2)); a0 += 4;
        const v = m.rl(wa >>> 0) | m.rl((wb - 4) >>> 0); const a = row + o;
        mem[a] = v >>> 24; mem[a + 2] = v >>> 16; mem[a + 4] = v >>> 8; mem[a + 6] = v;
      }
      a0 += 44;
      mem.copyWithin(row + 160, row, row + 88);
      row += 320;
    }
    slot[0] = sw(s.yTop); slot[1] = sw(s.yBot);
  }
}

// fadePalzz: one step per channel towards the goal
function step(c, t) {
  let r = c & 0x700; let g = c & 0x070; let b = c & 0x007; const tr = t & 0x700; const tg = t & 0x070; const tb = t & 0x007;
  if (tr !== r) r += tr > r ? 0x100 : -0x100;
  if (tg !== g) g += tg > g ? 0x010 : -0x010;
  if (tb !== b) b += tb > b ? 1 : -1;
  return r | g | b;
}
