// outtro.js — part 13 "OUTTRO" (outtro.s, STANDALONE = 1, OUTTRO_CINEMASCOPE = 0): two hearts
// fade in over the polygons' last screen, one is lifted off and floats away (16 preshifted
// copies, two wobble tables), the screen clears, the end heart and the credits fade in, the
// credits light up, and a one-bitplane scroller bounces across — all of it in the VBL handlers,
// double-buffered (swapscreens). Nothing ends it: the main line then loops on
// `move.l screenpointer2,$ffff8200` (motus.s), which decides the base each frame.
import { DATA_ADDR } from '../data-index.js';

const sw = (v) => (v << 16) >> 16;
const u16 = (v) => v & 0xffff;
const FRAME = 160256;                                                  // 68000 cycles a 50 Hz frame

// EVIDENCE: motus.show [PROVEN]
export class Outtro {
  constructor(m, { sabotage = '' } = {}) { this.m = m; this.sabotage = sabotage; }

  // ---------------------------------------------------------------- init_outtro (VBL 16341)
  init1() {
    const m = this.m; const D = m.data; const P = (this.p = {}); const w = (l) => D.word(l);
    let d0 = m.screen2 + 0x20000; P.heart = d0; d0 += 17 * 80 * 80 + 1280; P.preT = d0; d0 += 1280 + 160; P.blockT = d0;
    d0 += 0x8000; P.font = d0; d0 += 0x20000; P.endHeart = d0; d0 += 14400; P.hax = d0; d0 += 2720; P.plac = d0; d0 += 2720; P.credits = d0;
    m.curtainCol = 0x111; m.openCurtainCol = 0x111;                     // timer_b_open_curtain(_stable_col)+2
    m.crank('haxHeartcrk', P.hax); m.crank('placHeartcrk', P.plac);
    this.fade1 = D.words('heartFade1', -256);                           // 8 rows before the label, 8 from it
    this.endFade = calcFade(D.words('endHeartPalette'), D.words('bp'));
    this.creditsFade = D.words('creditsFade'); this.hiList = D.words('doCreditHighLight .list');
    this.move1 = D.words('drawHeartSprite .move1'); this.move2 = D.words('drawHeartSprite .move2'); this.posList = D.u8('heartPositionList');
    this.charW = D.words('characterWidthTable'); this.text = D.u8('outtrotext');
    // scroller_ypositionOff, ..Off2 and the table after them: one array (a move.l spans two of them)
    this.yw = Int16Array.from([...D.words('scroller_ypositionOff'), ...D.words('scroller_yposition')]);
    this.s = {
      c466: 0, first: w('heartFade_vbl .first'), heartWaiter: w('heartFade_vbl .heartFadeWaiter'), heartOff: w('heartFade1Off'),
      haxDone: false, fadeTimes: w('copyHeartFade .times2'), fadeCopyOn: true,
      posY: D.long('heartPositionY'), heartDone: 0, step1: 0, step2: 0,
      firstFrame: w('outtro_vbl .firstFrame'), fadeWaiter: w('outtro_vbl .fadeWaiter'), endOff: w('outtro_vbl .heartFadeOff'), scrollerWait: w('outtro_vbl .scrollerWait'),
      credits: { times: w('doCreditsFades .times'), w: [w('doCreditsFades .spkr'), w('doCreditsFades .mod'), w('doCreditsFades .five'), w('doCreditsFades .xia')],
        off: [w('creditsFadeOffSpkr'), w('creditsFadeOffModmate'), w('creditsFadeOff505'), w('creditsFadeOffXia')], on: true },
      hi: { x: [w('doCreditHighLight .spkrx'), w('doCreditHighLight .modx'), w('doCreditHighLight .fivex'), w('doCreditHighLight .xiax')],
        off: [w('doCreditHighLight .spkrxOff'), w('doCreditHighLight .modxOff'), w('doCreditHighLight .fivexOff'), w('doCreditHighLight .xiaxOff')], imm: [0x557, 0x557, 0x557, 0x557] },
      pixelPosition: 0, scrollTextOffset: 0, yoff: 0, mainLoop: false,
    };
    if (this.sabotage === 'outtro') this.s.posY -= 0x10000;
  }
  installFade() { this.m.vblHandler = (f) => this.heartFadeVbl(f); this.m.wl(0x70, DATA_ADDR.heartFade_vbl); }
  // the rest up to the .retry wait (memory the screen does not show; traced 16342..16356)
  init2() {
    const m = this.m; const P = this.p; const mem = m.mem;
    // prepHeartSprite: 68 rows of the hax heart, 24 bytes in, in 80-byte rows; 16 empty rows
    let a1 = P.heart; let a0 = P.hax;
    for (let y = 0; y < 68; y++) { mem.fill(0, a1, a1 + 24); mem.copyWithin(a1 + 24, a0, a0 + 40); mem.fill(0, a1 + 64, a1 + 80); a0 += 40; a1 += 80; }
    mem.fill(0, a1, a1 + 16 * 80);
    // preShiftHeart: 15 more copies, each a pixel further right (per line and plane, 10 words
    // as one; X cleared at each plane)
    for (let k = 0; k < 15; k++) {
      const src = P.heart + 6400 * k; const dst = src + 6400;
      for (let y = 0; y < 80; y++) for (let pl = 0; pl < 4; pl++) {
        let x = 0;
        for (let g = 0; g < 10; g++) { const a = 80 * y + 2 * pl + 8 * g; const v = u16(m.rw(src + a)); m.ww(dst + a, (v >>> 1) | (x << 15)); x = v & 1; }
      }
    }
    // generatepixelToPreshiftOffsetTable / generatepixelToBlockOffsetTable
    for (let j = 0; j < 320; j++) { const v = (j & 15) * (3 * 2 * 35); m.ww(P.preT - 640 + 2 * j, v); m.ww(P.preT + 2 * j, v); }
    for (let g = 0; g < 35; g++) for (let i = 0; i < 16; i++) m.ww(P.blockT - 160 + 2 * (16 * g + i), -40 + 8 * g);
    m.crank('endHeartcrk', P.endHeart); m.crank('creditscrk', P.credits);
  }
  // clearMem, raced over two frames: lines 0..125 in the first (two stalls), the rest after the
  // VBL of the next (OBSERVED: trace-pc outtrocl: 972 cycles a line from 37,996; +608 at line
  // 99, the curtain close; line 126 at 38,656 of VBL 16603)
  static clearLine(y) { return y < 126 ? [0, 37996 + 972 * y + (y >= 99 ? 608 : 0)] : [1, 38656 + 972 * (y - 126)]; }
  clearStage(frame) {
    const m = this.m; const mem = m.mem;
    for (let y = 0; y < 200; y++) if (Outtro.clearLine(y)[0] === frame) for (const s of [m.screen1, m.screen2]) mem.fill(0, s + 160 * y, s + 160 * y + 160);
    const s2 = m.latched === m.screen2 ? 24 : m.latched === m.screen1 ? 0 : -1;
    return (y, b, i) => {
      if (s2 < 0 || y >= 200) return null;
      const [f, t] = Outtro.clearLine(y);
      return f === frame ? t + b * 48 + s2 + (i < 4 ? 12 : 24) : null;
    };
  }
  installOuttro() { this.m.vblHandler = (f) => this.outtroVbl(f); this.m.wl(0x70, DATA_ADDR.outtro_vbl); this.s.c466 = 0; }
  // the font: its buffer cleared, copied in (3 words a row, the third 0), 15 shifts (VBL 16606)
  initFont() {
    const m = this.m; const P = this.p; const mem = m.mem;
    mem.fill(0, P.font + 0x20000 - 504 * 5 * 52, P.font + 0x20000);
    const f = m.data.u8('scrollerfont'); let a3 = 0;
    for (let c = 0; c < 30; c++) {
      let a1 = P.font + 3360 * c;
      for (let r = 0; r < 35; r++) { mem.set(f.subarray(a3, a3 + 4), a1); mem[a1 + 4] = 0; mem[a1 + 5] = 0; a3 += 4; a1 += 6; }
    }
    // preShiftFont: X runs on through rows, shifts and characters (cleared by the move to SR)
    let x = 0;
    for (let c = 0; c < 30; c++) {
      let a0 = P.font + 3360 * c;
      for (let k = 0; k < 15; k++) for (let r = 0; r < 35; r++) {
        for (let i = 0; i < 3; i++) { const v = u16(m.rw(a0 + 2 * i)); m.ww(a0 + 210 + 2 * i, (v >>> 1) | (x << 15)); x = v & 1; }
        a0 += 6;
      }
    }
  }

  // ---------------------------------------------------------------- the handlers
  swap() { const m = this.m; const d0 = m.screenpointer; m.screenpointer = m.screenpointer2; m.screenpointer2 = d0; }
  curtain(frame) { const m = this.m; frame.borders = 'closed'; frame.at(29 + 1, (p) => { p[0] = m.curtainCol; }); frame.at(29 + 200, (p) => { p[0] = 0; }); }
  heartFadeVbl(frame) {
    const m = this.m; const s = this.s;
    s.c466++; m.setBase(m.screenpointer2); this.curtain(frame);
    if (--s.first < 0) {
      this.setPal(this.fade1, s.heartOff + 256);
      if (--s.heartWaiter < 0) {
        s.heartWaiter = 2; s.heartOff -= 32;                            // OUTTRO_HEART_FADE_SPEED + 1
        if (s.heartOff < 0) {
          if (s.heartOff < -8 * 32) { s.heartOff = -8 * 32; m.vblHandler = (f) => this.heartMoveVbl(f); m.wl(0x70, DATA_ADDR.heartMove_vbl); }
          this.setPal(this.fade1, s.heartOff + 256); m.palette[0] = 0;
          this.copyHaxHeart();
        }
      }
    }
    m.palette[0] = 0;
    this.copyHeartFade();
    m.musicTick();
    this.swap();
  }
  setPal(words, byteOff) { for (let i = 0; i < 16; i++) this.m.palette[i] = words[(byteOff >> 1) + i]; }
  copyHaxHeart() {
    if (this.s.haxDone) return; this.s.haxDone = true;
    const m = this.m; const P = this.p;
    for (const scr of [m.screenpointer, m.screenpointer2]) for (let y = 0; y < 68; y++) m.mem.copyWithin(scr + 24 + 65 * 160 + 160 * y, P.hax + 40 * y, P.hax + 40 * y + 40);
  }
  copyHeartFade() {
    const s = this.s; if (!s.fadeCopyOn) return;
    const m = this.m; const P = this.p; const a6 = m.screenpointer2;
    m.mem.fill(0, a6, a6 + 32000);
    for (let y = 0; y < 68; y++) m.mem.copyWithin(a6 + 64 * 160 + 24 + 160 * y, P.plac + 40 * y, P.plac + 40 * y + 40);
    if (--s.fadeTimes < 0) s.fadeCopyOn = false;
  }
  heartMoveVbl(frame) {
    const m = this.m; const s = this.s;
    s.c466++; m.setBase(m.screenpointer2); this.curtain(frame);
    this.drawHeartSprite();
    s.posY = (s.posY - 0xad00) | 0;                                     // OUTTRO_HEART_SPEED: motus.s (STANDALONE)
    m.musicTick();
    this.swap();
  }
  drawHeartSprite() {
    const m = this.m; const s = this.s; const P = this.p; const mem = m.mem;
    const i1 = s.step1 >> 1; const i2 = s.step2 >> 1;
    s.step1 += 2; if (s.step1 === 50 * 2) s.step1 = 0;
    s.step2 += 2; if (s.step2 === 30 * 2) s.step2 = 0;
    const e = sw(sw(this.move1[i1] + this.move2[i2]) * 8);
    const L = this.posList; const l = (o) => (L[o] << 24) | (L[o + 1] << 16) | (L[o + 2] << 8) | L[o + 3];
    let a1 = (m.screenpointer2 + l(e)) | 0; let a0 = (P.heart + l(e + 4)) | 0;
    let d0 = sw(s.posY >> 16); let rows = 80;
    if (d0 < 0) {
      d0 = -d0; a0 += sw(d0 * 80); rows = 80 - d0;
      if (rows <= 0) { s.heartDone = -1; a1 += sw(d0 * 160); rows = 80; }  // falls into .wegood, d0 negated
    } else { a1 += sw(d0 * 160); }
    for (let y = 0; y < rows; y++) { mem.copyWithin(a1, a0, a0 + 80); a0 += 80; a1 += 160; }
    mem.fill(0, m.screenpointer2, m.screenpointer2 + 160);
  }

  outtroVbl(frame) {
    const m = this.m; const s = this.s;
    s.c466++; m.setBase(m.screenpointer2);
    frame.borders = 'closed';
    const at = (row, fn) => frame.at(29 + row, fn);
    if (s.endOff !== 0) { at(1, (p) => { p[0] = 0x111; }); at(200, (p) => { p[0] = 0; }); }   // timer_b_open_curtain
    else if (!s.credits.on) {
      // credits_timer_b_spkr_highc: colour 0, then colour 7 per credit (lines 123/144/165/186 end)
      at(1, (p) => { p[0] = 0x111; });
      this.doCreditHighLight();
      const imm = s.hi.imm.slice();
      for (let k = 0; k < 4; k++) at(61 + 21 * k, (p) => { p[7] = imm[k]; });              // from line 124 + 21k
      at(200, (p) => { p[0] = 0; });
    } else {
      // credits_timer_b_spkrc: colour 0, then colours 8..14 per credit (lines 124/145/166/187)
      at(1, (p) => { p[0] = 0x111; });
      for (let k = 0; k < 4; k++) at(61 + 21 * k, (p) => { const o = s.credits.off[k] >> 1; for (let i = 0; i < 7; i++) p[8 + i] = this.creditsFade[o + i]; });
      at(200, (p) => { p[0] = 0; });
    }
    if (--s.firstFrame >= 0) {
      m.palette.fill(0x111); m.palette[0] = 0;
      this.copyEndHeart(); this.copyCredits();
    } else {
      this.setPal(this.endFade, s.endOff); m.palette[0] = 0;
      if (--s.fadeWaiter < 0) { s.fadeWaiter = 3; s.endOff -= 32; if (s.endOff < 0) { s.endOff = 0; s.firstFrame = -1; } }
    }
    if (s.endOff === 0 && s.credits.on) this.doCreditsFades();
    if (--s.scrollerWait < 0) {
      for (let i = 8; i < 16; i++) m.palette[i] = 0x245; m.palette[0] = 0;
      this.clearFontLine(); this.drawStringAtPixel(); s.pixelPosition = sw(s.pixelPosition - 3);   // OUTTRO_SCROLLER_SPEED
      s.scrollerWait = -1;
    }
    m.musicTick();
    this.swap();
  }
  copyEndHeart() {
    const m = this.m; const P = this.p; let a1 = m.screenpointer2 + 28 * 160; let a0 = P.endHeart;
    for (let y = 0; y < 150; y++) { m.mem.fill(0, a1, a1 + 32); m.mem.copyWithin(a1 + 32, a0, a0 + 96); a0 += 96; a1 += 160; }
  }
  copyCredits() {
    const m = this.m; const P = this.p; let a0 = P.credits; const a1 = m.screenpointer2 + 56 + 63 * 160;
    for (let y = 0; y < 80; y++) for (let g = 0; g < 7; g++) { m.ww(a1 + 160 * y + 8 * g + 6, m.rw(a0)); a0 += 2; }
  }
  // copyCreditsFinal: per word w, planes 0..2 get w, plane 3 loses it
  copyCreditsFinal() {
    const m = this.m; const P = this.p; let a0 = P.credits; let a1 = m.screenpointer2 + 56 + 63 * 160;
    for (let y = 0; y < 80; y++) {
      for (let g = 0; g < 7; g++) {
        const w = u16(m.rw(a0)); a0 += 2;
        for (let pl = 0; pl < 4; pl++) { const a = a1 + 2 * pl; m.ww(a, (u16(m.rw(a)) & ~w) | (pl < 3 ? w : 0)); }
        a1 += 8;
      }
      a1 += 160 - 56;
    }
  }
  doCreditsFades() {
    const c = this.s.credits;
    for (let k = 0; k < 4; k++) {
      if (--c.w[k] >= 0) continue;
      c.w[k] = 3; c.off[k] -= 14;                                       // CREDITS_FADE_SPEED_VBL
      if (c.off[k] < 0) { c.w[k] = 32000; c.off[k] = 0; }
    }
    if (c.off[0] + c.off[1] + c.off[2] + c.off[3] !== 0) return;
    this.copyCreditsFinal();
    if (--c.times !== 0) c.on = false;
  }
  doCreditHighLight() {
    const h = this.s.hi;
    for (let k = 0; k < 4; k++) {
      if (--h.x[k] >= 0) continue;
      h.x[k] = 2; h.imm[k] = this.hiList[h.off[k] >> 1]; h.off[k] -= 2;
      if (h.off[k] < 0) { h.off[k] = 10; h.x[k] = 8 * 48 - 16; }       // WIGGLE
    }
  }
  // clearFontLine: plane 3 of 35 lines where this screen's scroller was; then
  // move.l scroller_ypositionOff,scroller_ypositionOff2 (its low word lands in the table)
  clearFontLine() {
    const m = this.m; const y = this.yw; const a0 = m.screenpointer2 + 82 * 160 + 6 + y[1];
    y[2] = y[1]; y[1] = y[0];
    for (let r = 0; r < 35; r++) for (let g = 0; g < 20; g++) m.ww(a0 + 160 * r + 8 * g, 0);
  }
  drawStringAtPixel() {
    const m = this.m; const s = this.s; const P = this.p; const y = this.yw;
    let pp = s.pixelPosition;
    const yi = s.yoff >> 1; s.yoff += 2; if (s.yoff === 48 * 2) s.yoff = 0;
    const d0y = y[2 + yi]; y[0] = d0y;
    const sp = m.screenpointer2 + 82 * 160 + sw(d0y) + 6;
    let a2 = s.scrollTextOffset;
    for (;;) {
      const d1 = sw(m.rw(P.blockT + sw(pp * 2))); const d2 = sw(m.rw(P.preT + sw(pp * 2)));
      if (d1 >= 20 * 8) return;
      const c = (this.text[a2++] - 65) & 0xff;
      let d4;
      if ((c << 24 >> 24) < 0) {
        pp = sw(pp + 10);
        if (d1 !== -3 * 8) continue;
        d4 = 10;                                                         // .special2
      } else {
        d4 = u16(this.charW[c]) >>> 2; pp = sw(pp + d4);
        if (d1 !== -3 * 8) { this.drawChar(P.font + 3360 * c + d2, sp + d1, d1); continue; }
      }
      // .special: this character has left the screen: the text moves on
      s.scrollTextOffset++;
      if (s.scrollTextOffset >= 225 + 80) { s.scrollTextOffset = 226; s.pixelPosition = 1; }
      else s.pixelPosition = sw(s.pixelPosition + d4);
    }
  }
  // the character's 35 lines OR'd into plane 3, its 3 words cut at the screen's edges
  drawChar(a0, a1, d1) {
    const m = this.m; let skip = 0; let first = 0; let n = 3;
    if (d1 === 19 * 8) n = 1; else if (d1 === 18 * 8) n = 2;
    else if (d1 === -1 * 8) { skip = 1; first = 1; n = 2; } else if (d1 === -2 * 8) { skip = 2; first = 2; n = 1; }
    for (let r = 0; r < 35; r++) {
      for (let i = 0; i < n; i++) { const a = a1 + 8 * (first + i); m.ww(a, m.rw(a) | m.rw(a0 + 2 * (skip + i))); }
      a0 += 6; a1 += 160;
    }
  }
  // motus.s .demostart: the main line writes screenpointer2 to the base, over and over
  mainLine() { this.m.setBase(this.m.screenpointer2); }
}

// calcFadez: the palette, then 8 steps (fadePalzzz) towards bp
function calcFade(pal, goal) {
  const out = new Int16Array(16 * 9); let row = Array.from(pal);
  for (let r = 0; r < 9; r++) { out.set(row, 16 * r); row = row.map((c, i) => step(c, goal[i])); }
  return out;
}
function step(c, t) {
  let r = c & 0x700; let g = c & 0x070; let b = c & 0x007; const tr = t & 0x700; const tg = t & 0x070; const tb = t & 0x007;
  if (tr !== r) r += tr > r ? 0x100 : -0x100;
  if (tg !== g) g += tg > g ? 0x010 : -0x010;
  if (tb !== b) b += tb > b ? 1 : -1;
  return r | g | b;
}
