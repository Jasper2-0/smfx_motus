// lens.js — part 10 "LENS" (lens.s, STANDALONE = 1, GENERATE_OFFSMAP / GENERATE_EYES = false,
// USE_MYM_DUMP = 0, SHOW_CPU = 1): the explode picture scrolls in, then a lens with a flare runs
// over the face along a spiral, its eyes following it, the SMFX logo animating below; then the
// eyes settle and the picture fades out while the tunnel precalcs.
//
// The lens is the generated unrolled c2p (genUnrolledCode1/2): per 8-pixel group 8 offset words
// into three chunky pictures, three table longs ORed, movep'd. Its layout is regular, so the
// port runs it as tables of rows and screen offsets. The flare is 16 depacked compiled sprites;
// #flare runs their instruction forms off the bytes and refuses anything else.
import { DATA_ADDR } from '../data-index.js';

const sw = (v) => (v << 16) >> 16;
const u16 = (v) => v & 0xffff;
const SPAN = 14 * 16 * 2;                                                // a chunky picture row, bytes

// EVIDENCE: motus.show [PROVEN]
export class Lens {
  constructor(m, { sabotage = '' } = {}) {
    this.m = m; this.sabotage = sabotage;
    this.on = { scroll: true, fixTopLine: true };
  }
  w(l) { return this.m.data.word(l); }

  // ---------------------------------------------------------------- init_lens (VBL 12095)
  pointers() {
    const m = this.m; const P = (this.p = {});
    let d0 = m.screen1;
    P.lc1 = d0 + 0x8000 + 5600; P.lc2 = P.lc1 + 9020;
    d0 += 0x10000; P.rc1 = d0 + 0x8000 + 5600; P.rc2 = P.rc1 + 9020; P.animation = P.rc2 + 9020;
    d0 += 0x10000; P.tab1 = d0; P.offsets = d0 + 16384; P.unrolled1 = P.offsets + 12288; P.leftEyeBuf = P.unrolled1 + 29208;
    d0 += 0x10000; P.tab2 = d0; P.unrolled2 = d0 + 16384; P.scroller = P.unrolled2 + 28330 + 2; P.ytable = P.scroller + 8000 + 63 * 2;
    P.clear = P.ytable + 200 * 2; P.xposTab = P.clear + 800 + 6560; P.eyeSprites = P.xposTab + 800; P.xeyesY = P.eyeSprites + 3000;
    d0 += 0x10000; P.tab3 = d0; P.lc3 = d0 + 16384; P.rc3 = P.lc3 + 9020; P.canvas = P.rc3 + 9020; P.xeyesLX = P.canvas + 600;
    P.xeyesRX = P.xeyesLX + 1200; P.directory = P.xeyesRX + 1200; P.rightEyeBuf = P.directory + 12000;
    d0 += 0x18000; P.explode = d0; d0 += 0x20000;
    P.even = d0; d0 += 118272 - 28672 + 4480; P.unEven = d0; d0 += 118272 - 28672 + 4480; P.unEven2 = d0;
  }
  // 12095..12123: scrubMem, the pointers, the depacks (flare, offsets, explode), haxEye, the
  // scroller, explode_scrollin_vbl
  init() {
    const m = this.m; const mem = m.mem; const D = m.data;
    mem.fill(0, m.screen1 + 800, m.screen1 + 800 + 1500 * 400);       // scrubMem: herp equ 1500
    this.pointers(); const P = this.p;
    m.screenpointer = m.screen1; m.screenpointer2 = m.screen2;
    m.crank('flarecrk', P.directory);
    for (let i = 0; i < 16; i++) m.wl(P.directory + 4 * i, (m.rl(P.directory + 4 * i) + P.directory - 2) | 0);
    m.crank('offsetsrc', P.offsets);
    m.crank('explode_src', P.explode);
    this.haxEye = new Uint8Array(160);
    for (let r = 0, k = 0; r < 10; r++) for (let b = 0; b < 2; b++) { const a = P.explode + 200 * 160 + 128 + 88 * 160 + r * 160 + (11 + b) * 8; this.haxEye.set(mem.subarray(a, a + 8), k); k += 8; }
    this.pal = { scroll: D.words('scrollPal'), fade: D.words('lens_fadeTab') };
    this.sub = D.words('sublist'); this.spiral = D.words('spiral');
    this.s = {
      c466: 0, times: this.w('_times'), yoffset: this.w('yoffset'), ydir: this.w('ydir'), xdir: this.w('xdir'), xPosition: this.w('xPosition'),
      screenXOff: this.w('screenXOff'), sxOld: 0, sxOlder: 0, yOld: 0, yOlder: 0, xdirOld: 0, xdirOlder: 0, xPositionOld: 0, chunkyMapOffset: this.w('chunkyMapOffset'),
      scrollWaiter: this.w('explode_scrollin_vbl .scrollWaiter'), scrollPalOff: this.w('scrollPalOff'), suboff: this.w('suboff'),
      spiralOff: 0, effectDone: 0, aniUp: this.w('aniUp'), aniVertOffWater: this.w('aniVertOffWater'), animationOff: this.w('animationOff'),
      aniWaiter: this.w('aniWaiter'), aniVertOff: this.w('aniVertOff'), topTimes: this.w('fixTopLine .times'),
      fadeActive: 0, fadeDelay: this.w('fadeDelay'), fadeOff: 0, fadeWaiter: this.w('lens_out_vbl .waiter'), fadeOutDone: -1,
      eyeWaiter: this.w('lens_out_vbl .eyewaiter'), finEyesOff: this.w('finEyesOff'), cinemaCol: 0x777,
      leftEyeOffset: 0, rightEyeOffset: 0, chunkyEyeOffset: 0, chunkyEyeOffset2: 0,
    };
    if (this.sabotage === 'lens') this.s.suboff += 2;
    this.finEye = D.words('finEyeOffset');
  }
  installScroll() { this.m.openCurtainCol = 0x777; this.m.vblHandler = (f) => this.scrollVbl(f); }

  // init_explode_lens_effect (in the main line from 12123; nothing it writes shows)
  precalc() {
    const m = this.m; const mem = m.mem; const P = this.p; const D = m.data;
    // generatexPositionTab: per 16-pixel block (screen x offset, chunkyMapOffset 30 .. 0)
    let a0 = P.xposTab;
    for (let g = 0; g < 11; g++) for (let i = 0; i < 16; i++) { m.ww(a0, 8 * g); m.ww(a0 + 2, 30 - 2 * i); a0 += 4; }
    // genTables: ytable for y = -62 .. 199
    for (let y = -62; y < 200; y++) m.ww(P.ytable + 2 * y, y * 160);
    this.calc1pxTab();
    this.generateChunky();
    m.crank('animation', P.animation);
    // genxeyesY: the eyes' per-y and per-x indices
    const run = (defs, step, at) => { let a = at; let d0 = 0; for (let i = 0; i < 7; i++) { for (let k = 0; k <= (defs[i] ?? 0); k++) { m.ww(a, d0); a += 2; } d0 += step; } };
    run(D.u8('xeyesYdefs'), 14, P.xeyesY); run(D.u8('xeyesLeftXdefs'), 2, P.xeyesLX); run(D.u8('xeyesRightXdefs'), 2, P.xeyesRX);
    this.initEyes();
    this.s.chunkyEyeOffset = 0; this.s.leftEyeOffset = 0; this.s.rightEyeOffset = 0;
    void mem;
  }
  // makeTab31/32/33: per (a, b, c) of 4-bit colours the long that ORs their plane bits
  calc1pxTab() {
    const m = this.m; const T = [1, 2, 3, 4].map((k) => m.data.u8(`TAB${k}`)); const L = (t, i) => (t[4 * i] << 24) | (t[4 * i + 1] << 16) | (t[4 * i + 2] << 8) | t[4 * i + 3];
    const P = this.p; let a5 = P.tab1;
    for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) for (let c = 0; c < 16; c++) { m.wl(a5, (L(T[1], c) & 0x20202020) | (L(T[0], b) & 0x40404040) | (L(T[0], a) & 0x80808080)); a5 += 4; }
    a5 = P.tab2;
    for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) for (let c = 0; c < 16; c++) { m.wl(a5, (L(T[2], c) & 0x04040404) | (L(T[2], b) & 0x08080808) | (L(T[1], a) & 0x10101010)); a5 += 4; }
    a5 = P.tab3;
    for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) for (let c = 0; c < 16; c++) { m.wl(a5, (L(T[3], c) & 0x01010101) | (L(T[3], b) & 0x02020202)); a5 += 4; }
  }
  // generateChunkyFromPic_new: the face (explode rows 201.., x 48..271) as colour*4, *64, *1024
  // words; d4 carries over between pixels (shifted out), and into the first from makeTab33 ($0202)
  generateChunky() {
    const m = this.m; const P = this.p; let a0 = P.explode + 200 * 160 + 128 + 160; let a1 = P.even; let a2 = P.unEven; let a3 = P.unEven2; let d4 = 0x0202;
    for (let y = 0; y < 199; y++) {
      a0 += 24;
      for (let blk = 0; blk < 14; blk++) {
        const p = [m.rw(a0), m.rw(a0 + 2), m.rw(a0 + 4), m.rw(a0 + 6)].map(u16); a0 += 8;
        for (let b = 15; b >= 0; b--) {
          for (const pl of [3, 2, 1, 0]) d4 = u16((d4 << 1) | ((p[pl] >> b) & 1));
          d4 = u16(d4 << 2); m.ww(a1, d4); a1 += 2;
          d4 = u16(d4 << 4); m.ww(a2, d4); a2 += 2;
          d4 = u16(d4 << 4); m.ww(a3, d4); a3 += 2;
        }
      }
      a0 += 24;
    }
    m.mem.fill(0, a1, a1 + 112 * 44); m.mem.fill(0, a2, a2 + 112 * 44); m.mem.fill(0, a3, a3 + 112 * 44 + 140 * 4 * 44);
  }

  // ---------------------------------------------------------------- the eyes' precalc
  initEyes() {
    const m = this.m; const D = m.data; const P = this.p; const mem = m.mem;
    const mv = D.words('movementLeft');
    for (const side of ['left', 'right']) {
      const rows = side === 'left' ? 11 : 10;
      // 11 rows of 16 bytes from the sprite (the right one is 10 rows: its copy reads on into maskRight)
      const src = side === 'left' ? D.u8('spriteLeft') : Uint8Array.from([...D.u8('spriteRight'), ...D.u8('maskRight')]);
      mem.set(src.subarray(0, 11 * 16), P.eyeSprites);
      // shift15 / shift1510: 15 more copies, each one pixel right; roxr d0,d4,d1,d5,d2,d6,d3,d7 —
      // one X chain through planes, rows and copies (shift1510 clears it once first; shift15
      // inherits genxeyesY's last addq: 0)
      let a0 = P.eyeSprites; let a1 = a0 + rows * 16; let x = 0;
      for (let t = 0; t < 15; t++) {
        for (let r = 0; r < rows; r++) {
          const w = []; for (let i = 0; i < 8; i++) w.push(u16(m.rw(a0 + 2 * i))); a0 += 16;
          // roxr d0, d4, d1, d5, d2, d6, d3, d7: each plane's two words as one 32-bit chain
          for (const [h, l] of [[0, 4], [1, 5], [2, 6], [3, 7]]) {
            const nh = (w[h] >>> 1) | (x << 15); x = w[h] & 1;
            const nl = (w[l] >>> 1) | (x << 15); x = w[l] & 1;
            w[h] = nh; w[l] = nl;
          }
          for (let i = 0; i < 8; i++) m.ww(a1 + 2 * i, w[i]);
          a1 += 16;
        }
      }
      for (let k = 0; k < 41; k++) {
        let d0 = mv[2 * k]; let d1 = mv[2 * k + 1];
        if (side === 'right') { d0 -= 1; d1 -= 1; }
        this.genEyeFrame(side, d0, d1);
      }
    }
    this.s.chunkyEyeOffset = 0; this.s.chunkyEyeOffset2 = 0;
  }
  genEyeFrame(side, d0, d1) {
    const m = this.m; const D = m.data; const P = this.p; const s = this.s; const mem = m.mem;
    const left = side === 'left'; const rows = left ? 11 : 10;
    const canvas = P.canvas + rows * 2 * 8;
    mem.fill(0, canvas, canvas + rows * 16);
    const xt = D.words(left ? 'xtable' : 'xtableRight');
    let a0 = P.eyeSprites + sw(xt[2 * d0]); let a1 = P.canvas + sw(xt[2 * d0 + 1]) + sw(left ? d1 << 4 : (d1 << 4) - 32);
    mem.copyWithin(a1, a0, a0 + rows * 16);
    const mask = D.u8(left ? 'maskLeft' : 'maskRight'); const face = D.u8(left ? 'faceLeft' : 'faceRight');
    for (let i = 0; i < rows * 16; i += 4) {
      const mv = (mask[i] << 24) | (mask[i + 1] << 16) | (mask[i + 2] << 8) | mask[i + 3];
      const fv = (face[i] << 24) | (face[i + 1] << 16) | (face[i + 2] << 8) | face[i + 3];
      m.wl(canvas + i, (m.rl(canvas + i) & mv) | fv);
    }
    this.makeChunky(left, canvas);
    const buf = (left ? P.leftEyeBuf + s.leftEyeOffset : P.rightEyeBuf + s.rightEyeOffset);
    mem.copyWithin(buf, canvas, canvas + rows * 16);
    if (left) s.leftEyeOffset += 11 * 16; else s.rightEyeOffset += 10 * 16;
  }
  // makeChunky(Right): the eye's pixels per line (skip, count, second count from the defs) into
  // the three chunky eye buffers
  makeChunky(left, canvas) {
    const m = this.m; const P = this.p; const s = this.s;
    const defs = m.data.words(left ? 'leftEyeDefs' : 'rightEyeDefs');
    const off = left ? s.chunkyEyeOffset : s.chunkyEyeOffset2;
    let a3 = (left ? P.lc1 : P.rc1) + off; let a4 = (left ? P.lc2 : P.rc2) + off; let a5 = (left ? P.lc3 : P.rc3) + off;
    if (left) s.chunkyEyeOffset += 220; else s.chunkyEyeOffset2 += 220;
    let a0 = canvas; let k = 0; let d4 = this.eyeD4 ?? 0;
    const pix = (w, n) => {
      for (let i = 0; i <= n; i++) {
        for (const pl of [3, 2, 1, 0]) { d4 = u16((d4 << 1) | ((w[pl] >> 15) & 1)); w[pl] = u16(w[pl] << 1); }
        d4 = u16(d4 << 2); m.ww(a3, d4); a3 += 2; d4 = u16(d4 << 4); m.ww(a4, d4); a4 += 2; d4 = u16(d4 << 4); m.ww(a5, d4); a5 += 2;
      }
    };
    for (;;) {
      let w = [m.rw(a0), m.rw(a0 + 2), m.rw(a0 + 4), m.rw(a0 + 6)].map(u16); a0 += 8;
      const sh = defs[k++]; if (sh === 0) break;
      w = w.map((v) => u16(v << sh));
      pix(w, defs[k++]);
      const n2 = defs[k++];
      if (n2 < 0) { a0 += 8; continue; }
      const w2 = [m.rw(a0), m.rw(a0 + 2), m.rw(a0 + 4), m.rw(a0 + 6)].map(u16); a0 += 8;
      pix(w2, n2);
    }
    this.eyeD4 = d4;
  }

  // ---------------------------------------------------------------- the scroll-in
  scrollVbl(frame) {
    const m = this.m; const s = this.s;
    m.setBase(m.screenpointer2); s.c466++;
    frame.borders = 'closed';
    frame.at(29 + 1, (p) => { p[0] = m.curtainCol; }); frame.at(29 + 200, (p) => { p[0] = 0; });
    const o = s.scrollPalOff >> 1; for (let i = 0; i < 16; i++) m.palette[i] = this.pal.scroll[o + i];
    m.palette[0] = 0;
    if (--s.scrollWaiter < 0) { s.scrollWaiter = 5; s.scrollPalOff += 32; if (s.scrollPalOff > 7 * 32) s.scrollPalOff = 7 * 32; }
    if (this.on.scroll) this.scrollInExplode();
    m.swapscreens();
    m.musicTick();
  }
  // scrollInExplode: the picture's rows from the scroller (160 bytes a line, 2 bytes in)
  scrollInExplode() {
    const m = this.m; const s = this.s; const mem = m.mem;
    let a0 = this.p.explode + 128 + 160; let a1 = m.screenpointer2; let d1;
    const y = s.yoffset;
    if (y < 0) { d1 = 1; a0 += sw(-y * 160); } else { d1 = y; a1 += sw((y + 1) * 160) - sw(y * 160); }
    a1 -= 2;
    for (let l = d1; l < 200; l++) { mem.copyWithin(a1 + 2 + 160 * l, a0, a0 + 160); a0 += 160; }
    const v = this.sub[s.suboff >> 1]; s.suboff += 2; if (s.suboff > 250) s.suboff = 250;
    s.yoffset -= v;
    if (s.yoffset < -200) { s.yoffset = -200; if (--s.times < 0) this.on.scroll = false; }
  }

  // ---------------------------------------------------------------- run_explode_lens_effect
  startLens() { const s = this.s; s.ydir = 1; s.yoffset = -62; this.m.vblHandler = (f) => this.lensVbl(f); }
  cinema(frame) {
    frame.borders = 'closed';
    frame.at(29 + 1, (p) => { p[0] = this.s.cinemaCol; }); frame.at(29 + 200, (p) => { p[0] = 0; });   // timer_b_cinema
  }
  lensVbl(frame) {
    const m = this.m; const s = this.s;
    s.c466++; m.setBase(m.screenpointer2);
    this.cinema(frame);
    m.musicTick();
    this.usp = m.screenpointer2;
    this.logoAnimation();
    if (s.effectDone === 0) {
      this.restoreThing();
      this.changeBuffer();
      this.c2p();
      this.putFlare();
      this.fixTopBot();
      this.movePosition();
      const a = this.p.xposTab + sw(s.xPosition * 4);
      s.screenXOff = sw(m.rw(a)); s.chunkyMapOffset = sw(m.rw(a + 2));
      if (this.on.fixTopLine) this.fixTopLine();
    }
    m.swapscreens();
    m.later((p) => { p[0] = 0; });                                     // after the render: past the curtain timer
  }
  logoAnimation() {
    const m = this.m; const s = this.s; const mem = m.mem; const a1 = this.usp + 187 * 160;
    if (s.aniUp !== 0) for (let r = 0; r < 13; r++) mem.fill(0, a1 + 136 + 160 * r, a1 + 136 + 160 * r + 24);
    let a0 = this.p.animation + s.animationOff;
    if (--s.aniWaiter < 0) { s.aniWaiter = 1; s.animationOff += 3 * 8 * 13; if (s.animationOff === 20 * 3 * 8 * 13) s.animationOff = 0; }
    for (let r = s.aniVertOff; r < 13; r++) { mem.copyWithin(a1 + 136 + 160 * r, a0, a0 + 24); a0 += 24; }
    if (s.aniUp === 0) { if (--s.aniVertOffWater < 0) { s.aniVertOffWater = 3; s.aniVertOff -= 2; if (s.aniVertOff < 0) s.aniVertOff = 0; } }
    else if (--s.aniVertOffWater < 0) { s.aniVertOffWater = 3; s.aniVertOff += 2; if (s.aniVertOff > 13) s.aniVertOff = 13; }
  }
  // restoreThing: the background back where the lens was two frames ago (16 bytes a line)
  restoreThing() {
    const m = this.m; const s = this.s; const P = this.p; const mem = m.mem;
    const d0 = s.sxOlder + 3 * 8; const yo = s.yOlder; const yt = sw(m.rw(P.ytable + 2 * yo));
    let a0 = this.usp + d0 + yt; let a1 = P.explode + 200 * 160 + 128 + d0 + yt;
    if (s.xdirOld > 0) { a0 += 40; a1 += 40; }
    for (let l = yo < 0 ? -yo : 0; l < 62; l++) { const o = -8 + 160 * l; mem.copyWithin(a0 + o, a1 + o, a1 + o + 16); }
  }
  changeBuffer() {
    const m = this.m; const s = this.s; const P = this.p; const mem = m.mem;
    const mvOff = this.m.data.words('movementOffsets');
    let d0 = sw(m.rw(P.xeyesY + 2 * (s.yoffset + 62)));
    const d1x = 2 * (s.xPosition + 32);
    const i0 = sw(d0 + m.rw(P.xeyesLX + d1x)); const i2 = sw(d0 + m.rw(P.xeyesRX + d1x));
    const left = mvOff[i0 >> 1]; const right = mvOff[i2 >> 1];
    s.chunkyEyeOffset = left * 220; s.leftEyeOffset = left * 176; s.rightEyeOffset = right * 160;
    const L = [[1, 24], [3, 20], [5, 16], [6, 14], [7, 12], [8, 10], [7, 12], [6, 14], [5, 16], [4, 18], [3, 22]];
    const R = [[2, 22], [4, 18], [5, 16], [6, 14], [7, 12], [7, 12], [7, 10], [6, 12], [5, 14], [3, 18]];
    const put = (src, dst, rows) => { let a0 = src; rows.forEach(([n, o], k) => { mem.copyWithin(dst + SPAN * k + o, a0, a0 + 4 * n); a0 += 4 * n; }); };
    const lOff = 88 * SPAN + 5 * 2 * 16; const rOff = 87 * SPAN + 5 * 2 * 16 + 2 + 96 - 2;
    for (const [src, dst] of [[P.lc1, P.even], [P.lc2, P.unEven], [P.lc3, P.unEven2]]) put(src + s.chunkyEyeOffset, dst + lOff, L);
    s.chunkyEyeOffset = right * 220;
    for (const [src, dst] of [[P.rc1, P.even], [P.rc2, P.unEven], [P.rc3, P.unEven2]]) put(src + s.chunkyEyeOffset, dst + rOff, R);
    this.fixEyes(this.usp);
  }
  // fixEyesIndirect: the eyes' frames into the screen and into the face's background
  fixEyes(scr) {
    const m = this.m; const s = this.s; const P = this.p; const mem = m.mem;
    let a0 = P.leftEyeBuf + s.leftEyeOffset;
    for (let r = 0; r < 11; r++) { for (const d of [scr + 89 * 160 + 64, P.explode + 128 + 289 * 160 + 64]) mem.copyWithin(d + 160 * r, a0, a0 + 16); a0 += 16; }
    a0 = P.rightEyeBuf + s.rightEyeOffset;
    for (let r = 0; r < 10; r++) { for (const d of [scr + 88 * 160 + 88, P.explode + 128 + 288 * 160 + 88]) mem.copyWithin(d + 160 * r, a0, a0 + 16); a0 += 16; }
  }
  // c2p_1to1_indirect_offset_upper_highres_optimized_new and the unrolled code it jumps into
  c2p() {
    const m = this.m; const s = this.s; const P = this.p; const mem = m.mem;
    let d3 = s.screenXOff; s.sxOlder = s.sxOld; s.sxOld = d3;
    d3 = sw(sw(d3 << 2) - s.chunkyMapOffset);
    let a2 = P.unEven2 + d3; let a3 = P.unEven + d3; let a4 = P.even + d3;
    let y = s.yoffset; s.yOlder = s.yOld; s.yOld = y; y += 2;
    const d4 = Math.imul(sw(y), SPAN); a2 += d4; a3 += d4; a4 += d4;
    const so = sw(sw(y * 160) + 2 * 160 + 24 + s.screenXOff);
    const a5 = (this.usp + so) | 0; this.lensBase = a5;
    let a6 = P.offsets + 192 + s.chunkyMapOffset;
    const code1 = s.chunkyMapOffset > 16; if (!code1) a6 += 16;
    const hi = [P.tab1, P.tab2, P.tab3].map((t) => t & 0xffff0000);
    const el = (off) => {
      const w = []; for (let i = 0; i < 8; i++) w.push(sw(m.rw(a6 + 2 * i))); a6 += 16;
      const d0 = u16(m.rw(a2 + w[0]) + m.rw(a3 + w[1]) + m.rw(a4 + w[2]));
      const d1 = u16(m.rw(a2 + w[3]) + m.rw(a3 + w[4]) + m.rw(a4 + w[5]));
      const d2 = u16(m.rw(a3 + w[6]) + m.rw(a4 + w[7]));
      const v = m.rl((hi[0] | d0) >>> 0) | m.rl((hi[1] | d1) >>> 0) | m.rl((hi[2] | d2) >>> 0);
      const a = (a5 + sw(off)) >>> 0; mem[a] = v >>> 24; mem[a + 2] = v >>> 16; mem[a + 4] = v >>> 8; mem[a + 6] = v;
    };
    const short = code1 ? [1, 8, 9, 16, 17, 24, 25] : [8, 9, 16, 17, 24, 25, 32];
    const long = code1 ? [0, 1, 8, 9, 16, 17, 24, 25, 32] : [1, 8, 9, 16, 17, 24, 25, 32, 33];
    let vy = 0;
    const row = (offs, pre, post) => { a6 += pre; for (const o of offs) el(vy + o); a6 += post; vy += 160; };
    for (let r = 0; r < 8; r++) row(short, 16, 64);
    for (let r = 0; r < 46; r++) row(long, 0, 48);
    for (let r = 0; r < 7; r++) row(short, 16, 64);
  }
  putFlare() {
    const m = this.m; const s = this.s; const P = this.p;
    const d0 = sw((s.xPosition + 12) * 4);
    const a2 = P.xposTab + d0; const routine = m.rl(P.directory + (d0 & 0x3c));
    let a1 = m.screenpointer2 + sw(m.rw(a2)) + 1760 + 24 + sw(s.yoffset * 160);
    this.usp = m.screenpointer2;
    this.flare(routine, a1);
  }
  // a flare routine: lea (pc,d),a2 / movem.l or .w (a2)+ / and.l Dn to (a1)+ or d16(a1) / or.w #imm or
  // Dn to d16(a1) / lea d16(a1),a1 / rts
  flare(pc, a1) {
    const m = this.m; const d = new Int32Array(8); let a2 = 0;
    for (let n = 0; n < 20000; n++) {
      const op = u16(m.rw(pc));
      if (op === 0x4e75) return;
      if (op === 0x45fa) { a2 = pc + 2 + sw(m.rw(pc + 2)); pc += 4; continue; }
      if (op === 0x4cda) { const mask = u16(m.rw(pc + 2)); for (let i = 0; i < 8; i++) if (mask & (1 << i)) { d[i] = m.rl(a2); a2 += 4; } if (mask & 0xff00) throw new Error('lens: flare movem to address registers'); pc += 4; continue; }
      if (op === 0x4c9a) { const mask = u16(m.rw(pc + 2)); for (let i = 0; i < 8; i++) if (mask & (1 << i)) { d[i] = sw(m.rw(a2)); a2 += 2; } if (mask & 0xff00) throw new Error('lens: flare movem to address registers'); pc += 4; continue; }
      if ((op & 0xf1ff) === 0xc199) { m.wl(a1, m.rl(a1) & d[(op >> 9) & 7]); a1 += 4; pc += 2; continue; }
      if ((op & 0xf1ff) === 0xc1a9) { const a = a1 + sw(m.rw(pc + 2)); m.wl(a, m.rl(a) & d[(op >> 9) & 7]); pc += 4; continue; }
      if (op === 0x0069) { const a = a1 + sw(m.rw(pc + 4)); m.ww(a, m.rw(a) | m.rw(pc + 2)); pc += 6; continue; }
      if ((op & 0xf1ff) === 0x8169) { const a = a1 + sw(m.rw(pc + 2)); m.ww(a, m.rw(a) | d[(op >> 9) & 7]); pc += 4; continue; }
      if ((op & 0xf1ff) === 0x301a) { const n = (op >> 9) & 7; d[n] = ((d[n] & ~0xffff) | u16(m.rw(a2))) | 0; a2 += 2; pc += 2; continue; }   // move.w (a2)+,Dn
      if ((op & 0xf1ff) === 0x201a) { d[(op >> 9) & 7] = m.rl(a2); a2 += 4; pc += 2; continue; }                // move.l (a2)+,Dn
      if ((op & 0xf1ff) === 0x8151) { m.ww(a1, m.rw(a1) | d[(op >> 9) & 7]); pc += 2; continue; }               // or.w Dn,(a1)
      if ((op & 0xf1ff) === 0x8159) { m.ww(a1, m.rw(a1) | d[(op >> 9) & 7]); a1 += 2; pc += 2; continue; }      // or.w Dn,(a1)+
      if ((op & 0xf1ff) === 0xc191) { m.wl(a1, m.rl(a1) & d[(op >> 9) & 7]); pc += 2; continue; }               // and.l Dn,(a1)
      if (op === 0x0051) { m.ww(a1, m.rw(a1) | m.rw(pc + 2)); pc += 4; continue; }                              // or.w #imm,(a1)
      if (op === 0x0059) { m.ww(a1, m.rw(a1) | m.rw(pc + 2)); a1 += 2; pc += 4; continue; }                     // or.w #imm,(a1)+
      if (op === 0x43e9) { a1 = (a1 + sw(m.rw(pc + 2))) | 0; pc += 4; continue; }
      throw new Error(`lens: flare op ${op.toString(16)} at ${pc.toString(16)}`);
    }
    throw new Error('lens: flare routine without rts');
  }
  // fixTopBot: 8 lines of the background above (going down) or below (going up) the lens
  fixTopBot() {
    const m = this.m; const s = this.s; const mem = m.mem;
    const off = (this.lensBase - this.usp) | 0;
    const a0 = this.p.explode + 128 + 200 * 160 + off; const a1 = this.lensBase;
    for (let k = 0; k < 8; k++) {
      const o = s.ydir < 0 ? 64 * 160 - 480 + 160 * k : -160 - 160 * k;
      mem.copyWithin(a1 + o, a0 + o, a0 + o + 48);
    }
  }
  movePosition() {
    const s = this.s;
    const x = this.spiral[s.spiralOff >> 1]; const y = this.spiral[(s.spiralOff >> 1) + 1];
    s.xPosition = x; s.yoffset = y;
    s.xdir = sw(s.xPositionOld - x) > 0 ? 1 : -1;
    s.xdirOlder = s.xdirOld; s.xdirOld = s.xdir; s.xPositionOld = s.xPosition;
    s.ydir = sw(s.yOld - y) >= 0 ? -1 : 1;
    s.spiralOff += 4;
    if (!(s.yoffset < 202)) { s.effectDone = -1; s.aniUp = 1; s.aniVertOffWater = 40; }
  }
  fixTopLine() {
    const m = this.m; const s = this.s;
    if (--s.topTimes < 0) this.on.fixTopLine = false;
    for (const x of [16, 60, 104]) m.mem.fill(0, this.usp + x, this.usp + x + 44);
  }

  // ---------------------------------------------------------------- lens_out_vbl
  startOut() { this.s.times = 61; this.m.vblHandler = (f) => this.outVbl(f); }   // LENS_AFTER_EFFECT_FADEWAITER: motus.s
  outVbl(frame) {
    const m = this.m; const s = this.s;
    s.c466++; m.setBase(m.screenpointer2); s.times--;
    this.cinema(frame);
    m.musicTick();
    if (s.fadeActive !== 0 && --s.fadeDelay < 0) {
      const o = s.fadeOff >> 1; for (let i = 0; i < 16; i++) m.palette[i] = this.pal.fade[o + i];
      m.palette[0] = 0; s.cinemaCol = this.pal.fade[o];
      if (--s.fadeWaiter < 0) { s.fadeWaiter = 1; s.fadeOff += 32; if (s.fadeOff === 16 * 2 * 16) { s.fadeOff = 16 * 2 * 15; s.fadeOutDone = 0; } }
    }
    this.usp = m.screenpointer2;
    this.logoAnimation();
    if (s.fadeActive === 0) {
      s.rightEyeOffset = this.finEye[s.finEyesOff >> 1]; s.leftEyeOffset = this.finEye[(s.finEyesOff >> 1) + 1];
      this.fixEyes(m.screenpointer2);
      if (s.finEyesOff === 0) {
        for (let r = 0, k = 0; r < 10; r++) for (let b = 0; b < 2; b++) { m.mem.set(this.haxEye.subarray(k, k + 8), m.screenpointer2 + 88 * 160 + r * 160 + (11 + b) * 8); k += 8; }
      }
      if (--s.eyeWaiter < 0) { s.eyeWaiter = 7; s.finEyesOff -= 4; if (s.finEyesOff < 0) s.finEyesOff = 0; }
    }
    m.swapscreens();
  }
}
