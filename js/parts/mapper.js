// mapper.js — the affine texture-mapping triangle filler envmap.s and tapetext.s share
// (drawTriangle / drawTriangle2, drawHLine_env / drawHLine2, the div tables): the same code but
// for its tables, tapetext's SMC loop entered two iterations earlier (its textMap gets |width|+2
// displacements), and envmap's yTop/yBot tracking for its canvas clear. Transliterated at
// 68000 register widths (envmap.js has the account of each step).
//   cfg: { texture, divtable, pivot, textMap, canvas, smcExtra, track: {yTop, yBot} | null,
//          sepUV, opt }
// polygon.s adds two forms: drawTriangleEnvmap is this one (smcExtra 4); drawTrianglePoly
// (SEP_UV = 0) takes each point's u, v from the 12 bytes after the face's three pointers —
// swapped in memory with the points as they sort — and runs the OPT_SMC loop (sepUV, opt).

const sw = (v) => (v << 16) >> 16;
const u16 = (v) => v & 0xffff;
const setW = (r, v) => ((r & ~0xffff) | (v & 0xffff)) | 0;
const setB = (r, v) => ((r & ~0xff) | (v & 0xff)) | 0;
const swap = (x) => ((x >>> 16) | (x << 16)) | 0;
const muls = (a, b) => Math.imul(sw(a), sw(b));
// divu.w: quotient low, remainder high; by zero (a trap the system returns from) or on
// overflow the destination is left as it was
export const divu = (d, s) => { s &= 0xffff; if (s === 0) return d; const n = d >>> 0; const q = Math.floor(n / s); if (q > 0xffff) return d; return (((n - q * s) << 16) | q) | 0; };

  // initDivTable_em: 128 x 128 longs, a / b in 16.16 >> 8, and its negation at -a*128 + b
// EVIDENCE: motus.show [PROVEN]
export function initDivTable(m, base) {
  let a0 = base;
    for (let d7 = 0; d7 < 128; d7++) {
      for (let d6 = 0; d6 < 128; d6++) {
        let d5 = (d7 << 8) | 0; d5 = divu(d5, d6);
        let d1 = setW(0, d5);
        d5 = (d5 >>> 16); d5 = (d5 << 8) | 0; d5 = divu(d5, d6);
        d1 = swap(d1); d1 >>= 8; d1 = setW(d1, d1 | d5);
        let off = -d7 | 0; off = (off << 7) | 0; off = setW(off, off | d6); off = (off * 4) | 0;
        m.wl(a0, d1); a0 += 4;
        m.wl(base + off, -d1 | 0);
      }
    }
  }
  // initDivTable_em_pivot: 32767 / k for k = 0..128 at +2k, and its negation at -2k
export function initDivTablePivot(m, a) {
    m.ww(a, 0x7fff);
    for (let k = 1; k <= 128; k++) { const q = u16(divu(0x7fff, k)); m.ww(a + 2 * k, q); m.ww(a - 2 * k, -q); }
  }

  // drawTriangle: a0 -> the face's three point pointers; returns a0 past them
export function drawTriangle(m, cfg, a0) {
    const s = cfg.track ?? { yTop: 0, yBot: 0 }; const rw = (a) => m.rw(a); const rl = (a) => m.rl(a);
    let d0 = 0; let d1 = 0; let d2 = 0; let d3 = 0; let d4 = 0; let d5 = 0; let d7 = 0;
    let d6 = cfg.texture; let a5 = cfg.divtable; const usp = a5;
    let a1 = rl(a0); let a2 = rl(a0 + 4); let a3 = rl(a0 + 8); a0 += 12;
    const uv = a0; const sep = !!cfg.sepUV;
    const swapUV = (i, j) => { if (!sep) return; const t = rl(uv + 4 * i); m.wl(uv + 4 * i, rl(uv + 4 * j)); m.wl(uv + 4 * j, t); };
    if (sw(rw(a2 + 2)) < sw(rw(a1 + 2))) { [a1, a2] = [a2, a1]; swapUV(0, 1); }
    if (sw(rw(a3 + 2)) < sw(rw(a1 + 2))) { [a1, a3] = [a3, a1]; swapUV(0, 2); }
    if (sw(rw(a3 + 2)) < sw(rw(a2 + 2))) { [a2, a3] = [a3, a2]; swapUV(1, 2); }
    // u and v of the sorted points 0..2
    const U = (k) => (sep ? rw(uv + 4 * k) : rw([a1, a2, a3][k] + 4));
    const V = (k) => (sep ? rw(uv + 4 * k + 2) : rw([a1, a2, a3][k] + 6));
    d5 = rw(a3 + 2); if (cfg.track && sw(d5) > sw(s.yBot)) s.yBot = d5;
    d7 = d5; d4 = rw(a1 + 2); if (cfg.track && sw(d4) < sw(s.yTop)) s.yTop = d4;
    d7 = setW(d7, d7 - d4); if (u16(d7) === 0) return a0;
    const y1y3 = u16(d7);
    d2 = rw(a2 + 2); d3 = d2; d2 = setW(d2, d2 - d4); const y1y2 = u16(d2); d5 = setW(d5, d5 - d3); const y2y3 = u16(d5);
    a5 = usp;
    d2 = sw(d2); d2 = (d2 << 7) | 0; d2 = setW(d2, d2 | d7); d2 = (d2 * 4) | 0;
    d2 = rl(a5 + d2); d2 >>= 8;
    d0 = rw(a1); d7 = setW(d7, rw(a3)); d7 = setW(d7, d7 - d0); d7 = muls(d2, d7); d7 >>= 8; d7 = setW(d7, d7 + d0); d7 = setW(d7, d7 - rw(a2));
    if (u16(d7) === 0) d7 = setW(d7, 1);
    d1 = setW(d1, U(0)); d0 = setW(d0, U(2)); d0 = setW(d0, d0 - d1); d0 = setW(d0, d0 + d0); d0 = muls(d2, d0);
    d1 = setW(d1, d1 - U(1)); d1 = setW(d1, sw(d1) >> 7); d1 = swap(d1); d1 = setW(d1, 0); d0 = (d0 + d1) | 0;
    d7 = setW(d7, d7 + d7); d6 = setW(d6, rw(cfg.pivot + sw(d7)));
    d0 = swap(d0); d0 = muls(d6, d0);
    d4 = setW(d4, V(0)); d1 = setW(d1, V(2)); d1 = setW(d1, d1 - d4); d1 = setW(d1, d1 + d1); d1 = muls(d2, d1);
    d4 = setW(d4, d4 - V(1)); d4 = setW(d4, sw(d4) >> 7); d1 = swap(d1); d1 = setW(d1, d1 + d4); d1 = muls(d6, d1); d1 >>= 7;
    if (cfg.opt) { d0 = (d0 + d0) | 0; d1 = swap(d1); }                 // OPT_SMC: add.l d0,d0 / swap d1
    else { d0 = (d0 + d0) | 0; d0 = swap(d0); d5 = setW(d5, 0); }
    d2 = d0; d3 = d1; d4 = 0;
    // .doSMCLoop: textMap's last |width| displacements, from its end backwards
    {
      const n = (Math.abs(sw(d7)) >> 1) + (cfg.smcExtra ?? 0); let at = cfg.textMap + 2 + 127 * 4;
      if (cfg.opt) for (let i = 0; i < n; i++) {
        // move.w d4,off(a4) / move.l d3,d4 / swap d4 / swap d2 / move.b d2,d4 / swap d2 / add.l d0,d2 / add.l d1,d3
        m.ww(at, d4); at -= 4;
        d4 = setB(swap(d3), d2 >>> 16);
        d2 = (d2 + d0) | 0; d3 = (d3 + d1) | 0;
      }
      else for (let i = 0; i < n; i++) {
        m.ww(at, d4); at -= 4;
        d4 = setW(d4, d3); d4 = setB(d4, d2);
        const sum = (d2 >>> 0) + (d0 >>> 0); const X = sum > 0xffffffff ? 1 : 0; d2 = sum | 0;
        d2 = setB(d2, (d2 & 0xff) + (d5 & 0xff) + X);
        d3 = setW(d3, d3 + d1);
      }
    }
    let a6 = cfg.canvas + sw(u16(rw(a1 + 2)) << 7);
    const R = { d0, d1, d2, d3, d4, d5, d6, d7, a1, a2, a3, a4: 0, a5, a6 };
    const H = () => drawHLine(m, cfg, R);
    // the two ways the source indexes the div table (a*128 + b, longs): an x difference
    // `ext.l / asl.l #7 / or.w dy / add.l x2`; a texture difference, already a multiple of 128,
    // `ext.l / or.w dy / add.w x2` (the high word keeps the sign)
    const idxL = (diff, dy) => { let v = sw(diff); v = (v << 7) | 0; v = setW(v, v | dy); return (v * 4) | 0; };
    const idxW = (diff, dy) => ((sw(diff) < 0 ? -65536 : 0) | (((u16(diff) | dy) * 4) & 0xffff)) | 0;
    const div = (base, idx) => rl(base + idx);
    const hi16 = (x) => (u16(x) << 16) | 0;                           // swap; sub.w: x << 16
    const u0 = (u) => hi16(sw(u) >> 7);                                // asr.w #7; swap; sub.w
    if (sw(d7) >= 0) {
      // .middleLeft
      if (y1y2 !== 0) {
        // .first_slice_p1_p2_middle_left
        const x1 = rw(a1); const u1 = U(0); const v1 = V(0);
        const A3 = div(a5, idxW(U(1) - u1, y1y2));
        const A4 = sw(div(a5, idxW(V(1) - v1, y1y2)) >> 8);
        const A1 = div(a5, idxL(rw(a2) - x1, y1y2));
        const A5 = div(a5, idxL(rw(a3) - x1, y1y3));
        Object.assign(R, { d0: y1y2 - 1, d1: hi16(x1), d2: hi16(x1), d4: setW(0, v1 * 2), d5: u0(u1), a1: A1, a3: A3, a4: A4, a5: A5 });
        H();
        // .second_slice_p2_p3_middle_left: the left edge from p2, the right one goes on
        const x2 = rw(a2); const u2 = U(1); const v2 = V(1);
        const B1 = div(usp, idxL(rw(a3) - x2, y2y3));
        const B4 = sw(div(usp, idxW(V(2) - v2, y2y3)) >> 8);
        const B3 = div(usp, idxW(U(2) - u2, y2y3));
        Object.assign(R, { d0: y2y3, d1: hi16(x2), d4: setW(0, v2 * 2), d5: u0(u2), a1: B1, a3: B3, a4: B4 });
        H();
        return a0;
      }
      // .two_top_left: p2 left, p1 right at the top
      const x1 = rw(a1); const x2 = rw(a2); const x3 = rw(a3); const u2 = U(1); const v2 = V(1);
      const A1 = div(a5, idxL(x3 - x2, y2y3));
      const A4 = div(a5, idxW(V(2) - v2, y2y3)) >> 8;
      const A3 = div(a5, idxW(U(2) - u2, y2y3));
      const A5 = div(a5, idxL(x3 - x1, y2y3));
      Object.assign(R, { d0: y2y3 - 1, d1: hi16(x2), d2: hi16(x1), d4: setW(0, v2 * 2), d5: u0(u2), a1: A1, a3: A3, a4: A4, a5: A5 });
      H();
      return a0;
    }
    // .middleRight
    if (y1y2 !== 0) {
      const x1 = rw(a1); const u1 = U(0); const v1 = V(0);
      const A4 = sw(div(a5, idxW(V(2) - v1, y1y3)) >> 8);
      const A3 = div(a5, idxW(U(2) - u1, y1y3));
      const A1 = div(a5, idxL(rw(a3) - x1, y1y3));
      const A5 = div(a5, idxL(rw(a2) - x1, y1y2));
      Object.assign(R, { d0: y1y2 - 1, d1: hi16(x1), d2: hi16(x1), d4: setW(0, v1 * 2), d5: u0(u1), a1: A1, a3: A3, a4: A4, a5: A5 });
      H();
      // .middleRight_sliceTwo: the right edge from p2, the long left one (and its texture) goes on
      const x2 = rw(a2);
      Object.assign(R, { d0: y2y3, d2: hi16(x2), a5: div(usp, idxL(rw(a3) - x2, y2y3)) });
      H();
      return a0;
    }
    // .two_top_right: p1 left, p2 right at the top
    {
      const x1 = rw(a1); const x2 = rw(a2); const x3 = rw(a3); const u1 = U(0); const v1 = V(0);
      const i6 = (sw(setW(0, ((x3 - x1) << 7) | y1y3)) * 4) | 0;     // asl.w #7 / or.w / move.w to a1 / add.l x2
      const A4 = div(a5, idxW(V(2) - v1, y1y3)) >> 8;
      const A3 = div(a5, idxW(U(2) - u1, y1y3));
      Object.assign(R, { d0: y1y3 - 1, d1: hi16(x1), d2: hi16(x2), d4: setW(0, v1 * 2), d5: u0(u1), a1: div(a5, i6), a3: A3, a4: A4, a5: div(a5, idxL(x3 - x2, y1y3)) });
      H();
      return a0;
    }
  }
  // drawHLine_env: d0+1 lines; per line the texture position (d4 v word, d5 u in its high byte)
  // and the edges (d1, d2 16.16), the line drawn right to left by textMap's last instructions
export function drawHLine(m, cfg, R) {
    const mem = m.mem; const tm = cfg.textMap;
    let { d0, d1, d2, d4, d5, a1, a3, a4, a5 } = R; let d7 = R.a6; let d6 = R.d6;
    for (let n = sw(d0); n >= 0; n--) {
      d6 = setW(d6, d4); d5 = swap(d5); d6 = setB(d6, d5); d5 = swap(d5);
      let a6 = d7;
      d2 = swap(d2); let d3 = swap(d1); d3 = setW(d3, d3 - d2); a6 = (a6 + sw(d2)) | 0; d2 = swap(d2);
      const a0 = d6;
      d3 = setW(d3, d3 * 4);
      // jmp (a2,d3.w): into textMap at instruction 127 + k; k > 1 (left edge past the right)
      // lands in the code after it, skipping 1, 3 or all 5 of the steps, or leaving the loop
      const k = sw(d3) / 4;
      if (127 + k < 0 || k > 5) throw new Error(`envmap: textMap entry ${k}`);
      for (let i = 127 + k; i <= 127; i++) mem[--a6] = mem[(a0 + sw(m.rw(tm + 2 + 4 * i))) >>> 0];
      if (k === 5) break;
      if (k <= 1) d7 = setW(d7, d7 + 128);
      if (k <= 2) { d1 = (d1 + a1) | 0; d2 = (d2 + a5) | 0; }
      if (k <= 3) { d4 = setW(d4, d4 + a4); d5 = (d5 + a3) | 0; }
    }
    R.a6 = d7; R.d1 = d1; R.d2 = d2; R.d4 = d4; R.d5 = d5; R.d6 = d6;
  }
