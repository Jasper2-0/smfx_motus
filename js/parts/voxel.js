// voxel.js — part 5a "C2P VOXEL": "punch opcodes / and explore new grounds": a 48-column voxel
// landscape rendered into a chunky canvas and converted to planes (c2p) through generated
// code, sliding in beside a picture panel, then frozen into three stills. Port of c2pvoxel.s
// (precalc_voxel, init_voxel, voxel1_vbl, the main loop and every routine they call) and the
// demo build's moveStillBuffer (c2pplasma.s). Build switches as motus.s sets them: DO_SOLID 1,
// FLASH 1, DITHER 0, VOXEL_USEFILES 1, FREE_MOVE 1, USE_MYM_DUMP 0.
//
// The renderer runs in the MAIN LINE, one effect frame per 2 VBLs; the next VBL handler
// interrupts it inside doVoxel (trace-pc.sh voxelpace/voxelbase, all 407 frames), so the
// sequencer runs it in two halves around that handler: the voxel, then the rest.
//
// Generated code entered mid-way (`jmp 2(pc,dN)` skips dN bytes) is kept as op lists with
// byte sizes, so a skip lands on the same op; the rts adjustOffsets writes into the vertical
// code is a byte offset into that list.

import { DATA_ADDR } from '../data-index.js';

const w16 = (v) => (v << 16) >> 16;
const u16 = (v) => v & 0xffff;
const swap = (v) => ((v >>> 16) | (v << 16)) | 0;
const muls = (a, b) => Math.imul(w16(a), w16(b));
const lo = (reg, v) => (reg & 0xffff0000) | (v & 0xffff);

// divs.w: quotient in the low word, remainder in the high word; overflow leaves the destination
function divs(d, s) {
  s = w16(s); const q = Math.trunc((d | 0) / s);
  if (q > 32767 || q < -32768) return d | 0;
  return ((((d | 0) - q * s) & 0xffff) << 16) | (q & 0xffff);
}

// EVIDENCE: motus.show [PROVEN]
export class Voxel {
  constructor(m, flower, { sabotage = '' } = {}) {
    this.m = m; this.flower = flower; const D = m.data; const w = (l) => D.word(l);
    this.sin = D.words('_sintable512');
    this.introPal = D.words('introPal');
    this.tabFull = D.words('timer_b_close_curtain_stable_voxel .tabFull');
    this.tab = D.words('timer_b_close_curtain_stable_voxel .tab');
    const byAddr = new Map(Object.entries(DATA_ADDR).map(([k, v]) => [v, k]));
    const longs = (name, from = 0) => { const b = D.u8(name, from); const out = []; for (let i = 0; i + 4 <= b.length; i += 4) out.push((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]); return out; };
    this.voxelList = longs('voxelList').slice(0, 5).map((a) => byAddr.get(a));
    this.c2pList = longs('c2pList').slice(0, 5).map((a) => byAddr.get(a));
    this.routList = longs('routList', -52).map((a) => byAddr.get(a) ?? null);   // 13 entries before the label too
    this.routListTab = Int16Array.from(D.words('routListTab'));
    this.s = {
      tbwait: w('tbwait'), flashPalOff: w('flashPalOff'), voxelScreenOff: w('voxelScreenOff'), voxelListOff: w('voxelListOff'), herper: w('herper'),
      stripeOffset: w('stripeOffset'), vertWaiter: w('vertWaiter'), doVert: w('doVert'), vertStripesDone: w('vertStripesDone'),
      off_left: D.long('off_left'), off_mid: D.long('off_mid'), off_right: D.long('off_right'), skipnr: w('skipnr'), offset_adjust: w('offset_adjust'),
      mylameoff: w('mylameoff'), flipVoxel: w('flipVoxel'), underLineHax: w('underLineHax'), drawOffVoxel: w('drawOffVoxel'), doCopyAndStopEffect: w('doCopyAndStopEffect'),
      px: D.long('px'), py: D.long('py'), pz: D.long('pz'), phi: w('phi'),
      stopRout: w('moveEffect .stopRout'), mvWaiter: w('doMovement .waiter'), mvTimes: w('doMovement .times'),
      ttttw: w('voxel1_vbl .ttttw'), even: w('drawPictureVoxel .even'), mfWaiter: w('mergeFlash .waiter'), mf2Waiter: w('mergeFlash2 .waiter'),
      stripesWaiter: w('c2p_1to4_static2 .stripesWaiter'),
      aoWaiterL: w('adjustOffsets .waiter_left'), aoWaiterM: w('adjustOffsets .waiter_mid'), aoWaiterR: w('adjustOffsets .waiter_right'),
      framewait: w('timer_b_close_curtain_stable_voxel .framewait'), tbOff: w('timer_b_close_curtain_stable_voxel .off'),
      msDerp: w('moveStillBuffer .derpwaiter'), msFirst: w('moveStillBuffer .first'),
      msWaiterL: w('moveStillBuffer .waiter_left'), msWaiterM: w('moveStillBuffer .waiter_mid'), msWaiterR: w('moveStillBuffer .waiter_right'),
      vertOffL: w('vert_off_left'), vertOffM: w('vert_off_mid'), vertOffR: w('vert_off_right'), rasterListOff: w('voxel_raster_list_off'),
      introPalOff: w('introPalOff'), c466: 0, effectCounter: 0,
    };
    this.voxelPal2 = new Int16Array(16);
    this.on = { mergeFlash: true, updateTexture: true, mergeFlash2: true, copyStillToBuffer: true, drawPictureVoxel: true, removePanelLamelsVoxel: true,
      doMovement: true, moveEffect: true, adjustOffsets: true, c2p_1to4_static2: true, clearCanvasVoxel: true, doVertStripes2: true, doVertStripes2b: true,
      doVoxel: true, moveStillBuffer: true };
    this.ybuffer = new Int16Array(96);
    if (sabotage === 'voxel') this.s.px += 1 << 16;
  }

  // ---------------------------------------------------------------- precalc_voxel (main line, VBL 3851)
  precalc() {
    const m = this.m; const D = m.data; const P = (this.p = {});
    m.screenpointer = m.screen1;
    P.still1 = m.screen1 + 32000; P.still2 = P.still1 + 96 * 4 * 8; P.still3 = P.still2 + 96 * 4 * 8;
    m.screenpointer2 = m.screen2;
    let d0 = m.screen2 + 0x10000;
    P.heightMap = d0; d0 += 0x10000;
    P.offsetList = d0; let d1 = d0 + 1000; P.left0 = d1; d1 += 6002; P.right12 = d1; d1 += 1392; P.hm = d1;
    d0 += 0x10000;
    P.cshift1 = d0; d1 = d0 + 200; P.vertical = d1; d1 += 17204; P.canvas = d1; d1 += 18432 + 1000; P.vdiv = d1; d1 += 6400;
    d0 += 0x10000;
    P.cshift2 = d0; d1 = d0 + 200; P.inner1 = d1; d1 += 12098; P.inner2 = d1; d1 += 12098; P.colormap = d1; d1 += 17462; P.panel1 = d1;
    this.copyChunkyTable('cshift1', 'cshift2');
    m.crank('colormapdithercrk', P.colormap);
    m.crank('heightmapcrk', P.hm);
    const n = m.crank('panel1crk', P.panel1);
    m.mem.fill(0, P.panel1 + n, P.panel1 + n + 256);                 // REPT 64 move.l d0,(a1)+ after the depack
    this.makeVoxelDivTable(); this.genSomeList(); this.generateDivTable();
    this.genCode();
    this.planarToChunky(P.hm + 128, P.heightMap, 86 * 320);          // d4 as genVerticalStaticCode left it
    this.prepColormap(P.colormap + 1024 + 54, P.heightMap + 1);
  }
  copyChunkyTable(a, b) {
    const m = this.m;
    m.mem.set(m.data.u8(a).subarray(0, 144), this.p.cshift1);
    m.mem.set(m.data.u8(b).subarray(0, 144), this.p.cshift2);
  }
  makeVoxelDivTable() {
    const m = this.m; let a = this.p.vdiv;
    for (let d1 = 10; d1 < 110; d1++) for (let d0 = 0; d0 < 16; d0++) {
      let d5 = divs(muls(33 - d0, 50), d1); d5 = w16(-(w16(d5) * 4));
      m.ww(a, d5); m.ww(a + 2, d5); a += 4;
    }
  }
  genSomeList() {
    const m = this.m; let a0 = this.p.offsetList; let a1 = this.p.offsetList + 0x10000;
    for (let d0 = 1; d0 <= 400; d0++) { const v = u16(d0 * 96); m.ww(a0, v); a0 += 2; a1 -= 2; m.ww(a1, v); }
  }
  // generateDivTable: at divTable equ $2000: 16.16 of i/96 for i = 0..99 up, its negation down
  generateDivTable() {
    const m = this.m; let a0 = 0x2000; let a1 = 0x2000;
    for (let d0 = 0; d0 < 100; d0++) {
      let d2 = divs(d0, 96); const d3 = d2 & 0xffff;
      d2 = d2 & 0xffff0000; d2 = d2 >>> 1;
      d2 = divs(d2, 96);
      d2 = lo(d2, d2 + d2); d2 = swap(d2); d2 = lo(d2, d3); d2 = swap(d2);
      m.wl(a0, d2); a0 += 4; a1 -= 4; m.wl(a1, -d2 | 0);
    }
  }
  // planarToChunky: 4 planes -> one byte a pixel, value*4, in two copies 32 KiB apart. d4 is not
  // cleared between pixels, so each byte keeps 2 bits of the pixel before it (as the original).
  planarToChunky(a0, a1, d4) {
    const m = this.m; let a3 = a1 + 32768; let X = 0;
    const roxl = (v) => { const nx = (v >>> 15) & 1; const r = ((v << 1) | X) & 0xffff; X = nx; return r; };
    for (let y = 0; y < 128; y++) {
      for (let g = 0; g < 8; g++) {
        let d0 = m.rw(a0) & 0xffff; let d1 = m.rw(a0 + 2) & 0xffff; let d2 = m.rw(a0 + 4) & 0xffff; let d3 = m.rw(a0 + 6) & 0xffff; a0 += 8;
        for (let p = 0; p < 16; p++) {
          d3 = roxl(d3); d4 = roxl(d4); d2 = roxl(d2); d4 = roxl(d4); d1 = roxl(d1); d4 = roxl(d4); d0 = roxl(d0); d4 = roxl(d4);
          for (let k = 0; k < 2; k++) { const b = d4 & 0xff; const r = b + b; X = r > 0xff ? 1 : 0; d4 = (d4 & 0xff00) | (r & 0xff); }
          m.mem[a1] = d4 & 0xff; a1 += 2; m.mem[a3] = d4 & 0xff; a3 += 2;
        }
      }
      a0 += 160 - 64;
    }
  }
  prepColormap(a0, a1) {
    const m = this.m; a0 += 16384 - 128; let a3 = a1 + 32768;
    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 128; x++) { const v = (m.mem[a0++] * 4) & 0xff; m.mem[a1] = v; m.mem[a3] = v; a1 += 2; a3 += 2; }
      a0 -= 256;
    }
  }

  // the generated c2p code, as op lists: {k: 'lea'|'jmp'|'single'|'or'|'movew', size, disp, reg}
  genCode() {
    const rowLeft = (opsFn) => { const r = []; for (let row = 0; row < 30; row++) r.push(opsFn(row * 320)); return r; };
    const single = (disp) => ({ k: 'single', size: 6, disp });
    const or = (disp, reg = 'a6') => ({ k: 'or', size: 8, disp, reg });
    // genLeft0Code: 24 x (move.l;or.l;movep) at +0,+1,+8,+9,...
    this.left0 = rowLeft((b) => { const o = []; let d = b; for (let i = 0; i < 12; i++) { o.push(or(d)); d += 1; o.push(or(d)); d += 7; } return o; });
    // genLeft4Code: single@+0, then (or@+1, or@+8) x 11, or@+89, single@+96
    this.left4 = rowLeft((b) => { const o = [single(b)]; let d = b; for (let i = 0; i < 11; i++) { d += 1; o.push(or(d)); d += 7; o.push(or(d)); } d += 1; o.push(or(d)); d += 7; o.push(single(d)); return o; });
    // genLeft8Code: (or@+1, or@+8) x 12
    this.left8 = rowLeft((b) => { const o = []; let d = b; for (let i = 0; i < 12; i++) { d += 1; o.push(or(d)); d += 7; o.push(or(d)); } return o; });
    // genLeft12Code: single@+1, (or@+8, or@+9) x 11, or@+96, single@+97
    this.left12 = rowLeft((b) => { let d = b + 1; const o = [single(d)]; for (let i = 0; i < 11; i++) { d += 7; o.push(or(d)); d += 1; o.push(or(d)); } d += 7; o.push(or(d)); d += 1; o.push(single(d)); return o; });
    // genDrawSky: 10 rows: jmp 2(pc,d0); move.w d1 x 12 at 94..6 (- 8 each); move.w d2 at -2
    this.sky = [];
    for (let r = 0; r < 10; r++) { const o = []; let d2 = 12 * 8 + 6 + r * 320; for (let i = 0; i < 12; i++) { d2 -= 8; o.push({ k: 'movew', size: 4, disp: d2, reg: 'd1' }); } d2 -= 8; o.push({ k: 'movew', size: 4, disp: d2, reg: 'd2' }); this.sky.push(o); }
    // genVerticalStaticCode: 86 rows x 24 or-ops (8 at a6, 8 at a5, 8 at a4); byte offsets kept
    // for the rts adjustOffsets writes
    this.vertical = []; let off = 0;
    for (let r = 0; r < 86; r++) {
      const ops = []; let d = r * 320;
      for (const reg of ['a6', 'a5', 'a4']) for (let i = 0; i < 4; i++) { ops.push(or(d, reg)); d += 1; ops.push(or(d, reg)); d += 7; }
      this.vertical.push({ start: off, ops }); off += 8 + 24 * 8;
    }
    this.verticalEnd = off; this.verticalRts = new Set([off]);
  }

  // ---------------------------------------------------------------- init_voxel (main line, VBL 4225)
  init() {
    const m = this.m;
    this.s.tbwait = 349;                                                // VOXEL_UNDERLINE_WAIT: motus.s's equ 349
    const pal = this.introPal.subarray(0, 16);                          // DO_SOLID 1: introPal, row 0
    m.later((p) => { for (let i = 2; i < 16; i++) p[i] = pal[i]; });
    for (let i = 2; i < 16; i++) this.voxelPal2[i] = pal[i];
    this.s.c466 = 0;
    m.vblHandler = (f) => this.vbl(f);
    this.flower.beProductiveScroll2VBL();
    this.clearCanvasVoxel(); this.moveEffect(); this.doVertStripes2(); this.doVertStripes2b();
  }

  // the main loop, one pass: the part before the next VBL handler, and after it
  preHalf() {
    if (this.s.doCopyAndStopEffect === 0) return false;
    this.clearCanvasVoxel(); this.moveEffect(); this.flower.beProductiveScroll2VBL();
    this[this.voxelList[this.s.voxelListOff >> 2]]();
    return true;
  }
  postHalf(rendered) {
    const m = this.m;
    if (rendered) {
      this.doVertStripes2();                                             // after the handler: it interrupts doVoxel
      m.setBase(m.screenpointer2);
      this[this.c2pList[this.s.voxelListOff >> 2]]();
      this.doVertStripes2b(); this.doMovement();
    } else this.moveStillBuffer();
    this.s.effectCounter++;
    m.setBase(m.screenpointer2);
    m.swapscreens();
    return !this.on.copyStillToBuffer;                                 // cmp.w #$4e75,copyStillToBuffer: the end
  }

  // ---------------------------------------------------------------- voxel1_vbl
  vbl(frame) {
    const m = this.m; const s = this.s;
    s.c466++;
    m.palette[0] = 0;
    if (s.underLineHax) m.palette[1] = 0x111;
    const open = --s.tbwait < 0;
    for (let i = 2; i < 16; i++) m.palette[i] = this.voxelPal2[i];
    if (s.voxelListOff === 16) {
      if (this.on.mergeFlash) this.mergeFlash();
      if (s.vertStripesDone === 0 && this.on.mergeFlash2) this.mergeFlash2();
    }
    if (s.voxelScreenOff === 160 - 96 && --s.ttttw < 0 && this.on.drawPictureVoxel) this.drawPictureVoxel();
    if (s.vertWaiter < 17 && this.on.removePanelLamelsVoxel) this.removePanelLamelsVoxel();
    m.musicTick();
    frame.at(29 + 1, (p) => { p[0] = 0x111; });
    if (!open) { frame.borders = 'closed'; frame.at(29 + 200, (p) => { p[0] = 0; }); return; }
    // tboc, then timer_b_close_curtain_stable_voxel at the end of line 198: opens the bottom
    // border (line 262) and sets the underline's palette
    frame.borders = 'bottom';
    frame.at(29 + 200, (p) => {
      p[0] = 0;
      const row = this.tab[s.tbOff >> 1] >> 1;
      for (let i = 0; i < 15; i++) p[1 + i] = this.tabFull[row + i];
      s.underLineHax = -1;
      if (s.tbOff === 30 * 2 && --s.framewait >= 0) return;
      s.tbOff -= 2;
      if (s.tbOff < 0) s.tbwait = 32000;
    });
  }

  mergeFlash() {
    const m = this.m; const s = this.s;
    if (--s.mfWaiter >= 0) return;
    s.mfWaiter = 3;
    const row = this.introPal.subarray(s.flashPalOff >> 1, (s.flashPalOff >> 1) + 16);
    this.voxelPal2.set(row);
    m.palette[1] = row[1];                                              // move.w d0,$ffff8242: d0's low word = the row's word 1
    if (this.on.updateTexture) { this.copyChunkyTable('cshift1d', 'cshift2d'); this.on.updateTexture = false; }
    m.palette[0] = 0;                                                   // move.w #0,$fff8240
    s.flashPalOff -= 32;
    if (s.flashPalOff < 0) { this.on.mergeFlash = false; s.mfWaiter = 0; }
  }
  mergeFlash2() {
    const m = this.m; const s = this.s;
    if (--s.mf2Waiter < 0) {
      s.underLineHax = 0; s.mf2Waiter = 2;
      this.on.doMovement = false; s.doCopyAndStopEffect = 0;
      const row = this.introPal.subarray(s.flashPalOff >> 1, (s.flashPalOff >> 1) + 16);
      this.voxelPal2.set(row);
      m.palette[0] = 0; m.palette[1] = row[1];
      s.flashPalOff -= 32;
      if (s.flashPalOff < 0) { this.on.mergeFlash2 = false; s.offset_adjust = 0; s.mf2Waiter = 0; s.flashPalOff = 32 * 7; }
    }
    if (this.on.copyStillToBuffer) this.copyStillToBuffer();
  }
  copyStillToBuffer() {
    const m = this.m; const P = this.p; let a0 = m.screenpointer + 64 + 4 * 160;
    let a1 = P.still1; let a2 = P.still2; let a3 = P.still3;
    for (let y = 0; y < 96; y++) {
      m.mem.copyWithin(a1, a0, a0 + 32); m.mem.copyWithin(a2, a0 + 32, a0 + 64); m.mem.copyWithin(a3, a0 + 64, a0 + 96);
      a1 += 32; a2 += 32; a3 += 32; a0 += 320;
    }
    this.on.copyStillToBuffer = false;
  }

  drawPictureVoxel() {
    const m = this.m; const s = this.s; let a0 = this.p.panel1 + 64 * 2;
    let a1 = m.screenpointer + 160; let a2 = m.screenpointer2 + 160;
    const d0 = u16(s.drawOffVoxel);
    if (s.even === 0) {                                                 // .filler
      a1 += 62 + 2 * 160 + 2 + w16(d0); a2 += 62 + 2 * 160 + 2 + w16(d0);
      const words = [-1, -1, -1, 0xfff0, -1, -1, -1, -1, 0x0fff, -1, -1, -1];
      words.forEach((v, i) => { m.ww(a1 + i * 8, v); m.ww(a2 + i * 8, v); });
      s.drawOffVoxel = w16(s.drawOffVoxel + 2 * 160);
      if (s.drawOffVoxel === w16(192 * 160)) this.on.drawPictureVoxel = false;
      return;
    }
    a1 += w16(d0); a2 += w16(d0);
    const q = w16(divs(d0, 160));
    a0 += w16(q << 6);
    for (let r = 0; r < 5; r++) for (let h = 0; h < 2; h++) {
      const o = r * 160 + h * 32;
      m.mem.copyWithin(a1 + o, a0, a0 + 32); m.mem.copyWithin(a2 + o, a0, a0 + 32); a0 += 32;
    }
    if (s.even > 0) {
      s.drawOffVoxel = w16(s.drawOffVoxel + 10 * 160);
      if (s.drawOffVoxel >= w16(200 * 160)) { s.even = -s.even; s.drawOffVoxel = w16(195 * 160); }
    } else {
      s.drawOffVoxel = w16(s.drawOffVoxel - 10 * 160);
      if (s.drawOffVoxel < 0) { s.even = 0; s.drawOffVoxel = 4 * 160; }
    }
  }

  removePanelLamelsVoxel() {
    const m = this.m; const s = this.s; let a6 = m.screenpointer2; const T = this.routListTab;
    const run = (name, a0) => {
      const rows = { 'removePanelLamelsVoxel .clear1': [6, 7], 'removePanelLamelsVoxel .clear2': [4, 5, 8, 9], 'removePanelLamelsVoxel .clear3': [2, 3, 10, 11], 'removePanelLamelsVoxel .clear4': [0, 1, 12, 13] }[name];
      if (name === 'removePanelLamelsVoxel .noClear2') { this.on.removePanelLamelsVoxel = false; return; }
      if (!rows) { if (name !== 'removePanelLamelsVoxel .noClear') throw new Error(`voxel: routList ${name}`); return; }
      for (const r of rows) m.mem.fill(0, a0 + r * 160, a0 + r * 160 + 64);
    };
    const entry = (off) => this.routList[13 + (w16(off) >> 2)];
    for (let k = 0; k < 14; k++) {
      if (s.flipVoxel < 0) T[k] = w16(T[k] - 4);
      run(entry(T[k]), a6);
      a6 += 160 * 14;
    }
    s.flipVoxel = -s.flipVoxel;
  }

  // ---------------------------------------------------------------- main-line routines
  clearCanvasVoxel() {
    if (!this.on.clearCanvasVoxel) return;
    const m = this.m; const s = this.s; let d0 = 0xf0; let d1 = 0x0f;
    if (s.voxelScreenOff !== 160 - 96 && this.voxelList[s.voxelListOff >> 2] === 'doVoxel') [d0, d1] = [d1, d0];
    const a = this.p.canvas;
    for (let i = 0; i < 40 * 96 * 2 / 4; i++) m.wl(a + i * 4, i & 1 ? d1 : d0);
  }

  moveEffect() {
    if (!this.on.moveEffect) return;
    const m = this.m; const s = this.s; let a0 = m.screenpointer2;
    const d0 = s.voxelScreenOff;
    if (d0 >= 0) {
      a0 += w16(d0) + 4 * 160;
      if (d0 === 0) { for (let i = 0; i < 24; i++) { for (const y of [0, 320, 640, 960]) m.mem.fill(0, a0 + y, a0 + y + 8); a0 += 4 * 320; } }
      else { for (let i = 0; i < 24; i++) { for (const y of [0, 320, 640, 960]) m.mem.fill(0, a0 + y - 8, a0 + y + 8); a0 += 4 * 320; } }
      if (s.stopRout === 0) { this.on.moveEffect = false; return; }
    }
    if (--s.herper >= 0) return;
    s.herper = -1;
    s.voxelListOff += 4;
    if (s.voxelListOff !== 16) return;
    s.voxelListOff = 0; s.voxelScreenOff += 8;
    if (s.voxelScreenOff !== 160 - 96) return;
    s.herper = 32000; s.doVert = 0; s.stopRout = 0; s.voxelListOff = 16;
  }

  doMovement() {
    if (!this.on.doMovement) return;
    const s = this.s;
    if (--s.mvWaiter < 0 && --s.mvTimes >= 0) s.phi = w16(s.phi + 4); else s.phi = 148;
    s.phi &= 511;
    s.px = (s.px - 0x1d000) | 0; s.px = (s.px & 0x007fffff) | 0;     // and.w #127 on px's high word
    s.py = (s.py + 0x18000) | 0; s.py = (s.py & 0x007fffff) | 0;
  }

  doVertStripes2() {
    if (!this.on.doVertStripes2) return;
    const m = this.m; const s = this.s;
    if (s.doVert !== 0) return;
    if (--s.vertWaiter >= 0) return;
    const a0 = this.p.canvas;
    let d7 = s.stripeOffset;
    if (d7 > 4 * 96) { d7 = 4 * 96; s.vertStripesDone = 0; s.flashPalOff = 7 * 32; }
    for (let k = 96 - (d7 >> 2); k < 96; k++) m.wl(a0 + 32 * 4 + 18364 - 96 * 2 * k, 0);
    d7 = Math.min(s.stripeOffset, 4 * 96);
    for (let k = 96 - (d7 >> 2); k < 96; k++) m.wl(a0 + 32 * 4 + 96 * 2 * k, 0);
    s.stripeOffset += 8;
    if (s.stripeOffset > 4 * 97) s.stripeOffset = 4 * 97;
  }

  doVertStripes2b() {
    if (!this.on.doVertStripes2b) return;
    const m = this.m; const s = this.s;
    if (s.doVert !== 0 || s.vertWaiter >= 0) return;
    let a6 = m.screenpointer2; if (s.voxelScreenOff >= 0) a6 += w16(s.voxelScreenOff);
    const usp = a6; a6 = (a6 + s.off_left) | 0;
    let d6 = 0xfff0;
    const and = (a) => m.ww(a, m.rw(a) & d6);
    let d7 = Math.min(s.stripeOffset, 96 * 4); d7 = Math.min(d7, 12 * 4);
    for (let k = 12 - (d7 >> 2); k < 12; k++) and(a6 + (6 + 24 + 3200 + 4 * 160 - 26 * 160) - 320 * k);
    d7 = Math.min(s.stripeOffset, 96 * 4);
    if (d7 <= (95 - 12) * 4) return;
    a6 = (usp + s.off_right) | 0; d6 = 0x0fff;
    const n = (d7 - (96 - 12) * 4) >> 2;
    const y0 = 6 + 48 - 20 * 160 + 16;
    for (let k = 13 - n; k < 13; k++) and(a6 + y0 + 320 * k);
    if (s.stripeOffset >= 4 * 97) {
      and(a6 + y0);
      and(a6 + y0 + 160 + 2 - 8);                                       // IFNE DO_SOLID
      m.ww(a6 + y0 + 160 + 2 - 48, m.rw(a6 + y0 + 160 + 2 - 48) & 0xfff0);
    }
  }

  // ---------------------------------------------------------------- the voxel (doVoxel / doVoxel2)
  doVoxel() { if (this.on.doVoxel) this.#voxel(['d1', 'd4']); }
  doVoxel2() { this.#voxel(['d4', 'd1']); }
  #voxel(order) {
    const m = this.m; const s = this.s; const P = this.p;
    const sinPhi = this.sin[s.phi]; const cosPhi = this.sin[128 + s.phi];
    this.ybuffer.fill(-(96 - 1) * 4);
    let d0 = 1; let d1 = s.pz | 0;
    const usp = P.canvas + 500;
    const d3h = P.offsetList & 0xffff0000; const d4h = P.cshift2 & 0xffff0000; const d6h = P.heightMap & 0xffff0000; const d1h = P.cshift1 & 0xffff0000;
    d1 = swap(d1);
    while (d1 < (50 << 16)) {
      d1 = swap(d1);
      let d2 = muls(d1, sinPhi); d2 = (d2 + d2) | 0; const a3 = d2;
      d2 = muls(d1, cosPhi); d2 = (d2 + d2) | 0; const a4 = d2;
      d2 = (-a4 - a3) | 0;
      let d7 = (s.px >>> 16) << 16;
      d2 = (d2 + d7) | 0; d2 = (d2 + d2) | 0; d2 = swap(d2);
      const a1 = w16(d2);
      const savedD0 = d0;
      let e0 = swap((a4 - a3 + d7) | 0);
      let d5 = (a3 - a4) | 0; d7 = (s.py >>> 16) << 16; d5 = (d5 + d7) | 0;
      d2 = swap((-a3 - a4 + d7) | 0);
      d7 = d5 << 8; d5 = swap(d5); d7 = swap(d7);
      let t = w16(e0); t = w16(t + t); t = w16(t - a1); t = w16(t + t); t &= -4;
      const slopeX = swap(m.rl(0x2000 + w16(t)));                       // a3
      d2 = lo(d2, w16(d2 - d5)); d2 = lo(d2, w16(d2 * 4));
      let dd = m.rl(0x2000 + w16(d2));
      const savedD1 = d1;
      dd = swap(dd << 8); const slopeY = dd;                             // a2
      d0 = lo(dd, d7);
      d2 = a1 & 0xffff;
      const a0v = P.vdiv + w16(w16(w16(d1) - 10) << 6);
      this.#inner(order, { d0, d2, slopeX, slopeY, a0v, d3h, d4h, d6h, d1h, usp });
      d1 = savedD1; d0 = savedD0;
      d1 = (d1 + d0) | 0;
      const sum = (d0 >>> 0) + 0x40000000; const X = sum > 0xffffffff ? 1 : 0; d0 = (sum + X) | 0;   // add.l #INCVAL; addx.l d5(=0)
      d1 = swap(d1);
    }
  }

  // the generated inner loop (voxelInner1/2): 48 columns, alternating cshift tables
  #inner(order, r) {
    const m = this.m; const mem = m.mem;
    let { d0, d2 } = r; const a3 = r.slopeX; const a2 = r.slopeY;
    let a1 = 0; let yi = 0;
    for (let col = 0; col < 48; col++) {
      const reg = order[col & 1]; const regH = reg === 'd1' ? r.d1h : r.d4h;
      let d6 = (d0 & 0xff00) | (d2 & 0xff); d6 &= -2;                   // move.w d0,d6; move.b d2,d6; and.w d7(-2),d6
      const sum = (d2 >>> 0) + (a3 >>> 0); const X = sum > 0xffffffff ? 1 : 0; d2 = sum | 0;
      d2 = lo(d2, (d2 & 0xffff) + X);                                   // addx.w d5(=0),d2
      d0 = lo(d0, d0 + a2);                                             // add.w a2,d0
      let a4 = (r.d6h | (d6 & 0xffff)) >>> 0;
      const hb = mem[a4]; a4++;
      a1 = w16(m.rw(r.a0v + w16(hb)));                                  // move.w (a0,dN.w),a1: dN's low byte only (high bytes 0)
      let d3 = this.ybuffer[yi++];
      const a6 = (r.d3h | (d3 & 0xffff)) >>> 0;
      d3 = w16(d3 - a1);
      if (d3 > 0) continue;                                             // bgt .incr
      this.ybuffer[yi - 1] = a1;
      const cb = mem[a4];
      const tab = (regH | cb) >>> 0;
      const v = m.rl(tab);
      const base = (r.usp + w16(m.rw(a6))) >>> 0;
      const n = (-d3) >> 2;                                             // jmp 2(pc,d3+200): the last -d3/4 of the 50 moves
      for (let j = 50 - n; j < 50; j++) m.wl(base + (-96 * 50 * 2 - 500 + col * 4) + 96 * 2 * (j + 1), v);
    }
  }

  // ---------------------------------------------------------------- c2p
  // run a generated row: lea (a0,d6),a0 (if `lea`); skip `skip` bytes of its ops; then the ops
  #ops(ops, skip, ctx) {
    const m = this.m; let b = 0; let i = 0;
    while (b < skip) { if (i >= ops.length) return; b += ops[i++].size; }
    if (b !== skip) throw new Error(`voxel: a jump lands inside an op (${skip})`);
    for (; i < ops.length; i++) this.#op(ops[i], ctx);
    void m;
  }
  #op(o, ctx) {
    const m = this.m;
    if (o.k === 'movew') { m.ww(ctx.a1 + o.disp, ctx[o.reg]); return; }
    let v = m.rl(ctx.a0); ctx.a0 += 4;
    if (o.k === 'or') { v |= m.rl(ctx.a0); ctx.a0 += 4; }
    const a = (ctx[o.reg ?? 'a6'] + o.disp) >>> 0;
    m.mem[a] = v >>> 24; m.mem[a + 2] = v >>> 16; m.mem[a + 4] = v >>> 8; m.mem[a + 6] = v;
  }
  #genRows(rows, ctx, skip) { for (const ops of rows) { ctx.a0 += w16(ctx.d6); this.#ops(ops, skip, ctx); } }
  #sky(ctx, skip) { for (const ops of this.sky) this.#ops(ops, skip, ctx); }
  // makeStep4/8/12 and the generated right12 steps: n pairs per row
  #step(kind, n, ctx, rows) {
    for (let r = 0; r < rows; r++) {
      const ops = [];
      if (kind === 4) ops.push({ k: 'single', size: 6, disp: 1 });
      else if (kind === 8) ops.push({ k: 'or', size: 8, disp: 1 });
      else { ops.push({ k: 'single', size: 6, disp: 0 }); ops.push({ k: 'or', size: 8, disp: 1 }); }
      for (let i = 0; i < n; i++) { ops.push({ k: 'or', size: 8, disp: 8 + 8 * i }); ops.push({ k: 'or', size: 8, disp: 9 + 8 * i }); }
      for (const o of ops) this.#op(o, ctx);
      ctx.a6 += 320;
      ctx.a0 += w16(ctx.d6) - kind;
    }
  }
  #stepCode(ctx, rows) {
    const ops = []; for (let i = 0; i < 12; i++) { ops.push({ k: 'or', size: 8, disp: 8 * i }); ops.push({ k: 'or', size: 8, disp: 8 * i + 1 }); }
    for (let r = 0; r < rows; r++) { this.#ops(ops, w16(ctx.d7), ctx); ctx.a6 += 320; ctx.a0 += w16(ctx.d6); }
  }

  #c2pTop(code, d6d7) {
    const m = this.m; const s = this.s; const P = this.p;
    const ctx = { a0: P.canvas + 10 * 96 * 2, a6: m.screenpointer2, d6: 0, d7: 0 };
    const d0 = s.voxelScreenOff;
    if (d0 >= 0) ctx.a6 += d0;
    ctx.a6 += 24 * 160;
    if (d0 < 0) { ctx.a6 += d0; const v = w16(-d0 * 2); [ctx.d6, ctx.d7] = d6d7(v); }
    ctx.a0 += 23 * 96 * 2; ctx.a6 += 23 * 320;
    for (const ops of code) { ctx.a0 += w16(ctx.d6); this.#ops(ops, w16(ctx.d7), ctx); }
  }
  // the sky (drawSky) and the panel's right half (step routines) of a moving c2p
  #c2pRight(mask, stepKind) {
    const m = this.m; const s = this.s; const P = this.p;
    const d5v = s.voxelScreenOff; let d0 = d5v;
    if (d0 <= -40) return;
    const ctx = { a0: P.canvas + 10 * 96 * 2, a6: (m.screenpointer2 + s.off_left) | 0, d6: 0, d7: 0, a1: 0, d1: -1, d2: mask };
    ctx.a6 += 64; d0 = w16(-(d0 - 64) * 2); ctx.d6 = d0; ctx.d7 = d0;
    ctx.a1 = ctx.a6 - 20 * 160; d0 = u16(d0) >>> 1; ctx.a1 += d0; d0 >>>= 1;
    this.#sky(ctx, d0);
    const idx = (d5v + 32) >> 3;
    const offs = [88, 80, 72, 64, 56, 48, 40, 32, 24, 16, 8, 0];
    ctx.a6 += offs[idx];
    this.#step(stepKind, idx, ctx, 21);
    ctx.a0 += 32 * 96 * 2; ctx.a6 += 320 + 33 * 320;
    this.#step(stepKind, idx, ctx, 31);
  }
  c2p_1to4_moving_4() { this.#c2pTop(this.left4, (v) => [w16(v - 4), w16(v - 2)]); this.#c2pRight(0b1111, 4); }
  c2p_1to4_moving_8() { this.#c2pTop(this.left8, (v) => [w16(v - 8), w16(v - 8)]); this.#c2pRight(0b11111111, 8); }
  c2p_1to4_moving_12() { this.#c2pTop(this.left12, (v) => [w16(v - 12), w16(v - 10)]); this.#c2pRight(0b111111111111, 12); }

  c2p_1to4_static() {
    const m = this.m; const s = this.s; const P = this.p;
    const ctx = { a0: P.canvas + 10 * 96 * 2, a6: m.screenpointer2, d6: 0, d7: 0 };
    const d0v = s.voxelScreenOff;
    if (d0v >= 0) ctx.a6 += d0v;
    ctx.a6 = (ctx.a6 + s.off_left) | 0;
    if (d0v < 0) { ctx.a6 += d0v; const v = w16(-d0v * 2); ctx.d6 = v; ctx.d7 = v; }
    ctx.a0 += 23 * 96 * 2; ctx.a6 += 23 * 320;
    this.#genRows(this.left0, ctx, w16(ctx.d7));
    let d0 = s.voxelScreenOff;
    if (d0 <= -32) return;
    const c2 = { a0: P.canvas + 10 * 96 * 2, a6: (m.screenpointer2 + s.off_left) | 0, d6: 0, d7: 0, a1: 0, d1: -1, d2: 0 };
    c2.a6 += 64; d0 = w16(-(d0 - 64) * 2); c2.d6 = d0; c2.d7 = d0;
    c2.a1 = c2.a6 - 20 * 160; d0 = u16(d0) >>> 1; c2.a1 += d0; d0 >>>= 1;
    this.#sky(c2, d0);
    this.#stepCode(c2, 21);
    c2.a0 += 32 * 96 * 2; c2.a6 += 320 + 33 * 320;
    this.#stepCode(c2, 31);
  }

  c2p_1to4_static2() {
    if (!this.on.c2p_1to4_static2) return;
    const m = this.m; const s = this.s; const P = this.p;
    if (s.mylameoff !== 47 * 4 + 4) {
      let a0 = P.canvas + 31 * 96 * 2; let a1 = a0 + 96 * 2; let a2 = a0 + 32 * 96 * 2 + 96 * 2; let a3 = a2 + 96 * 2;
      const d2 = s.mylameoff; a0 += d2; a1 += d2; a2 -= d2; a3 -= d2;
      m.wl(a0, 0); a0 += 4; m.wl(a1, 0); a1 += 4; a2 -= 4; m.wl(a2, 0); a3 -= 4; m.wl(a3, 0);
      for (let k = (d2 * 2) >> 3; k < 47; k++) { m.wl(a0, 0); a0 += 4; m.wl(a1, 0); a1 += 4; a2 -= 4; m.wl(a2, 0); a3 -= 4; m.wl(a3, 0); }
      if (--s.stripesWaiter < 0) { s.mylameoff += 4; if (s.mylameoff > 47 * 4 + 4) s.mylameoff = 47 * 4 + 4; }
    }
    const ctx = { a0: P.canvas + 10 * 96 * 2, a6: m.screenpointer2, d6: 0, d7: 0 };
    const d0v = s.voxelScreenOff;
    if (d0v >= 0) ctx.a6 += d0v;
    ctx.a5 = (ctx.a6 + s.off_mid) | 0; ctx.a4 = (ctx.a6 + s.off_right) | 0; ctx.a6 = (ctx.a6 + s.off_left) | 0;
    this.adjustOffsets(ctx);
    if (!this.on.c2p_1to4_static2) return;
    let d0 = 0;
    if (d0v < 0) { ctx.a6 += d0v; ctx.a5 += d0v; ctx.a4 += d0v; d0 = w16(-d0v * 2); ctx.d6 = d0; ctx.d7 = d0; }
    d0 = u16(d0) >>> 2;
    const a1 = ctx.a6 - 20 * 160; const a2 = ctx.a5 - 20 * 160; const a3 = ctx.a4 - 20 * 160;
    for (let r = 0; r < 10; r++) {
      const ops = [];
      for (let i = 0; i < 12; i++) ops.push({ k: 'w', size: 4, a: [a1, a2, a3][i >> 2] + r * 320 + 8 * i + 6 });
      let b = 0; let i = 0; while (b < d0) b += ops[i++].size;
      if (b !== d0) throw new Error('voxel: static2 jump lands inside an op');
      for (; i < 12; i++) m.ww(ops[i].a, -1);
    }
    // the vertical static code, cut short by the rts adjustOffsets writes
    for (const row of this.vertical) {
      if (this.verticalRts.has(row.start)) return;
      ctx.a0 += w16(ctx.d6);
      let b = row.start + 8 + 0; let i = 0; const target = row.start + 8 + w16(ctx.d7);
      while (b < target) { if (i >= row.ops.length) break; b += row.ops[i++].size; }
      if (b !== target) throw new Error('voxel: vertical jump lands inside an op');
      for (; i < row.ops.length; i++) { if (this.verticalRts.has(b)) return; this.#op(row.ops[i], ctx); b += row.ops[i].size; }
    }
  }

  adjustOffsets(ctx) {
    if (!this.on.adjustOffsets) return;
    const m = this.m; const s = this.s;
    if (s.offset_adjust !== 0) return;
    for (const [reg, x] of [['a6', 0], ['a5', 32], ['a4', 64]]) for (const g of [-1280, -960, -640, -320]) {
      const a = ctx[reg] + g + x;
      for (const o of [0, 8, 16, 24]) m.ww(a - 21 * 160 + o, 0);
      m.mem.fill(0, a - 20 * 160, a - 20 * 160 + 32);
    }
    if (--s.aoWaiterL < 0) { s.off_left += 4 * 160; if (s.off_left >= 220 * 160) s.off_left = 220 * 160; }
    if (--s.aoWaiterM < 0) { s.off_mid += 4 * 160; if (s.off_mid >= 220 * 160) s.off_mid = 220 * 160; }
    if (--s.aoWaiterR < 0) {
      s.off_right += 4 * 160;
      if (44 * 160 - s.off_right < 0) {
        if (s.skipnr > 13440 + 10 * 172) {
          for (const k of ['adjustOffsets', 'c2p_1to4_static2', 'clearCanvasVoxel', 'moveEffect', 'doVertStripes2', 'doVertStripes2b', 'doVoxel']) this.on[k] = false;
          return;
        }
        this.verticalRts.add(this.verticalEnd - s.skipnr);
        s.skipnr += 2 * 172;
      }
      if (s.off_right >= 220 * 160) s.off_right = 220 * 160;
    }
  }

  // moveStillBuffer (c2pplasma.s's, the demo build's): the three stills slide down
  moveStillBuffer() {
    if (!this.on.moveStillBuffer) return;
    const m = this.m; const s = this.s; const P = this.p;
    if (s.msFirst !== 0 && --s.msDerp < 0) {
      s.msFirst = 0;
      let a0 = m.screenpointer + 64; let a1 = m.screenpointer2 + 64;
      for (let i = 0; i < 50; i++) {
        for (let k = 0; k < 12; k++) for (const y of [160, 480]) { m.ww(a0 + y + 8 * k, 0); m.ww(a1 + y + 8 * k, 0); }
        a0 += 640; a1 += 640;
      }
    }
    const col = (src, dstOff, voff) => {
      let a = m.screenpointer2 + 4 * 160 + 64 + dstOff;
      let d1 = voff - 2; if (d1 < 0) d1 = 0;
      a = (a + muls(voff, 320)) | 0;
      for (let k = 0; k < 9; k++) m.mem.fill(0, a - 320 * k, a - 320 * k + 32);
      let s0 = src;
      for (let r = 95 - d1; r >= 0; r--) { m.mem.copyWithin(a, s0, s0 + 32); s0 += 32; a += 320; }
    };
    col(P.still1, 0, s.vertOffL); col(P.still2, 32, s.vertOffM); col(P.still3, 64, s.vertOffR);
    if (--s.msWaiterL < 0) { s.vertOffL += 3; if (s.vertOffL >= 103) s.vertOffL = 103; }
    if (--s.msWaiterM < 0) { s.vertOffM += 3; if (s.vertOffM >= 103) s.vertOffM = 103; }
    if (--s.msWaiterR < 0) {
      s.vertOffR += 3; s.rasterListOff += 12;
      if (s.vertOffR >= 103) { s.vertOffR = 103; this.on.moveStillBuffer = false; }
    }
  }
}
