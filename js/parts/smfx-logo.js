// smfx-logo.js — part 2b "SMFX": the M of MOTUS stays, S, F and X are ORed in around it one
// after another, then a picture of raster bars runs down colour 0 line by line while the
// palette fades the letters to grey. Port of smfx_motus.s: init_smfx_motus, its .wvbl,
// drawS/drawF/drawX (drawM lives on the Machine: horsplit.s calls it too),
// generateRasterList2, timer_b_raster, smfx_motus_mainloop.

// EVIDENCE: motus.show [PROVEN]
export class SmfxLogo {
  constructor(m, { sabotage = '' } = {}) {
    this.m = m; const D = m.data;
    this.palFadeThing = D.words('palFadeThing');
    this.waiter = D.word('init_smfx_motus .waiter'); this.palFadeOff = D.word('init_smfx_motus .palFadeOff');
    this.palwaiter = D.word('init_smfx_motus .palwaiter');
    this.sWaiter = D.word('init_smfx_motus .sWaiter'); this.fWaiter = D.word('init_smfx_motus .fWaiter'); this.xWaiter = D.word('init_smfx_motus .xWaiter');
    // generateRasterList2's .waiter is a dc.l counted with subq.w: only its high word (0) moves
    this.rlWaiter = D.word('generateRasterList2 .waiter'); this.rlTimes = D.word('generateRasterList2 .times'); this.rlFrame = D.long('generateRasterList2 .frame');
    if (sabotage === 'smfx') this.rlTimes += 1;
    this.on = { drawS: true, drawF: true, drawX: true };
    this.smfxFadeDone = -1; this.timerB = false;
  }

  // init_smfx_motus, its first instructions
  initStart() {
    const m = this.m;
    m.screenpointer = m.screen1; m.screenpointer2 = m.screen2;
    let p = m.screen2 + 0x10000;
    this.rasterListPointer = p; p += 274 * 2;
    this.rasterSourcePointer = p; p += 10960;
    this.letter_s_pointer = p; p += 2688;
    m.letter_m_pointer = p; p += 5400;
    this.letter_f_pointer = p; p += 5640;
    this.letter_x_pointer = p;
  }

  // the rest (it returns in frame at('smfx_motus_mainloop')): depack, .wvbl, palette, drawM, base
  initEnd() {
    const m = this.m;
    m.crank('sbuffer', this.letter_s_pointer); m.crank('mbuffer', m.letter_m_pointer);
    m.crank('fbuffer', this.letter_f_pointer); m.crank('xbuffer', this.letter_x_pointer);
    m.crank('rastershitcrk', this.rasterSourcePointer);
    m.vblHandler = (f) => this.wvbl(f);
    const pal = this.palFadeThing.subarray(7 * 16, 8 * 16);
    m.later((p) => p.set(pal));                             // = mpal, already in force: no visible change
    m.drawMOn = true;                                       // move.w #$4e71,drawM
    m.drawM();
    m.setBase(m.screenpointer2);
  }

  // smfx_motus_mainloop, one pass: once the fade is done it clears both screens (the palette is
  // then one grey everywhere, so the clear racing the beam shows nothing)
  mainPass() {
    const m = this.m;
    if (this.smfxFadeDone !== 0) return;
    m.mem.fill(0, m.screenpointer, m.screenpointer + 32000); m.mem.fill(0, m.screenpointer2, m.screenpointer2 + 32000);
  }

  wvbl(frame) {
    const m = this.m;
    m.palette[0] = 0;
    m.musicTick();
    if (this.on.drawS && --this.sWaiter < 0) this.drawLetter('drawS', this.letter_s_pointer, 50 * 160 + 16, 84, 32);
    if (this.on.drawF && --this.fWaiter < 0) this.drawLetter('drawF', this.letter_f_pointer, 37 * 160 + 64, 141, 40);
    if (this.on.drawX && --this.xWaiter < 0) this.drawLetter('drawX', this.letter_x_pointer, 100 * 160 + 80, 68, 56);
    if (--this.waiter < 0) {
      this.generateRasterList2();
      this.timerB = true;
      if (--this.palwaiter >= 0) { /* .skip */ } else {
        m.setPalette(this.palFadeThing.subarray(this.palFadeOff >> 1, (this.palFadeOff >> 1) + 16));
        this.palwaiter = 1;
        this.palFadeOff -= 32;
        if (this.palFadeOff < 0) { this.palwaiter = 32000; this.palFadeOff = 0; this.smfxFadeDone = 0; }
      }
    }
    frame.borders = 'closed';
    if (this.timerB) {
      // timer_b_raster, event mode 1: at the end of every bitmap line j, colour 0 = list[j]
      const list = this.m.mem; const base = this.rasterListPointer;
      const words = Array.from({ length: 200 }, (_, j) => m.rw(base + 2 * j));
      for (let j = 0; j < 200; j++) { const v = words[j]; frame.at(29 + j + 1, (p) => { p[0] = v; }); }
    }
  }

  // drawS/F/X: OR the letter's rows into screenpointer2, once
  drawLetter(name, src, dstOff, rows, width) {
    const mem = this.m.mem; let a0 = src; let a1 = this.m.screenpointer2 + dstOff;
    for (let y = 0; y < rows; y++) { for (let b = 0; b < width; b++) mem[a1 + b] |= mem[a0 + b]; a0 += width; a1 += 160; }
    this.on[name] = false;
  }

  generateRasterList2() {
    const m = this.m; const mem = m.mem;
    const src = this.rasterSourcePointer + this.rlFrame + 29 * 2; const dst = this.rasterListPointer;
    mem.copyWithin(dst, src, src + 400);
    m.ww(dst + 199 * 2, 0);                                 // move.w #0,-(a0)
    if (--this.rlWaiter < 0) { this.rlWaiter = 2; this.rlFrame += 274 * 2; }
    if (--this.rlTimes < 0) for (let j = 0; j < 199; j++) m.ww(dst + 2 * j, 0x111);
  }
}
