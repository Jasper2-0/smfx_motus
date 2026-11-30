// diagvhs.js — part 3 "VHS / DIAG": a diagonal line unfolds into coloured VHS bars that sweep
// across, "we are back" is copied in and wiped, then a sine flower of up to 100 x 17 dots
// turns while poetry ("saving the scene", "with skill + stijl") and a raining MOTUS logo come
// and go. Port of diagvhs.s: init_diagvhs, diag_vbl, init_sineflower and sineflower_vbl with
// every routine they call. Comments quote the routine mirrored.
//
// The flower's maths is the original's own log/exp trick, and it runs on addresses: a log
// table in the 64 KiB segment at logpointer (negative arguments at the top of the segment),
// an exp table at absolute $5000..$b000, and lookups formed by replacing the low word of a
// pointer. The port keeps the original's flat memory, so those lookups are made exactly as
// the 68000 makes them (Machine.mem), and its tables are checked against RAM dumps
// (work/verify/mem-vs-oracle.mjs).
import { DATA_ADDR } from '../data-index.js';

const w16 = (v) => (v << 16) >> 16;
const u16 = (v) => v & 0xffff;
const lo = (reg, v) => (reg & 0xffff0000) | (v & 0xffff);         // move.w into a register
const muls = (a, b) => Math.imul(w16(a), w16(b));                  // 16x16 -> 32 signed
const swap = (v) => ((v >>> 16) | (v << 16)) | 0;
const NR_BLOCK_ROWS = 45;
const FRONT = 0x741;                                                // equ front

// EVIDENCE: motus.show [PROVEN]
export class DiagVhs {
  constructor(m, { sabotage = '' } = {}) {
    this.m = m; this.sabotage = sabotage;
    const D = m.data; const w = (l) => D.word(l);
    // tables
    this.paldefs = Uint8Array.from(D.u8('paldefs'));              // generateTimerCode writes into it
    this.palvals = D.words('palvals');
    this.colorList = D.words('colorList');
    this.logoFade = D.words('logoFade');
    this.myDataList = Int16Array.from(D.words('myDataList'));      // mutated by moveBars
    this.barsList = D.words('barsList');
    this.barsFadeList = D.words('barsFadeList');
    this.distanceTab = D.words('distanceTab');
    this.stepSequence = D.words('stepSequence');
    this.valsList = D.words('valsList');
    this.rainColors = D.words('rainColors');                        // 87 words: drawMotusLogo reads past the table's 57 (data-labels len)
    this.poetry = {};
    for (const n of ['poetryAtariText1Pal1', 'poetryAtariText1Pal2', 'poetryAtariText1Pal3', 'poetrySMFXText1Pal1', 'poetrySMFXText1Pal2', 'poetrySMFXText1Pal3']) this.poetry[n] = D.words(n);
    this.speedsW = D.words('speeds');
    this.sin = D.words('_sintable512');
    // routine-pointer tables: dc.l addresses -> names
    const byAddr = new Map(Object.entries(DATA_ADDR).map(([k, v]) => [v, k]));
    const longs = (name) => { const b = D.u8(name); const out = []; for (let i = 0; i + 4 <= b.length; i += 4) out.push((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]); return out; };
    const script = longs('sineScript'); this.sineScript = [];
    for (let i = 0; i + 1 < script.length; i += 2) {
      if (script[i] === -1) break;
      const fn = byAddr.get(script[i + 1]);
      if (!fn) throw new Error(`diagvhs: sineScript entry ${i / 2} points at no known routine`);
      this.sineScript.push({ count: script[i], fn });
    }
    this.drawStepRoutList = longs('drawStepRoutList').slice(0, 16).map((a) => (a ? byAddr.get(a) ?? null : null));
    this.flowerRoutList = longs('flowerRoutList').slice(0, 5).map((a) => byAddr.get(a));
    // state: each initial value is the dc.w under its label
    this.st = {
      xpos: w('doStep1 .xpos'), ypos: w('doStep1 .ypos'), www: w('diag_vbl .www'), xxx: w('diag_vbl .xxx'), cycleDots: w('cycleDots'),
      fff: w('setLogoColor .fff'), fadeOff: w('setLogoColor .fadeOff'), logoTimes: w('setLogoColor .times'), logoWww: w('setLogoColor .www'),
      mbWaiter: w('moveBars .waiter'), bugFrames: w('moveBars .bugFrames'), barsDoneWaiter: w('moveBars .barsDoneWaiter'), moveBarsDone: w('moveBarsDone'),
      removeOffset: w('removeSMFX .offset'), copyWaiter: w('copySMFX .waiter'), copyOffset: w('copySMFX .offset'),
      current_nr_of_dots: w('current_nr_of_dots'), dotsWww: w('drawDots .www'), bitPlaneFlag: w('bitPlaneFlag'),
      vbl_till_fade: w('sineflower_vbl .vbl_till_fade'), ccount: w('setTimerB .ccount'), motusFadeDone: w('setTimerB .motusFadeDone'),
      avWaiter: w('adjustVals .waiter'), avW2: w('adjustVals .w2'), rdWaiter: w('removeDots .waiter'),
      textWaiterIn: w('textWaiterIn'), textWaiterOut: w('textWaiterOut'), herpWaitertt: w('herpWaitertt'), clearTwice: w('clearAreaDrawAtariExplodeTwice'),
      graceSaving: w('drawSavingTheScenePoetry .grace'), graceSkill: w('drawSkillAndStijl .grace'), smfxTt: w('drawSMFX .tt'),
      logoWaiter: w('drawMotusLogo .waiter'), logoOffset: w('drawMotusLogo .offset'), colorCounter: w('drawMotusLogo .colorCounter'),
      frac: D.long('drawMotusLogo .frac'), drawOff: w('drawMotusLogo .drawOff'),
      currentRainColor: w('currentRainColor'), rainColorsOffset: w('rainColorsOffset'), motusOn: w('motusOn'), motusFade: w('motusFade'),
      poetryPalOff: w('poetryPalOff'), stepSquenceOff: w('stepSquenceOff'), flowerRoutListOff: w('flowerRoutListOff'),
      partition_offset: w('partition_offset'), changedDots: w('changedDots'), sineScriptOff: w('sineScriptOff'), valsoff: w('valsoff'),
      colorOffset: 0, colorOffset2: 0, changedDotsVals: [0, 0, 0, 0], endCounter: 0, mbSize: 0,
      xoff1: 0, xoff2: 0, yoff1: 0, yoff2: 0, x1inc: 0, x2inc: 0, y1inc: 0, y2inc: 0, x1skip: 0, x2skip: 0, y1skip: 0, y2skip: 0,
      currentStepX: 0, saveOffset: 0, rasterListPointerOff: 0, timesTilEnd: 0,
    };
    // routines switched off by an rts written over them
    this.on = { doStep1: true, doStepStuff: true, copySMFX: true, removeSMFX: true, haxCols: true, moveUp: true, clearBlocks: true, drawMotusLogo: true };
    this.clearPlane = 0;                                               // the clear code's lea d16(a0): 0 as generated
    this.ppp = ['poetryAtariText1Pal1', 'poetryAtariText1Pal2', 'poetryAtariText1Pal3'];
    // the poetry timers' patched immediates: [colour 9..15] for text init / text2,4 / text3,5
    this.textPal = [new Array(7).fill(0x111), new Array(7).fill(0x111), new Array(7).fill(0x111)];
    if (sabotage === 'diag') this.myDataList[1] += 1;
  }

  // ---------------------------------------------------------------- init_diagvhs
  init() {
    const m = this.m; const P = (this.p = {});
    let d1 = m.screen2 + 0x10000; let d0 = d1;
    P.logpointer = d0;
    d1 += 2048; P.x_block = d1; d1 += 1280; P.y_block = d1; d1 += 800; P.tableSource = d1; d1 += 25600; P.clearCode = d1;
    d1 += 8542; P.expunpack = d1; d1 += 8192; P.logunpack = d1; d1 += 8192; P.blockLocs = d1; d1 += 2164; P.blockLocs2 = d1; d1 += 2164;
    m.wl(P.blockLocs, -1); m.wl(P.blockLocs2, -1);
    P.timerCode = d1;
    d0 += 0x10000; P.x_table_explode = d0; d0 += 1280; P.savedTable = d0; d0 += 435200;
    P.sine_x = d0; d0 += 13 * 4096; P.sine_y = d0; d0 += 13 * 4096; P.mySpace = d0; d0 += 21200; P.blockPos = d0; d0 += 5400;
    P.blockPosXoff = d0; d0 += 1128; P.blockPosX = d0; d0 += 1128; P.motusColor = d0; d0 += 8000; P.rasterListSaved = d0; d0 += 16800 + 0x1000;
    for (const k of ['clear1a', 'clear1b', 'clear2a', 'clear2b']) { P[k] = d0; m.ww(d0, -1); d0 += 402; }
    P.smfx_blocks = d0; d0 += 1612; P.atari_blocks = d0; d0 += 1204; P.smfxDiag = d0; d0 += 12800; P.sinflow = d0; d0 += 2400;
    P.savescene1 = d0; d0 += 3888; P.savescene2 = d0; d0 += 4416; P.skillstijl1 = d0; d0 += 3480; P.skillstijl2 = d0; d0 += 4512; P.blockPtr = d0;
    this.generateTimerCode();
    this.generateXTable();
    m.crank('totalcrk', P.smfx_blocks);                            // PACKTOTAL = 0: one blob, all eight pictures
    this.explode_block_pointer = P.atari_blocks;
    // genBlock: the block-drawing code is generated from a template; drawPlayBack runs its effect
    // its palette writes (9 = $000, 15 = $666, 8 = $111) are placed by the sequencer (show.js)
    this.init_xblock_aligned(); this.init_yblock_aligned();
    this.generateVHSDrawTables();
    m.vblHandler = (f) => this.diag_vbl(f);
  }

  generateXTable() {
    const m = this.m; let a = this.p.x_table_explode;
    for (let c = 0; c < 20; c++) for (let i = 0; i < 16; i++) { m.ww(a, c * 8); m.ww(a + 2, i * 32); a += 4; }
  }
  init_xblock_aligned() {
    const m = this.m; let a = this.p.x_block;
    for (let c = 0; c < 20; c++) { let d0 = 0x8000; for (let i = 0; i < 16; i++) { m.ww(a, c * 8); m.ww(a + 2, d0); a += 4; d0 >>>= 1; } }
  }
  init_yblock_aligned() {
    const m = this.m; let a = this.p.y_block;
    for (let y = 0; y < 200; y++) { m.ww(a, y * 160); m.ww(a + 2, y * 160); a += 4; }
  }
  generateVHSDrawTables() {
    const masks = [0x03ff0000, 0x03fe0000, 0x03fc0000, 0x03f80000, 0x03f00000, 0x03e00000, 0x03c00000, 0x03800000, 0x03000000, 0x02000000, 0xffffc000 | 0];
    let a = this.p.mySpace; this.tableSizes = [];
    for (const mk of masks) { this.tableSizes.push(a); a = this.genVHSTab(a, mk | 0); }
  }
  // genVHSTab: 321 entries (long mask, word offset): the mask walks right one pixel a row,
  // and once 124 steps are done it stops and the offset walks down a line a step instead
  genVHSTab(a, d0) {
    const m = this.m; const ror = (v) => ((v >>> 1) | (v << 31)) | 0;
    let d2 = 104; m.wl(a, d0); d0 = ror(d0); m.ww(a + 4, d2); a += 6;
    let d5 = 144 - 16 - 4;
    for (let c = 0; c < 20; c++) {
      let d1 = d0;
      for (let i = 0; i < 16; i++) {
        m.wl(a, d1); m.ww(a + 4, d2); a += 6;
        if (--d5 >= 0) d1 = ror(d1); else { d0 = d1; d2 = u16(d2 + 160); }
      }
      if (d5 >= 0) d2 = u16(d2 + 8);
    }
    return a;
  }

  // generateTimerCode: one Timer B handler per line for the MOTUS logo's colours 9..15, from
  // paldefs (7 bytes a line: palvals indices, 0 ends the line) — the port keeps the writes the
  // generated code would make. It also writes the number of colours each line set into
  // paldefs, 15 bytes back from the next line (as the original does; generateRasterValues reads it).
  generateTimerCode() {
    const pd = this.paldefs; let a0 = 7 * 16; this.timerLines = [];
    for (let d7 = 200 - 1 - 15 - 9; d7 >= 0; d7--) {
      let d6 = 7; let reg = 9; const writes = [];
      for (;;) {
        if (pd[a0] === 0) break;
        if (pd[a0 + 1] === 0) { writes.push([reg, this.palvals[pd[a0]]]); a0 += 1; d6 -= 1; break; }
        writes.push([reg, this.palvals[pd[a0]]], [reg + 1, this.palvals[pd[a0 + 1]]]); a0 += 2; reg += 2; d6 -= 2;
      }
      a0 += w16(d6);
      d6 = 7 - d6;
      pd[a0 - 15] = d6;
      this.timerLines.push(writes);
    }
  }

  // ---------------------------------------------------------------- init_sineflower (main line)
  initSineflower() {
    const m = this.m; const P = this.p; const s = this.st;
    m.crank('log_crk', P.logunpack); m.crank('exp_crk', P.expunpack);
    m.crank('sine_xgeneric_crk', P.sine_x); m.crank('sine_ygeneric_crk', P.sine_y);
    m.crank('motusColorcrk', P.motusColor);
    this.copySines(P.sine_x); const d3 = this.copySines(P.sine_y);
    this.genBlockPossXoff(); this.genBlockPosX(); this.genBlockPos();
    s.x1inc = 4 * 4; s.x2inc = 20 * 4; s.y1inc = 6 * 4; s.y2inc = 4 * 4;
    s.x1skip = 8 * 4; s.x2skip = 6 * 4; s.y1skip = 12 * 4; s.y2skip = 3 * 4;
    s.xoff1 = 4 * 4 * 120; s.xoff2 = 20 * 4 * 120; s.yoff1 = 6 * 4 * 120; s.yoff2 = 4 * 4 * 120;
    const d5 = this.init_exp_log();
    this.init_dots();
    // calcRotMatrix reads sinB (d3) and sinC (d5) without setting them: d3 is what copySines
    // last loaded, then vertices_xoff after the first call; d5 is init_log's last pointer
    let regs = { d3, d5 };
    do { regs = this.calcRotMatrix(regs); s.saveOffset += 4; } while (s.saveOffset !== 17 * 4);
    this.generateClearScreenCode();
    while (this.on.moveUp) this.moveUp();
    this.generateRasterValues();
    this.precalcFadeToWhite();
  }

  // copySines: the 4096-byte table, then three runs of 4 copies of it after it; returns the
  // last d3 its movem loaded (the long at +4076 of the source)
  copySines(a) {
    const mem = this.m.mem;
    for (let k = 0; k < 12; k++) mem.copyWithin(a + 4096 * (k + 1), a, a + 4096);
    return this.m.rl(a + 4096 - 32 + 12);
  }
  genBlockPossXoff() {
    const m = this.m; let a = this.p.blockPosXoff; const d1 = (8 << 16) | 8;
    for (let i = 0; i < 23; i++) {
      let d0 = (14 << 16) | 14;
      for (const v of [0, 0, 1, 1, 2, 2, 2, 2, 1, 1, 0, 0]) { m.wl(a, d0 + v * d1); a += 4; }
      d0 += 0;
    }
  }
  genBlockPosX() {
    const m = this.m; let a = this.p.blockPosX;
    let d0 = 0b11100000000000000000111000000000 | 0; let d1 = 0b00000000111000000000000000001110;
    for (let i = 0; i < 23; i++) {
      for (let k = 0; k < 3; k++) { m.wl(a, d0); m.wl(a + 4, d1); a += 8; }
      d1 = swap(d1); d0 = swap(d0);
      for (let k = 0; k < 3; k++) { m.wl(a, d1); m.wl(a + 4, d0); a += 8; }
      d1 = swap(d1); d0 = swap(d0);
    }
  }
  genBlockPos() {
    const m = this.m; let a = this.p.blockPos; let d0 = 8 * 160;
    for (let r = 0; r < NR_BLOCK_ROWS; r++) { for (let k = 0; k < 12; k++) { m.wl(a, 0); m.ww(a + 4, d0); m.wl(a + 6, 0); a += 10; } d0 = u16(d0 + 4 * 160); }
  }
  // init_exp_log: log table at logpointer (log(0) = -EXPS*2, negatives at the segment's top,
  // offset by EXPS*2), exp at $5000 (+), $7000 (-), $9000 (+); $3000..$4fff cleared.
  // Returns d5 as left (calcRotMatrix reads it as sinC).
  init_exp_log() {
    const m = this.m; const P = this.p; const EXPS = 4096;
    let a4 = P.logunpack; let a2 = P.logpointer; let d5 = P.logpointer; let d6 = -2;
    m.ww(a2, -EXPS * 2); a2 += 2;
    for (let i = 0; i < 1023; i++) {
      let d0 = m.rw(a4); a4 += 2;
      d0 = w16(d0 + d0); m.ww(a2, d0); a2 += 2;
      d0 = w16(d0 + EXPS * 2);
      d5 = lo(d5, d6); m.ww(d5 >>> 0, d0);
      d6 -= 2;
    }
    m.mem.fill(0, 0x3000, 0x5000);
    let a3 = P.expunpack; let pa = 0x5000; let pb = 0x5000 + EXPS * 2; let pc = 0x5000 + EXPS * 4;
    for (let i = 0; i < EXPS; i++) { const v = m.rw(a3); a3 += 2; m.ww(pa, v); m.ww(pb, -v); m.ww(pc, v); pa += 2; pb += 2; pc += 2; }
    return d5;
  }
  init_dots() {
    const m = this.m; const P = this.p; const s = this.st;
    s.vertices_xoff = 214 * 4 + 2048; s.vertices_yoff = 100 * 4 + 1280 + 2048; s.number_of_vertices = 6400;
    let a0 = P.tableSource; let d0 = lo(P.logpointer, 0); let d1 = P.logpointer;
    for (let o = 0; o < 100; o++) {
      d1 = lo(d1, -31 * 2);
      for (let k = 0; k < 64; k++) {
        m.ww(a0, m.rw(d0 >>> 0) + 0x5000); a0 += 2;
        m.ww(a0, m.rw(d1 >>> 0) + 0x5000); a0 += 2;
        d1 = lo(d1, d1 + 2);
      }
      d0 = lo(d0, d0 + 2);
    }
  }
  // calcRotMatrix: one partition column of savedTable: per vertex its screen offset and pixel
  // mask after rotation, by log/exp (patched displacements pxxp/pxyp/pyxp/pyyp)
  calcRotMatrix({ d3, d5 }) {
    const m = this.m; const P = this.p; const s = this.st;
    let d2 = s.currentStepX;
    if (w16(d2) >= 1024) d2 = w16(d2 - 1024);
    s.currentStepX = d2; s.currentStepX = w16(s.currentStepX + 60);
    if (s.currentStepX === 8 * 30 * 2) s.currentStepX += 2;
    const sinA = this.sin[d2 >> 1]; const cosA = this.sin[(256 + d2) >> 1];
    let d4 = 0x7fff; const d6 = 0x7fff;                              // cosB, cosC
    const logOf = (v) => m.rw(lo(P.logpointer, w16(v) * 2) >>> 0);
    let d7 = swap(muls(cosA, d4)); const pxx = logOf(w16(d7) >> 7);
    d7 = swap(muls(sinA, d4)); const pxy = logOf(w16(d7) >> 7);
    d4 = muls(sinA, d6);
    d7 = swap(muls(cosA, d3)); d7 = lo(d7, w16(d7) * 2); d7 = muls(d7, d5);
    d4 = (d4 + d7) | 0; d4 = swap(d4); const pyx = logOf(w16(d4) >> 7);
    d7 = muls(cosA, d6); d7 = -d7 | 0;
    d4 = swap(muls(sinA, d3)); d4 = lo(d4, w16(d4) * 2); d4 = muls(d4, d5);
    d7 = (d7 + d4) | 0; d7 = swap(d7); const pyy = logOf(w16(d7) >> 7);
    // the vertex loop
    let a5 = P.tableSource; let a6 = P.savedTable + s.saveOffset;
    const xh = P.x_block & 0xffff0000; const yh = P.y_block & 0xffff0000;
    const one = (la, lb) => {
      let x = w16(m.rw(la + w16(pxx)) + m.rw(lb + w16(pxy)));
      let y = w16(m.rw(la + w16(pyx)) + m.rw(lb + w16(pyy)));
      x = ((x >> 5) & -4); y = ((y >> 5) & -4);
      const ax = xh | u16(x + s.vertices_xoff); const ay = yh | u16(y + s.vertices_yoff);
      m.ww(a6, m.rw(ax) + m.rw(ay)); m.ww(a6 + 2, m.rw(ax + 2)); a6 += 4 + 16 * 4;
    };
    for (let i = 0; i < (s.number_of_vertices >>> 1); i++) {
      const v = [0, 1, 2, 3].map((k) => w16(m.rw(a5 + 2 * k))); a5 += 8;
      one(v[0], v[1]); one(v[2], v[3]);
    }
    return { d3: s.vertices_xoff, d5 };
  }
  // generateClearScreenCode: per column (byte 56 + 8k, k = 0..12) a run of rows cc..199-cc;
  // the generated code clears one plane word at each, plane = colorOffset (patched in)
  generateClearScreenCode() {
    const cc = [52, 31, 18, 8, 4, 0, 0, 0, 4, 8, 20, 33, 56]; this.clearOffsets = [];
    cc.forEach((c, k) => { for (let y = c; y <= 199 - c; y++) this.clearOffsets.push(u16(56 + 8 * k + y * 160)); });
  }
  runClearCode() {
    const m = this.m; const base = m.screenpointer2 + this.clearPlane;
    for (const o of this.clearOffsets) m.ww(base + w16(o), 0);
  }
  // moveUp: precalculated in init_sineflower until it writes rts over itself
  moveUp() {
    const m = this.m; const P = this.p;
    const sp = (o) => { const v = this.speedsW[w16(o) >> 1]; if (v === undefined) throw new Error(`moveUp: speeds[${o}] outside the table`); return v; };
    let a1 = P.blockPos; let d5 = 0; let d6 = 4; let d7 = NR_BLOCK_ROWS * 12 - 1;
    for (;;) {
      const d0 = m.rw(a1); a1 += 2;
      if (d0 === 0) {                                               // .doActivate
        d5 = -1; m.ww(a1 - 2, 1);
        m.ww(a1, m.rw(a1) + d6);
        const v = sp(m.rw(a1)); m.ww(a1, m.rw(a1) + 2); a1 += 2; m.ww(a1, m.rw(a1) - v); a1 += 2; a1 += 4;
        d6 -= 4; if (d6 >= 0) continue; return;
      }
      if (d0 < 0) { a1 += 6; m.ww(a1, m.rw(a1) + 1); a1 += 2; }    // .isDone
      else {                                                        // .isActive
        d5 = -1; const v = sp(m.rw(a1)); m.ww(a1, m.rw(a1) + 2); a1 += 2;
        const r = w16(m.rw(a1) - v); m.ww(a1, r); a1 += 2;
        if (r < 0) m.ww(a1 - 6, -1);
        a1 += 4;
      }
      if (--d7 >= 0) continue;
      if (d5 < 0) return;
      break;
    }
    this.rainColors[57] = 0x4e75;                                     // move.w #$4e75,moveUp: the word after rainColors' 57
    // .resetStuff
    let a0 = P.blockPos; let a2 = P.blockPosXoff + NR_BLOCK_ROWS * 12 * 2; let a3 = P.blockPosX + NR_BLOCK_ROWS * 12 * 2; let d6r = 200;
    for (let k = NR_BLOCK_ROWS * 12 - 1; k >= 0; k--) {
      m.ww(a0, 0); m.ww(a0 + 2, m.rw(a0 + 2) - 2);
      a2 -= 2; m.ww(a0 + 4, m.rw(a0 + 4) + m.rw(a2));
      a3 -= 2; m.ww(a0 + 6, m.rw(a3));
      m.ww(a0 + 8, m.rw(a0 + 8) - d6r); a0 += 10;
      if (k < NR_BLOCK_ROWS * 10) d6r = 156;
      if (k < NR_BLOCK_ROWS * 8) d6r = 112;
      if (k < NR_BLOCK_ROWS * 6) d6r = 68;
      if (k < NR_BLOCK_ROWS * 4) d6r = 0;
    }
    this.on.moveUp = false;
  }
  generateRasterValues() {
    const m = this.m; let a2 = this.p.rasterListSaved; let a0 = 0;
    for (let y = 0; y < 200; y++) { for (let k = 0; k < 6; k++) { m.ww(a2, this.palvals[this.paldefs[a0++]]); a2 += 2; } a0++; }
  }
  precalcFadeToWhite() {
    const m = this.m; let a0 = this.p.rasterListSaved; let a1 = a0 + 200 * 12;
    for (let step = 0; step < 7; step++) for (let i = 0; i < 6 * 200; i++) {
      const v = m.rw(a0); a0 += 2;
      let r = (v + 0x100) & 0x700; if (!r) r = 0x700;
      let g = (v + 0x010) & 0x070; if (!g) g = 0x070;
      let b = (v + 0x001) & 0x007; if (!b) b = 0x007;
      m.ww(a1, r + g + b); a1 += 2;
    }
  }

  // ---------------------------------------------------------------- diag_vbl
  // timer_b_open_curtain (outtro.s's, the one the build keeps): colour 0 $111 from bitmap row 1,
  // black again from row 200
  curtain(frame) {
    frame.at(29 + 1, (p) => { p[0] = 0x111; });
    frame.at(29 + 200, (p) => { p[0] = 0x000; });
  }

  diag_vbl(frame) {
    const m = this.m; const s = this.st;
    this.curtain(frame);
    m.musicTick();
    m.setBase(m.screenpointer2);
    let dots = false;
    if (s.moveBarsDone !== 0x777) {
      this.doBarsColors();
      if (m.readColor(2) === 0x111) m.palette[2] = FRONT;            // cmp.w #$111,$ffff8244: the read's unused bits count
      this.setLogoColor();
      for (let i = 0; i < 3; i++) if (this.on.doStep1) this.doStep1();
      if (!this.on.doStep1) {
        s.www = w16(s.www - 1);
        if (s.www < 0) { if (this.on.doStepStuff) this.doStepStuff(); if (this.on.copySMFX) this.copySMFX(); }
      }
      s.xxx = w16(s.xxx - 1);
      if (s.xxx < 0) dots = true;
    } else {
      s.current_nr_of_dots += 3;                                     // .herpherp
      if (s.current_nr_of_dots > 100) { s.current_nr_of_dots = 100; m.vblHandler = (f) => this.sineflower_vbl2(f); this.on.haxCols = false; }
      dots = true;
    }
    if (dots) {
      s.colorOffset = 2; this.clearPlane = 2;                        // move.w colorOffset,8(clear code)
      this.runClearCode(); this.drawDots(); this.incrementFlowerOffsets();
    }
    if (s.www < 0) {
      this.moveBars();
      const a = m.screenpointer2 + 200 * 160;
      for (const o of [-8, -4, -168, -164]) m.wl(a + o, 0);
    }
    m.mem.fill(0, m.screenpointer2, m.screenpointer2 + 160);
    m.swapscreens();
    frame.borders = 'closed';
  }

  doBarsColors() {
    const m = this.m; const d2 = this.on.removeSMFX ? -1 : 0;
    for (let i = 0; i < 6; i++) {
      const reg = (u16(this.barsList[i]) - 0x8240) >> 1;
      const size = this.myDataList[i * 8 + 6];
      const c = this.barsFadeList[i * 10 + ((size >>> 1) >> 1)];
      m.palette[reg] = c;
      if (d2 === 0) { m.palette[reg + 8] = c; if (reg === 12) m.palette[reg + 2] = c; }
    }
  }

  setLogoColor() {
    const m = this.m; const s = this.st;
    if (!this.on.removeSMFX) {                                       // .doTestCode: the flower's backdrop, 20 lines at a time
      if (--s.logoWww >= 0) return;
      if (--s.logoTimes < 0) return;
      const d0 = Math.imul(5 - s.logoTimes, 20 * 160);
      const a1 = m.screenpointer + 40 * 160 + 80 + w16(d0); const a2 = m.screenpointer2 + 40 * 160 + 80 + w16(d0);
      let a0 = this.p.sinflow + (u16(d0) >>> 3);
      for (let y = 0; y < 20; y++) for (let k = 0; k < 10; k++) {
        const v = m.rw(a0); a0 += 2;
        m.ww(a1 + y * 160 + k * 8 + 6, m.rw(a1 + y * 160 + k * 8 + 6) | v);
        m.ww(a2 + y * 160 + k * 8 + 6, m.rw(a2 + y * 160 + k * 8 + 6) | v);
      }
      return;
    }
    if (--s.fff >= 0) return;
    m.palette[15] = this.logoFade[s.fadeOff >> 1]; m.palette[9] = this.logoFade[(s.fadeOff >> 1) + 1];
    s.fadeOff += 4;
    if (s.fadeOff > 20 * 4) { s.fadeOff = 20 * 4; this.removeSMFX(); }
  }

  // removeSMFX / copySMFX: wipe out / copy in "we are back", 10 / 2 rows a frame, both screens
  removeSMFX() {
    const m = this.m; const s = this.st;
    const a1 = m.screenpointer + 10 * 160 + 8 + w16(s.removeOffset); const a2 = m.screenpointer2 + 10 * 160 + 8 + w16(s.removeOffset);
    let a0 = this.p.smfxDiag + (u16(s.removeOffset) >>> 1);
    for (let y = 0; y < 10; y++) for (let k = 0; k < 20; k++) {
      const v = ~m.rl(a0); a0 += 4;
      const o = y * 160 + k * 4;
      m.wl(a1 + o, m.rl(a1 + o) & v); m.wl(a2 + o, m.rl(a2 + o) & v);
    }
    s.removeOffset = w16(s.removeOffset + 320 * 5);
    if (s.removeOffset > 150 * 160) this.on.removeSMFX = false;
  }
  copySMFX() {
    const m = this.m; const s = this.st;
    if (--s.copyWaiter >= 0) return;
    const a1 = m.screenpointer + 10 * 160 + 8 + w16(s.copyOffset); const a2 = m.screenpointer2 + 10 * 160 + 8 + w16(s.copyOffset);
    let a0 = this.p.smfxDiag + (u16(s.copyOffset) >>> 1);
    for (let y = 0; y < 2; y++) for (let k = 0; k < 20; k++) {
      const v = m.rl(a0); a0 += 4;
      const o = y * 160 + k * 4;
      m.wl(a1 + o, m.rl(a1 + o) | v); m.wl(a2 + o, m.rl(a2 + o) | v);
    }
    s.copyOffset = w16(s.copyOffset + 320);
    if (s.copyOffset > 150 * 160) this.on.copySMFX = false;
  }

  doStep1() {
    const m = this.m; const s = this.st; const P = this.p;
    const xa = P.x_block + w16(s.xpos * 4); const ya = P.y_block + w16(s.ypos * 4);
    const d0 = w16(m.rw(xa) + m.rw(ya)); const d3 = m.rw(xa + 2);
    for (const base of [m.screenpointer, m.screenpointer2]) for (const pl of [4, 6]) m.ww(base + d0 + pl, m.rw(base + d0 + pl) | d3);
    s.ypos = w16(s.ypos - 1);
    if (s.ypos <= 0) { this.on.doStep1 = false; return; }
    s.xpos++;
  }

  doStepStuff() {
    const s = this.st; let i = s.stepSquenceOff >> 1;
    for (let k = 0; k < 2; k++) {
      const d1 = this.stepSequence[i];
      if (d1 === -1) { this.on.doStepStuff = false; return; }
      const d0 = this.stepSequence[i + 1]; const d6 = this.stepSequence[i + 2]; const d2 = this.stepSequence[i + 3];
      this.callDrawStep(this.drawStepRoutList[d2 >> 2], d0, d1, d6);
      i += 4;
    }
    s.stepSquenceOff += 8;
  }

  callDrawStep(name, d0, d1, d6) {
    const spec = STEPS[name];
    if (!spec) throw new Error(`diagvhs: no draw routine ${name}`);
    this.diagStrip(spec, d0, d1, d6);
  }

  // drawStep2_* / removeStep*: a diagonal strip: 16 rows, the 2 (then 3) word masks shifted one
  // pixel a row through X (roxl.w d0 / d1 / d2), repeated 13 times down-left (16 rows, 8 bytes)
  diagStrip(spec, d0in, d1in, d6) {
    const m = this.m; const mem = m.mem;
    if (spec.pre) d6 = w16(d6 + spec.pre);
    let a0 = m.screenpointer2 + w16(d6); const a1 = a0; const d5 = w16(d6);
    let X; const r = [d0in | 0, d1in | 0, 0];
    if (spec.op === 'and') { X = 1; r[2] = -1; r[0] = lo(r[0], ~r[0]); r[1] = lo(r[1], ~r[1]); } else { X = 0; r[2] = 0; }
    const dup = (k) => { r[k] = lo(swap(r[k]), r[k]); };
    for (const k of spec.dupInit) dup(k);
    const roxl = (k) => { const v = r[k] & 0xffff; const nx = v >>> 15; r[k] = lo(r[k], (v << 1) | X); X = nx; };
    const apply = (addr, size, val) => {
      if (size === 2) {
        const v = spec.op === 'or' ? m.rw(addr) | val : m.rw(addr) & val; m.ww(addr, v);
      } else {
        const v = spec.op === 'or' ? m.rl(addr) | val : m.rl(addr) & val; m.wl(addr, v);
      }
    };
    const rows = (n, writes, dups) => {
      for (let i = 0; i < n; i++) {
        for (let b = 0; b < 13; b++) {
          const y = b * (16 * 160 - 8);
          for (const [k, off, size] of writes) apply(a0 + y + off, size, size === 2 ? r[k] & 0xffff : r[k]);
        }
        roxl(0); roxl(1); roxl(2);
        for (const k of dups) dup(k);
        a0 += 160;
      }
    };
    rows(7, spec.w1, spec.dup1);
    rows(9, spec.w2, spec.dup2);
    if (spec.clear && d5 > 152) for (let y = 0; y < spec.clear[0]; y++) { const a = a1 + y * 160 + spec.clear[1]; if (spec.clear[2] === 2) m.ww(a, 0); else m.wl(a, 0); }
    void mem;
  }

  moveBars() {
    const m = this.m; const s = this.st; const L = this.myDataList;
    if (--s.mbWaiter >= 0) return;
    s.moveBarsDone = 0;
    let e = 0;
    while (L[e] !== 0x777) {
      L[e] = w16(L[e] - 1);
      if (L[e] >= 0) { e += 8; continue; }                            // .skipThis
      s.moveBarsDone = -1;
      const herp = L[e + 1]; const oldherp = L[e + 2]; const olderherp = L[e + 3]; const rout = L[e + 4];
      L[e + 5] = w16(L[e + 5] - 1);
      if (L[e + 5] < 0) {
        L[e + 5] = 5; L[e + 6] = w16(L[e + 6] + 4);
        if (L[e + 6] > 9 * 4) { L[e + 6] = 9 * 4; L[e] = 32000; }
      }
      const size = L[e + 6]; const kind = L[e + 7];
      // remove the bar where it was two frames ago (this screen's last drawing)
      const ent = (tab, x) => { const a = tab + w16((x - 198) * 6); return [m.rw(a), m.rw(a + 2), m.rw(a + 4)]; };
      let [d1, d0, d6] = ent(this.tableSizes[kind < 0 ? 10 : 0], olderherp);
      const rem = kind < 0 ? 'removeStep' : kind === 1 ? 'removeStep14' : kind === 3 ? 'removeStep12' : kind === 2 ? 'removeStep13' : 'removeStep2';
      this.diagStrip(STEPS[rem], d0, d1, d6);
      [d1, d0, d6] = ent(this.tableSizes[size >> 2], herp);
      this.callDrawStep(this.drawStepRoutList[rout >> 2], d0, d1, d6);
      // distanceTab[-waiter]; a bar that just reached full size had its waiter set to 32000
      // first, so this reads far outside the table — into a herp the bar never uses again
      const dt = this.distanceTab[w16(-L[e] * 2) >> 1];
      const nh = w16(herp + (dt ?? 0));
      L[e + 1] = nh; L[e + 2] = herp; L[e + 3] = oldherp;
      e += 8;
    }
    // .done
    if (--s.bugFrames >= 0) return;
    if (--s.barsDoneWaiter < 0) s.moveBarsDone = 0x777;
    s.colorOffset = 0;
    const a0 = m.screenpointer2 + 149 * 160;
    let x = -8;
    for (const n of [8, 16, 24, 32]) { for (let r = 0; r < 16; r++) { m.mem.fill(0, a0 + x, a0 + x + n); x += 160; } x -= 8; }
    x = -8 - 15 * 160;
    let d0 = ~((1 << 16) | 1); const d1 = 1 << 16;
    for (let r = 0; r < 15; r++) {
      for (const o of [0, 4, 16 * 160 - 8, 4 + 16 * 160 - 8, 2 * 16 * 160 - 16, 4 + 2 * 16 * 160 - 16, 3 * 16 * 160 - 24, 4 + 3 * 16 * 160 - 24, 4 * 16 * 160 - 32, 4 + 4 * 16 * 160 - 32]) m.wl(a0 + x + o, m.rl(a0 + x + o) & d0);
      d0 = (d0 + d0 - d1) | 0;
      x += 160;
    }
  }

  // ---------------------------------------------------------------- the flower
  drawDots() {
    const m = this.m; const s = this.st; const P = this.p;
    if (--s.dotsWww < 0) {
      s.flowerRoutListOff += 4;
      s.dotsWww = s.flowerRoutListOff === 16 ? 32000 : 2;
    }
    let a2 = P.sine_x + w16(s.xoff1); let a1 = P.sine_x + w16(s.xoff2); let a0 = P.sine_y + w16(s.yoff1); let a3 = P.sine_y + w16(s.yoff2);
    let usp = P.savedTable + w16(s.partition_offset);
    const d6 = s.colorOffset; const hi = m.screenpointer2 & 0xffff0000;
    if (this.on.haxCols) m.palette[2] = 0x741;
    const rout = this.flowerRoutList[s.flowerRoutListOff >> 2];
    const plot = (n, parts, skips) => {
      for (let i = 0; i < n; i++) {
        const d0 = (m.rl(a0) + m.rl(a1) + m.rl(a2) + m.rl(a3)) | 0; a0 += 4; a1 += 4; a2 += 4; a3 += 4;
        let a6 = (usp + d0) >>> 0;
        for (let k = 0; k < parts; k++) {
          const addr = (hi | u16(m.rw(a6) + d6)) >>> 0; const v = m.rw(a6 + 2); a6 += 4;
          m.ww(addr, m.rw(addr) | v);
        }
        a0 += w16(skips[0]); a1 += w16(skips[1]); a2 += w16(skips[2]); a3 += w16(skips[3]);
      }
    };
    // movem.w x1skip,d2/d3/d4/a4: d2 = x1skip (a0), d3 = x2skip (a1), d4 = y1skip (a2), a4 = y2skip (a3)
    const sk = [s.x1skip, s.x2skip, s.y1skip, s.y2skip];
    const diag = (skip, parts) => {
      usp += skip;
      if (s.current_nr_of_dots <= 0) throw new Error('diagvhs: a diagonal flower with no dots would run dbra from -1');
      plot(s.current_nr_of_dots, parts, sk);
    };
    if (rout === 'diagonalFlowerA') diag(9 * 4, 17 - 13);
    else if (rout === 'diagonalFlower') diag(7 * 4, 17 - 8);
    else if (rout === 'diagonalFlower2') diag(6 * 4, 17 - 6);
    else if (rout === 'diagonalFlower3') diag(4 * 4, 17 - 4);
    else if (rout === 'wholeFlower') {
      let d7 = s.current_nr_of_dots;
      if (d7 === 0) return;
      d7 -= s.changedDots;
      if (d7 > 0) plot(d7, 17, sk);
      if (s.changedDots - 1 >= 0) plot(s.changedDots, 17, s.changedDotsVals);
    } else throw new Error(`diagvhs: flower routine ${rout}`);
  }

  incrementFlowerOffsets() {
    const s = this.st;
    for (const [o, i] of [['xoff1', 'x1inc'], ['xoff2', 'x2inc'], ['yoff1', 'y1inc'], ['yoff2', 'y2inc']]) {
      s[o] = w16(s[o] + s[i]);
      if (s[o] > 1024 * 4) s[o] = w16(s[o] - 1024 * 4);
    }
  }

  cycleDotColors() {
    const m = this.m; const s = this.st;
    const i = s.colorOffset2 >> 1; const c = this.colorList;
    m.palette[1] = c[i + 1];
    for (let k = 2; k < 8; k++) m.palette[k] = c[i + k];
    s.colorOffset2 += 16; if (s.colorOffset2 === 0x70) s.colorOffset2 = 16;
    if (--s.bitPlaneFlag !== 0) return;
    s.bitPlaneFlag = 2;
    s.colorOffset += 2; if (s.colorOffset === 6) s.colorOffset = 0;
    this.clearPlane = s.colorOffset;                                  // patched into the clear code
  }

  sineflower_vbl2(frame) {
    const s = this.st;
    s.colorOffset = 4; s.colorOffset2 = 0x40; s.bitPlaneFlag = 2;
    this.m.vblHandler = (f) => this.sineflower_vbl(f);
    this.sineflower_vbl(frame);
  }

  sineflower_vbl(frame) {
    const m = this.m; const s = this.st;
    m.palette[0] = 0;
    m.setBase(m.screenpointer2);
    m.musicTick();
    this.setTimerB(frame);
    this.doSineScript();
    this.adjustVals();
    this.cycleDotColors();
    this.runClearCode();
    if (s.motusOn < 0) {
      if (this.on.clearBlocks) this.clearBlocks();
      if (this.on.drawMotusLogo) this.drawMotusLogo();
      this.drawPlayBack();
    }
    this.drawDots();
    this.incrementFlowerOffsets();
    if (--s.vbl_till_fade < 0) { s.vbl_till_fade = 32000; s.motusFade = -1; }
    if (s.motusFade < 0 || s.vbl_till_fade < 40) this.removeDots();
    m.swapscreens();
    frame.borders = 'closed';
  }

  setTimerB(frame) {
    const m = this.m; const s = this.st;
    const at = (row, fn) => frame.at(29 + row, fn);
    if (s.motusOn === 0) { this.curtain(frame); return; }
    if (s.motusOn > 0) {
      // the handlers' immediates are read when they fire: doSineScript (after this, in the same
      // VBL) may patch them first (setPoetryPals), and the new colours show this frame
      const set = (k) => (p) => { const vals = this.textPal[k]; for (let i = 0; i < 7; i++) p[9 + i] = vals[i]; };
      const rows = s.motusOn === 2 ? [1, 83, 109, 200] : [1, 92, 119, 200];
      at(rows[0], (p) => { p[0] = 0x111; set(0)(p); });
      at(rows[1], set(1)); at(rows[2], set(2));
      at(rows[3], (p) => { p[0] = 0; });
      m.palette[8] = 0x777;
      return;
    }
    if (s.motusFade === 0) {
      m.palette[8] = s.currentRainColor; m.palette[15] = 0;
      at(1, (p) => { p[0] = 0x111; });
      this.timerLines.forEach((ws, k) => at(16 + k, (p) => { for (const [reg, v] of ws) p[reg] = v; }));
      at(200, (p) => { p[0] = 0; });
      return;
    }
    if (s.motusFadeDone) { this.curtain(frame); return; }
    let ptr = this.p.rasterListSaved + 12 * 2 + s.rasterListPointerOff;
    at(1, (p) => { p[0] = 0x111; });
    for (let row = 2; row <= 199; row++) {
      const v = [0, 1, 2, 3, 4, 5].map((k) => m.rw(ptr + 2 * k)); ptr += 12;
      at(row, (p) => { for (let k = 0; k < 6; k++) p[9 + k] = v[k]; });
    }
    at(200, (p) => { p[0] = 0; });
    if (--s.ccount < 0) {
      s.ccount = 4; s.rasterListPointerOff += 200 * 12;
      if (s.rasterListPointerOff > 200 * 12 * 7) { s.rasterListPointerOff = 200 * 12 * 7; s.motusFadeDone = -1; }
    }
  }

  doSineScript() {
    const s = this.st; const e = this.sineScript[s.sineScriptOff >> 3];
    e.count = (e.count - 1) | 0;
    if (e.count <= 0) s.sineScriptOff += 8;
    this[e.fn]();
  }
  doWait() {}
  doMotusText() { this.st.motusOn = -1; }

  setPoetryPals() {
    const s = this.st; const o = s.poetryPalOff >> 1;
    this.ppp.forEach((name, k) => { const t = this.poetry[name]; this.textPal[k] = Array.from(t.subarray(o, o + 7)); });
  }
  doPoetryTextFadeIn() {
    const s = this.st;
    if (--s.textWaiterIn < 0) { s.textWaiterIn = 2; s.poetryPalOff += 14; if (s.poetryPalOff > 84) s.poetryPalOff = 84; }
    this.setPoetryPals();
  }
  doPoetryTextFadeOut() {
    const s = this.st;
    if (--s.textWaiterOut < 0) { s.textWaiterOut = 2; s.poetryPalOff -= 14; if (s.poetryPalOff < 0) s.poetryPalOff = 0; }
    this.setPoetryPals();
    s.textWaiterIn = 2; s.clearTwice = 2;
  }
  copyRows(src, dstOff, rows, bytes) {
    const m = this.m; let a0 = src; let a1 = m.screenpointer2 + dstOff;
    for (let y = 0; y < rows; y++) { m.mem.copyWithin(a1, a0, a0 + bytes); a0 += bytes; a1 += 160; }
  }
  drawSavingTheScenePoetry() {
    const s = this.st;
    if (--s.graceSaving < 0) this.copyRows(this.p.savescene1, 59 * 160, 81, 48);
    s.motusOn = 1;
  }
  drawAtari() { this.copyRows(this.p.savescene2, 49 * 160, 92, 48); }
  drawSkillAndStijl() {
    const s = this.st;
    this.ppp = ['poetrySMFXText1Pal1', 'poetrySMFXText1Pal2', 'poetrySMFXText1Pal3'];
    if (--s.graceSkill < 0) this.copyRows(this.p.skillstijl1, 56 * 160 + 8, 87, 40);
    s.motusOn = 2;
  }
  drawSMFX() {
    const s = this.st; const P = this.p;
    this.copyRows(P.skillstijl2, 49 * 160 + 8, 94, 48);
    this.explode_block_pointer = P.smfx_blocks;
    s.herpWaitertt = 10;
    if (--s.smfxTt >= 0) { [P.clear2a, P.clear2b] = [P.clear2b, P.clear2a]; [P.clear1a, P.clear1b] = [P.clear1b, P.clear1a]; }
  }
  clearAreaDrawAtariExplode() {
    const m = this.m; const s = this.st;
    s.textWaiterOut = 2;
    if (--s.clearTwice >= 0) {
      let a1 = m.screenpointer2 + 49 * 160;
      for (let y = 0; y < 95; y++) { m.mem.fill(0, a1, a1 + 64); a1 += 160; }
    }
    this.clearExplodeBlocks();
    if (--s.herpWaitertt >= 0) this.drawExplodeBlocks2();
    else {
      this.drawExplodeBlocks();
      const a0 = m.screenpointer2 + 140 * 160 + 152 + 6;
      for (let y = 0; y < 60; y++) m.ww(a0 + y * 160, 0);
    }
  }
  clearExplodeBlocks() {
    const m = this.m; const P = this.p; const hi = m.screenpointer2 & 0xffff0000;
    let a0 = P.clear1b; let a1 = P.clear2b;
    for (;;) { const v = m.rw(a0); a0 += 2; if (v < 0) break; const a = (hi | u16(v)) >>> 0; m.ww(a, 0); m.ww(a + 160, 0); }
    for (;;) { const v = m.rw(a1); a1 += 2; if (v < 0) break; const a = (hi | u16(v)) >>> 0; m.ww(a, 0); m.ww(a + 8, 0); m.ww(a + 160, 0); m.ww(a + 168, 0); }
    [P.clear2a, P.clear2b] = [P.clear2b, P.clear2a]; [P.clear1a, P.clear1b] = [P.clear1b, P.clear1a];
  }
  // drawExplodeBlocks(2): each block (x table entry, offset, dx, dy) is a 2x2 pixel dot ORed
  // into plane 0; a dot straddling two words (pixel 15) goes on a second clear list
  #dot(a0addr, d0, l1, l2) {
    const m = this.m;
    if (d0 === 15 * 32) {
      for (const [o, v] of [[0, 1], [8, 0x8000], [160, 1], [168, 0x8000]]) m.ww(a0addr + o, m.rw(a0addr + o) | v);
      m.ww(l2.p, a0addr & 0xffff); l2.p += 2;
    } else {
      const v = 0xc000 >>> (d0 >> 5);
      m.ww(a0addr, m.rw(a0addr) | v); m.ww(a0addr + 160, m.rw(a0addr + 160) | v);
      m.ww(l1.p, a0addr & 0xffff); l1.p += 2;
    }
  }
  drawExplodeBlocks2() { this.#explode(false); }
  drawExplodeBlocks() { this.#explode(true); }
  #explode(move) {
    const m = this.m; const P = this.p; const hi = m.screenpointer2 & 0xffff0000; const xh = P.x_table_explode & 0xffff0000;
    const l1 = { p: move ? P.clear1a : P.clear1b }; const l2 = { p: move ? P.clear2a : P.clear2b };
    let a5 = this.explode_block_pointer;
    for (;;) {
      const xe = m.rw(a5); a5 += 2;
      if (xe < 0) break;
      const a6 = (xh | u16(xe)) >>> 0;
      let d7 = u16(m.rw(a6) + m.rw(a5)); a5 += 2;
      if (move) {
        if (w16(d7) < 0) { a5 += 4; continue; }                     // .doDotSkip
        const dx = m.rw(a5); a5 += 2;
        m.ww(a5 - 6, m.rw(a5 - 6) + dx);
        const dy = m.rw(a5);
        m.ww(a5 - 4, m.rw(a5 - 4) - dy);
        m.ww(a5, m.rw(a5) - 160); a5 += 2;
      } else a5 += 4;
      const d0 = m.rw(a6 + 2);
      this.#dot(((hi | d7) - 2) >>> 0, d0, l1, l2);
    }
    m.ww(l1.p, -1); m.ww(l2.p, -1);                                  // endrout
  }

  adjustVals() {
    const s = this.st; let a0 = s.valsoff >> 1; const V = this.valsList;
    if (--s.avW2 < 0) {
      const cur = [s.x1inc, s.x2inc, s.y1inc, s.y2inc];
      ['x1inc', 'x2inc', 'y1inc', 'y2inc'].forEach((k, i) => {
        const t = V[a0++];
        if (cur[i] === t) return;
        s[k] = w16(s[k] + (cur[i] > t ? -4 : 4));
      });
    }
    const cur = [s.x1skip, s.x2skip, s.y1skip, s.y2skip];
    ['x1skip', 'x2skip', 'y1skip', 'y2skip'].forEach((k, i) => {
      const t = V[a0]; s.changedDotsVals[i] = t; a0++;
      if (cur[i] !== t) {
        if (cur[i] > t) { s.changedDotsVals[i] = w16(s.changedDotsVals[i] - 8); if (s.changedDotsVals[i] < 0) s.changedDotsVals[i] = 0; } else s.changedDotsVals[i] = w16(s.changedDotsVals[i] + 8);
      }
      if (s.changedDots === 100) s[k] = s.changedDotsVals[i];
    });
    if (--s.avWaiter >= 0) return;
    s.changedDots += 2;
    if (s.changedDots > 100) {
      s.avW2 = 4; s.changedDots = 0; s.valsoff += 16; s.avWaiter = 100;
      if (s.valsoff > 19 * 16) s.valsoff = 0;
    }
  }

  removeDots() {
    const s = this.st;
    if (--s.rdWaiter < 0) { s.current_nr_of_dots -= 2; if (s.current_nr_of_dots < 0) s.current_nr_of_dots = 0; }
  }

  drawMotusLogo() {
    const m = this.m; const s = this.st;
    if (--s.logoWaiter >= 0) return;
    if (s.drawOff === 0) {
      let a1 = m.screenpointer2 + w16(s.logoOffset); let a0 = this.p.motusColor + (u16(s.logoOffset) >>> 2);
      for (let y = 0; y < 3; y++) { m.mem.copyWithin(a1, a0, a0 + 40); a0 += 40; a1 += 160; }
    }
    s.frac = (s.frac + 0xa900) | 0;
    if ((s.frac >>> 16) === 0) return;                                 // tst.w .frac: the high word
    s.frac &= 0xffff;
    s.logoOffset = w16(s.logoOffset - 160);
    if (s.logoOffset < 0) s.drawOff = -1;
    if (--s.colorCounter !== 0) return;
    s.colorCounter = 4;
    s.rainColorsOffset += 2;
    if (s.rainColorsOffset > 43 * 2 * 2) { s.rainColorsOffset = 43 * 2; this.on.clearBlocks = false; this.on.drawMotusLogo = false; }
    s.currentRainColor = this.rainColors[s.rainColorsOffset >> 1];
  }

  // drawPlayBack: the precalculated falling blocks (genBlock's generated code, 4 x 45 entries
  // a frame, walking blockPos backwards from its end — the first "entry" read lies past it)
  drawPlayBack() {
    const m = this.m; const P = this.p; const s = this.st;
    if (this.on.moveUp) return;
    const hi = m.screenpointer2 & 0xffff0000;
    const sp = (o) => { const v = this.speedsW[w16(o) >> 1]; if (v === undefined) throw new Error(`drawPlayBack: speeds[${o}] outside the table`); return v; };
    let a0 = P.blockPos + NR_BLOCK_ROWS * 12 * 10; let a4 = P.blockLocs2;
    let d5 = s.endCounter; let d0 = 0;
    for (const t of [2, 4, 6, 8]) if (d5 > NR_BLOCK_ROWS * t) d0 = NR_BLOCK_ROWS * t;
    a0 -= d0 * 10;
    for (let n = 0; n < 4 * NR_BLOCK_ROWS; n++) {
      const w0 = m.rw(a0); a0 += 2;                                   // tst.w (a0)+
      if (w0 >= 0) {
        const c = w16(m.rw(a0 + 6) - 1); m.ww(a0 + 6, c);
        if (c < 0) {
          let v = m.rw(a0); const nv = w16(v - 2); m.ww(a0, nv); a0 += 2;
          if (nv < 0) { m.ww(a0 - 4, -1); d5++; }
          v = sp(v);
          m.ww(a0, m.rw(a0) + v);
          const d7 = m.rw(a0); a0 += 2; const mask = m.rw(a0); a0 += 2;
          const addr = (hi | u16(d7)) >>> 0;
          m.ww(a4, d7); a4 += 2;
          for (const o of [0, 160, 320]) m.ww(addr + o, m.rw(addr + o) | mask);
          a0 -= 6;
        }
      }
      a0 -= 12;
    }
    s.endCounter = w16(d5);
    m.wl(a4, -1);
  }

  clearBlocks() {
    const m = this.m; const P = this.p; const hi = m.screenpointer2 & 0xffff0000;
    let a0 = P.blockLocs;
    for (;;) { const v = m.rw(a0); a0 += 2; if (v < 0) break; const a = (hi | u16(v)) >>> 0; m.ww(a, 0); m.ww(a + 160, 0); m.ww(a + 320, 0); }
    [P.blockLocs, P.blockLocs2] = [P.blockLocs2, P.blockLocs];
  }
}

// the diagonal-strip routines: write lists for the 7 two-block rows and the 9 three-block rows:
// [register (0 = d0, right block; 1 = d1, -8; 2 = d2, -16), byte offset, 2 (.w) | 4 (.l)]
const W = (regs, planeOff, size) => regs.map(([k, blk]) => [k, blk + planeOff, size]);
const B2 = [[0, 0], [1, -8]]; const B3 = [[0, 0], [1, -8], [2, -16]];
export const STEPS = {
  drawStep2_15: { op: 'or', dupInit: [0, 1], w1: W(B2, 4, 4), dup1: [0, 1], w2: W(B3, 4, 4), dup2: [0, 1, 2], clear: [8, 4, 4] },
  drawStep2_14: { op: 'or', dupInit: [], w1: W(B2, 0, 2), dup1: [], w2: W(B3, 0, 2), dup2: [], clear: [10, 0, 2] },
  drawStep2_13: { op: 'or', dupInit: [0, 1], w1: W(B2, 0, 4), dup1: [0, 1], w2: W(B3, 0, 4), dup2: [0, 1, 2], clear: [10, 0, 4] },
  drawStep2_12: { op: 'or', dupInit: [], w1: W(B2, 2, 2), dup1: [], w2: W(B3, 2, 2), dup2: [], clear: [8, 2, 2] },
  drawStep2_11: { op: 'or', dupInit: [], w1: W(B2, 4, 2), dup1: [], w2: W(B3, 4, 2), dup2: [], clear: [10, 4, 2] },
  drawStep2_10: { op: 'or', dupInit: [0, 1], w1: W(B2, 2, 4), dup1: [0, 1], w2: W(B3, 2, 4), dup2: [0, 1, 2], clear: [10, 2, 4] },
  removeStep14: { op: 'and', dupInit: [0, 1], w1: W(B2, 0, 2), dup1: [0, 1, 2], w2: W(B3, 0, 2), dup2: [0, 1, 2], clear: null },
  removeStep12: { op: 'and', pre: 2, dupInit: [0, 1], w1: W(B2, 0, 2), dup1: [0, 1, 2], w2: W(B3, 0, 2), dup2: [0, 1, 2], clear: null },
  removeStep13: { op: 'and', dupInit: [0, 1], w1: W(B2, 0, 4), dup1: [0, 1, 2], w2: W(B3, 0, 4), dup2: [0, 1, 2], clear: null },
  removeStep2: { op: 'and', dupInit: [0, 1], w1: [...W(B2, 0, 4), ...W(B2, 4, 2)], dup1: [0, 1, 2], w2: [...W(B3, 0, 4), ...W(B3, 4, 2)], dup2: [0, 1, 2], clear: null },
  removeStep: { op: 'and', dupInit: [0, 1], w1: W(B3, 4, 4), dup1: [0, 1, 2], w2: W(B3, 4, 4), dup2: [0, 1, 2], clear: null },
};
