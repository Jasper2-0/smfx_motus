// deadlines.js — part 6b "DEADLINES" (deadlines.s, STANDALONE = 1, ONE_BPL = 0 so the _1bpl
// routines, DEADLINES_HOLES = 1). The checker's main loop already runs its precalc and the
// checker's handler shows its zoom: the word DEADLINES, 288 x 53 in one plane, scaled up in 22
// steps by a self-modifying line scaler and turned back into words of one plane.
import { DATA_ADDR } from '../data-index.js';

const W = 18 * 16; const H = 53; const FRAMES = 22;                     // SCALE_SOURCE_WIDTH/_HEIGHT, SCALE_FRAMES
const FRAME_BYTES = (W / 16) * 2 * H;
const w16 = (v) => (v << 16) >> 16;
const u16 = (v) => v & 0xffff;

// EVIDENCE: motus.show [PROVEN]
export class Deadlines {
  constructor(m, { sabotage = '' } = {}) {
    this.m = m; const D = m.data; this.sabotage = sabotage;
    this.s = { curSize: D.word('curSize'), backgroundWaiter: D.word('backgroundWaiter'), picOffC2p: 0, picOffShow: 0, ft: 0, done: 0 };
    this.on = { initPointers: true, precalcAnim: true, c2p: true };
    // testScale's .doLine: 288 x `move.b -1(a0),(a1)+`; it patches the displacements of as many as
    // the current width needs, the rest keep what an earlier call (or the assembler: -1) put there
    this.disp = new Int16Array(W).fill(-1);
  }

  // init_deadline_pointers (the ELSE branch: buffers from myZoomAnimationPointer on, the finished
  // rotozoom's memory), once
  initPointers() {
    if (!this.on.initPointers) return;
    const m = this.m; const P = (this.p = {});
    let d0 = DATA_ADDR.myZoomAnimationPointer;
    P.d1 = d0; d0 += 1908; P.d4 = d0; d0 += 7632; P.top = d0; d0 += 2640; P.bot = d0; d0 += 3952;
    P.ytable = d0; d0 += 240; P.canvas = d0; d0 += 15264; P.buffer = d0; d0 += 15264; P.pic = d0;
    m.crank('deadlines1crk', P.d1); m.crank('deadlines4crk', P.d4);
    m.crank('smfxtopcrk', P.top); m.crank('smfxbotcrk', P.bot);
    for (let i = 0; i < 60; i++) m.wl(P.ytable + 4 * i, P.buffer + W * i);         // genytableBufferPointer
    // planarToChunky_deadlines_1bpl: each pixel of the plane a byte, $80 or 0
    let a0 = P.d1; let a1 = P.buffer;
    for (let i = 0; i < H * W / 16; i++) { const v = m.rw(a0) & 0xffff; a0 += 2; for (let b = 15; b >= 0; b--) m.mem[a1++] = (v >> b) & 1 ? 0x80 : 0; }
    this.on.initPointers = false;
  }

  // precalcAnim: the 22 frames, then once more at full size (its `.done` round)
  precalcAnim() {
    if (!this.on.precalcAnim) return;
    this.m.mem.fill(0, this.p.canvas, this.p.canvas + 15264);          // scrumytableBufferPointer
    for (;;) {
      if (this.s.curSize === W) {
        this.on.precalcAnim = false;
        if (this.s.done !== 0) return;
        this.s.done = -1;
      }
      this.testScale();
      this.c2p();
    }
  }
  testScale() {
    const m = this.m; const s = this.s; const P = this.p;
    const cs = s.curSize;
    // the step 288/cs as a swapped fixed-point long: fraction in the high word, integer low
    const q = Math.floor(W / cs); const r = W % cs;
    const frac = u16(Math.floor((r * 256) / cs) << 8);
    const d2 = ((frac << 16) | q) | 0;
    // centring: (53 - 53*cs/288)/2 rows of 288 and (288 - 288*cs/288)/2 bytes, from the scale
    // cs/288 as 8.8 bits (divu), its fraction times 53 and 288 (mulu, high words)
    const q2 = Math.floor(cs / W); const r2 = cs % W; const f2 = u16(Math.floor((r2 * 256) / W) << 8);
    const d5w = u16(f2);
    let rows = u16(-((d5w * H) >>> 16) + H) >>> 1; rows = u16(rows);
    let d5 = (rows * W) >>> 0;
    let d6 = u16(-((d5w * W) >>> 16) + W) >>> 1;
    d5 = lo(d5, d5 + d6);
    void q2;
    // patch the displacements while the position is inside the line
    let pos = 0;
    for (let i = 0; i < W; i++) {
      this.disp[i] = w16(pos);
      const sum = (pos >>> 0) + (d2 >>> 0); const X = sum > 0xffffffff ? 1 : 0; pos = sum >>> 0;
      pos = ((pos & 0xffff0000) | u16((pos & 0xffff) + X)) >>> 0;
      if (W <= w16(pos & 0xffff)) break;
    }
    // .doLine for each source row the y position reaches, down to row 53
    let a0 = P.buffer; let a1 = P.canvas + w16(d5); let y = 0;
    for (;;) {
      for (let i = 0; i < W; i++) m.mem[a1++] = m.mem[a0 + this.disp[i]];
      const sum = (y >>> 0) + (d2 >>> 0); const X = sum > 0xffffffff ? 1 : 0; y = sum >>> 0;
      y = ((y & 0xffff0000) | u16((y & 0xffff) + X)) >>> 0;
      a0 = m.rl(P.ytable + w16(u16(y) * 4));
      if (!(H >= w16(y & 0xffff))) break;
    }
    s.curSize += Math.floor(W / FRAMES);
    if (s.curSize > W) s.curSize = W;
  }
  // c2p1to1_deadlines_test_1bpl: each byte's top bit back into words of one plane
  c2p() {
    if (!this.on.c2p) return;
    const m = this.m; const s = this.s; const P = this.p;
    let a4 = s.curSize === W ? P.buffer : P.canvas; let a2 = P.pic + s.picOffC2p; let d4 = 0;
    for (let i = 0; i < H * W / 16; i++) {
      for (let b = 0; b < 16; b++) d4 = u16((d4 << 1) | (m.mem[a4++] >> 7));
      m.ww(a2, d4); a2 += 2;
    }
    s.picOffC2p += FRAME_BYTES;
    if (s.picOffC2p === FRAME_BYTES * FRAMES) this.on.c2p = false;
  }

  // ---------------------------------------------------------------- the part itself (VBL 8238)
  // init_deadlines: the pointers are set already; the curtain white, deadlines_vbl, the palette
  init(envmap) {
    const m = this.m; const D = m.data; this.envmap = envmap;
    this.pal = D.words('deadlinespal'); this.top = D.words('smfxpaltop'); this.bot = D.words('smfxpalbot');
    this.omgpal = D.words('omgpal'); this.crunchList = D.words('crunchList'); this.path = D.words('deadlinespath');
    const w = (l) => D.word(l); const b = (l) => D.u8(l)[0];
    Object.assign(this.s, {
      flashOff: w('bgColFlashCheckerOff'), fw: w('myFadeStuff .fw'), delay: w('deadlines_vbl .delay'),
      crunchOff: w('crunchOff'), crunchWaiter: w('crunch .waiter'), pathOff: w('deadlinespathoff'), crunchDone: w('crunchDoneFlag'),
      curPathSize: w('curPathSize'), top: w('smfxtopcounter'), bot: w('smfxbotcounter'), herp: w('doSMFX .herp'),
      hax: w('smfx_crushes_deadlines_vbl .hax'), waiter3: w('smfx_crushes_deadlines_vbl .waiter3'),
      dStart: b('deadlinestart'), dEnd: b('deadlineend'), cClose: b('curtainclose'),
      mStart: b('middlestart'), mSize: b('middlesize'), mEnd: b('middleend'),
      tbdone: w('tbdone'), omgSize: w('omgSize'), twice: w('doOMG .twice'), c466: 0, effect: 270,   // DEADLINES_EFFECT_VBL: motus.s
    });
    Object.assign(this.on, { crunch: true, doSMFX: true, doOMG: true });
    if (this.sabotage === 'deadlines') this.s.pathOff += 2;
    m.curtainCol = 0x777;                                              // timer_b_open_curtain_stable_col+2
    m.vblHandler = (f) => this.vblA(f);
    m.later((p) => { for (let i = 1; i < 16; i++) p[i] = this.pal[i]; });
  }

  // deadlines_vbl: the zoom's last frames, then the fade to white
  vblA(frame) {
    const m = this.m; const s = this.s;
    s.c466++; s.effect--;
    frame.borders = 'closed';
    frame.at(29 + 1, (p) => { p[0] = m.curtainCol; }); frame.at(29 + 200, (p) => { p[0] = 0; });   // the stable curtain (motus.s)
    m.setBase(m.screenpointer2); m.swapscreens();
    m.musicTick();
    this.myFadeStuff();
    if (!this.on.precalcAnim) this.displayPic1bpl();
    if (s.flashOff <= 0 && --s.delay < 0) m.vblHandler = (f) => this.vblB(f);
  }
  myFadeStuff() {
    const m = this.m; const s = this.s;
    if (--s.backgroundWaiter >= 0) return;
    if (--s.fw >= 0) return;
    s.fw = 1; s.flashOff -= 32; if (s.flashOff < 0) s.flashOff = 0;
    const o = s.flashOff >> 1;
    m.openCurtainCol = this.pal[o]; m.curtainCol = this.pal[o];        // timer_b_open_curtain+2, _stable_col+2
    for (let i = 1; i < 16; i++) m.palette[i] = this.pal[o + i];
  }

  // smfx_crushes_deadlines_vbl (entered through its _init, which installs itself)
  vblB(frame) {
    const m = this.m; const s = this.s;
    s.c466++; s.effect--;
    m.setBase(m.screenpointer2);
    frame.borders = 'closed';
    const at = (row, fn) => frame.at(29 + row, fn);
    if (s.crunchDone !== 0 && --s.hax !== 0) {
      at(1, (p) => { p[0] = 0x777; });                                 // _checker_stable_static
      at(99, (p) => { for (let i = 1; i < 16; i++) p[i] = this.bot[i]; });   // timer_b_smfx_bott
      at(199, (p) => { p[0] = 0; });
    } else {
      const r1 = 1; const r2 = r1 + s.dStart; const r3 = r2 + s.dEnd; const r4 = r3 + s.cClose;
      at(r1, (p) => { p[0] = 0x777; });                                // _checker_stable
      at(r2, (p) => { for (let i = 1; i < 16; i++) p[i] = this.pal[i]; });   // timer_b_deadline_stable
      at(r3, (p) => { for (let i = 0; i < 16; i++) p[i] = this.bot[i]; });   // timer_b_smfx_bot_stable
      at(r4, (p) => { p[0] = 0; });
    }
    for (let i = 0; i < 16; i++) m.palette[i] = this.top[i];
    m.palette[0] = 0;
    if (74 - s.bot < 0) {
      const d0 = 75 - s.bot;
      s.dStart = (63 - d0) & 0xff; s.dEnd = (69 + 2 * d0) & 0xff; s.cClose = (67 - d0) & 0xff;
    }
    m.musicTick();
    if (this.on.crunch) this.crunch();
    if (this.on.doSMFX) this.doSMFX();
    if (--s.waiter3 < 0) { m.vblHandler = (f) => this.vblC(f); s.omgSize = 1; }
    m.swapscreens();
  }
  crunch() {
    const m = this.m; const s = this.s; const mem = m.mem;
    if (--s.crunchWaiter >= 0) return;
    const a5 = this.p.d4; let a6 = m.screenpointer2 + (72 + 52) * 160 + 8;
    const n = this.crunchList[s.crunchOff >> 1];
    const step = ((Math.trunc((52 << 8) / n) << 16 >> 16) * 256) | 0;  // divs, ext.l, asl.l #8: 52/n in 16.16
    let d6 = 52 << 16;
    a6 -= w16(Math.imul(u16(-n + 52) >>> 1, 160));
    mem.fill(0, a6 + 160, a6 + 320);
    let a1 = a6;
    for (let r = 0; r < n; r++) {
      const a0 = a5 + w16(Math.imul(d6 >>> 16, 144)); a1 = a6;
      mem.copyWithin(a1, a0, a0 + 144);
      d6 = (d6 - step) | 0; a6 -= 160;
    }
    mem.fill(0, a1 - 160, a1);
    s.crunchOff += 2;
    if (s.crunchOff === 8) this.on.crunch = false;
  }
  doSMFX() {
    const m = this.m; const s = this.s; const mem = m.mem; const P = this.p;
    if (s.top > 0) {
      let a0 = P.top; let a1 = m.screenpointer2 + 160; let rows;
      if (s.top > 33) {
        for (let i = 0; i < s.top - 33; i++) { mem.fill(0, a1, a1 + 120); a1 += 160; }
        rows = 33;
      } else { a0 += w16((33 - s.top) * 80); rows = s.top; }
      for (let i = 0; i < rows; i++) { mem.fill(0, a1, a1 + 40); mem.copyWithin(a1 + 40, a0, a0 + 80); mem.fill(0, a1 + 120, a1 + 160); a0 += 80; a1 += 160; }
      if (s.crunchDone !== 0) { mem.fill(0, a1, a1 + 21 * 160); }
    }
    if (s.bot > 0) {
      let a0 = P.bot; let a1 = m.screenpointer2 + 199 * 160; let rows; let left;
      if (s.bot > 38) { rows = 38; left = s.bot - 38; } else { rows = s.bot + 1; left = -1; }
      a1 -= w16(s.bot * 160);
      for (let i = 0; i < rows; i++) { mem.fill(0, a1, a1 + 24); mem.copyWithin(a1 + 24, a0, a0 + 104); mem.fill(0, a1 + 128, a1 + 160); a0 += 104; a1 += 160; }
      for (let i = 0; i <= left; i++) { mem.fill(0, a1, a1 + 136); a1 += 160; }
    }
    const d0 = this.path[s.pathOff >> 1];
    s.curPathSize = d0; s.bot = d0; s.top = d0 - 4;
    s.pathOff += 2; if (s.pathOff > 29 * 2) s.pathOff = 29 * 2;
    if (s.top > 97) { s.top = 97; s.crunchDone = -1; if (--s.herp < 0) this.on.doSMFX = false; }
    if (s.bot > 101) s.bot = 101;
  }

  // omg_deadlines_vbl: OMG grows out of the middle between the SMFX halves
  vblC(frame) {
    const m = this.m; const s = this.s; const at = (row, fn) => frame.at(29 + row, fn);
    s.c466++; s.effect--;
    m.setBase(m.screenpointer); m.swapscreens();
    frame.borders = 'closed';
    for (let i = 0; i < 16; i++) m.palette[i] = this.top[i];
    const tthax = () => {
      for (let i = 1; i < 15; i++) m.palette[i] = this.omgpal[i];
      m.palette[0] = this.omgpal[15]; m.palette[0] = 0;
      at(1, (p) => { p[0] = m.openCurtainCol; }); at(200, (p) => { p[0] = 0; });   // timer_b_open_curtain (motus.s)
      s.tbdone = 0;
    };
    if (s.omgSize > 0) {
      if (!this.on.doOMG) tthax();
      else {
        m.palette[0] = 0;
        const d1 = 100 - s.omgSize;
        if (d1 <= 0) tthax();
        else {
          s.mStart = d1 & 0xff;
          let d0 = 2 * s.omgSize - 3; if (d0 <= 0) d0 = 1;
          s.mSize = d0 & 0xff; s.mEnd = (199 - s.mStart - s.mSize) & 0xff;
          const r2 = 1 + s.mStart; const r3 = r2 + s.mSize; const r4 = r3 + s.mEnd;
          at(1, (p) => { p[0] = 0x777; });                             // timer_b_open_curtain_middle (sets tbdone = 0)
          at(r2, (p) => { for (let i = 1; i < 16; i++) p[i] = this.omgpal[i]; });
          at(r3, (p) => { for (let i = 1; i < 16; i++) p[i] = this.bot[i]; });
          at(r4, (p) => { p[0] = 0; });
          s.tbdone = 0;
        }
      }
    }
    m.musicTick();
    this.doOMG();
    s.tbdone = -1;
    this.copySMFX2();
  }
  doOMG() {
    const m = this.m; const s = this.s; const mem = m.mem;
    let d0 = s.omgSize;
    if (d0 > 0) {
      if (d0 > 100 && --s.twice < 0) { d0 = 100; s.omgSize = 100; this.on.doOMG = false; }
      const omg = this.envmap.p.omg + 128;
      const d7 = 100 - d0;
      let a1 = m.screenpointer2 + w16(d7 * 160); let a0 = omg + w16(d7 * 160);
      let n = (d0 >> 1) - 1;
      if (n >= 0) {
        if (n >= 10) n = 5;
        for (let i = 0; i <= n; i++) { mem.copyWithin(a1, a0, a0 + 320); a0 += 320; a1 += 320; }
        let k = s.omgSize; a0 = omg + 160 * 99; a1 = m.screenpointer2 + 160 * 99;
        while (k >= 20) { k -= 10; a0 += 1600; a1 += 1600; }
        k -= 1;
        for (let i = 0; i <= k; i++) { mem.copyWithin(a1, a0, a0 + 160); a0 += 160; a1 += 160; }
      }
    }
    mem.fill(0, m.screenpointer2, m.screenpointer2 + 160);
    s.omgSize += 1;
  }
  copySMFX2() {
    const m = this.m; const s = this.s; const mem = m.mem; const P = this.p;
    if (s.omgSize < 99) {
      let a0 = P.top; let a1 = m.screenpointer2; let rows = 33;
      const d0 = 68 - s.omgSize;
      if (d0 < 0) { rows = 33 + d0; a0 += w16(-d0 * 80); } else a1 += w16(d0 * 160);
      for (let i = 0; i < rows; i++) { mem.copyWithin(a1 + 40, a0, a0 + 80); a0 += 80; a1 += 160; }
      a0 = P.bot; a1 = m.screenpointer2; rows = 33;
      const e0 = 98 + s.omgSize; const d1 = 167 - e0;
      if (d1 < 0) rows = 33 + d1;
      a1 += w16(e0 * 160);
      for (let i = 0; i < rows; i++) { mem.copyWithin(a1 + 24, a0, a0 + 104); a0 += 104; a1 += 160; }
    }
    mem.fill(0, m.screenpointer2, m.screenpointer2 + 160);
  }

  // displayPic1bpl: the next frame ORed into plane 0 of screenpointer2 at line 72; after the
  // 22nd, deadlines4 (4 planes) copied over
  displayPic1bpl() {
    const m = this.m; const s = this.s; const P = this.p;
    if (s.ft === 0) { s.ft = -1; s.backgroundWaiter = -1; }
    let a1 = m.screenpointer2 + 72 * 160 + 8;
    if (s.picOffShow === FRAME_BYTES * FRAMES) {
      let a0 = P.d4;
      for (let y = 0; y < H; y++) { for (let x = 0; x < W / 16; x++) { m.mem.copyWithin(a1 + 8 * x, a0, a0 + 8); a0 += 8; } a1 += 160; }
      return;
    }
    let a0 = P.pic + s.picOffShow;
    for (let y = 0; y < H; y++) { for (let x = 0; x < W / 16; x++) { m.ww(a1 + 8 * x, m.rw(a1 + 8 * x) | m.rw(a0)); a0 += 2; } a1 += 160; }
    s.picOffShow += FRAME_BYTES;
  }
}

const lo = (x, w) => ((x & ~0xffff) | u16(w)) >>> 0;
