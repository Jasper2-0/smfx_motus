// greetings.js — part 8 "GREETINGS TUNNEL" (vtunnel.s, STANDALONE = 1, T_DBUG = 1, blockCodeUsed
// = 1): a pre-rendered tunnel of 13 frames shown one per VBL, its colour bars driven by the
// tune's sync bytes ($ff drum flash, $dd/$de high tones, $f0 arpeggio), then the greetings
// rising into plane 2 as blocks and exploding.
//
// Its variables, lists and colour tables (greetings_vbl .. greetingsPointer, all in TEXT) are
// copied into memory at their run-time address and worked on there: the lists hold pointers
// into each other. The blocks are drawn by depacked code (blockCode2.crk): 64-byte entries of a
// few instructions each; #blockCode runs exactly those forms off the bytes, nothing else.
import { DATA_ADDR } from '../data-index.js';

const sw = (v) => (v << 16) >> 16;
const u16 = (v) => v & 0xffff;
const A = (name) => { const a = DATA_ADDR[name]; if (a === undefined) throw new Error(`greetings: no address for ${name}`); return a; };

// EVIDENCE: motus.show [PROVEN]
export class Greetings {
  constructor(m, envmap, { sabotage = '' } = {}) {
    this.m = m; this.envmap = envmap; this.sabotage = sabotage;
    this.on = { arpFade: true, explode: true };
    this.s = { c466: 0, effect: 1210, frameskip: sabotage === 'greetings' ? 38 : 37, blockYPos: 200, clearTimes: 0, waiter: 45, zyncsim: 100, twiceEx: 2, sizeCounter: 20, renderBlockWaiter: 32000, greetings: 8 - 1, greetingsOff: 0 };
  }
  rw(n, o = 0) { return this.m.rw(A(n) + o); } ww(n, v, o = 0) { this.m.ww(A(n) + o, v); }
  rl(n, o = 0) { return this.m.rl(A(n) + o); } wl(n, v, o = 0) { this.m.wl(A(n) + o, v); }

  // ---------------------------------------------------------------- init_greetings (VBL 9971)
  // OBSERVED (trace-pc greetin): the tunnel's depack from 9971 to 10023, the block code and the
  // greetings at 10024, the explode tables and the first render at 10030
  init1() {
    const m = this.m; const mem = m.mem; const P = (this.p = {});
    m.mem.set(m.data.u8('greetingsBlock'), A('greetings_vbl'));
    P.clearA = m.screen2; P.clearB = m.screen2;
    let d0 = m.screen2 + 65536 * 7;
    P.xtable = d0; d0 += 20 * 16 * 4; P.blockCode = d0; d0 += 5120;
    P.clear = []; for (let i = 0; i < 6; i++) { P.clear.push(d0); d0 += 1600; }
    P.render = d0; d0 += 120 * 160; P.blocks = d0;
    mem.fill(0, m.screen1, m.screen1 + 99 * 160);
    mem.fill(0, m.screen1 + 169 * 160, m.screen1 + 200 * 160);
    m.vblHandler = (f) => this.vblIntro(f);
    for (let k = 0; k < 13; k++) this.wl('screenList', m.screen2 + k * 0x8000, 4 * k);   // prepScreenList
    m.crank('vtunnelcrk', this.rl('screenList'));
    mem.fill(0, P.render, P.render + 100 * 160);
  }
  init2() {
    const m = this.m; const P = this.p;
    m.crank('blockCodecrk', P.blockCode);
    // genBlockSizes: 13 x the first size, 6 x the second, 4 x the third, 10 x the fourth, then the fourth
    let a0 = A('blockSizes') - 13 * 4; let a1 = P.blockCode;
    for (const n of [13, 6, 4, 10]) { for (let i = 0; i < n; i++) { m.wl(a0, a1); a0 += 4; } a1 += 1024; }
    a1 -= 1024; m.wl(a0, a1);
    P.greetings = A('vtunnelcrk');                                     // greetingsPointer: over the depacked tunnel's source
    m.crank('greetingsCrank', P.greetings);
  }
  init3() {
    const m = this.m; const P = this.p;
    let d0 = P.greetings; P.sources = [d0];
    for (const n of [3056, 2552, 2624, 2240, 2432, 1736, 3000, 2200]) { d0 += n; P.sources.push(d0); }
    for (const a of P.clear) m.wl(a, -1);
    // genExplodeXTable: per 16-pixel block x 8 bytes, per pixel its 32-byte step in the block code
    let a0 = P.xtable;
    for (let b = 0; b < 20; b++) for (let i = 0; i < 16; i++) { m.ww(a0, 8 * b); m.ww(a0 + 2, 32 * i); a0 += 4; }
    this.copySourceExplode();
    this.renderBlocks();
  }

  // ---------------------------------------------------------------- the handlers
  vblIntro(frame) {
    const m = this.m; const s = this.s;
    s.c466++; s.effect--;
    m.setBase(m.screen1);
    this.envmap.staticTimers(frame);                                   // timer_b_open_curtain_static (envmap.s)
    for (let i = 1; i < 16; i++) m.palette[i] = 0x777;
    m.palette[8] = 0x300;
    if (--s.frameskip < 0) { m.setBase(m.screen2); m.vblHandler = (f) => this.vbl(f); }
    m.musicTick();
  }
  vbl(frame) {
    const m = this.m; const s = this.s;
    s.c466++; s.effect--;
    this.timers(frame, this.rl('timer_b_list', this.rw('timer_b_listOff')));
    const d0 = m.syncByte;
    if (d0 === 0xff) this.ww('greetings_vbl .drumwaiter', 1);
    const dw = sw(this.rw('greetings_vbl .drumwaiter') - 1); this.ww('greetings_vbl .drumwaiter', dw);
    if (dw < 0) { this.ww('greetings_vbl .drumwaiter', 6); this.fadeCol(A('myDrumFadeLabel') - 8, A('fadeToWhite'), 22); }
    let d1 = -1;
    if (d0 === 0xdd) d1 = 6; else if (d0 === 0xde) d1 = 0;
    if (d1 >= 0) {
      m.syncByte = 0;
      const off = this.rw('highTonesListOff');
      if (off !== 16 * 54) {
        let a0 = A('highTonesList') + off; let a1 = A('barsColorList') + sw(this.rw('barsColorListOff')) + 4 + d1;
        const labels = { 0x765: 'label765', 0x567: 'label567', 0x753: 'label753', 0x675: 'label675', 0x667: 'label667', 0x576: 'label576' };
        for (let guard = 0; ; guard++) {
          if (guard > 100) throw new Error('greetings: no high-tone slot');
          while (m.rl(a0) >= 0) { a0 += 16; a1 += 2; }
          const c = u16(m.rw(a1)); const l = labels[c];
          if (l) { m.wl(a0 + 8, A(l)); break; }
          a0 += 16; a1 += 2;                                           // .next6: `jmp .next`
        }
        m.wl(a0 + 4, a1); m.wl(a0, 15);
        this.ww('highTonesListOff', off + 16);
      }
    }
    this.setColorBars();
    for (let i = 4; i < 8; i++) m.palette[i] = 0;
    m.musicTick();
    if (this.rw('greetings_vbl .swapCols') !== 0) {
      let r = this.rw('regListOff') + 2; if (r === 6) r = 0; this.ww('regListOff', r);   // swapCols
      this.ww('greetings_vbl .swapCols', 0);
    }
    const so = this.rw('greetings_vbl .screenOff'); const scr = this.rl('screenList', so);
    m.screenpointer2 = scr; m.setBase(scr & 0xffff00);
    this.ww('greetings_vbl .screenOff', so + 4 === 13 * 4 ? 0 : so + 4);
    if (sw(this.rw('arpOn')) < 0) {
      const ew = sw(this.rw('greetings_vbl .explodeWaiter') - 1); this.ww('greetings_vbl .explodeWaiter', ew);
      if (ew < 0 && this.on.explode) this.doGreetingsExplodeEffect();
    }
    const cw = sw(this.rw('greetings_vbl .colsWaiter') - 1); this.ww('greetings_vbl .colsWaiter', cw);
    if (cw < 0) { this.ww('greetings_vbl .colsWaiter', 13 - 1); this.ww('greetings_vbl .swapCols', -1); }
  }
  // the frame's raster chain (timer_b_list): colours 1..3 from vt_color*_new as each fires
  timers(frame, chain) {
    const m = this.m; const at = (row, fn) => frame.at(29 + row, fn);
    const vt = (k) => u16(this.rw(`vt_color${k}_new`));
    frame.borders = 'closed';
    const steps = {
      [A('timer_b_frame1')]: [[17, 1, 1], [32, 2, 2], [31, 3, 3], [55, 1, 4], [63, 0, 0]],
      [A('timer_b_frame7')]: [[5, 1, 1], [44, 2, 2], [31, 3, 3], [55, 1, 4], [63, 0, 0]],
      [A('timer_b_frame8')]: [[1, 1, 1], [48, 2, 2], [31, 3, 3], [55, 1, 4], [63, 0, 0]],
      [A('timer_b_frame9')]: [[29, 1, 1], [32, 2, 2], [31, 3, 3], [106, 0, 0]],
      [A('timer_b_frame13')]: [[29, 1, 1], [32, 2, 2], [31, 3, 3], [80, 1, 4], [26, 0, 0]],
    }[chain];
    if (!steps) throw new Error(`greetings: timer chain ${chain.toString(16)}`);
    at(1, (p) => {
      p[0] = 0x777;
      if (chain === A('timer_b_frame8')) this.ww('barsColorListOff', this.rw('barsColorListOff') + 2);
    });
    let r = 1;
    for (const [n, reg, k] of steps) { r += n; at(r, k === 0 ? (p) => { p[0] = 0; } : (p) => { p[reg] = vt(k); }); }
  }

  setColorBars() {
    const m = this.m;
    let lo = this.rw('timer_b_listOff') + 4; if (lo === 13 * 4) lo = 0; this.ww('timer_b_listOff', lo);
    const d0 = m.syncByte;
    if (d0 !== 0) {
      m.syncByte = 0;
      if (d0 === 0xf0) this.ww('arpOn', -1);
      const zt = sw(this.rw('setColorBars .zynctimes') - 1); this.ww('setColorBars .zynctimes', zt);
      if (zt >= 0) {
        let a1 = A('stepPalList');
        for (;;) {
          const v = m.rl(a1);
          if (v === -32000) { a1 = 0; break; }
          if (v < 0) break;
          a1 += 12;
        }
        if (a1) {
          let a3 = this.rl('setColorBars .offThingsPtr');
          m.wl(a1, 8); m.wl(a1 + 4, m.rl(a3)); m.wl(a1 + 8, A('barsColorList') + m.rl(a3 + 4)); a3 += 8;
          this.wl('setColorBars .offThingsPtr', a3);
        }
      }
    }
    for (let a0 = A('stepPalList'); ;) {
      const v = m.rl(a0); if (v === -32000) break;
      const c = (v - 1) | 0; m.wl(a0, c);
      if (c < 0) { a0 += 12; continue; }
      const src = m.rl(a0 + 4) + sw(c * 2); const dst = m.rl(a0 + 8); const col = m.rw(src);
      m.ww(dst, col); m.ww(dst + 16, col); m.ww(dst + 32, col);
      a0 += 12;
    }
    let a0 = A('barsColorList') + sw(this.rw('barsColorListOff'));
    for (let i = 1; i <= 3; i++) { m.palette[i] = u16(m.rw(a0)); a0 += 2; }
    for (let k = 1; k <= 4; k++) { this.ww(`vt_color${k}_new`, m.rw(a0)); a0 += 2; }
    if (this.rw('arpOn') !== 0 && this.on.arpFade) this.doArpFade();
    for (let a = A('highTonesList'); ;) {
      if (m.rl(a) === -32000) return;
      const c = (m.rl(a) - 1) | 0; m.wl(a, c);
      if (c < 0) { a += 16; continue; }
      const a1 = m.rl(a + 4); const a2 = (m.rl(a + 8) + m.rl(a + 12)) | 0;
      m.ww(a1, m.rw(a2));
      const o = (m.rl(a + 12) - 2) | 0; m.wl(a + 12, o);
      a += 16;
      if (o < 0) { m.wl(a - 4, 0); return; }
    }
  }
  doArpFade() {
    this.fadeCol(A('barsColorList') + 36, A('targetFades'), sw(this.rw('nrOfFades')));
    const w = sw(this.rw('doArpFade .waiter') - 1); this.ww('doArpFade .waiter', w);
    if (w < 0) { this.ww('doArpFade .waiter', 2); let n = sw(this.rw('nrOfFades')) + 1; if (n > 14) n = 14; this.ww('nrOfFades', n); }
    const t = sw(this.rw('doArpFade .times') - 1); this.ww('doArpFade .times', t);
    if (t < 0) this.on.arpFade = false;
  }
  // fadeCol: n colours at a0 one step (per channel) towards those at a1, written back to a0
  fadeCol(a0, a1, n) {
    const m = this.m;
    for (let i = 0; i < n; i++) {
      const c = u16(m.rw(a0 + 2 * i)); const t = u16(m.rw(a1 + 2 * i));
      let r = c & 0x700; let g = c & 0x070; let b = c & 0x007;
      const tr = t & 0x700; const tg = t & 0x070; const tb = t & 0x007;
      if (tr !== r) r += tr > r ? 0x100 : -0x100;
      if (tg !== g) g += tg > g ? 0x010 : -0x010;
      if (tb !== b) b += tb > b ? 1 : -1;
      m.ww(a0 + 2 * i, r | g | b);
    }
  }

  // ---------------------------------------------------------------- the greetings blocks
  // the block code: or.w #imm / Dn into (a0) or d16(a0), move.w #imm,d7, moveq, move.l a0 into
  // the clear lists, jmp (a3) back
  #blockCode(pc, R) {
    const m = this.m;
    for (let n = 0; n < 64; n++) {
      const op = u16(m.rw(pc));
      if (op === 0x4ed3) return;                                       // jmp (a3)
      if (op === 0x22c8) { m.wl(R.a1, R.a0); R.a1 += 4; pc += 2; continue; }
      if (op === 0x24c8) { m.wl(R.a2, R.a0); R.a2 += 4; pc += 2; continue; }
      if (op === 0x0050) { m.ww(R.a0, m.rw(R.a0) | m.rw(pc + 2)); pc += 4; continue; }
      if (op === 0x0068) { const a = R.a0 + sw(m.rw(pc + 4)); m.ww(a, m.rw(a) | m.rw(pc + 2)); pc += 6; continue; }
      if (op === 0x3e3c) { R.d[7] = (R.d[7] & ~0xffff) | u16(m.rw(pc + 2)); pc += 4; continue; }
      if ((op & 0xf100) === 0x7000) { R.d[(op >> 9) & 7] = (op << 24) >> 24; pc += 2; continue; }
      if ((op & 0xf1ff) === 0x8150) { m.ww(R.a0, m.rw(R.a0) | R.d[(op >> 9) & 7]); pc += 2; continue; }
      if ((op & 0xf1ff) === 0x8168) { const a = R.a0 + sw(m.rw(pc + 2)); m.ww(a, m.rw(a) | R.d[(op >> 9) & 7]); pc += 4; continue; }
      throw new Error(`greetings: block code op ${op.toString(16)} at ${pc.toString(16)}`);
    }
    throw new Error('greetings: block code without jmp (a3)');
  }
  // the three dot loops; mode 'render' (into renderPointer, no skip), 'still' (fixed size, skip
  // beyond 32000), 'explode' (sizes shrinking, positions moving, gravity)
  #dots(mode) {
    const m = this.m; const P = this.p; const s = this.s;
    const R = { d: new Int32Array(8), a0: 0, a1: this.clear3a(), a2: this.clear3b() };
    const d2 = mode === 'render' ? P.render : m.screenpointer2 + 4;
    let a4 = P.blockCode + 2048; let a5 = P.blocks;
    R.d[6] = 160; R.d[7] = 0;
    if (mode === 'explode') {
      s.sizeCounter--; a4 = m.rl(A('blockSizes') + sw(s.sizeCounter * 4));
      R.d[1] = 0xf000; R.d[3] = 0x7800; R.d[4] = 0x3c00; R.d[5] = 0x1e00;
    } else R.d[1] = 32000;
    for (;;) {
      let d0 = sw(m.rw(a5)); a5 += 2;
      if (d0 < 0) return mode === 'render' ? this.exitBlocks() : this.endList(R);
      const a6 = P.xtable + d0;
      R.d[7] = (R.d[7] & ~0xffff) | u16(m.rw(a6));
      if (mode === 'explode') {
        R.d[7] = (R.d[7] & ~0xffff) | u16(R.d[7] + m.rw(a5)); a5 += 2;
        if (sw(R.d[7]) < 0) { a5 += 4; continue; }
        d0 = m.rw(a5); a5 += 2; m.ww(a5 - 6, m.rw(a5 - 6) + d0);
        d0 = m.rw(a5); m.ww(a5 - 4, m.rw(a5 - 4) + d0);
        m.ww(a5, m.rw(a5) - 160); a5 += 2;
        d0 = u16(m.rw(a6 + 2)) * 2;
        R.a0 = d2;
        if (sw(R.d[7]) < 0) continue;
        R.a0 = (R.a0 + sw(R.d[7])) | 0;
      } else {
        R.d[7] = (R.d[7] & ~0xffff) | u16(R.d[7] + m.rw(a5)); a5 += 2;
        if (mode === 'render') R.d[7] = (R.d[7] & ~0xffff) | u16(R.d[7] - 80 * 160);
        a5 += 4;
        d0 = u16(m.rw(a6 + 2)) * 2;
        R.a0 = d2;
        if (mode === 'still' && R.d[7] >= 32000) continue;
        R.a0 = (R.a0 + sw(R.d[7])) | 0;
      }
      R.d[0] = (R.d[0] & ~0xffff) | u16(d0);
      this.#blockCode(a4 + sw(d0), R);
    }
  }
  clear3a() { return this.p.clear[4]; } clear3b() { return this.p.clear[5]; }
  endList(R) {
    const m = this.m; const P = this.p;
    m.wl(R.a1, -1); m.wl(R.a2, -1);
    // rotate: 1a <- 2a <- 3a <- 1a, the same for b
    const [a1, b1, a2, b2, a3, b3] = P.clear;
    P.clear = [a2, b2, a3, b3, a1, b1];
  }
  exitBlocks() { const m = this.m; m.wl(this.clear3a(), -1); m.wl(this.clear3b(), -1); }
  renderBlocks() { this.s.blockYPos = 200; this.#dots('render'); }
  copySourceExplode() {
    const m = this.m; const s = this.s; const P = this.p;
    const k = s.greetingsOff >> 2; s.greetingsOff += 4; if (s.greetingsOff === 32) s.greetingsOff = 0;
    let a0 = P.sources[k]; const a2 = P.sources[k + 1]; let a1 = P.blocks;
    do { m.mem.copyWithin(a1, a0, a0 + 8); a0 += 8; a1 += 8; } while (a2 > a0);
  }
  clearExplodeBlocks() {
    const m = this.m; const P = this.p;
    for (let a = P.clear[0]; ; a += 4) { const p = m.rl(a); if (p < 0) break; for (let r = 0; r < 5; r++) m.ww(p + 160 * r, 0); }
    for (let a = P.clear[1]; ; a += 4) { const p = m.rl(a); if (p < 0) break; for (let r = 0; r < 5; r++) { m.ww(p + 160 * r, 0); m.ww(p + 160 * r + 8, 0); } }
  }
  clearPrevBlocks() {
    const m = this.m; const s = this.s; const P = this.p;
    if (--s.clearTimes < 0) return;
    let a0 = P.clearB;
    for (let y = 0; y < 60; y++) { for (let i = 0; i < 20; i++) m.ww(a0 + 4 + 8 * i, 0); a0 += 160; }
    [P.clearA, P.clearB] = [P.clearB, P.clearA];
  }
  drawBlocks() {
    const m = this.m; const s = this.s; const P = this.p;
    let d0 = 200 - s.blockYPos;
    if (d0 > 0) {
      let a0 = m.screenpointer2 + sw((200 - d0) * 160); let a1 = P.render;
      P.clearA = a0;
      if (d0 > 60) d0 = 60;
      for (let y = 0; y <= d0; y++) { for (let i = 0; i < 20; i++) m.ww(a0 + 4 + 8 * i, m.rw(a1 + 8 * i)); a1 += 160; a0 += 160; }
    }
    s.blockYPos -= 5; if (s.blockYPos < 80) s.blockYPos = 80;
  }
  clearBlockBuffer() {
    const m = this.m; let a0 = this.p.render;
    for (let y = 0; y < 100; y++) { for (let i = 0; i < 20; i++) m.ww(a0 + 8 * i, 0); a0 += 160; }
  }
  doGreetingsExplodeEffect() {
    const s = this.s;
    this.clearExplodeBlocks();
    if (--s.waiter < 0) this.#dots('explode');
    else if (s.blockYPos === 80 && --s.twiceEx < 0) this.#dots('still');
    else { this.clearPrevBlocks(); this.drawBlocks(); s.clearTimes = 1; }
    if (--s.zyncsim < 0) {
      s.zyncsim = 95; s.twiceEx = 2; s.sizeCounter = 20; s.waiter = 45; s.blockYPos = 200;
      this.copySourceExplode(); this.clearBlockBuffer();
      s.renderBlockWaiter = 1;
      if (--s.greetings < 0) this.on.explode = false;
    }
    if (--s.renderBlockWaiter < 0) { this.renderBlocks(); s.renderBlockWaiter = 32000; }
  }
}
