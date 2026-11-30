// ym2149.js — a YM2149 (the Atari ST's sound chip), driven by timed register writes.
//
// The chip as programmed: three square-wave tone generators (12-bit periods), one noise
// generator (5-bit period, 17-bit LFSR), a mixer (register 7), 4-bit volumes or the shared
// 32-step envelope (16-bit period, shapes 0-15), and the YM2149's logarithmic output levels.
// Stepping follows the well-known model of the AY/YM family (as in ayumi, Peter Sovietov,
// MIT): the generators advance once per 8 master clocks; a tone flips every `period` steps
// (f = clock / 16 / period); the envelope takes one of its 32 steps every `period` steps
// (one cycle = clock / 256 / period); the noise LFSR advances every 2*period steps.
//
// The master clock on a PAL ST is the CPU clock / 4 (2,005,312 Hz). Mixing: the three
// channel levels are summed linearly. The real ST sums the three outputs through one
// resistor network, which is not linear; Hatari models that with a measured table. So the
// port's sound is a MODEL of the chip, not a measurement: work/verify/music-vs-oracle.mjs
// says how close it is to Hatari's own output.
//
// Pure code: no Web Audio, so it runs in an AudioWorklet and in Node.

// YM2149 output level per 5-bit amplitude (envelope steps; a 4-bit volume v uses 2v+1).
// Normalised measured DAC levels as published with ayumi.
export const YM_DAC = [
  0.0, 0.0, 0.00465400167849, 0.00772106507973, 0.0109559777218, 0.0139620050355,
  0.0169985503929, 0.0200198367285, 0.024368657969, 0.029694056611, 0.0350652323186,
  0.0403906309606, 0.0485389486534, 0.0583352407111, 0.0680552376593, 0.0777752346075,
  0.0925154497597, 0.111085679408, 0.129747463188, 0.148485542077, 0.17666895552,
  0.211551079576, 0.246387426566, 0.281101701381, 0.333730067903, 0.400427252613,
  0.467383840696, 0.53443198291, 0.635172045472, 0.75800717174, 0.879926756695, 1.0,
];

// The 16 envelope shapes as (start, direction, then hold|alternate|continue) — expressed
// as the two 32-step segments the generator plays: segment 0, then segment 1 repeating.
// 'u' ramps 0..31, 'd' 31..0, 'h' holds 31, 'l' holds 0.
const SHAPES = [
  'dl', 'dl', 'dl', 'dl', 'ul', 'ul', 'ul', 'ul',
  'dd', 'dl', 'du', 'dh', 'uu', 'uh', 'ud', 'ul',
];

// EVIDENCE: motus.show [PROVEN]
export class YM2149 {
  constructor(clockHz = 2005312) {
    this.clock = clockHz;
    this.reg = new Uint8Array(16);
    this.tone = [{ c: 0, out: 0 }, { c: 0, out: 0 }, { c: 0, out: 0 }];
    this.noise = { c: 0, lfsr: 1, out: 0 };
    this.env = { c: 0, seg: 0, step: 0, shape: 'dl' };
  }

  tonePeriod(ch) { const p = this.reg[ch * 2] | ((this.reg[ch * 2 + 1] & 15) << 8); return p || 1; }
  noisePeriod() { return (this.reg[6] & 31) || 1; }
  envPeriod() { return (this.reg[11] | (this.reg[12] << 8)) || 1; }

  write(r, v) {
    r &= 15;
    this.reg[r] = v;
    if (r === 13) {                    // writing the shape restarts the envelope
      this.env.shape = SHAPES[v & 15]; this.env.seg = 0; this.env.step = 0; this.env.c = 0;
    }
  }

  envLevel() {
    const e = this.env; const k = e.shape[e.seg];
    return k === 'u' ? e.step : k === 'd' ? 31 - e.step : k === 'h' ? 31 : 0;
  }

  // advance one generator step (8 master clocks)
  step() {
    for (let ch = 0; ch < 3; ch++) {
      const t = this.tone[ch];
      if (++t.c >= this.tonePeriod(ch)) { t.c = 0; t.out ^= 1; }
    }
    const n = this.noise;
    if (++n.c >= this.noisePeriod() * 2) {
      n.c = 0;
      const bit = (n.lfsr ^ (n.lfsr >> 3)) & 1;
      n.lfsr = (n.lfsr >> 1) | (bit << 16);
      n.out = n.lfsr & 1;
    }
    const e = this.env;
    if (++e.c >= this.envPeriod()) {
      e.c = 0;
      if (++e.step > 31) { e.step = 0; e.seg = 1; }
    }
  }

  // the summed output level now, 0..3
  level() {
    const mix = this.reg[7]; let sum = 0; const env = this.envLevel();
    for (let ch = 0; ch < 3; ch++) {
      const toneOn = !((mix >> ch) & 1); const noiseOn = !((mix >> (ch + 3)) & 1);
      const gate = (toneOn ? this.tone[ch].out : 1) & (noiseOn ? this.noise.out : 1);
      const v = this.reg[8 + ch];
      const amp = v & 16 ? env : ((v & 15) << 1) + 1;
      sum += gate ? YM_DAC[amp] : 0;
    }
    return sum;
  }
}

// Plays the extracted write stream (work/tools/extract-music.mjs, music.bin.z after inflate).
// render() fills a Float32Array at `sampleRate`, applying each write at its exact CPU cycle.
export class WriteStreamPlayer {
  constructor(bytes, sampleRate) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const magic = String.fromCharCode(...bytes.subarray(0, 8));
    if (magic !== 'MOTUSYM2') throw new Error(`music data: bad magic ${magic}`);
    this.anchorVbl = dv.getUint32(8); this.frames = dv.getUint32(12); const n = dv.getUint32(16); this.cpuHz = dv.getUint32(20);
    let o = 24;
    this.frameCycles = new Uint32Array(this.frames);
    for (let f = 0; f < this.frames; f++, o += 4) this.frameCycles[f] = dv.getUint32(o);
    // writes to maxYMiser's sync byte: { frame, cycle, value, fromTune, pc }
    const ns = dv.getUint32(o); o += 4; this.syncWrites = [];
    for (let i = 0; i < ns; i++, o += 11) this.syncWrites.push({ frame: dv.getUint16(o), cycle: (dv.getUint8(o + 2) << 16) | dv.getUint16(o + 3), value: dv.getUint8(o + 5), fromTune: dv.getUint8(o + 6) === 0, pc: dv.getUint32(o + 7) });
    this.frameStart = new Float64Array(this.frames + 1);       // CPU cycle at each frame's start
    for (let f = 0; f < this.frames; f++) this.frameStart[f + 1] = this.frameStart[f] + this.frameCycles[f];
    this.writeAt = new Float64Array(n); this.writeReg = new Uint8Array(n); this.writeVal = new Uint8Array(n);
    for (let i = 0; i < n; i++, o += 7) {
      const f = dv.getUint16(o); const cyc = (dv.getUint8(o + 2) << 16) | dv.getUint16(o + 3);
      this.writeAt[i] = this.frameStart[f] + cyc; this.writeReg[i] = dv.getUint8(o + 5); this.writeVal[i] = dv.getUint8(o + 6);
    }
    this.sampleRate = sampleRate;
    this.ym = new YM2149(this.cpuHz / 4);
    this.seek(0);
  }

  get totalCycles() { return this.frameStart[this.frames]; }
  get seconds() { return this.totalCycles / this.cpuHz; }

  // show frame (fractional) at a given CPU cycle
  frameAtCycle(cyc) {
    let lo = 0; let hi = this.frames;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.frameStart[mid] <= cyc) lo = mid; else hi = mid - 1; }
    return lo + (cyc - this.frameStart[lo]) / (this.frameCycles[lo] || 160256);
  }

  // restart from cycle 0 and fast-forward the chip state to `cyc` (writes only; the
  // generators' phases restart — inaudible)
  seek(cyc) {
    this.ym = new YM2149(this.cpuHz / 4);
    let i = 0;
    while (i < this.writeAt.length && this.writeAt[i] <= cyc) { this.ym.write(this.writeReg[i], this.writeVal[i]); i++; }
    this.next = i; this.cycle = cyc; this.stepAcc = 0;
  }

  render(out) {
    const cpuPerSample = this.cpuHz / this.sampleRate;
    const stepsPerCpu = 1 / 32;            // one generator step per 8 master clocks = 32 CPU cycles
    const ym = this.ym;
    for (let s = 0; s < out.length; s++) {
      const end = this.cycle + cpuPerSample;
      let acc = 0; let taken = 0;
      // walk the sample's span, applying writes at their cycles; average the level over it
      while (true) {
        const nextWrite = this.next < this.writeAt.length ? this.writeAt[this.next] : Infinity;
        const nextStep = this.cycle + (1 - this.stepAcc) * 32;
        const t = Math.min(end, nextWrite, nextStep);
        const span = t - this.cycle;
        acc += ym.level() * span; taken += span;
        this.stepAcc += span * stepsPerCpu; this.cycle = t;
        if (this.stepAcc >= 1 - 1e-9) { this.stepAcc = 0; ym.step(); }
        if (t === nextWrite) { ym.write(this.writeReg[this.next], this.writeVal[this.next]); this.next++; }
        if (t >= end) break;
      }
      out[s] = taken ? acc / taken / 3 : 0;
    }
  }
}
