// after-flower.js — part 4 "BE PRODUCTIVE": five bars rise from the bottom and each leaves a
// slice of the words "be productive"; two triangles spin (sub-pixel lines, EOR-filled) along a
// path; the words scroll and fade; the background flashes. Port of after_flower.s:
// init_after_flower, after_flower_vbl and its routines, the main loop's scrumbMem. Comments
// quote the routine mirrored.
//
// The triangles are the original's sub-pixel line drawer: 16.16 end points, a slope from two
// divu, an error correction for the first pixel, and generated code (one block per pixel,
// 15 x 16 pixels) entered at the first pixel with an rts written over the block after the
// last — the port runs the same per-pixel steps over the same range.

const w16 = (v) => (v << 16) >> 16;
const u16 = (v) => v & 0xffff;
const swap = (v) => ((v >>> 16) | (v << 16)) | 0;
const muls = (a, b) => Math.imul(w16(a), w16(b));
const XBARS = 15;

// divu.w: 32-bit unsigned by 16-bit unsigned; on overflow the 68000 leaves the destination
function divu(d, s) {
  s = u16(s); if (s === 0) throw new Error('divu by zero');
  const n = d >>> 0; const q = Math.floor(n / s);
  if (q > 0xffff) return d | 0;
  return (((n - q * s) & 0xffff) << 16) | q;
}

// EVIDENCE: motus.show [PROVEN]
export class AfterFlower {
  constructor(m, { sabotage = '' } = {}) {
    this.m = m; const D = m.data; const w = (l) => D.word(l);
    this.fade = Int16Array.from(D.words('productiveColorFade'));   // haxLoc (row 6) is written at run time
    this.bgFlashTab = D.words('after_flower_vbl .bgFlashTab');
    this.cubePath = D.u8('cubePath');
    this.clearVals = D.words('clearVals');
    this.barSine = D.words('barSine', -60); this.barAt = 30;      // REPT 30 dc.w 0 either side
    this.tri = D.words('triangleVertices');
    this.sin = D.words('_sintable512');
    this.s = {
      bgFlashWaiter: w('after_flower_vbl .bgFlashWaiter'), bgFlashOffWaiter: w('after_flower_vbl .bgFlashOffWaiter'), bgFlashOff: w('after_flower_vbl .bgFlashOff'),
      normalFrames: w('after_flower_vbl .normalFrames'),
      ttt: w('doProductiveColors .ttt'), pcWaiter: w('doProductiveColors .waiter'), productiveTBOFF: w('productiveTBOFF'), fadeOff: w('productiveColorFadeOff'),
      stepX: w('_currentStepXSubPixel'), stepX2: w('_currentStepXSubPixel2'), stepY: w('_currentStepYSubPixel'), stepZ: w('_currentStepZSubPixel'),
      cubeWaiter: w('doCube .waiter'), cubeOff: D.long('cubeOff'), pathOff: w('pathOff'),
      barOff: w('barOff'), bartop: [0, 0, 0, 0, 0], allColsOn: w('allColsOn'),
      scrWaiter: w('beProductiveScroll .waiter'), scrStart: w('beProductiveScroll .start'), planwait: w('beProductiveScroll .1planwait'),
      sourceOff: w('productiveSourceOff'), steps: w('productiveSteps'), ttttx: w('copyProductiveScroll1plan .ttttx'),
      scroll2Times: w('beProductiveScroll2VBL .times'), times1x: w('fillLine .times1x'), times2x: w('fillLine .times2x'), times3x: w('fillLine .times3x'),
    };
    this.on = { doBarsThing: true, doCube: true, beProductiveScroll: true, copyProductiveScroll1plan: true, scrumbMem: true, advanceSNDPosLocal: true };
    // the timer handlers' patched immediates
    this.splitCol0 = 0x111; this.split2 = [0x001, 0x732, 0x773]; this.split3 = [0x001, 0x633, 0x674];
    this.verts = Int16Array.from(this.tri);                         // currentVerticesSP
    if (sabotage === 'flower') this.verts[0] += 1;
  }

  // init_after_flower's first instructions (VBL 3819): sineflower_vbl keeps swapping these
  // for the 27 frames doMymStuff takes
  initStart() { const m = this.m; m.screenpointer = m.screen1; m.screenpointer2 = m.screen2; }

  // the rest of init_after_flower, up to installing after_flower_vbl (frame 3846: OBSERVED, trace-pc.sh)
  init() {
    const m = this.m; const P = (this.p = {});
    let d0 = m.screen2 + 7 * 0x10000;
    P.xtable2 = d0; d0 += 960; P.xtable2_noslope = d0; d0 += 960;
    d0 += 2910 * 2 + 2430 * 2;                                       // the four generated line routines
    P.clearCode = d0; d0 += 5498; P.eorCode = d0; d0 += 10994;
    P.productive = d0; d0 += 13120; P.ytable2 = d0; d0 += 400; P.ul1 = d0; d0 += 3360;
    m.later((p) => { p[4] = 0x420; p[5] = 0x420; p[6] = 0x420; p[7] = 0x420; });
    m.vblHandler = (f) => this.vbl(f);
    // the rest of init_after_flower (3846..3849): its products are first used ~50 frames later
    m.crank('productivecrk', P.productive);
    this.preshiftProductive();
    this.genClearSubpixel();
    this.subpixel_init();
    m.crank('ul1', P.ul1);
  }

  // ---------------------------------------------------------------- after_flower_vbl
  vbl(frame) {
    const m = this.m; const s = this.s;
    m.setBase(m.screenpointer);
    m.swapscreens();
    m.palette[0] = 0;
    if (s.allColsOn) {
      // decimal 223 / 445 / 667 in the source: $df, $1bd, $29b
      const c = [223, 445, 667, 0x420, 0x420, 0x420, 0x420, 0x401, 0x777, 0x777, 0x777, 0x420];
      c.forEach((v, i) => { m.palette[1 + i] = v; });
    }
    let splits = false;
    if (!s.productiveTBOFF && s.allColsOn) {
      splits = true;
      if (--s.bgFlashWaiter < 0) {
        this.splitCol0 = this.bgFlashTab[s.bgFlashOff >> 1];
        if (--s.bgFlashOffWaiter < 0) { s.bgFlashOffWaiter = 1; s.bgFlashOff -= 2; if (s.bgFlashOff < 0) s.bgFlashOff = 0; }
      }
    }
    this.doProductiveColors();
    if (--s.normalFrames < 0) { this.on.advanceSNDPosLocal = false; }  // replayMymDump: the sound is the traced writes
    m.musicTick();
    if (this.on.doBarsThing) this.doBarsThing();
    if (this.on.doCube) this.doCube();
    if (this.on.beProductiveScroll) this.beProductiveScroll();
    frame.borders = 'closed';
    // Timer B, event mode, 1 line
    if (splits) {
      frame.at(29 + 1, (p) => { p[0] = this.splitCol0; });
      frame.at(29 + 99, (p) => { [p[1], p[2], p[3]] = this.split2; });
      frame.at(29 + 109, (p) => { [p[1], p[2], p[3]] = this.split3; });
    } else frame.at(29 + 1, (p) => { p[0] = 0x111; });
    frame.at(29 + 200, (p) => { p[0] = 0; });
  }

  doProductiveColors() {
    const m = this.m; const s = this.s; const o = s.fadeOff >> 1; const F = this.fade;
    m.palette[1] = F[o]; m.palette[2] = F[o + 1]; m.palette[3] = F[o + 2];
    this.split2 = [F[o + 3], F[o + 4], F[o + 5]];
    this.split3 = [F[o + 6], F[o + 7], F[o + 8]];
    if (--s.pcWaiter >= 0) return;
    s.pcWaiter = 3;
    s.fadeOff += 9 * 2;
    if (s.fadeOff <= 6 * 9 * 2) return;
    s.fadeOff = 6 * 9 * 2;
    if (--s.ttt >= 0) return;
    s.productiveTBOFF = -1;
  }

  // ---------------------------------------------------------------- the bars
  doBarsThing() {
    const m = this.m; const s = this.s; const B = (k) => this.barSine[this.barAt + (s.barOff >> 1) + k];
    const one = (k, col, slot, draw) => {
      let d7 = B(k); if (d7 === 0) d7 = 1;
      if (d7 === 200) {
        s.bartop[slot] = -1;
        this.beProductive(col);
        if (slot === 0) { for (let i = 4; i < 8; i++) m.palette[i] = 0x420; s.allColsOn = -1; }
      }
      draw(col, s.bartop[slot], d7);
    };
    one(0, 0, 0, (c, t, d7) => this.drawBar2(c, t, d7));
    one(-7, 32, 1, (c, t, d7) => this.drawBar2(c, t, d7));
    one(-14, 64, 2, (c, t, d7) => this.drawBar(c, t, d7));
    one(-21, 96, 3, (c, t, d7) => this.drawBar(c, t, d7));
    one(-28, 128, 4, (c, t, d7) => this.drawBar(c, t, d7));
    s.barOff += 2;
    if (s.barOff >= 112 * 2) this.on.doBarsThing = false;
  }
  drawBar(col, top, d7) {
    const m = this.m; let a = m.screenpointer2 + 320 + col;
    if (d7 <= 0) return;
    if (top !== 0) {
      let d6 = w16(199 - d7);
      if (d6 >= 0) for (; d6 >= 0; d6--) { for (const o of [4, 12, 20, 28]) m.ww(a + o, 0); a += 160; }
    } else a += w16(Math.imul(w16(199 - d7), 160));
    for (let n = d7; n > 0; n--) { for (const o of [4, 12, 20, 28]) m.ww(a + o, -1); a += 160; }
  }
  drawBar2(col, top, d7) {
    const m = this.m; let a = m.screenpointer2 + 320 + col;
    if (d7 <= 0) return;
    if (top !== 0) {
      let d6 = w16(199 - d7);
      if (d6 >= 0) for (; d6 >= 0; d6--) { for (const o of [4, 12, 20, 28]) m.ww(a + o, 0); a += 160; }
      return;
    }
    a += w16(Math.imul(w16(199 - d7), 160));
    for (let n = d7; n > 0; n--) { for (let g = 0; g < 4; g++) { m.wl(a + g * 8, 0); m.wl(a + g * 8 + 4, 0xffff0000 | 0); } a += 160; }
  }
  // beProductive: one 64-pixel slice of the words (planes 0, 1) into both screens
  beProductive(d0) {
    const m = this.m; let a0 = this.p.productive + (d0 >> 1);
    const a1 = m.screenpointer + 82 * 160 + d0; const a2 = m.screenpointer2 + 82 * 160 + d0;
    for (let y = 0; y < 41; y++) {
      for (let g = 0; g < 4; g++) { const v = m.rl(a0); a0 += 4; m.wl(a1 + y * 160 + g * 8, v); m.wl(a2 + y * 160 + g * 8, v); }
      a0 += 20 * 4 - 4 * 4;
    }
  }

  // ---------------------------------------------------------------- the scroll
  beProductiveScroll() {
    const s = this.s;
    if (--s.scrStart >= 0) return;
    if (--s.planwait >= 0) this.copyProductiveScroll(false);
    else if (this.on.copyProductiveScroll1plan) this.copyProductiveScroll(true);
    if (--s.scrWaiter >= 0) return;
    s.scrWaiter = 1;
    s.sourceOff += 20 * 41 * 4;
    if (s.sourceOff !== 20 * 41 * 4 * 4) return;
    s.sourceOff = 0;
    s.steps += 1;
    if (s.steps === 20) this.on.beProductiveScroll = false;
  }
  copyProductiveScroll(onePlane) {
    const m = this.m; const s = this.s;
    let a0 = this.p.productive + w16(s.sourceOff); let a1 = m.screenpointer2 + 82 * 160 + w16(s.steps * 8);
    for (let c = 19 - s.steps; c >= 0; c--) {
      for (let y = 0; y < 41; y++) {
        let v = m.rl(a0 + y * 80);
        if (onePlane) { const hi = (v >>> 16) | (v & 0xffff); v = (hi << 16) | 0; }
        m.wl(a1 + y * 160, v);
      }
      a0 += 4; a1 += 8;
    }
    if (!onePlane) return;
    // the fade of colour 1: a read-modify-write of the palette register, then read back into
    // haxLoc (row 6 of productiveColorFade); the reads carry the bus's bits
    if (--s.ttttx < 0) {
      s.ttttx = 8;                          // BE_PRODUCTIVE_FADE_SPEED: motus.s's equ 8 (after_flower.s's 1 is standalone only)
      const r = w16(m.readColor(1) - 0x111);                          // sub.w #$111,$ffff8242: writes the result
      m.palette[1] = r;
      if (!(r > 0)) m.palette[1] = 0x111;
    }
    this.fade[6 * 9] = m.readColor(1);
  }

  // beProductiveScroll2VBL: the voxel part's main loop keeps the one-plane scroll going, then
  // fills three bars (fillLine) and stops
  beProductiveScroll2VBL() {
    const s = this.s;
    if (this.on.beProductiveScroll2VBL === false) return;
    if (this.on.copyProductiveScroll1plan) this.copyProductiveScroll(true);
    s.sourceOff += 20 * 41 * 4;
    if (s.sourceOff !== 20 * 41 * 4 * 4) return;
    s.sourceOff = 0; s.steps += 1;
    if (s.steps !== 19) return;
    s.sourceOff = 20 * 41 * 4 * 3; s.steps = 18;
    this.on.copyProductiveScroll1plan = false;
    if (--s.scroll2Times < 0) { this.on.beProductiveScroll2VBL = false; return; }
    this.fillLine();
  }
  fillLine() {
    const m = this.m; const s = this.s;
    m.later((p) => { p[1] = 0x111; });                               // move.w #$111,$ffff8242 (main line)
    let a0 = m.screenpointer2; let rows;
    if (--s.times1x >= 0) { a0 += 71 * 160 + 64; rows = 29; }
    else if (--s.times2x >= 0) { a0 += 5 * 160 + 64; rows = 31; }
    else if (--s.times3x >= 0) { a0 += 133 * 160 + 64; rows = 31; }
    else { this.on.beProductiveScroll2VBL = false; return; }
    for (let r = 0; r < rows; r++) { for (let k = 0; k < 12; k++) m.ww(a0 + k * 8, -1); a0 += 320; }
  }

  // ---------------------------------------------------------------- scrumbMem (main line, once)
  scrumbMem() {
    const m = this.m; const P = this.p;
    m.mem.fill(0, m.screenpointer + 200 * 160, m.screenpointer + 250 * 160);
    m.mem.fill(0, m.screenpointer2 + 200 * 160, m.screenpointer2 + 250 * 160);
    let a1 = m.screenpointer + 201 * 160; let a2 = m.screenpointer2 + 201 * 160;
    m.mem.fill(0, a1, a1 + 64); m.mem.fill(0, a2, a2 + 64); a1 += 64; a2 += 64;
    let a0 = P.ul1;
    for (let y = 0; y < 21; y++) {
      for (let k = 0; k < 4; k++) { m.mem.copyWithin(a1 + k * 40, a0, a0 + 40); m.mem.copyWithin(a2 + k * 40, a0, a0 + 40); a0 += 40; }
      a1 += 160; a2 += 160;
    }
    this.on.scrumbMem = false;
  }

  // ---------------------------------------------------------------- init helpers
  // preshiftProductive: the 4 more copies of the words, each 4 pixels further right
  preshiftProductive() {
    // roxr4 x5 a row: 8 words (4 groups of 2 planes) each shifted right 4 pixels, the 4 bits
    // shifted out of a group entering the next one's top (the first group's from the row's
    // previous 8 words, 0 at a row's start); 3 more copies, each from the one before
    const m = this.m; let a0 = this.p.productive; let a1 = a0 + 41 * 20 * 4;
    for (let t = 0; t < 41 * 3; t++) {
      let carry = [0, 0];
      for (let k = 0; k < 5; k++) {
        const w = []; for (let i = 0; i < 8; i++) { w.push(m.rw(a0) & 0xffff); a0 += 2; }
        const out = [(w[0] >>> 4) | carry[0], (w[1] >>> 4) | carry[1]];
        for (let j = 2; j < 8; j++) out.push((w[j] >>> 4) | ((w[j - 2] & 15) << 12));
        carry = [(w[6] & 15) << 12, (w[7] & 15) << 12];
        for (let i = 0; i < 8; i++) { m.ww(a1, out[i]); a1 += 2; }
      }
    }
  }

  // genClearSubpixel: per column (byte 40..112) h+1 rows from row 20 + (160-h)/2: a clear list
  // and an EOR-fill list (each row EORed into the next)
  genClearSubpixel() {
    this.clearOffs = []; this.eorOffs = [];
    for (let i = 0; this.clearVals[i] >= 0; i += 2) {
      const d1 = this.clearVals[i]; const d7 = this.clearVals[i + 1];
      let d0 = u16(20 * 160 + d1 + Math.imul((160 - d7) >> 1, 160));
      for (let k = 0; k <= d7; k++) { this.clearOffs.push(w16(d0)); this.eorOffs.push(w16(d0)); d0 = u16(d0 + 160); }
    }
  }
  subpixel_init() {
    const m = this.m; const P = this.p;
    for (let y = 0; y < 200; y++) m.ww(P.ytable2 + 2 * y, y * 160);
    // genSlopeTables: per pixel (byte offset, code offset) for 10- and 12-byte pixel blocks
    const gen = (a, d3) => {
      let d0 = 0; let d1 = 0;
      for (let g = 0; g < XBARS; g++) {
        for (let i = 0; i < 8; i++) { m.ww(a, d0); m.ww(a + 2, d1); a += 4; d1 += d3; }
        d0 += 1;
        for (let i = 0; i < 8; i++) { m.ww(a, d0); m.ww(a + 2, d1); a += 4; d1 += d3; }
        d1 += 2; d0 += 7;
      }
    };
    gen(P.xtable2_noslope, 10); gen(P.xtable2, 12);
  }

  // ---------------------------------------------------------------- the triangles
  doCube() {
    const m = this.m; const s = this.s;
    if (--s.cubeWaiter >= 0) return;
    const base = (m.screenpointer2 + 6 + s.cubeOff) >>> 0;
    for (const o of this.clearOffs) m.ww(base + o, 0);              // clearScreen1plOpt1 (SHOWMASK: 0)
    const proj = [];
    this.rotate(s.stepX, s.stepY, s.stepZ, 0, proj);
    this.rotate(s.stepX2, s.stepY, s.stepZ, 9, proj);
    for (const [a, b] of [[0, 1], [1, 2], [2, 0], [3, 4], [4, 5], [5, 3]]) this.drawLines(base, proj[a][0], proj[a][1], proj[b][0], proj[b][1]);
    for (const o of this.eorOffs) m.ww(base + o + 160, m.rw(base + o + 160) ^ m.rw(base + o));
    s.stepX = (s.stepX + 2) & 1023; s.stepX2 = (s.stepX2 - 6) & 1023;
    const pa = s.pathOff;
    s.cubeOff = (this.cubePath[pa] << 24) | (this.cubePath[pa + 1] << 16) | (this.cubePath[pa + 2] << 8) | this.cubePath[pa + 3];
    s.pathOff += 4;
    if (s.pathOff > 234 * 4) { s.pathOff = 234 * 4; this.on.doCube = false; }
  }

  // calculateRotatedProjectionMulTable: three vertices to 16.16 screen points
  rotate(d2, d4, d6, from, out) {
    const S = (o) => this.sin[w16(o) >> 1];
    const sinA = S(d2); const cosA = S(256 + d2); const sinB = S(d4); const cosB = S(256 + d4); const sinC = S(d6); const cosC = S(256 + d6);
    const xx = w16(swap(muls(cosB, cosA))); const xy = w16(swap(muls(cosB, sinA))); const xz = w16(sinB) >> 1;
    let d0 = swap((muls(cosA, sinB) << 1)); d0 = muls(d0, sinC); d0 = (d0 + muls(sinA, cosC)) | 0; const yx = w16(swap(d0));
    d0 = swap((muls(sinA, sinB) << 1)); d0 = muls(d0, sinC); d0 = (d0 + muls(w16(-cosA), cosC)) | 0; const yy = w16(swap(d0));
    const yz = w16(swap(muls(w16(-cosB), sinC)));
    for (let v = 0; v < 3; v++) {
      const x = this.verts[from + v * 3]; const y = this.verts[from + v * 3 + 1]; const z = this.verts[from + v * 3 + 2];
      const X = (muls(x, xx) + muls(y, xy) + muls(z, xz) + (160 << 16)) | 0;
      const Y = (muls(x, yx) + muls(y, yy) + muls(z, yz) + (99 << 16)) | 0;
      out.push([X, Y]);
    }
  }

  // drawLines: x1,y1 -> x2,y2 (16.16), one pixel toggled per x
  drawLines(base, d0, d1, d2, d3) {
    const m = this.m; const P = this.p;
    let upslope = 0;
    if (d2 < d0) { [d0, d2] = [d2, d0]; [d1, d3] = [d3, d1]; }
    let d5 = ((d0 + 0xffff) & 0xffff0000) | 0;
    let d4 = ((d2 + 0xffff) & 0xffff0000) | 0;
    d4 = (d4 - d5) | 0; if (d4 <= 0) return;
    d2 = (d2 - d0) | 0; if (d2 <= 0) return;
    d3 = (d3 - d1) | 0;
    if (!(d3 > 0)) { upslope = -1; d3 = -d3 | 0; }
    // divideShitDiv
    d3 = (d3 << 8) | 0; d2 = (d2 << 8) | 0;
    d3 = (d3 >>> 16);                                                  // sub.w d3,d3; swap d3
    d2 = swap(d2);
    d3 = divu(d3, d2);
    let d6 = d3 & 0xffff;
    d3 = d3 & 0xffff0000;
    d3 = divu(d3, d2);
    d6 = (d6 << 16) | (d3 & 0xffff);
    d2 = d5;
    d5 = (d5 - d0) | 0;
    if (d5 !== 0) {                                                    // errorCorrect
      let c = swap((d6 << 8) | 0) & 0xffff;
      c = Math.imul(c, d5 & 0xffff) >>> 0;
      c = c >>> 8;
      d1 = upslope ? (d1 - c) | 0 : (d1 + c) | 0;
    }
    d1 = (d1 + 0xffff) | 0; d1 = swap(d1);
    const frac0 = d1 >>> 16;
    let yoff = m.rw(P.ytable2 + w16(u16(d1) * 2));
    const fracStep = d6 & 0xffff;
    const intSlope = w16(d6 >>> 16) * 2;
    let slope = null; let xt;
    if (intSlope !== 0) { slope = m.rw(P.ytable2 + intSlope); if (upslope) slope = w16(-slope); xt = P.xtable2; } else xt = P.xtable2_noslope;
    const x0 = d2 >> 16; const count = d4 >> 16;
    let a0 = (base + w16(u16(yoff + m.rw(xt + x0 * 4)))) >>> 0;
    // the generated blocks, pixel x0 .. x0+count-1; the rts goes on the block of pixel x0+count
    let frac = frac0;
    for (let i = 0; i < count; i++) {
      const x = x0 + i; const bit = x & 7;
      m.mem[a0] ^= 0x80 >>> bit;
      if (bit === 7) a0 = (x & 8) ? a0 + 7 : a0 + 1;                  // eor.b d0,(a0)+ / addq.w #7,a0
      if (slope !== null) a0 += slope;
      if (!upslope) { const t = frac + fracStep; frac = t & 0xffff; if (t > 0xffff) a0 += 160; } else { const t = frac - fracStep; frac = t & 0xffff; if (t < 0) a0 -= 160; }
    }
  }
}
