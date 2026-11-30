// display.js — the Atari ST picture, as Hatari shows it with borders on: 416 x 276 pixels,
// low resolution (16 colours), each a 9-bit ST colour ($0RGB, 3 bits per channel).
//
// GEOMETRY (Hatari 2.4.1, measured: work/re/NOTES.md "The display"): the normal 320x200
// screen sits at x 48..367, y 29..228. Hardware line L is capture row L - 34. Opening the top
// border starts the bitmap at row 0 (line 34); opening the bottom border runs it to row 273
// (line 308). Display enable spans cycles 57..377 of a 512-cycle line, one pixel per cycle.
//
// A frame is described, not drawn: which rows show bitmap (and from which bytes), and the
// palette writes made while it is scanned out. A write is placed at (row, x): x = -Infinity
// means "before the row starts" (Timer B at the end of the previous line, a VBL handler);
// a finite x is a write made while the row is being drawn, in force from pixel x on (capture
// coordinates, 0..415). The palette is the machine's: writes mutate it, so whatever the last
// line left is what the next VBL starts from.
export const W = 416, H = 276;
export const LEFT = 48;              // x of the first bitmap pixel
export const TOP_NORMAL = 29;        // row of the first bitmap line with the top border closed
// a palette write Hatari records at cycle c of a line shows from capture pixel c - CYCLE_TO_X
// (measured on the title's mid-line writes, work/re/NOTES.md "Mid-line palette writes")
export let CYCLE_TO_X = 35;
export const setCycleToX = (k) => { CYCLE_TO_X = k; };   // for the measurement (work/tools/frame-diff.mjs)

// ST colour -> RGB as Hatari draws it: each 3-bit channel c becomes 34*c (0..238).
export function rgbOf(st) { return [((st >> 8) & 7) * 34, ((st >> 4) & 7) * 34, (st & 7) * 34]; }

// EVIDENCE: motus.show [PROVEN]
export class Frame {
  constructor() {
    this.pal = Array.from({ length: H }, () => new Uint16Array(16));   // per row, at its start (for inspection)
    this.rows = new Array(H).fill(null);    // per row: { bytes: Uint8Array, offset } of 160 planar bytes, or null = border
    this.writes = new Map();                // row -> [[x, fn(palette)]], in program order
    this.everyRow = null;                   // fn(row, palette): a handler that fires before every line
  }
  // a palette write in force from row y on (Timer B at the end of row y-1); y >= H: after the frame
  at(y, fn) { this.write(y, -Infinity, fn); }
  // a write landing in row y at capture pixel x
  write(y, x, fn) { if (!this.writes.has(y)) this.writes.set(y, []); this.writes.get(y).push([x, fn]); }
  // a write at hardware line L, cycle c (as Hatari's trace stamps them)
  writeAtCycle(line, cyc, fn) { this.write(line - 34, cyc - CYCLE_TO_X, fn); }
}

// planar low-res row (160 bytes: 20 groups of 4 big-endian words) -> 320 colour indices
export function decodeRow(bytes, off, out) {
  for (let g = 0; g < 20; g++) {
    const o = off + g * 8;
    const p0 = (bytes[o] << 8) | bytes[o + 1]; const p1 = (bytes[o + 2] << 8) | bytes[o + 3];
    const p2 = (bytes[o + 4] << 8) | bytes[o + 5]; const p3 = (bytes[o + 6] << 8) | bytes[o + 7];
    for (let b = 0; b < 16; b++) {
      const s = 15 - b;
      out[g * 16 + b] = ((p0 >> s) & 1) | (((p1 >> s) & 1) << 1) | (((p2 >> s) & 1) << 2) | (((p3 >> s) & 1) << 3);
    }
  }
}

const st = (v) => v & 0x777;

// A palette that reports every write to `tap(reg, value)` (which applies it, or not) — what
// the frame's write functions and the VBL handlers are given, so each write can be attributed.
export function tappedPalette(target, tap) {
  const set = (k, v) => tap(k, v);
  return new Proxy(target, {
    set(t, k, v) { const i = Number(k); if (Number.isInteger(i) && i >= 0 && i < 16) set(i, v); else t[k] = v; return true; },
    get(t, k) {
      if (k === 'set') return (arr, off = 0) => { for (let i = 0; i < arr.length; i++) set(off + i, arr[i]); };
      if (k === 'fill') return (v, a = 0, b = 16) => { for (let i = a; i < b; i++) set(i, v); };
      const r = t[k]; return typeof r === 'function' ? r.bind(t) : r;
    },
  });
}

// Frame -> Uint16Array(W*H) of ST colours; runs the frame's palette writes against `palette`
// (mutated: the machine's registers) in row and pixel order. `tap(reg, value, row, x)` sees
// each write where it lands and returns true to apply it there, or a later [row, x] to move it
// to (work/tools/extract-palette-timing.mjs: the original's CPU took longer); a moved write is
// applied there as is.
export function compose(frame, palette, tap = null) {
  const out = new Uint16Array(W * H); const idx = new Uint8Array(W).fill(0); const pix = new Uint8Array(320);
  let seq = 0;
  const q = new Map();                                    // row -> [{x, seq, fn, raw}]
  const add = (row, x, fn, raw) => { const r = Math.max(-1, Math.min(H, row)); if (!q.has(r)) q.set(r, []); q.get(r).push({ x, seq: seq++, fn, raw }); };
  for (const [row, ws] of frame.writes) for (const [x, fn] of ws) add(row, x, fn, false);
  let curRow = -1; let curX = -Infinity;
  const direct = (k, v) => { palette[k] = v; };
  const allIdx = new Uint8Array(W * H);
  const pal = tap ? tappedPalette(palette, (k, v) => {
    const r = tap(k, v, curRow, curX);
    if (r === true) { palette[k] = v; return; }
    const [row, x] = [Math.max(-1, Math.min(H, r[0])), r[1]];
    if (row > curRow || (row === curRow && x > curX)) { add(row, x, (p) => { p[k] = v; }, true); return; }
    // the original's write came earlier than the port's model: apply it now and redraw the
    // pixels of colour k already composed since then
    palette[k] = v;
    const c = st(v);
    for (let y = Math.max(0, row); y <= Math.min(curRow, H - 1); y++) {
      const x0 = y === row ? Math.max(0, Math.ceil(x)) : 0; const x1 = y === curRow ? Math.min(W, curX === -Infinity ? 0 : curX) : W;
      for (let xx = x0; xx < x1; xx++) if (allIdx[y * W + xx] === k) out[y * W + xx] = c;
    }
  }) : palette;
  const run = (e) => { if (e.raw) e.fn(palette); else e.fn(pal); };
  const byOrder = (a, b) => (a.x - b.x) || (a.seq - b.seq);
  const drain = (row) => { const es = q.get(row); if (!es) return; while (es.length) { es.sort(byOrder); run(es.shift()); } };
  drain(-1);
  for (let y = 0; y < H; y++) {
    curRow = y; curX = -Infinity;
    if (frame.everyRow) frame.everyRow(y, pal);
    const es = q.get(y) ?? []; q.set(y, es);
    es.sort(byOrder);
    while (es.length && es[0].x === -Infinity) run(es.shift());
    for (let i = 0; i < 16; i++) frame.pal[y][i] = st(palette[i]);
    const row = frame.rows[y]; const o = y * W;
    idx.fill(0);
    if (row) { decodeRow(row.bytes, row.offset, pix); idx.set(pix, LEFT); }
    allIdx.set(idx, o);
    for (let x = 0; x < W; x++) {
      while (es.length && es[0].x <= x) { curX = es[0].x; run(es.shift()); es.sort(byOrder); }
      curX = x;
      out[o + x] = st(palette[idx[x]]);
    }
    curX = W;
    while (es.length) { es.sort(byOrder); run(es.shift()); }
  }
  curRow = H; curX = -Infinity;
  drain(H);
  return out;
}
