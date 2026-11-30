// tunnel.js — part 11 "TUNNEL" (tunnel.s, STANDALONE = 1, MOVETUNNEL = 0, GENERATE_FROM_TGA = 1
// so the offset map is depacked, motus.s's TUNNEL_* constants): a textured tunnel through a
// 480-wide offset map, half or whole screen, with poetry sliding in beside it, then colour bars.
// Triple-buffered, a pass every 3 VBLs.
//
// The renderer is generated code (genc2pCode, 240,000 bytes): per row 120 elements of four
// texture longs (planar textures from TAB1..4, one per 2 pixels) ORed and movep'd; a pass enters
// it at jmpOffset with a jump patched in after 20 or 40 elements. The port runs that layout from
// a copy of the offset map (the memory it was depacked to is then overwritten by the textures,
// as in the original, where the generated code holds it).
import { DATA_ADDR } from '../data-index.js';

const sw = (v) => (v << 16) >> 16;
const u16 = (v) => v & 0xffff;
const MAPW = 480;

// EVIDENCE: motus.show [PROVEN]
export class Tunnel {
  constructor(m, { sabotage = '' } = {}) { this.m = m; this.sabotage = sabotage; this.on = { pointers: true, precalc1: true, precalc2: true, fades: true, sequence: true }; }

  // ---------------------------------------------------------------- precalc (in the lens' main line)
  pointers() {
    if (!this.on.pointers) return;
    const m = this.m; const P = (this.p = {});
    m.screenpointer = m.screen1; m.screenpointer2 = m.screen2;
    let d0 = m.screen2 + 0x10000; P.screen3 = d0; d0 += 0x10000;
    P.offsmap = d0; P.planar = [];
    for (let k = 0; k < 4; k++) { P.planar.push(d0); d0 += 98304; }
    P.c2pCopy = d0; d0 += 4802; P.texture = d0; d0 += 8192; P.code = d0; d0 += 240000 + 2; P.poetry = d0;
    this.on.pointers = false;
  }
  precalc1() {
    if (!this.on.precalc1) return;
    const m = this.m; const P = this.p;
    m.crank('offsmapcrk', P.offsmap);
    this.map = new Int16Array(MAPW * 100);                             // what genc2pCode builds into its code
    for (let i = 0; i < this.map.length; i++) this.map[i] = m.rw(P.offsmap + 2 * i);
    m.crank('tunneltext', P.texture);
    m.crank('poetrycrk', P.poetry);
    this.on.precalc1 = false;
  }
  precalc2() {
    if (!this.on.precalc2) return;
    const m = this.m; const P = this.p; const D = m.data;
    // prepareChunkyTextureBPL1to2: per plane table, the 64 x 128 texture as longs: second half
    // twice, first half twice, second half twice
    for (let k = 0; k < 4; k++) {
      const T = D.u8(`TAB${k + 1}`); let a2 = P.planar[k];
      for (const half of [1, 1, 0, 0, 1, 1]) {
        let a0 = P.texture + half * 4096;
        for (let i = 0; i < 4096; i++) { const c = m.mem[a0++]; m.mem.set(T.subarray(c, c + 4), a2); a2 += 4; }
      }
    }
    // calcFadeT: each bar's 9 palettes, from the tunnel's last fade row a step a time to its colour
    const target = D.words('targetTunnelPal'); const start = Array.from(target.subarray(7 * 16, 8 * 16));
    this.barFade = ['allYellow', 'allBlue', 'allRed', 'allGreen', 'allGrey'].map((l) => {
      const goal = D.words(l); const rows = [start.slice()];
      for (let r = 0; r < 8; r++) rows.push(rows[r].map((c, i) => step(c, goal[i])));
      return rows;
    });
    this.on.precalc2 = false;
  }

  // ---------------------------------------------------------------- init_tunnel (VBL 12825)
  init() {
    const m = this.m; const D = m.data; const w = (l) => D.word(l); const L = (l) => D.long(l);
    this.target = D.words('targetTunnelPal');
    const list = D.u8('tunnelEffectList'); const lw = (i) => (list[4 * i] << 24) | (list[4 * i + 1] << 16) | (list[4 * i + 2] << 8) | list[4 * i + 3];
    const byAddr = new Map(['doPartTunnel', 'doWholeTunnel', 'doClearScreen', 'doNothing', 'doPoetry0', 'doPoetry1', 'doPoetry2', 'doPoetry3'].map((n) => [DATA_ADDR[n], n]));
    this.list = []; for (let e = 0; e < 12; e++) this.list.push({ select: lw(6 * e), effect: byAddr.get(lw(6 * e + 1)), left: lw(6 * e + 2), counter: lw(6 * e + 3), jmp: lw(6 * e + 4), poetry: byAddr.get(lw(6 * e + 5)) });
    this.s = {
      c466: 0, effect: 1368 - 8 - 8, vblCounter: 0, effectCounter: 0,          // TUNNEL_EFFECT_FRAMES: motus.s
      barOffC: [w('tunnel_vbl .barFadeOff'), w('tunnel_vbl .barFade2Off'), w('tunnel_vbl .barFade3Off'), w('tunnel_vbl .barFade4Off'), w('tunnel_vbl .barFade5Off')],
      barOff: [0, 0, 0, 0, 0], fadeInOff: 0, fadeOutOff: w('tunnelFadeOutOff'), fadeInWaiter: w('tunnelFadeInWaiter'), fadeOutWaiter: w('tunnelFadeOutWaiter'),
      fadeOutTimes: w('doTunnelFades .fadeOutTimes'), barsout: w('tunnel_barsout_waiter'), seqTimes: w('tunnelSequence .times'),
      counter: 1, listOff: 0, select: 0, current: 'doClearScreen', left: 0, jmpOffset: 0, poetry: 'doNothing',
      poetryOff: [0, 0, 0, 0], poetryConst: [L('poetry0Const'), L('poetry1Const'), L('poetry2Const'), L('poetry3Const')],
      texturescroll: 0, moveWaiter: w('moveWaiter'), offsetMod: w('tunnel_mainloop .offsetMod'),
    };
    if (this.sabotage === 'tunnel') this.s.texturescroll = 8;
    m.vblHandler = (f) => this.vbl(f);
  }

  // ---------------------------------------------------------------- tunnel_vbl
  vbl(frame) {
    const m = this.m; const s = this.s; const at = (row, fn) => frame.at(29 + row, fn);
    s.c466++; s.effect--; s.vblCounter++;
    frame.borders = 'closed';
    if (s.barsout < 0) {
      // timer_b_open_curtain_stable_bars .. bars5: each bar's palette 40 lines apart (count 38 +
      // the handler's stop/sync line; OBSERVED: trace-video VBL 14113, lines 63/103/143/183 and
      // bar 5, after its 4 or.l, at line 224 cycle 20), then the stable curtain's close (line 262)
      for (let k = 0; k < 5; k++) at(1 + 40 * k, (p) => { const row = this.barFade[k][s.barOff[k] >> 5]; for (let i = 0; i < 16; i++) p[i] = row[i]; });
      at(200, (p) => { p[0] = 0; });
    } else { at(1, (p) => { p[0] = m.curtainCol; }); at(200, (p) => { p[0] = 0; }); }
    m.palette[0] = 0;
    if (this.on.fades) this.doTunnelFades();
    if (s.barsout < 0) this.advanceBars();
    this[s.poetry]?.();
    m.musicTick();
  }
  // the bars' offsets: each every 2nd frame, up to 8 rows; bar 5's `ble .k1` reruns bars 2..5
  advanceBars() {
    const s = this.s;
    const one = (k) => {
      if (--s.barOffC[k] >= 0) return false;
      s.barOffC[k] = 1; s.barOff[k] += 32;
      if (s.barOff[k] <= 8 * 32) return k === 4;                       // bar 5: ble .k1
      s.barOff[k] = 8 * 32; return false;
    };
    one(0);
    for (let guard = 0; guard < 10; guard++) { one(1); one(2); one(3); if (!one(4)) break; }
  }
  doTunnelFades() {
    const m = this.m; const s = this.s;
    if (--s.fadeInWaiter < 0) {
      s.fadeInWaiter = 3;
      const o = s.fadeInOff >> 1; for (let i = 1; i < 16; i++) m.palette[i] = this.target[o + i];
      s.fadeInOff += 32;
      if (s.fadeInOff === 8 * 32) { s.fadeInOff = 0; s.fadeInWaiter = 32000; }
      return;
    }
    if (--s.fadeOutWaiter >= 0) return;
    if (--s.fadeOutTimes < 0) { s.barsout = -1; this.on.fades = false; return; }
    s.fadeOutWaiter = 3;
    const o = s.fadeOutOff >> 1; for (let i = 1; i < 16; i++) m.palette[i] = this.target[o + i];
    s.fadeOutOff -= 32;
    if (s.fadeOutOff < 0) { s.fadeOutOff = 32 * 7; s.fadeOutWaiter = 32000; }
  }
  // doPoetry0..3 + doPaint: 62 lines of 10 words into plane 0 of the screen in the base register
  poetry(k) {
    const m = this.m; const s = this.s; const mem = m.mem;
    let a0 = this.p.poetry + 62 * 2 * 10 * k;
    let a1 = ((m.baseReg >>> 16) & 0xff) << 16;
    a1 += (s.poetryOff[k] >> 16) * 160;
    s.poetryOff[k] = (s.poetryOff[k] + s.poetryConst[k]) | 0;
    s.poetryConst[k] = (s.poetryConst[k] - 0x980) | 0; if (s.poetryConst[k] < 0) s.poetryConst[k] = 0;   // TUNNEL_POETRY_BREAK_SPEED: motus.s
    if (s.left === 0) a1 += 80;
    for (let y = -5; y < 0; y++) for (let x = 0; x < 10; x++) m.ww(a1 + 160 * y + 8 * x, 0);
    for (let y = 0; y < 62; y++) for (let x = 0; x < 10; x++) { m.ww(a1 + 160 * y + 8 * x, m.rw(a0)); a0 += 2; }
    void mem;
  }
  doPoetry0() { this.poetry(0); } doPoetry1() { this.poetry(1); } doPoetry2() { this.poetry(2); } doPoetry3() { this.poetry(3); }
  doNothing() {}

  // ---------------------------------------------------------------- tunnel_mainloop, one pass
  // false once effect_vbl_counter runs out
  pass() {
    const m = this.m; const s = this.s;
    if (s.effect < 0) return false;
    m.setBase(m.screenpointer);
    s.effectCounter++;
    if (this.on.sequence) this.tunnelSequence();
    this[s.current]();
    if (--s.moveWaiter < 0) {
      s.jmpOffset = sw(s.jmpOffset + s.offsetMod);
      if (s.jmpOffset === 0 || s.jmpOffset === (((MAPW - 160) / 8) - 1) * 40) { s.moveWaiter = 23; s.offsetMod = -s.offsetMod; }
    }
    const P = this.p; const d0 = m.screenpointer; m.screenpointer = m.screenpointer2; m.screenpointer2 = P.screen3; P.screen3 = d0;
    return true;
  }
  tunnelSequence() {
    const s = this.s;
    if (--s.counter < 0) {
      const e = this.list[s.listOff / 24]; s.listOff += 24;
      s.select = e.select; s.current = e.effect; s.left = e.left; s.counter = e.counter; s.poetry = e.poetry;
      s.jmpOffset = sw(e.jmp);
      if (s.current !== 'doClearScreen') {
        let d0 = sw(Math.imul(s.counter, 3) - 30);
        s.fadeInWaiter = 5;
        if (--s.seqTimes < 0) d0 = sw(d0 - 50);                       // TUNNEL_BARS_TUNER
        s.fadeOutWaiter = d0;
      }
    }
    if (s.listOff === 11 * 24) { s.moveWaiter = 60; this.on.sequence = false; }   // TUNNEL_EFFECT_FRAMES_MOVE_WAIT: motus.s
  }
  // doClearScreen: 800 movem.l of 40 bytes into each of the three screens, ~1.5 frames, the one on
  // display included: run by the show as clearStage() over the start frame and the next
  doClearScreen() { const m = this.m; this.clearPending = [m.screenpointer, m.screenpointer2, this.p.screen3]; }
  // iteration heads (frame 0 or 1, cycle since that VBL) from t0, the first `.cl`: 300 cycles each,
  // and the interrupts' stalls (OBSERVED: trace-pc tunnelcl / tunnelcl2, the clears of VBL 12924
  // and 13023) — timer B at line ~60 (+1,760 in the start frame; resumes at 32,952 in the next),
  // the curtain close at line 262 (resumes at 134,764), the VBL (resumes 1,530 into the frame)
  static clearHeads(t0) {
    const heads = []; let f = 0; let h = t0; let a = false; let b = false;
    for (let i = 0; i < 800; i++) {
      heads.push([f, h]);
      let n = h + 300;
      if (!a && n > 31030) { a = true; n = f === 0 ? n + 1760 : 32952; }
      else if (!b && n > 134050) { b = true; n = 134764; }
      else if (n > 160256) { n = n - 160256 + 1530; f++; a = false; b = false; }
      h = n;
    }
    return heads;
  }
  // the bytes of iterations in `frame`; the time (since that VBL) of each byte of screen `s`
  clearStage(frame, heads) {
    const mem = this.m.mem; const S = this.clearPending;
    for (let i = 0; i < 800; i++) if (heads[i][0] === frame) for (const scr of S) mem.fill(0, scr + 40 * i, scr + 40 * i + 40);
    const s = S.indexOf(this.m.latched);
    return (y, b, k) => {
      if (s < 0) return null;
      const off = 160 * y + 8 * b + k; const [f, h] = heads[off / 40 | 0];
      return f === frame ? h + 96 * s + 8 + 4 * (((off % 40) >> 1) + 1) : null;
    };
  }
  doPartTunnel() { this.render(20, this.s.left !== 0 ? 80 : 0); this.copyLines(); }
  doWholeTunnel() { this.render(40, 0); this.copyLines(); }
  // the generated code from element jmpOffset/20 for `n` elements a row, 100 rows
  render(n, extra) {
    const m = this.m; const s = this.s; const P = this.p; const mem = m.mem;
    // prepareTunnelTexture
    const base = P.planar.map((a) => a + (s.select !== 0 ? 64 * 64 * 4 * 2 : 0) + s.texturescroll);
    s.texturescroll = s.texturescroll - 8 + 64 * 4; if (s.texturescroll > 64 * 64 * 4) s.texturescroll -= 64 * 64 * 4;
    const e0 = s.jmpOffset / 20;
    const a6 = m.screenpointer2 + extra + 160 - sw(Math.trunc(s.jmpOffset / 5)) + 160 * 100;
    for (let r = 0; r < 100; r++) {
      for (let e = e0; e < e0 + n; e++) {
        const o = MAPW * r + 4 * e;
        const v = m.rl(base[0] + this.map[o]) | m.rl(base[1] + this.map[o + 1]) | m.rl(base[2] + this.map[o + 2]) | m.rl(base[3] + this.map[o + 3]);
        const a = a6 + sw(-160 * 100 + 320 * r) + 8 * (e >> 1) + (e & 1);
        mem[a] = v >>> 24; mem[a + 2] = v >>> 16; mem[a + 4] = v >>> 8; mem[a + 6] = v;
      }
    }
  }
  copyLines() { const mem = this.m.mem; const a6 = this.m.screenpointer2 + 160; for (let k = 0; k < 99; k++) mem.copyWithin(a6 + 320 * k + 160, a6 + 320 * k, a6 + 320 * k + 160); }
}

// fadePalzz: one step per channel towards the goal
function step(c, t) {
  let r = c & 0x700; let g = c & 0x070; let b = c & 0x007; const tr = t & 0x700; const tg = t & 0x070; const tb = t & 0x007;
  if (tr !== r) r += tr > r ? 0x100 : -0x100;
  if (tg !== g) g += tg > g ? 0x010 : -0x010;
  if (tb !== b) b += tb > b ? 1 : -1;
  return r | g | b;
}
void u16;
