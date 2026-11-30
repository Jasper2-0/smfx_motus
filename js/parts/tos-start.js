// tos-start.js — part 0 "TOS INIT": the TOS cursor fades to white on the first beat, then a
// black cross grows from the centre on each sync and fills the screen. Port of tos_start.s
// (init_tos_start, its two VBL handlers .wvbl/.wvbl2, generateLine, generateRasterList,
// timer_b_top/openbottom/below). Comments quote the routine they mirror. Tables (wobble,
// fade, masksLeft/Right) are out.tos's own bytes (work/tools/extract-data.mjs).
//
// The cross is two things at once: the vertical bar is bitmap (plane 0 bits -> colour 1,
// set to black), the horizontal band is background colour 0 switched per line from
// rasterList by Timer B. Both widths come from the same wobble table.

const w16 = (v) => ((v & 0xffff) << 16) >> 16;     // a 68000 word, signed

// EVIDENCE: motus.show [PROVEN]
export class TosStart {
  constructor(m, { sabotage = '' } = {}) {
    const D = m.data;
    this.wobble = D.words('wobble');                     // 149 words, through REPT 100 dc.w 28
    this.fade = [...D.words('fade')];
    if (sabotage === 'fade') this.fade[13] = 0x111;      // a wrong colour: frames-vs-oracle must notice
    this.maskRight = D.words('masksRight'); this.maskLeft = D.words('masksLeft');
    this.m = m;
    this.wobbleBase = D.word('wobbleBase'); this.wobbleOff = D.word('wobbleOff'); this.herp = D.word('generateRasterList .herp');
    this.rasterList = new Int16Array(276).fill(-1);
    this.fadeoff = D.word('fadeoff'); this.fadewait = D.word('fadewait'); this.cont = false;
  }

  // init_tos_start (main line), up to its spin on .cont
  init() {
    const m = this.m;
    m.screenpointer = m.screen1; m.screenpointer2 = m.screen2;
    m.setBase(m.screenpointer2);
    for (let r = 0; r < 8; r++) for (const b of [0, 2, 4, 6]) m.mem[m.screenpointer2 + r * 160 + b] = 0xff;
    m.later((p) => { p[1] = 0; });                       // move.w #0,$ffff8242 (colour 1 is unused on screen)
    m.vblHandler = (f) => this.wvbl(f);
  }

  // .wvbl: music, then on sync 1 step the cursor's fade; at its end show screen2 with the
  // cursor cleared, clear the sync byte, and let init_tos_start return (.cont)
  wvbl(frame) {
    const m = this.m;
    m.musicTick();
    if (m.syncByte === 1) {
      m.palette[15] = this.fade[this.fadeoff >> 1];
      if (--this.fadewait < 0) {
        this.fadewait = 2; this.fadeoff -= 2;
        if (this.fadeoff < 0) {
          this.fadeoff = 0; this.cont = true;
          m.setBase(m.screenpointer2);
          for (let r = 0; r < 8; r++) for (const b of [0, 2, 4, 6]) m.mem[m.screenpointer2 + r * 160 + b] = 0;
          m.syncByte = 0;
        }
      }
    }
    frame.borders = 'closed';
  }

  // .wvbl2
  wvbl2(frame) {
    const m = this.m;
    m.setBase(m.screenpointer);
    m.swapscreens();
    const color0 = this.rasterList[0] !== 0 ? 0x777 : 0x000;     // move.w #-1 reads back $777
    this.generateRasterList();
    m.musicTick();
    if (m.syncByte !== 0) { this.wobbleOff = 0; this.wobbleBase += 28; /* add.w #28,wobbleBase */ m.syncByte = 0; }
    this.generateLine();
    // timer A opens the top border, timer B the bottom; timer B sets colour 0 from the list at
    // the end of every displayed line: row j+1 takes rasterList[j]
    frame.borders = 'open';
    const list = this.rasterList;
    frame.everyRow = (y, pal) => { pal[0] = y === 0 ? color0 : (list[y - 1] !== 0 ? 0x777 : 0x000); };
  }

  generateRasterList() {
    const L = this.rasterList;
    L.fill(-1, 2, 274);                              // the movem fill covers entries 2..273 only
    if (this.wobbleOff < 0) return;
    let d7;
    if (this.herp === 0) d7 = 137;
    else {
      d7 = w16(this.wobble[this.wobbleOff >> 1] + this.wobbleBase - 1);
      if (d7 > 137) { d7 = 137; this.herp = 0; }
    }
    let a0 = 137; let a1 = 136;
    for (let i = 0; i <= d7; i++) {
      // at d7 = 137 the pre-decrement runs one word past the list's start, onto wobbleOff
      // (declared just before rasterList), which the add below then makes 2: from here on
      // the herp path holds the band at full height
      if (--a0 < 0) this.wobbleOff = 0; else L[a0] = 0;
      L[a1++] = 0;
    }
    L[a1] = -1;
    this.wobbleOff += 2;
  }

  generateLine() {
    if (this.wobbleOff < 0) return;
    const line = new Uint16Array(20);
    let d7 = w16(this.wobble[this.wobbleOff >> 1] + this.wobbleBase - 1);
    if (d7 > 137) d7 = 137;
    let a0 = 10; let a1 = 10;
    for (let i = (d7 >>> 4) - 1; i >= 0; i--) { line[a0++] = 0xffff; line[--a1] = 0xffff; }
    line[--a1] = this.maskLeft[d7 & 15]; line[a0++] = this.maskRight[d7 & 15];
    const s = this.m.screenpointer2; const mem = this.m.mem;
    for (let y = 0; y < 273; y++) for (let g = 0; g < 20; g++) { mem[s + y * 160 + g * 8] = line[g] >> 8; mem[s + y * 160 + g * 8 + 1] = line[g] & 255; }
  }
}
