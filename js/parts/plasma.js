// plasma.js — part 5b "C2P PLASMA": "push pixels / and define aesthetics": three bars of a
// metaball plasma (three copies of one 256x256 ball summed through 2-pixel tables) rise, the
// voxel's three stills slide away, the bars flash, the horizontal gaps close, and the panel
// comes in. Port of c2pplasma.s: init_plasma, plasma_vbl, the main loop and its routines;
// moveStillBuffer is the voxel's (voxel.js).
//
// Rendered in the main line, an iteration each time $466 reaches 2. Where the base write
// landed (0, 1 or 2 VBLs after the iteration began) is OBSERVED per iteration
// (pacing-data.js); the handler that interrupts a long render does so inside its first,
// heaviest routine (the c2p), so the port runs that routine, then the handler(s), then the rest.
import { DATA_ADDR } from '../data-index.js';
import { RACE } from '../race-data.js';

const w16 = (v) => (v << 16) >> 16;
const u16 = (v) => v & 0xffff;
const muls = (a, b) => Math.imul(w16(a), w16(b));
const divs = (d, s) => { s = w16(s); const q = Math.trunc((d | 0) / s); if (q > 32767 || q < -32768) return d | 0; return ((((d | 0) - q * s) & 0xffff) << 16) | (q & 0xffff); };

// EVIDENCE: motus.show [PROVEN]
export class Plasma {
  constructor(m, voxel, { sabotage = '' } = {}) {
    this.m = m; this.voxel = voxel; const D = m.data; const w = (l) => D.word(l);
    this.pal = Int16Array.from(D.words('pal').subarray(0, 32));
    this.flash = { 1: D.words('flash1pal'), 2: D.words('flash2pal'), 3: D.words('flash3pal') };
    this.flashTop = D.words('flashPalTop'); this.flashMid = D.words('flashPalMid'); this.flashBot = D.words('flashPalBot');
    this.voxelPal = D.words('voxelPal');
    this.rasterValues = D.u8('voxel_raster_list_values');
    this.path = [D.words('c2ppath1'), D.words('c2ppath2'), D.words('c2ppath3')];
    this.tabFull = D.words('open_lower_border3 .tabFull'); this.tab = D.words('open_lower_border3 .tab');
    this.masks = (() => { const b = D.u8('clearLinesHorizontalPlasma .masks'); const o = []; for (let i = 0; i < 8; i++) o.push((b[4 * i] << 24) | (b[4 * i + 1] << 16) | (b[4 * i + 2] << 8) | b[4 * i + 3]); return o; })();
    const byAddr = new Map(Object.entries(DATA_ADDR).map(([k, v]) => [v, k]));
    const longs = (name, from = 0) => { const b = D.u8(name, from); const out = []; for (let i = 0; i + 4 <= b.length; i += 4) out.push((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]); return out; };
    this.routList = longs('plasmaRoutList2', -52).map((a) => byAddr.get(a) ?? null);
    this.routListTab = Int16Array.from(D.words('removePanelLamelsPlasma .routListTab'));
    this.s = {
      c2poffset: [0, 0, 0], offset: [w('offset1'), w('offset2'), w('offset3')],
      flashOff: w('flashOff'), barFlash: [w('bar1flash'), w('bar2flash'), w('bar3flash')],
      fWaiter: [w('doFlash .waiter1'), w('doFlash .waiter2'), w('doFlash .waiter3'), w('doFlash .waiter4')],
      palWait: [w('timer_b_horbars .palWait'), w('timer_b_horbars2 .palWait'), w('timer_b_horbars3 .palWait')],
      palOff: [w('timer_b_horbars .palOff'), w('timer_b_horbars2 .palOff'), w('timer_b_horbars3 .palOff')],
      tbOff: w('open_lower_border3 .off'), tboc2framewait: w('tboc2framewait'),
      barOff: [w('bar1off'), w('bar2off'), w('bar3off')], barsWaiter: w('c2p_1to2_bars .waiter'),
      wait: [w('c2p_1to2_bars .wait1'), w('c2p_1to2_bars .wait2'), w('c2p_1to2_bars .wait3')], time: [w('c2p_1to2_bars .time1'), w('c2p_1to2_bars .time2'), w('c2p_1to2_bars .time3')],
      clvWaiter: w('clearLinesVertical .waiter'), clearCounter: w('clearLinesVertical .clearCounter'), linesGone: w('linesGone'),
      maskOffset: w('clearLinesHorizontalPlasma .maskOffset'), skipNumber: w('clearLinesHorizontalPlasma .skipNumber'),
      horizontalBarsDone: w('horizontalBarsDone'), plasmaHorizontalWaiter: w('plasmaHorizontalWaiter'),
      scrubWaiter: w('scrubMemory .waiter'), scrubtimes: w('scrubMemory .scrubtimes'), copystuff: w('scrubMemory .copystuff'), scrubber: w('scrubMemory .scrubber'),
      even: w('drawPicturePlasma .even'), drawOffPlasma: w('drawOffPlasma'), drawPictureWaiter: w('drawPictureWaiter'),
      flip: w('removePanelLamelsPlasma .flip'), tbwait: 0, c466: 0, rasterReal: 0,
      flipperInner: w('calcTabMeta .flipperinner'), flipperOuter: w('calcTabMeta .flipperouter'),
    };
    this.on = { doc2pOffset: true, clearLinesVertical: true, savePlasmaBars: true, drawPicturePlasma: true, removePanelLamelsPlasma: true };
    if (sabotage === 'plasma') this.s.offset[1] += 4;
  }

  // ---------------------------------------------------------------- init_plasma (from VBL 5041)
  initStart() {
    const m = this.m; const P = (this.p = {});
    let d1 = m.screen2 + 0x9000 + 50 * 160;
    P.copyCode = d1; d1 += 2404; P.vertCode = d1;
    let d0 = m.screen2 + 0x10000; P.ball = d0; d0 += 0x10000; P.tab1 = d0; d0 += 0x10000; P.tab2 = d0; d0 += 0x10000;
    P.vertBlock = d0; d0 += 19330; P.clear1 = d0; d0 += 802; P.clear2 = d0; d0 += 802; P.ul2 = d0; d0 += 3360; P.panel2 = d0;
    m.curtainCol = 0x111;                                              // move.w #$111,timer_b_open_curtain_stable_col+2
  }
  // the rest, up to installing plasma_vbl (OBSERVED: its first run is VBL 5077)
  init() {
    const m = this.m; const P = this.p; const s = this.s;
    m.crank('plasma1', m.screen2 + 32000);
    m.crank('panel2crk', P.panel2);
    m.crank('ul2', P.ul2);
    this.genBall(m.screen2 + 32000, P.ball);
    this.calcTabMeta(P.tab1, 'TAB1P', 'TAB2P'); this.calcTabMeta(P.tab2, 'TAB3P', 'TAB4P');
    m.vblHandler = (f) => this.vbl(f);
    s.c2poffset = [34 + 16, 22, 52 + 54];
    s.tbwait = 359;                                                    // PLASMA_UNDERLINE_WAIT: motus.s
    s.drawPictureWaiter = 195;                                         // PLASMA_PANEL_IN_WAIT_VBL: motus.s
    s.c466 = 0;
  }
  genBall(a0, a1) {
    const mem = this.m.mem; let a2 = a1 + 255 * 256;
    for (let r = 0; r < 128; r++) {
      mem.copyWithin(a1, a0, a0 + 128); mem.copyWithin(a2, a0, a0 + 128);
      for (let i = 0; i < 128; i++) { const b = mem[a0 + i]; mem[a1 + 255 - i] = b; mem[a2 + 255 - i] = b; }
      a0 += 128; a1 += 256; a2 -= 256;
    }
  }
  calcTabMeta(a0, ta, tb) {
    const m = this.m; const s = this.s; const A = m.data.u8(ta); const B = m.data.u8(tb);
    const L = (b, o) => (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];
    let d1 = 0;
    for (let o = 0; o < 64; o++) {
      let d0 = 0;
      for (let i = 0; i < 256; i++) {
        m.wl(a0, L(A, d1) | L(B, d0)); a0 += 4;
        if (s.flipperInner < 0) { d0 -= 4; if (d0 < 0) { s.flipperInner = -s.flipperInner; d0 = 0; } }
        else { d0 += 4; if (d0 === 64) { d0 = 60; s.flipperInner = -s.flipperInner; } }
      }
      if (s.flipperOuter < 0) { d1 -= 4; if (d1 < 0) { s.flipperOuter = -s.flipperOuter; d1 = 0; } }
      else { d1 += 4; if (d1 === 64) { s.flipperOuter = -s.flipperOuter; d1 = 60; } }
    }
  }

  // ---------------------------------------------------------------- the main loop, one pass
  // first: the c2p (the routine the next handler interrupts); returns the rest to run after it
  firstHalf() {
    const s = this.s;
    if (s.linesGone !== 0) {
      // the handler interrupts the bars' drawing, before the movement at the routine's end
      const moved = this.c2p_1to2_bars();
      return () => { if (moved) this.moveBars(); if (this.on.clearLinesVertical) this.clearLinesVertical(); this.copy_c2p_lines(); this.voxel.moveStillBuffer(); };
    }
    this.c2p_1to2_per2();
    return () => { this.clearLinesHorizontalPlasma(); this.copy_c2p_lines(); };
  }
  endPass() {
    const m = this.m;
    if (this.on.doc2pOffset) this.doc2pOffset();
    m.setBase(m.screenpointer2);
    m.swapscreens();
    return !this.on.savePlasmaBars;                                    // cmp.w #$4e75,savePlasmaBars: the end
  }

  // a ball pointer for each of the three paths
  #balls() {
    const s = this.s; const P = this.p; const out = [];
    for (let k = 0; k < 3; k++) {
      let d0 = this.path[k][s.offset[k] >> 1];
      let d1 = d0;
      d0 = w16(d0 + s.c2poffset[k]);
      if (k > 0) d1 = d0;
      if (d1 & 1) d0 &= -2;
      out.push((P.ball + w16(d0)) >>> 0);
    }
    return out;
  }
  // one c2p op: three words summed for each of two pixels, their 2-pixel patterns ORed, movep'd
  #op(ctx, disp) {
    const m = this.m;
    let x = u16(m.rw(ctx.a0) + m.rw(ctx.a1) + m.rw(ctx.a2)); ctx.a0 += 2; ctx.a1 += 2; ctx.a2 += 2;
    let v = m.rl((this.p.tab1 & 0xffff0000 | x) >>> 0);
    x = u16(m.rw(ctx.a0) + m.rw(ctx.a1) + m.rw(ctx.a2)); ctx.a0 += 2; ctx.a1 += 2; ctx.a2 += 2;
    v |= m.rl((this.p.tab2 & 0xffff0000 | x) >>> 0);
    const a = (ctx.a6 + disp) >>> 0;
    m.mem[a] = v >>> 24; m.mem[a + 2] = v >>> 16; m.mem[a + 4] = v >>> 8; m.mem[a + 6] = v;
  }
  // c2p_1to2_per2: the generated vertBlock code three times (32 rows of 24 ops)
  c2p_1to2_per2() {
    const m = this.m; const [a0, a1, a2] = this.#balls(); const race = RACE.plasma[m.vbl];   // OBSERVED
    const ctx = { a0, a1, a2, a6: m.screenpointer2 + 5 * 160 };
    if (race) m.raceBegin();
    for (let call = 0; call < 3; call++) {
      for (let r = 0; r < 32; r++) {
        for (let g = 0; g < 12; g++) { this.#op(ctx, r * 320 + g * 8); this.#op(ctx, r * 320 + g * 8 + 1); }
        ctx.a0 += 160; ctx.a1 += 160; ctx.a2 += 160;
      }
      ctx.a6 += 64 * 160;
    }
    // call c's row r is bitmap row 5 + 64c + 2r, started at race[32c + r]; an op is 108 cycles
    // (68000 timings; the trace's rows take 24 x 108 + 24) and writes 8 pixels: its movep the
    // block's even bytes, the next op's the odd ones
    if (race) {
      m.raceEnd((y, b, i) => {
        const c = Math.floor((y - 5) / 64); const r = ((y - 5) % 64) / 2;
        return c >= 0 && c < 3 && Number.isInteger(r) && b < 12 ? race[32 * c + r] + 108 * (2 * b + (i & 1) + 1) - 12 + 4 * (i >> 1) : null;
      });
    }
  }
  // c2p_1to2_bars: three 32-pixel bars from the generated vertical code, entered x rows in
  c2p_1to2_bars() {
    const m = this.m; const s = this.s;
    if (--s.barsWaiter >= 0) return false;
    let [a0, a1, a2] = this.#balls(); let a6 = m.screenpointer2;
    for (let b = 0; b < 3; b++) {
      const ctx = { a0, a1, a2, a6 };
      const d4 = w16(96 - s.barOff[b]);
      let startRow = 0;
      if (d4 < 0) {
        const a4 = a6 + 160; const a3 = a4 + 320;
        m.mem.fill(0, a4, a4 + 32); m.mem.fill(0, a3, a3 + 32);
        ctx.a6 = (a6 - w16(muls(d4, 320))) | 0;
      } else {
        startRow = d4;
        ctx.a0 += w16(d4 * 256); ctx.a1 += w16(d4 * 256); ctx.a2 += w16(d4 * 256);
        ctx.a6 = (a6 - w16(d4 * 320)) | 0;
      }
      for (let r = startRow; r < 96; r++) {
        for (let g = 0; g < 4; g++) { this.#op(ctx, r * 320 + 160 + g * 8); this.#op(ctx, r * 320 + 160 + g * 8 + 1); }
        ctx.a0 += 224; ctx.a1 += 224; ctx.a2 += 224;
      }
      a0 += 32; a1 += 32; a2 += 32; a6 += 32;
    }
    return true;
  }
  moveBars() {
    const s = this.s;
    for (let b = 0; b < 3; b++) {
      if (--s.wait[b] >= 0) continue;
      s.barOff[b] += 3;                                                // VERTICAL_MOVEMENT_SPEED
      if (s.barOff[b] <= 98) continue;
      s.barOff[b] = 98;
      if (--s.time[b] >= 0) continue;
      s.barFlash[b] = 0;
    }
  }
  // copy_c2p_lines: each drawn line (96 bytes) onto the line below it, 98 times
  copy_c2p_lines() {
    const m = this.m; const a6 = m.screenpointer2 + 160;
    let src = 0; let dst = 160;
    for (let i = 0; i < 98; i++) { m.mem.copyWithin(a6 + dst, a6 + src, a6 + src + 96); src += 320; dst += 320; }
  }
  doc2pOffset() {
    const o = this.s.offset;
    o[0] += 4; if (o[0] === 144 * 2) o[0] = 0;
    o[1] += 4; if (o[1] === 160 * 2) o[1] = 0;
    o[2] += 4; if (o[2] === 104 * 2) o[2] = 0;
  }
  clearLinesVertical() {
    const m = this.m; const s = this.s;
    let a0 = m.screenpointer2 + 3 * 8;
    const n = s.clearCounter;                                          // jsr (a1, clearCounter*8): skip that many line pairs
    const and = (a, v) => m.wl(a, m.rl(a) & v);
    for (let k = n; k < 100; k++) { const d = 160 + k * 320; and(a0 + d, 0xfff0fff0 | 0); and(a0 + d + 4, 0xfff0fff0 | 0); }
    a0 += 5 * 8;
    for (let k = n; k < 100; k++) { const d = 100 * 320 + 160 - 320 * (k + 1); and(a0 + d, 0x0fff0fff); and(a0 + d + 4, 0x0fff0fff); }
    if (--s.clvWaiter >= 0) return;
    s.clearCounter += 2;
    if (s.clearCounter === 100) { this.on.clearLinesVertical = false; s.linesGone = 0; }
  }
  clearLinesHorizontalPlasma() {
    const m = this.m; const s = this.s;
    if (--s.plasmaHorizontalWaiter >= 0) return;
    let a0 = m.screenpointer2 + (64 + 1) * 160; let a1 = a0 + 320; let a2 = a1 + 66 * 160 + 96; let a3 = a2 + 320;
    const n = Math.min(s.skipNumber, 12);
    for (let k = 0; k < n; k++) {
      m.wl(a0, 0); m.wl(a0 + 4, 0); a0 += 8; m.wl(a1, 0); m.wl(a1 + 4, 0); a1 += 8;
      a2 -= 8; m.wl(a2 + 4, 0); m.wl(a2, 0); a3 -= 8; m.wl(a3 + 4, 0); m.wl(a3, 0);
    }
    if (s.skipNumber === 12) { s.horizontalBarsDone = 0; this.on.doc2pOffset = false; return; }
    const d0 = this.masks[s.maskOffset >> 2]; const d1 = this.masks[(s.maskOffset >> 2) + 1];
    const and = (a, v) => m.wl(a, m.rl(a) & v);
    and(a0, d0); and(a0 + 4, d0); and(a1, d0); and(a1 + 4, d0);
    and(a2 - 4, d1); and(a2 - 8, d1); and(a3 - 4, d1); and(a3 - 8, d1);
    s.maskOffset += 8;
    if (s.maskOffset !== 4 * 8) return;
    s.maskOffset = 0; s.skipNumber += 1;
    if (s.skipNumber >= 13) { s.skipNumber = 13; s.horizontalBarsDone = 0; this.on.doc2pOffset = false; }
  }

  // ---------------------------------------------------------------- plasma_vbl
  vbl(frame) {
    const m = this.m; const s = this.s;
    s.c466++;
    const at = (row, fn) => frame.at(29 + row, fn);
    frame.borders = 'closed';
    if (this.voxel.s.rasterListOff < 400) {
      // timer_b_open_curtain_raster -> timer_b_voxelpal -> close: the stills' palette band
      const b0 = this.rasterValues[this.voxel.s.rasterListOff]; const b1 = this.rasterValues[this.voxel.s.rasterListOff + 1];
      at(1, (p) => { p[0] = 0x111; });
      at(b0 + 1, (p) => { for (let i = 1; i < 16; i++) p[i] = this.voxelPal[i]; });
      at(b0 + b1 + 1, (p) => { p[0] = 0; });
    } else if (s.horizontalBarsDone === 0) {
      const band = (k, table) => (p) => {
        if (k === 0) p[0] = 0x111;                                   // only timer_b_horbars sets colour 0
        const o = s.palOff[k] >> 1; for (let i = 1; i < 16; i++) p[i] = table[o + i];
        if (--s.palWait[k] >= 0) return;
        s.palWait[k] = 4; s.palOff[k] -= 32; if (s.palOff[k] < 0) s.palOff[k] = 0;
      };
      at(1, band(0, this.flashTop)); at(67, band(1, this.flashMid)); at(135, band(2, this.flashBot));
      at(200, (p) => { p[0] = 0; });
    } else if (--s.tbwait >= 0) {
      at(1, (p) => { p[0] = m.curtainCol; }); at(200, (p) => { p[0] = 0; });   // motus.s's stable curtain (delay mode)
    } else {
      frame.borders = 'bottom';
      at(1, (p) => { p[0] = 0x111; });
      at(200, (p) => {                                                 // tboc2 -> open_lower_border3
        p[0] = 0;
        const row = this.tab[s.tbOff >> 1] >> 1;
        for (let i = 0; i < 15; i++) p[1 + i] = this.tabFull[row + i];
        if (s.tbOff === 30 * 2 && --s.tboc2framewait >= 0) return;
        s.tbOff -= 2;
        if (s.tbOff < 0) { s.tbwait = 32000; s.tbOff = 65 * 2; }
      });
    }
    m.palette[0] = 0;
    s.rasterReal = this.voxel.s.rasterListOff;
    this.doFlash();
    for (let i = 1; i < 16; i++) m.palette[i] = this.pal[i];
    this.scrubMemory();
    if (this.on.drawPicturePlasma) this.drawPicturePlasma();
    if (this.on.removePanelLamelsPlasma) this.removePanelLamelsPlasma();
    if (s.horizontalBarsDone === 0 && this.on.savePlasmaBars) this.savePlasmaBars();
    m.musicTick();
  }

  doFlash() {
    const s = this.s;
    const step = (k, table, resetWait, done) => {
      if (--s.fWaiter[k] >= 0) return;
      s.fWaiter[k] = resetWait;
      this.pal.set(table.subarray(s.flashOff >> 1, (s.flashOff >> 1) + 16));
      s.flashOff -= 32;
      if (s.flashOff < 0) done();
    };
    if (s.barFlash[0] === 0) step(0, this.flash[1], 1, () => { s.flashOff = 0; s.fWaiter[0] = 32000; s.flashOff = 32 * 7; });
    if (s.barFlash[1] === 0) step(1, this.flash[2], 1, () => { s.flashOff = 0; s.fWaiter[1] = 32000; s.flashOff = 32 * 7; });
    if (s.barFlash[2] === 0) step(2, this.flash[3], 1, () => { s.flashOff = 0; s.fWaiter[2] = 32000; s.flashOff = 32 * 7; });
    if (s.horizontalBarsDone === 0) step(3, this.flash[3], 4, () => { s.flashOff = 0; });
  }

  savePlasmaBars() {
    const m = this.m; let a0 = m.screenpointer + 5 * 160; let a1 = m.screen1 + 32000;
    for (let y = 0; y < 96; y++) { m.mem.copyWithin(a1, a0, a0 + 96); a1 += 96; a0 += 320; }
    this.on.savePlasmaBars = false;
  }

  scrubMemory() {
    const m = this.m; const s = this.s; const P = this.p;
    if (--s.scrubWaiter >= 0) return;
    if (--s.scrubtimes < 0) return;
    const a1 = m.screenpointer; const a2 = m.screenpointer2;
    if (--s.copystuff >= 0) {
      let a3 = a1 + 200 * 160; let a4 = a2 + 200 * 160;
      m.mem.fill(0, a3, a3 + 160); m.mem.fill(0, a4, a4 + 160); a3 += 160; a4 += 160;
      let a6 = P.ul2;
      for (let y = 0; y < 21; y++) { m.mem.copyWithin(a3, a6, a6 + 160); m.mem.copyWithin(a4, a6, a6 + 160); a6 += 160; a3 += 160; a4 += 160; }
      s.scrubber = w16(s.scrubber + 22 * 160);
      return;
    }
    const d0 = s.scrubber; s.scrubber = w16(s.scrubber + 8 * 160);
    const a3 = a1 + w16(d0) + 200 * 160; const a4 = a2 + w16(d0) + 200 * 160;
    for (let y = 0; y < 8; y++) { m.mem.fill(0, a3 + y * 160, a3 + y * 160 + 160); m.mem.fill(0, a4 + y * 160, a4 + y * 160 + 160); }
  }

  drawPicturePlasma() {
    const m = this.m; const s = this.s;
    if (--s.drawPictureWaiter >= 0) return;
    let a0 = this.p.panel2; const d0 = u16(s.drawOffPlasma);
    const a1 = m.screenpointer + w16(d0) - 8; const a2 = m.screenpointer2 + w16(d0) - 8;
    a0 += w16(w16(divs(d0, 160)) << 6);
    for (let r = 0; r < 4; r++) for (let h = 0; h < 2; h++) {
      const o = 104 + r * 160 + h * 32; m.mem.copyWithin(a1 + o, a0, a0 + 32); m.mem.copyWithin(a2 + o, a0, a0 + 32); a0 += 32;
    }
    if (s.even >= 0) {
      s.drawOffPlasma = w16(s.drawOffPlasma + 160 * 8);
      if (s.drawOffPlasma === w16(160 * 200)) { s.even = -s.even; s.drawOffPlasma = w16(160 * 196); }
    } else {
      s.drawOffPlasma = w16(s.drawOffPlasma - 160 * 8);
      if (s.drawOffPlasma < 0) this.on.drawPicturePlasma = false;
    }
  }

  removePanelLamelsPlasma() {
    const m = this.m; const s = this.s;
    if (s.plasmaHorizontalWaiter >= 2 + 7) return;                     // PLASMA_PANEL_OUT_SHORTEN_VBL: motus.s's 7
    let a6 = m.screenpointer2 + 4 * 160 + 96; const T = this.routListTab;
    const rows = { 'removePanelLamelsPlasma .clear1': [6, 7], 'removePanelLamelsPlasma .clear2': [4, 5, 8, 9], 'removePanelLamelsPlasma .clear3': [2, 3, 10, 11], 'removePanelLamelsPlasma .clear4': [0, 1, 12, 13] };
    for (let k = 0; k < 14; k++) {
      if (s.flip < 0) T[k] = w16(T[k] - 4);
      const name = this.routList[13 + (w16(T[k]) >> 2)];
      if (name === 'removePanelLamelsPlasma .noClear2') { this.on.removePanelLamelsPlasma = false; }
      else if (rows[name]) for (const r of rows[name]) m.mem.fill(0, a6 + r * 160, a6 + r * 160 + 64);
      else if (name !== 'removePanelLamelsPlasma .noClear') throw new Error(`plasma: routList ${name}`);
      a6 += 160 * 14;
    }
    s.flip = -s.flip;
  }
}
