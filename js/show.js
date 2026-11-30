// show.js — MOTUS as a sequence of VBLs: the machine state the parts share, and the frame
// each VBL produces. Frame f of the port is the original's Hatari VBL ANCHOR_VBL + f.
//
// What the port computes: everything the source decides (the parts' state machines, their
// tables, their drawing). What it takes as data: the music (the YM2149 writes and the
// tune's sync-byte writes, work/tools/extract-music.mjs), the original's own tables and
// packed pictures (work/tools/extract-data.mjs), and when each part's init actually
// finished (CPU time a native port cannot know; work/oracle/trace-timeline.sh).
//
// Shape of a VBL, as on the machine: the VBL interrupt runs the installed handler at the top
// of the frame; the picture is then scanned out (with whatever Timer B changes per line);
// the main line (motus.s's sequencer and the parts' main loops, a generator here: `yield`
// is "wait for the next VBL") runs in the rest of the frame. The port runs handler, then main
// line, then composes the picture; main-line palette writes go through Machine.later, which
// places them where the beam was (by default: after the frame). Video-base writes always show
// from the next frame (the shifter reloads at the VBL).
import { Frame, H, TOP_NORMAL, compose, tappedPalette } from './st/display.js';
import { PALETTE_TIMING, PALETTE_READS } from './palette-timing.js';
import { TosStart } from './parts/tos-start.js';
import { Lifeline } from './parts/lifeline.js';
import { Title } from './parts/title.js';
import { SmfxLogo } from './parts/smfx-logo.js';
import { DiagVhs } from './parts/diagvhs.js';
import { AfterFlower } from './parts/after-flower.js';
import { Voxel } from './parts/voxel.js';
import { Plasma } from './parts/plasma.js';
import { Rotozoom } from './parts/rotozoom.js';
import { Checker } from './parts/checker.js';
import { Deadlines } from './parts/deadlines.js';
import { Envmap } from './parts/envmap.js';
import { Greetings } from './parts/greetings.js';
import { Tapetext } from './parts/tapetext.js';
import { Tapelint } from './parts/tapelint.js';
import { Lens } from './parts/lens.js';
import { Tunnel } from './parts/tunnel.js';
import { Polygons } from './parts/polygons.js';
import { Outtro } from './parts/outtro.js';
import { PACING } from './pacing-data.js';
import { LOWMEM } from './lowmem-data.js';
import { crank } from './st/cranker.js';
import { at } from './timeline-data.js';

export const ANCHOR_VBL = 251;
// frames the port reproduces so far (gated); later frames are not ported
// TOS's default low-res palette (EmuTOS uses Atari's), in force when the demo starts
const TOS_PALETTE = [0x777, 0x700, 0x070, 0x770, 0x007, 0x707, 0x077, 0x555, 0x333, 0x733, 0x373, 0x773, 0x337, 0x737, 0x377, 0x000];

export const stColor = (v) => v & 0x777;
const MEM = 0x200000;                          // the 2 MiB ST the oracle runs

// EVIDENCE: motus.show [PROVEN]
export class Machine {
  constructor(music, data) {
    this.music = music; this.data = data;
    this.mem = new Uint8Array(MEM);
    // what the demo reads at $0..$7f and $dfc without writing it: the ROM's reset vectors, TOS's
    // exception vectors (OBSERVED: lowmem-data.js); the VBL vector $70 is written per handler
    for (const [a, bytes] of LOWMEM) this.mem.set(bytes, a);
    this.mem.fill(0, 0x70, 0x74);
    this.palette = new Uint16Array(16); this.palette.set(TOS_PALETTE);
    // init_demo: memBase+65536 rounded down to 64 KiB. OBSERVED: the video base the demo
    // writes is $d0000 / $e0000 (work/oracle/trace-video.sh).
    this.screen1 = 0xd0000; this.screen2 = 0xe0000;
    this.screenpointer = this.screen1; this.screenpointer2 = this.screen2;
    // the screen TOS hands over: blank, with its text cursor (an 8x8 block in colour 15) at
    // the top left — the block the first part fades out. OBSERVED in the oracle from VBL 249.
    // Where TOS keeps it is not observed; it is placed past every buffer the demo uses.
    this.tosScreen = 0x1f8000;
    for (let r = 0; r < 8; r++) for (const b of [0, 2, 4, 6]) this.mem[this.tosScreen + r * 160 + b] = 0xff;
    this.baseReg = this.tosScreen; this.latched = this.tosScreen;
    this.syncByte = 0; this.vbl = ANCHOR_VBL - 1;
    this.vblHandler = null;
    this.drawMOn = true; this.letter_m_pointer = 0;
    this.tuneSync = new Map();                // frame -> the tune's last write in that frame
    for (const w of music.syncWrites) if (w.fromTune) this.tuneSync.set(w.frame, w.value);
  }
  // $ffff8201/03: the shifter reloads its counter from the base register at the next frame
  setBase(addr) { this.baseReg = addr; }
  // jsr musicPlayer+8: the sound itself is the extracted write stream; what the demo can see
  // of the tick is the sync byte the tune writes
  musicTick() { const v = this.tuneSync.get(this.vbl - ANCHOR_VBL); if (v !== undefined) this.syncByte = v; }
  // jsr cranker: depack a packed blob of out.tos (by label) to addr
  crank(name, addr) { return crank(this.data.u8(name), 0, this.mem, addr); }
  // drawM (smfx_motus.s; horsplit.s's copyM calls it too): the M of MOTUS into screenpointer2,
  // 135 rows of 40 bytes, then `move.w #$4e75,drawM` (init_smfx_motus writes the nop back)
  drawM() {
    if (!this.drawMOn) return;
    let a0 = this.letter_m_pointer; let a1 = this.screenpointer2 + 33 * 160 + 40;
    for (let y = 0; y < 135; y++) { this.mem.copyWithin(a1, a0, a0 + 40); a0 += 40; a1 += 160; }
    this.drawMOn = false;
  }
  swapscreens() { [this.screenpointer, this.screenpointer2] = [this.screenpointer2, this.screenpointer]; }
  // 68000 memory, big-endian
  rw(a) { return (this.mem[a] << 24 >> 16) | this.mem[a + 1]; }
  ww(a, v) { this.mem[a] = v >> 8; this.mem[a + 1] = v; }
  rl(a) { return (this.mem[a] << 24) | (this.mem[a + 1] << 16) | (this.mem[a + 2] << 8) | this.mem[a + 3]; }
  wl(a, v) { this.mem[a] = v >>> 24; this.mem[a + 1] = v >> 16; this.mem[a + 2] = v >> 8; this.mem[a + 3] = v; }
  // a CPU read of a palette register: 3 bits a channel, the unused bits are the bus's. What
  // they held is OBSERVED per read (palette-timing.js PALETTE_READS); without an entry they are 0.
  // `value`: what the register holds when the read happens, if a raster write changed it since
  // the VBL (the caller knows its timers); default the handler's palette.
  readColor(k, value = this.palette[k]) {
    const n = this.readCount[k]++; const v = value & 0x777;
    const o = this.readOverrides?.get(`${k}:${n}`);
    if (this.readLog) this.readLog.push([k, n, v]);
    return o ?? v;
  }
  setPalette(words) { for (let i = 0; i < 16; i++) this.palette[i] = words[i]; }
  // The MAIN LINE writing the screen on display: a byte written after the beam fetched it shows
  // its old contents this frame. raceBegin() keeps the displayed screen; raceEnd(timeOf) asks,
  // per 16-pixel block that changed, the cycle (since this VBL) each of its bytes was written —
  // timeOf(row, block, byte), null if not known — and keeps the old bytes the beam had read.
  // Bitmap row y is shown on line 63 + y; the oracle (Hatari) turns a line of screen memory into
  // pixels once, just after the line ends: a write before cycle 63 * 512 + 544 + 512y shows.
  // OBSERVED fit: every cut-off from 528 to 560 leaves frames 4790..6633 identical (the three race
  // frames 5127, 5129, 5877 included); 520 and 600 leave a few pixels, 376 many.
  raceBegin() { this.raceSnap = this.mem.slice(this.latched, this.latched + 276 * 160); }
  raceEnd(timeOf) {
    const snap = this.raceSnap; if (!snap) return; this.raceSnap = null; const base = this.latched;
    for (let y = 0; y < 276; y++) {
      let row = null;
      for (let b = 0; b < 20; b++) {
        const o = y * 160 + b * 8; let same = true;
        for (let i = 0; i < 8; i++) if (this.mem[base + o + i] !== snap[o + i]) { same = false; break; }
        if (same) continue;
        for (let i = 0; i < 8; i++) {
          const t = timeOf(y, b, i); if (t === null || t <= (63 + y) * 512 + 544) continue;
          row ??= this.raceRows?.get(TOP_NORMAL + y) ?? this.mem.slice(base + y * 160, base + y * 160 + 160);
          row[b * 8 + i] = snap[o + i];
        }
      }
      if (row) (this.raceRows ??= new Map()).set(TOP_NORMAL + y, row);
    }
  }
  // A palette write by the MAIN LINE (which runs while the frame is scanned out): it lands
  // where the beam is. Default: after this frame. VBL handlers write this.palette directly
  // (they run before the first visible line).
  later(fn, line = Infinity, cyc = 0) {
    if (line === Infinity) this.frame.at(H, fn); else this.frame.writeAtCycle(line, cyc, fn);
  }
}

// clearMem (motus.s): the first 200 lines of both screens
// ... from the main line at cycle `cyc` of a frame in which one of them is on display: per line
// both screens' 160 bytes, 8 bytes of each in turn, move.l of 12 cycles (68000 timings;
// HYPOTHESIS: interrupts not counted, the start cycle from the hand-off at VBL 6900 — the frames
// gate it)
function clearMemRaced(m, cyc) {
  m.raceBegin();
  clearMem(m);
  m.raceEnd((y, b, i) => cyc + 52 + y * 970 + b * 48 + (m.latched === m.screen2 ? 24 : 0) + (i < 4 ? 12 : 24));
}
function clearMem(m) { m.mem.fill(0, m.screen1, m.screen1 + 32000); m.mem.fill(0, m.screen2, m.screen2 + 32000); }

export class Show {
  constructor(music, data, { sabotage = '' } = {}) {
    this.m = new Machine(music, data);
    this.sabotage = sabotage;
    this.frameNo = -1;
    this.trail = [];                           // [label, vbl] as the script reached them
    this.doBlack = 0;                          // motus.s's doBlack, for resetVBL
    this.main = this.script();
  }

  // run one VBL and return its picture (Uint16Array of ST colours, 416 x 276)
  step() {
    const m = this.m;
    m.vbl++; this.frameNo++;
    m.latched = m.baseReg;
    const frame = new Frame();
    frame.borders = 'closed';
    m.frame = frame; this.lastFrame = frame;
    // every palette write is counted per register; the VBL handler's land before the frame
    // unless palette-timing.js says the original's came later
    m.readCount = new Array(16).fill(0); m.readLog = this.paletteLog ? [] : null;
    m.readOverrides = new Map((PALETTE_READS[this.frameNo] ?? []).map(([k, n, v]) => [`${k}:${n}`, v]));
    const real = m.palette; const P0 = Uint16Array.from(real); const hw = [];
    m.palette = tappedPalette(real, (k, v) => { hw.push([k, v]); real[k] = v; });
    if (m.vblHandler) m.vblHandler(frame);
    m.palette = real;
    const moved = new Map((PALETTE_TIMING[this.frameNo] ?? []).map(([k, n, row, x]) => [`${k}:${n}`, [row, x ?? -Infinity]]));
    const count = new Array(16).fill(0); const log = this.paletteLog ? [] : null;
    real.set(P0);
    for (const [k, v] of hw) {
      const n = count[k]++; const to = moved.get(`${k}:${n}`);
      if (log) log.push([k, n, v, -1, -Infinity]);
      if (to) frame.write(to[0], to[1], (p) => { p[k] = v; }); else real[k] = v;
    }
    // the main line runs while the frame is scanned out: its direct palette writes take effect
    // at once for its own reads, and are placed after the frame (or where palette-timing.js
    // says the original's landed) for the picture
    const P1 = Uint16Array.from(real); const mw = [];
    m.palette = tappedPalette(real, (k, v) => { mw.push([k, v]); real[k] = v; });
    this.main.next();
    m.palette = real;
    real.set(P1);
    for (const [k, v] of mw) frame.at(H, (p) => { p[k] = v; });
    const tap = (k, v, row, x) => {
      const n = count[k]++;
      if (log) log.push([k, n, v, row, x]);
      return moved.get(`${k}:${n}`) ?? true;
    };
    const pic = this.picture(frame, tap);
    if (log) { this.paletteLog.set(this.frameNo, log); this.readLogs.set(this.frameNo, m.readLog); }
    return pic;
  }

  // the main line waits for VBL v (it is then running inside frame v)
  *until(v) { while (this.m.vbl < v) yield; }
  // a label the original's run reached (timeline-data.js): the port must reach it in the same
  // frame, or its own VBL counting is wrong. Init spans (CPU time) are waited out with until.
  reach(label, nth = 0) {
    const t = at(label, nth);
    this.trail.push([label, this.m.vbl]);
    if (t && t.vbl !== this.m.vbl) throw new Error(`timeline: ${label} reached at VBL ${this.m.vbl}, the original at ${t.vbl}`);
  }
  // a part's main loop: `move.w #0,$466 / wait / subq.w #1,effect_vbl_counter / blt` — one
  // count per VBL the loop sees. When the VBL handler overruns a frame the loop sees fewer, so
  // where the loop actually ended is taken from the timeline (the next label's VBL).
  *countVbls(n) { for (;;) { yield; if (--n < 0) return; } }

  // motus.s, from motus_demo on
  *script() {
    const m = this.m;
    this.reach('motus_demo');
    // the SNDH init runs in the main line; musicVbl is installed after it (its first run is
    // at VBL 254: installed in frame 253)
    yield* this.until(at('musicVbl').vbl - 1);
    m.vblHandler = () => m.musicTick();                                  // musicVbl
    yield* this.until(at('init_tos_start').vbl);

    // 0 TOS INIT
    const tos = new TosStart(m, { sabotage: this.sabotage });
    this.reach('init_tos_start');
    tos.init();
    while (!tos.cont) yield;                                             // .tt: tst.w .cont
    m.vblHandler = (f) => tos.wvbl2(f);
    this.reach('tos_start_mainloop');
    yield* this.countVbls(480);                                          // TOS_START_EFFECT_FRAMES
    yield* this.resetVBL();
    yield* this.until(at('init_lifeline').vbl);                          // clearMem: ~1.3 frames of CPU

    // 1 LIFELINE
    const life = new Lifeline(m, { sabotage: this.sabotage });
    this.reach('init_lifeline');
    yield* this.until(at('lifeline_mainloop').vbl);                      // the depacking: CPU time
    life.init();
    this.reach('lifeline_mainloop');
    // the loop's end is OBSERVED, not counted (its handler overruns frames). resetVBL then waits
    // one VBL and clearMem runs ~1.25 frames (64,000 bytes, move.l), so init_title at VBL 1770
    // (cycle 55,108) puts the loop's exit at 1768 — as tos_start's at 778 before init_lifeline
    // at 780. One frame later would run lifeline_vbl once more and swap the screens' roles.
    yield* this.until(at('init_title').vbl - 2);
    yield* this.resetVBL();
    yield* this.until(at('init_title').vbl);

    // 2a MOTUS (no resetVBL before the next part: the title's handlers stay until smfx's init)
    const title = new Title(m, { sabotage: this.sabotage });
    this.reach('init_title');
    title.initStart();
    yield* this.until(at('title_mainloop').vbl);                         // the depacking + copyMotus: CPU time
    title.initEnd();
    this.reach('title_mainloop');
    // title_mainloop does not clear $466 before waiting: the VBL that began this frame counts
    for (let n = 180; --n >= 0;) yield;                                  // HORSPLIT_MOTUS_EFFECT_FRAMES

    // 2b SMFX
    const smfx = new SmfxLogo(m, { sabotage: this.sabotage });
    this.reach('init_smfx_motus');
    smfx.initStart();
    yield* this.until(at('smfx_motus_mainloop').vbl);
    smfx.initEnd();
    this.reach('smfx_motus_mainloop');
    // the loop clears both screens each pass once the fade is done, which takes more than a
    // frame: it misses VBLs, so its end is the timeline's
    while (m.vbl < at('init_diagvhs').vbl - 1) { yield; smfx.mainPass(); }
    yield;

    // 3 VHS / DIAG (smfx's handler keeps running through init_diagvhs's depacking)
    const diag = new DiagVhs(m, { sabotage: this.sabotage });
    this.reach('init_diagvhs');
    // its palette writes (colours 9, 15, 8) come after the depacking: OBSERVED at VBL 2210,
    // line 85, cycles 272/288/304 (trace-video.sh 2199 3830 diag); the screen shows colour 0 only
    yield* this.until(2210);
    m.later((p) => { p[9] = 0x000; }, 85, 272); m.later((p) => { p[15] = 0x666; }, 85, 288); m.later((p) => { p[8] = 0x111; }, 85, 304);
    yield* this.until(at('diagvhs_mainloop').vbl - 1);
    diag.init();                                                         // ends installing diag_vbl, then waits a VBL
    yield;
    this.reach('diagvhs_mainloop');
    yield;                                                               // its first count (the init reset $466)
    // init_sineflower runs in the main loop's first pass (many frames of CPU); diag_vbl first
    // uses what it builds ~280 VBLs later
    diag.initSineflower();
    this.diag = diag;
    yield* this.until(at('init_after_flower').vbl);
    this.reach('init_after_flower');

    // 4 BE PRODUCTIVE: doMymStuff runs first (27 frames of CPU, sineflower_vbl still running);
    // after_flower_vbl is installed in frame 3846 (OBSERVED: trace-pc.sh, its first run is 3847)
    const flower = new AfterFlower(m, { sabotage: this.sabotage });
    flower.initStart();
    yield* this.until(3846);
    flower.init();
    yield* this.until(at('after_flower_mainloop').vbl);
    this.reach('after_flower_mainloop');
    yield;
    // the main loop's first pass: precalc_voxel (the next part's tables), dumpMymFrames (the
    // tune into a register buffer: the sound is the traced writes), scrumbMem
    const voxel = new Voxel(m, flower, { sabotage: this.sabotage });
    voxel.precalc();
    // precalc_voxel runs until 3893, dumpMymFrames until 4148; scrumbMem then puts the
    // underline image below row 200 (OBSERVED: trace-pc.sh scrumb) — after part 4's bars,
    // which reach row 201, are drawn
    yield* this.until(4148);
    flower.scrumbMem();
    this.flower = flower;
    yield* this.until(at('init_voxel').vbl);

    // 5a C2P VOXEL: rendered in the main line, one effect frame per 2 VBLs; the next VBL
    // handler interrupts each render before its c2p (OBSERVED, trace-pc.sh voxelpace)
    this.reach('init_voxel');
    voxel.init();
    this.voxel = voxel;
    for (;;) {
      while (voxel.s.c466 < 2) yield;                                    // .mainloop: until $466 = 2
      voxel.s.c466 = 0;
      const rendered = voxel.preHalf();
      if (rendered) yield;                                               // a still-buffer pass fits in its frame (trace: 5041)
      if (voxel.postHalf(rendered)) break;
    }
    yield* this.until(at('init_plasma').vbl);

    // 5b C2P PLASMA: its init depacks and builds tables for 35 frames (the voxel's handler
    // keeps running); plasma_vbl is installed in 5076 (OBSERVED: its first run is 5077)
    this.reach('init_plasma');
    const plasma = new Plasma(m, voxel, { sabotage: this.sabotage });
    plasma.initStart();
    yield* this.until(5076);
    plasma.init();
    this.plasma = plasma;
    for (let k = 0; ; k++) {
      while (plasma.s.c466 < 2) yield;
      plasma.s.c466 = 0;
      const rest = plasma.firstHalf();
      const delay = Number(PACING.plasma.delays[k]);                    // OBSERVED: VBLs until its base write
      if (delay > 0) yield;
      rest();
      for (let d = 1; d < delay; d++) yield;
      if (plasma.endPass()) break;
    }
    yield* this.until(at('init_rotozoom').vbl);

    // 5c C2P ROTOZOOM: its init runs 46 frames under plasma_vbl; it installs rotozoom_vbl after
    // one VBL's wait (OBSERVED: first run 5985), then renders from 5986
    this.reach('init_rotozoom');
    const roto = new Rotozoom(m, { sabotage: this.sabotage });
    roto.init();
    yield* this.until(5984);
    roto.start();
    this.roto = roto;
    const RP = PACING.rotozoom;
    for (let k = 0; ; k++) {
      while (roto.s.c466 < 2) yield;
      roto.s.c466 = 0;
      const rest = roto.firstHalf();
      const delay = Number(RP.delays[k]);                               // OBSERVED: VBLs until its base write
      const mark = (roto.barsPhase ? RP.marks.bars : RP.marks.draw)[k];  // OBSERVED: [VBLs, cycle] of its last routine
      const dv = mark ? mark[0] : delay;
      for (let d = 0; d < dv; d++) yield;
      rest(mark ? mark[1] : RP.writeCycles[k]);
      for (let d = dv; d < delay; d++) yield;
      if (roto.endPass()) break;
    }

    // init_rotozoom's .next: precalcChecker in the main line (OBSERVED, trace-pc checkerin: from
    // VBL 6885 to 6899), the wait for fadeTransitionOff = 0 (already), one VBL, clearMem — from
    // cycle 6912 of VBL 6900, racing the beam (all of it done before the beam in 6901)
    const checker = new Checker(m, { sabotage: this.sabotage });
    yield* checker.precalc((v) => this.until(v));
    while (roto.s.fadeOff !== 0) yield;
    yield;
    clearMemRaced(m, 6912);
    yield* this.until(at('init_checker').vbl);

    // 6a CHECKER: init_checker waits one VBL and installs checker_vbl (OBSERVED: first run 6903)
    this.reach('init_checker');
    yield;
    checker.install();
    this.checker = checker;
    const deadlines = new Deadlines(m, { sabotage: this.sabotage });
    checker.deadlines = deadlines;
    // checker_mainloop: after each VBL, init_deadline_pointers and precalcAnim (once each; their
    // CPU time spans frames under checker_vbl, but nothing shows them until the zoom at the end)
    for (;;) {
      yield;
      deadlines.initPointers();
      deadlines.precalcAnim();
      if (checker.s.effect < 0) break;
    }
    yield* this.until(at('init_deadlines').vbl);

    // 6b DEADLINES: deadlines_vbl from 8239, smfx_crushes from 8300, omg from 8391 (each stage
    // installs the next); its main loop runs precalc_envmap (part 7's) from its first pass
    this.reach('init_deadlines');
    const envmap = new Envmap(m, { sabotage: this.sabotage });
    deadlines.init(envmap);
    this.deadlines = deadlines;
    for (;;) {
      yield;
      envmap.precalc();
      if (deadlines.s.effect < 0) break;
    }
    yield* this.until(at('init_envmap').vbl);

    // 7 ENVMAP: rendered in the main line, the base written once $466 reaches 2
    this.reach('init_envmap');
    envmap.init();
    this.envmap = envmap;
    const EP = PACING.envmap;
    for (let k = 0; ; k++) {
      const start = m.vbl;
      if (!envmap.render()) break;
      // OBSERVED: the base write 2 VBLs after the pass began (twice 3: the render ran long)
      const delay = k < EP.iterations ? Number(EP.delays[k]) : 2;
      yield;
      envmap.finish();
      while (m.vbl < start + delay) yield;
      envmap.s.c466 = 0;
      if (envmap.endPass()) break;
    }
    // .herpherp: the out stage, a VBL at a time until effect_vbl_counter runs out
    for (;;) {
      while (envmap.s.c466 === 0) yield;
      envmap.s.c466 = 0;
      if (--envmap.s.effect < 0) break;
    }
    yield* this.until(at('init_greetings').vbl);

    // 8 GREETINGS TUNNEL: init_greetings never returns until its effect_vbl_counter (1210, set
    // by motus.s) runs out; its steps at their traced VBLs (trace-pc greetin)
    this.reach('init_greetings');
    const greet = new Greetings(m, envmap, { sabotage: this.sabotage });
    this.greetings = greet;
    greet.init1();
    yield* this.until(10024); greet.init2();
    yield* this.until(10030); greet.init3();
    // .effect: precalcLocal (tapetext's pointers and div tables; OBSERVED from 10031), then wait
    const tape = new Tapetext(m, { sabotage: this.sabotage });
    yield* this.until(10031); tape.precalcLocal();
    while (greet.s.effect >= 0) yield;
    this.doBlack = -1;
    yield* this.resetVBL();
    yield* this.until(at('init_tapetext').vbl);

    // 9a TAPE TEXT: init (depacks, tables) then 25 x wait_for_vbl under resetVBL's handler;
    // tapetext_vbl installed in 11226 (OBSERVED, trace-pc tapein)
    this.reach('init_tapetext');
    tape.init();
    this.tapetext = tape;
    yield* this.until(11226);
    tape.install();
    const TP = PACING.tapetext;
    for (let k = 0; k < TP.iterations; k++) {
      const start = TP.startVbls[k];
      while (m.vbl < start) yield;
      tape.render();
      yield;
      tape.finish();
      while (m.vbl < start + Number(TP.delays[k])) yield;
      if (tape.endPass()) break;
    }
    yield* this.until(at('init_tapelint2').vbl);

    // 9b TAPE LINT: its init's steps and the main loop's first pass at their traced VBLs
    // (trace-pc lintin); then everything is in tapeline2_vbl until effect_vbl_counter runs out
    this.reach('init_tapelint2');
    const lint = new Tapelint(m, tape, { sabotage: this.sabotage });
    this.tapelint = lint;
    lint.init();
    yield; lint.init2();                                               // after wait_for_vbl
    yield* this.until(11349); lint.init3();
    yield* this.until(11385); lint.init4();
    yield* this.until(11388);
    {
      const F = 313 * 512; const sp = m.screenpointer; const sp2 = m.screenpointer2;
      lint.mainCall(sp2 + 15 * 160, 7072, F - 7072 + 25668);
      yield; lint.mainCall(sp + 15 * 160, 25668, F - 25668 + 42464);
      yield;
      const sp3 = m.screenpointer; const sp4 = m.screenpointer2; const fp = lint.s.framePointer;
      lint.mainCall(sp4 + 15 * 160, 42464, F - 42464 + 58688);
      yield; lint.s.framePointer = fp; lint.mainCall(sp3 + 15 * 160, 58688, F - 42464 + 58688);
    }
    // .skip: the music's dump, then preshiftTape (OBSERVED: entered at VBL 11847)
    yield* this.until(11847); tape.preshiftTape();
    while (lint.s.effect >= 0) yield;
    // .nextScene: tapelint3_vbl, TAPELINT_MOVEOUT_FRAMES (84) counted by it and by the main line
    m.vblHandler = (f) => lint.vbl3(f);
    lint.s.effect = 84;
    for (;;) { const c = lint.s.c466; yield; while (lint.s.c466 === c) yield; if (--lint.s.effect < 0) break; }
    this.doBlack = -1;
    yield* this.resetVBL({ ym: true, raced: true });
    yield* this.until(at('init_lens').vbl);                            // clearMem: ~1.25 frames

    // 10 LENS (trace-pc lensin): init and depacks 12095..12123, the scroll-in from 12124 (its
    // handler installed in 12123), the lens precalc in the main line meanwhile, the lens from
    // 12265, lens_out_vbl from 12699
    this.reach('init_lens');
    const lens = new Lens(m, { sabotage: this.sabotage });
    this.lens = lens;
    lens.init();
    yield* this.until(12123);
    lens.installScroll();
    lens.precalc();
    // .xx waits for the scroll-in's end, but the precalc itself runs until 12264 (OBSERVED)
    yield* this.until(12264);
    while (lens.s.times >= 0) yield;
    lens.startLens();
    for (;;) {
      yield;
      m.later((p) => { p[0] = 0; });                                   // the main loop's move.w #0,$ffff8240
      if (lens.s.effectDone !== 0) break;
    }
    lens.startOut();
    // .waiters: init_tunnel_pointers / precalc_tunnel1 each VBL until _times < 0; lensFadeActive
    // set in 12760, before the wait_for_vbl after which precalc_tunnel2 runs (OBSERVED: 12761)
    const tunnel = new Tunnel(m, { sabotage: this.sabotage });
    yield; tunnel.pointers(); tunnel.precalc1();                       // 12699
    yield* this.until(12760);
    lens.s.fadeActive = -1;
    yield; tunnel.precalc2();
    while (lens.s.fadeOutDone !== 0) yield;
    for (const scr of [m.screenpointer, m.screenpointer2]) m.mem.fill(0, scr, scr + 32000);
    yield* this.until(at('init_tunnel').vbl);

    // 11 TUNNEL: tunnel_vbl from 12826, a pass each time $466 reaches 3
    this.reach('init_tunnel');
    tunnel.init();
    this.tunnel = tunnel;
    // a pass at each traced start (OBSERVED: pacing-data.js tunnel; 3 VBLs apart, or 4)
    const TU = PACING.tunnel;
    for (let k = 0; k < TU.iterations; k++) {
      while (m.vbl < TU.startVbls[k]) yield;
      tunnel.s.c466 = 0;
      tunnel.pass();
      if (tunnel.clearPending) {                                       // raced over two frames
        const heads = Tunnel.clearHeads(TU.startCycles[k] + 476);      // OBSERVED: tunnelSequence -> .cl
        m.raceBegin(); m.raceEnd(tunnel.clearStage(0, heads));
        yield;
        m.raceBegin(); m.raceEnd(tunnel.clearStage(1, heads));
        tunnel.clearPending = null;
      }
    }
    while (tunnel.s.c466 < 3) yield;
    tunnel.s.c466 = 0;
    tunnel.pass();                                                     // effect_vbl_counter < 0: out
    yield;
    clearMemRaced(m, 6912);
    yield* this.until(at('init_polygons').vbl);

    // 12 POLYGONS: tunnel_vbl runs on through the first crank; diagTrans from 14185, the rest of
    // the precalc under it (memory only), polygon_vbl from 14378 (OBSERVED: trace-pc polyin)
    this.reach('init_polygons');
    const poly = new Polygons(m, { sabotage: this.sabotage });
    this.polygons = poly;
    poly.init1();
    yield* this.until(14184);
    m.setBase(m.screen1); poly.installDiag();
    poly.init2();
    yield* this.until(14371);
    poly.s.effectcount = 0; poly.s.vblcount = 0;
    yield* this.until(14377);
    m.later((p) => { for (let i = 1; i < 16; i++) p[i] = 0x777; }, 3, 416);
    poly.install();
    // a pass at each traced start, its base write as many VBLs later (OBSERVED: pacing-data.js)
    const PP = PACING.polygons;
    for (let k = 0; k < PP.iterations; k++) {
      while (m.vbl < PP.startVbls[k]) yield;
      poly.s.c466 = 0;
      poly.pass();
      while (m.vbl < PP.startVbls[k] + Number(PP.delays[k])) yield;
      poly.endPass();
    }
    yield* this.until(at('init_outtro').vbl);

    // 13 OUTTRO: polygon_vbl runs on through the two cranks, heartFade_vbl from 16343 (its
    // precalc under it), heartMove_vbl when the fade is in; when the heart is gone (heartDone)
    // clearMem, raced over two frames, outtro_vbl from 16604, the font in 16606; from 16614 the
    // main line writes the base, forever (OBSERVED: trace-pc outtroin, outtrocl, outtrox)
    this.reach('init_outtro');
    const out = new Outtro(m, { sabotage: this.sabotage });
    this.outtro = out;
    out.init1();
    yield* this.until(16342);
    out.installFade();
    out.init2();
    yield* this.until(16602);
    if (out.s.heartDone === 0) throw new Error('outtro: clearMem at 16602 but the heart is not done');
    m.raceBegin(); m.raceEnd(out.clearStage(0));
    yield;
    m.raceBegin(); m.raceEnd(out.clearStage(1));
    out.installOuttro();
    yield* this.until(16606);
    out.initFont();
    yield* this.until(16614);
    for (;;) { out.mainLine(); yield; }
  }

  // resetVBL (motus.s): install .vblWait, wait one VBL, clearMem. The handler starts the stable
  // curtain, blacks the palette (doBlack = 0: the curtain colour 0 too) or whitens it (doBlack
  // set: all $777 but colour 0, the curtain $777), runs the music and shows screen2. resetVBLYM
  // (ym: true) is the same but leaves the base to its main line, after clearMem.
  *resetVBL({ ym = false, raced = false } = {}) {
    const m = this.m;
    m.vblHandler = (frame) => {
      frame.borders = 'closed';
      frame.at(TOP_NORMAL + 1, (p) => { p[0] = m.curtainCol; }); frame.at(TOP_NORMAL + 200, (p) => { p[0] = 0; });
      if (this.doBlack === 0) { m.palette.fill(0); m.curtainCol = 0; }
      else { m.palette.fill(0x777); m.palette[0] = 0; m.curtainCol = 0x777; }
      m.musicTick();
      if (!ym) m.setBase(m.screen2);
    };
    yield;
    if (raced) clearMemRaced(m, 6912); else clearMem(m);
    if (ym) m.setBase(m.screen2);
  }

  picture(frame, tap = null) {
    const m = this.m; const base = m.latched;
    if (frame.borders === 'open') for (let y = 0; y < H; y++) frame.rows[y] = { bytes: m.mem, offset: base + y * 160 };
    // bottom border opened (line 262): the bitmap runs on to line 309, the capture's last row
    else if (frame.borders === 'bottom') for (let y = 0; TOP_NORMAL + y < H; y++) frame.rows[TOP_NORMAL + y] = { bytes: m.mem, offset: base + y * 160 };
    else for (let y = 0; y < 200; y++) frame.rows[TOP_NORMAL + y] = { bytes: m.mem, offset: base + y * 160 };
    // rows the beam had shown before the main line rewrote them (m.raceRows: capture row -> old bytes)
    if (m.raceRows) { for (const [y, bytes] of m.raceRows) if (frame.rows[y]) frame.rows[y] = { bytes, offset: 0 }; m.raceRows = null; }
    return compose(frame, m.palette, tap);
  }
}
