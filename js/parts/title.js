// title.js — part 2a "MOTUS": the picture motuspulse2 with the letters O, T, U, S fading in
// one after another, each in its own colours although they share colour registers 8..15
// (Timer B rewrites those registers mid-line, 100 lines, cycle-exact); then the letters fade
// out and only the M stays (copyM). Port of horsplit.s: init_title, title_vbl, title2_vbl,
// copyM, copyMotus, generateColorsCalced(FadeOut), timer_b_top_cinema; drawM is
// smfx_motus.s's (the demo build assembles horsplit's own copy out: IFEQ STANDALONE).
//
// The mid-line write cycles are OBSERVED (Hatari trace, work/oracle/trace-video.sh 1850 1852
// title): the source's timing is nop padding (dcb.w n,$4e71) after a hardsync, so what it
// does is fixed; where on the line each write lands is the machine's, and is measured.

const hi = (l) => (l >> 16) & 0xffff; const lo = (l) => l & 0xffff;

// timer_b_top_cinema, per loop line L = 114..213: [cycle, register, which colorsCalced long, high/low word]
const MID = [[192, 12, 1, hi], [196, 13, 1, lo], [208, 14, 0, hi], [212, 15, 0, lo], [224, 8, 2, hi], [228, 9, 2, lo],
  [240, 10, 3, hi], [244, 11, 3, lo], [256, 12, 5, hi], [260, 13, 5, lo], [272, 14, 4, hi], [276, 15, 4, lo],
  [288, 8, 6, hi], [292, 9, 6, lo], [304, 10, 7, hi], [308, 11, 7, lo]];

// EVIDENCE: motus.show [PROVEN]
export class Title {
  constructor(m, { sabotage = '' } = {}) {
    this.m = m; const D = m.data;
    this.motuspal = D.words('motuspal'); this.mpal = D.words('mpal'); this.fadePal = D.words('fadePal');
    this.colorsCalced = Int32Array.from({ length: 8 }, (_, i) => (D.u8('colorsCalced')[4 * i] << 24) | (D.u8('colorsCalced')[4 * i + 1] << 16) | (D.u8('colorsCalced')[4 * i + 2] << 8) | D.u8('colorsCalced')[4 * i + 3]);
    this.waiter = { O: D.word('generateColorsCalced .waiterO'), T: D.word('generateColorsCalced .waiterT'),
      U: D.word('generateColorsCalced .waiterU'), S: D.word('generateColorsCalced .waiterS') };
    this.off = { O: 0, T: 0, U: 0, S: 0 };
    this.outWaiter = D.word('generateColorsCalcedFadeOut .waiter'); this.outWww = D.word('generateColorsCalcedFadeOut .www');
    this.gccOn = true; this.copyMOn = true; this.horSplitFadeOutDone = -1;
    if (sabotage === 'title') this.waiter.U += 1;            // one letter a frame late: the gate must notice
  }

  // init_title, up to the crankers: pointers, a music-only VBL
  initStart() {
    const m = this.m;
    m.letter_m_pointer = m.screen2 + 0x10000;
    this.motuspointer = m.letter_m_pointer + 5400;
    m.vblHandler = () => m.musicTick();                     // .wvbl
  }

  // the rest of init_title (it returns in frame at('title_mainloop')): depack, copyMotus, title_vbl
  initEnd() {
    const m = this.m; const D = m.data;
    m.crank('mbuffer', m.letter_m_pointer);
    m.crank('motuspulse2', this.motuspointer);
    // copyMotus: the picture (past its 128-byte NEO header) into screenpointer2, then motuspal.
    // The copy runs a whole frame of CPU and ends just before the palette, which lands
    // mid-line: line 220, colour i at cycle 284 + 4i (OBSERVED: trace-video.sh 1775 1778).
    m.mem.copyWithin(m.screenpointer2, this.motuspointer + 128, this.motuspointer + 128 + 32000);
    for (let i = 0; i < 16; i++) { const v = this.motuspal[i]; m.later((p) => { p[i] = v; }, 220, 284 + 4 * i); }
    m.vblHandler = (f) => this.title_vbl(f);
  }

  title_vbl(frame) {
    const m = this.m;
    m.setPalette(this.motuspal);
    if (this.gccOn) this.generateColorsCalced();
    if (!this.gccOn) this.generateColorsCalcedFadeOut();
    if (this.horSplitFadeOutDone === 0) m.vblHandler = (f) => this.title2_vbl(f);
    m.setBase(m.screenpointer2);
    // Timer B, event mode, 49 lines: timer_b_top_cinema, then 100 cycle-exact lines
    const cc = Int32Array.from(this.colorsCalced); const pal = this.motuspal;
    const store = (line, cyc) => {                          // movem.l d1-d7/a0,$ffff8240: motuspal, 4 cycles a register
      for (let i = 0; i < 16; i++) {
        const c = cyc + 4 * i; const v = pal[i];
        frame.writeAtCycle(c < 512 ? line : line + 1, c & 511, (p) => { p[i] = v; });
      }
    };
    for (let L = 113; L <= 213; L++) {
      if (L > 113) for (const [c, reg, k, part] of MID) { const v = part(cc[k]); frame.writeAtCycle(L, c, (p) => { p[reg] = v; }); }
      store(L, L === 213 ? 472 : 468);
    }
    m.musicTick();                                          // the player runs at the end of the timer routine
    frame.borders = 'closed';
  }

  title2_vbl(frame) {
    const m = this.m;
    m.setPalette(this.mpal);
    if (this.copyMOn) this.copyM();
    m.musicTick();
    frame.borders = 'closed';
  }

  // copyM: clear the letters' area of screenpointer2, draw the M, once
  copyM() {
    const m = this.m; let a = m.screenpointer2 + 51 * 160;
    for (let y = 0; y < 100; y++) { m.mem.fill(0, a + 72, a + 136); a += 160; }
    m.drawM();
    this.copyMOn = false;
  }

  #copyPal(dst) {
    let k = 0;
    for (const L of ['O', 'T', 'U', 'S']) {
      const w = this.fadePal.subarray(this.off[L] >> 1, (this.off[L] >> 1) + 4);
      dst[k++] = ((w[0] & 0xffff) << 16) | (w[1] & 0xffff); dst[k++] = ((w[2] & 0xffff) << 16) | (w[3] & 0xffff);
    }
  }

  generateColorsCalced() {
    this.#copyPal(this.colorsCalced);
    for (const L of ['O', 'T', 'U', 'S']) {
      if (--this.waiter[L] >= 0) continue;
      this.waiter[L] = 1;                                   // WAITERCONST
      this.off[L] += 8;
      if (this.off[L] > 7 * 8) { this.off[L] = 7 * 8; if (L === 'S') this.gccOn = false; }
    }
  }

  generateColorsCalcedFadeOut() {
    if (--this.outWaiter >= 0) return;
    this.#copyPal(this.colorsCalced);
    if (--this.outWww >= 0) return;
    this.outWww = 1;
    for (const L of ['O', 'T', 'U', 'S']) {
      this.off[L] -= 8;
      if (this.off[L] < 0) { this.off[L] = 0; if (L === 'S') this.horSplitFadeOutDone = 0; }
    }
  }
}
