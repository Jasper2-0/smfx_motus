// lifeline.js — part 1 "LIFELINE": a heart rises from the bottom of the screen, a counter
// ("1047x") counts up beside it on the beat, then fades, and a heartbeat line is drawn over
// the heart. Port of lifeline.s: init_lifeline and lifeline_vbl with every routine it calls,
// in the handler's order. Comments quote the routine they mirror.
//
// Everything happens in the VBL handler; the main loop only counts VBLs. Routines the source
// switches off by writing an rts over their first word (`move.w #$4e75,routine`) are flags
// here. Tables and packed pictures are out.tos's own bytes (extract-data.mjs); the two long
// unrolled routines (doLifeLine, buzz) are their decoded move lists (extract-speedcode.mjs).
import { crank } from '../st/cranker.js';
import { SPEEDCODE } from '../speedcode.js';

const w16 = (v) => (v << 16) >> 16;

// divs.w #10 on a 32-bit dividend: quotient in the low word, remainder in the high word; on
// quotient overflow the 68000 sets V and leaves the destination unchanged
function divs(d0, divisor) {
  const q = Math.trunc(d0 / divisor);
  if (q > 32767 || q < -32768) return d0 | 0;
  const r = d0 - q * divisor;
  return ((r & 0xffff) << 16) | (q & 0xffff);
}

// fade22: every channel of every colour one step toward the target
function fade22(src, dst, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const s = src[i]; const t = dst[i]; let r = s & 0x700; let g = s & 0x070; let b = s & 0x007;
    const tr = t & 0x700; const tg = t & 0x070; const tb = t & 0x007;
    if (r !== tr) r += tr > r ? 0x100 : -0x100;
    if (g !== tg) g += tg > g ? 0x010 : -0x010;
    if (b !== tb) b += tb > b ? 1 : -1;
    out.push((r | g | b) & 0xffff);
  }
  return out;
}

// EVIDENCE: motus.show [PROVEN]
export class Lifeline {
  constructor(m, { sabotage = '' } = {}) {
    this.m = m; this.sabotage = sabotage;
    const D = m.data;
    this.heartPath = D.words('heartPath');
    if (sabotage === 'heartpath') this.heartPath[30] += 1;     // one path step wrong: the frame gate must notice
    this.textFadeTable = D.words('textFadeTable', -2);       // [-1] is the $777 before the label
    this.textFadeTable2 = D.words('textFadeTable2', -2);
    this.counterColour = D.words('counterColour');
    this.lifeLineCols = D.words('lifeLineCols');
    this.sublist2 = D.words('sublist2');
    this.numbers = D.u8('numbers', -100); this.numbersAt = 100;   // ds.b 100 either side
    this.blackPal = D.words('blackPal');
    // the routines the source turns into rts as it goes
    this.on = { doTextTimer: true, doLifeLineFlash: true, clearTimes: true, drawTimes2: true, drawCounter: true,
      move_heart_top: true, move_heart_bot: true, move_heart_bot2: true, move_heart_bot3: true, move_heart_bot4: true };
    this.split = true;                                          // $120 = timer_b_split (else dummy)
    // initial values: the dc.w/dc.l under each label in out.tos
    const w = (l) => D.word(l);
    this.tt1 = w('doTextTimer .tt1'); this.tt2 = w('doTextTimer .tt2'); this.tt3 = w('doTextTimer .tt3');
    this.textFadeTableOff = w('textFadeTableOff'); this.textFadeTableOff2 = w('textFadeTableOff2');
    this.fadeColorZ = 0; this.fadeColorZ2 = 0; this.bottomLineShow = w('bottomLineShow');
    this.fadeTt = w('doFadeOut .tt'); this.textOffWaiter = w('doFadeOut .textOffWaiter'); this.textOff = w('doFadeOut .textOff');
    this.doCounter = w('doCounter'); this.counterOffsetWaiter = w('counterOffsetWaiter'); this.counterOffset = w('counterOffset');
    this.tframes = w('drawCounter .tframes'); this.clearTimesTimes = w('clearTimesTimes');
    this.demoloopcounter = D.long('_demoloopcounter'); this.cc = w('_cc');
    this.herpImm = (D.u8('drawTimes2 .herpmod')[2] << 24 >> 16) | D.u8('drawTimes2 .herpmod')[3];   // move.w #imm,_cc: the immediate word
    this.additive = D.long('additive'); this.cummulative = D.long('cummulative'); this.ttnub = w('ttnub');
    this.lifeLineOff = w('lifeLineOff'); this.heartPathOff = w('heartPathOff'); this.herp = w('lifeline_vbl .herp');
    this.d6 = 0;                                                 // carried between move_heart_top and _top2
  }

  // init_lifeline: depack into the memory above screen2, palette, show screen2, handler
  init() {
    const m = this.m; const D = m.data;
    m.screenpointer = m.screen1; m.screenpointer2 = m.screen2;
    let p = m.screen2 + 0x10000;
    const lay = [['buzzData', 660], ['lifeLine', 772], ['buffertop', 13920], ['buffertop2', 312], ['heat_bot0', 4352],
      ['heat_bot1', 464], ['heat_bot2', 176], ['heat_bot3', 496]];
    this.ptr = {};
    for (const [name, size] of lay) { this.ptr[name] = p; p += size; }
    // copyLineBufferPointer (+2950) and moveHeartCodePointer (+3200): generated code, its effect
    // is ported in move_heart_bot / move_heart_top
    for (const [name] of lay) crank(D.u8(name), 0, m.mem, this.ptr[name]);
    const pal = D.words('heart_top_pal');
    m.later((p) => { p.set(pal); p[1] = 0; });                  // at the end of the frame (cycle ~135500)
    m.setBase(m.screenpointer2);
    m.vblHandler = (f) => this.vbl(f);
  }

  // lifeline_vbl
  vbl(frame) {
    const m = this.m;
    m.palette[0] = 0;
    m.setBase(m.screenpointer2);
    if (this.on.doTextTimer) this.doTextTimer();
    if (this.on.doLifeLineFlash) this.doLifeLineFlash();
    this.doFadeOut();
    if (this.on.clearTimes) this.clearTimes();
    if (this.on.drawTimes2) this.drawTimes2();
    m.musicTick();
    if (m.syncByte !== 0) { m.syncByte = 0; this.doCounter = -1; }
    if (this.on.move_heart_top) this.move_heart_top();
    this.move_heart_top2();
    this.doLifeLine();
    if (this.on.drawCounter) this.drawCounter();
    if (this.on.move_heart_bot) this.move_heart_bot();
    if (this.on.move_heart_bot2) this.move_heart_bot2();
    if (this.on.move_heart_bot3) this.move_heart_bot3();
    if (this.on.move_heart_bot4) this.move_heart_bot4();
    this.buzz();
    if (this.counterOffset > 44) {
      this.heartPathOff += 2;
      if (this.heartPathOff > 69 * 2) {
        this.heartPathOff = 69 * 2;
        if (--this.herp < 0) for (const r of ['move_heart_top', 'move_heart_bot', 'move_heart_bot2', 'move_heart_bot3', 'move_heart_bot4']) this.on[r] = false;
      }
    }
    m.swapscreens();
    frame.borders = 'closed';
    // Timer B, event mode, 142 lines: timer_b_split at the end of bitmap line 141
    if (this.split) {
      const z = this.fadeColorZ; const z2 = this.fadeColorZ2;
      frame.at(29 + 142, (pal) => { for (let i = 8; i < 16; i++) pal[i] = z; pal[8] = z2; pal[9] = z2; });
    }
  }

  doTextTimer() {
    const m = this.m;
    this.split = true;                                           // move.l #timer_b_split,$120.w
    const c = this.textFadeTable[1 + (this.textFadeTableOff >> 1)];
    for (let i = 8; i < 16; i++) m.palette[i] = c;
    this.fadeColorZ = this.textFadeTable2[1 + (this.textFadeTableOff2 >> 1)];
    this.fadeColorZ2 = this.textFadeTable[1 + (this.textFadeTableOff2 >> 1)];
    if (--this.tt1 < 0) { this.tt1 = 3; this.textFadeTableOff -= 2; if (this.textFadeTableOff < 0) this.textFadeTableOff = 0; }
    if (--this.tt2 < 0) { this.bottomLineShow = -1; this.textFadeTableOff2 -= 2; if (this.textFadeTableOff2 < 0) this.textFadeTableOff2 = 0; }
    if (--this.tt3 < 0) { this.split = false; this.on.doTextTimer = false; }
  }

  doLifeLineFlash() {
    if (this.heartPathOff < 53 * 2) return;
    const c = this.lifeLineCols[this.lifeLineOff >> 1];
    this.m.palette[1] = c;
    this.lifeLineOff -= 2;
    if (this.lifeLineOff < 0) { this.lifeLineOff = 0; this.on.doLifeLineFlash = false; }
  }

  doFadeOut() {
    const m = this.m;
    if (--this.fadeTt >= 0) return;
    this.fadeTt = 4;
    const cur = Array.from(m.palette, (v) => v & 0x777);       // palette registers read back 3 bits
    m.setPalette(fade22(cur, this.blackPal, 16));
    const c = this.textFadeTable[1 + (this.textOff >> 1)];
    for (let i = 8; i < 16; i++) m.palette[i] = c;
    if (--this.textOffWaiter >= 0) return;
    this.textOff += 2; if (this.textOff > 14) this.textOff = 14;
  }

  clearTimes() {
    if (--this.clearTimesTimes < 0) { this.on.clearTimes = false; return; }
    const mem = this.m.mem; const a = this.m.screenpointer2 + 188 * 160 + 128;
    for (let k = 0; k < 4; k++) for (let y = 0; y < 12; y++) mem.fill(0, a + k * 8 + y * 160, a + k * 8 + y * 160 + 8);
  }

  drawTimes2() {
    if (--this.cc < 0) {
      this.demoloopcounter = (this.demoloopcounter + this.additive) | 0;
      this.cc = this.herpImm;                                  // move.w #imm,_cc (.herpmod)
      this.herpImm = w16(this.herpImm - 5);                    // subq.w #5,.herpmod+2: the immediate itself
      if (this.herpImm < 0) {
        this.additive = (this.additive + this.cummulative) | 0;
        if (--this.ttnub < 0) { this.cummulative = (this.cummulative + 1) | 0; this.ttnub = 1; }
      }
    }
    const mem = this.m.mem; let d0 = this.demoloopcounter; let a1 = this.m.screenpointer2 + 190 * 160; let si = 0;
    const glyph = (off) => {
      const i = this.numbersAt + off;
      if (i < 0 || i + 8 > this.numbers.length) throw new Error(`drawTimes2: glyph read outside numbers (${off})`);
      return i;
    };
    const sub = () => { if (si >= this.sublist2.length) throw new Error('drawTimes2: past sublist2'); return this.sublist2[si++]; };
    a1 -= sub();
    let g = glyph(80);
    for (let r = 0; r < 8; r++) mem[a1 + r * 160] |= this.numbers[g + r];
    do {
      d0 = divs(d0, 10);
      const d1 = w16((d0 >>> 16) * 8);
      g = glyph(d1);
      a1 -= sub();
      for (let r = 0; r < 8; r++) mem[a1 + r * 160] |= this.numbers[g + r];
      d0 = w16(d0);                                            // ext.l d0
    } while ((d0 & 0xffff) !== 0);
  }

  drawCounter() {
    if (!this.doCounter) return;
    this.m.palette[1] = this.counterColour[this.counterOffset >> 1];
    if (--this.counterOffsetWaiter >= 0) return;
    this.counterOffsetWaiter = 1;
    this.counterOffset += 2;
    if (this.counterOffset <= 44) return;
    if (--this.tframes >= 0) { this.counterOffset = 44; return; }
    this.counterOffset += 2;
    if (this.counterOffset <= 96) return;
    this.counterOffset = 96;
    this.on.drawCounter = false; this.on.drawTimes2 = false;
    this.clearTimesTimes = 2;
  }

  path() { return this.heartPath[this.heartPathOff >> 1]; }

  move_heart_top() {
    const mem = this.m.mem; let a0 = this.ptr.buffertop; let a1 = this.m.screenpointer2 + 5 * 8;
    let d5 = 0; let d7 = this.path(); let rows;
    if (d7 <= 30) rows = 200;                                    // .clearAll
    else {
      if (d7 > 173) {                                            // skip some off the top
        const d6 = d7 - 173; d5 = d6; d7 -= d6;
        for (let i = 0; i <= d6; i++) { mem.fill(0, a1, a1 + 84); a1 += 160; }
      }
      const d6 = 230 - d5 - d7;
      const x = d7 - 30;
      a0 += w16((171 - x) * 80);
      for (let i = 0; i < x; i++) { mem.copyWithin(a1, a0, a0 + 80); a0 += 80; a1 += 160; }   // the generated movem code
      rows = d6 + 1;
    }
    for (let i = 0; i < rows; i++) { mem.fill(0, a1 + 8, a1 + 72); a1 += 160; }   // .clear
    this.d6 = 0;                                                 // .clear zeroes d6 (move.l d0,d6)
  }

  move_heart_top2() {
    const mem = this.m.mem; let a0 = this.ptr.buffertop2; let a1 = this.m.screenpointer2 + 15 * 8;
    let d7 = this.path();
    if (d7 <= 200 - 93) return;
    if (d7 > 200 - 57) {
      const d6 = d7 - (200 - 57); d7 -= d6;
      for (let i = 0; i <= d6; i++) { mem.fill(0, a1, a1 + 8); a1 += 160; }
    }
    const x = d7 - (200 - 93);
    a0 += w16((38 - x) * 8);
    for (let i = 0; i < x; i++) { mem.copyWithin(a1, a0, a0 + 8); a0 += 8; a1 += 160; }
  }

  // the four bottom pieces: OR `width` bytes per row from their buffer, rows from the bottom up
  #bot(buf, sub, max, left, width, dbra) {
    const mem = this.m.mem; let a0 = this.ptr[buf]; let a1 = this.m.screenpointer2;
    let d7 = this.path() - sub;
    if (d7 < 0) return;
    a1 += w16((200 - d7) * 160);
    if (d7 > max) d7 = max;
    a1 += left;
    const rows = dbra ? d7 + 1 : d7;
    for (let i = 0; i < rows; i++) { for (let b = 0; b < width; b++) mem[a1 + b] |= mem[a0 + b]; a0 += width; a1 += 160; }
  }
  move_heart_bot4() { this.#bot('heat_bot3', 76, 30, 11 * 8, 16, true); }
  move_heart_bot3() { this.#bot('heat_bot2', 95, 10, 8 * 8, 16, true); }
  move_heart_bot2() { this.#bot('heat_bot1', 38, 57, 9 * 8, 8, true); }
  // move_heart_bot jumps into the generated copy code: d7 blocks, not d7+1
  move_heart_bot() { this.#bot('heat_bot0', 105, 133 - 66, 6 * 8, 64, false); }

  #speed(name, src, dst, test) {
    const mem = this.m.mem;
    for (const s of SPEEDCODE[name].steps) {
      if (s[0] === 'test') { if (!test(s[1], s[2])) return; continue; }
      const v0 = mem[src + s[0]]; const v1 = mem[src + s[0] + 1];
      if (s[2] === 0) { mem[dst + s[1]] |= v0; mem[dst + s[1] + 1] |= v1; } else { mem[dst + s[1]] = v0; mem[dst + s[1] + 1] = v1; }
    }
  }

  buzz() {
    this.#speed('buzz', this.ptr.buzzData, this.m.screenpointer2, (label, cc) => {
      if (label !== 'bottomLineShow' || cc !== 'eq') throw new Error(`buzz: unexpected test ${label} ${cc}`);
      return this.bottomLineShow !== 0;                          // beq .skip
    });
  }

  doLifeLine() {
    this.#speed('doLifeLine', this.ptr.lifeLine, this.m.screenpointer2, (label, cc) => {
      if (label !== 'clearTimesTimes' || cc !== 'ge') throw new Error(`doLifeLine: unexpected test ${label} ${cc}`);
      return this.clearTimesTimes < 0;                           // bge .skip
    });
  }
}
