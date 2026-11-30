// data.js — the original's own tables, palettes and packed pictures, as cut out of out.tos by
// work/tools/extract-data.mjs (labels: work/tools/data-labels.json). Nothing here is typed in.
import { DATA_INDEX } from './data-index.js';

export class Data {
  constructor(bytes) { this.bytes = bytes; }
  has(name) { return name in DATA_INDEX; }
  #range(name) {
    const r = DATA_INDEX[name];
    if (!r) throw new Error(`data: no range ${name} (add it to work/tools/data-labels.json)`);
    return r;
  }
  // the bytes from the label on (Uint8Array view); pre bytes before the label are at u8(name, -pre)
  u8(name, from = 0) { const [o, n, pre] = this.#range(name); return this.bytes.subarray(o + pre + from, o + n); }
  // signed 68000 words from the label on (a fresh Int16Array); `from` in bytes, may be negative down to -pre
  words(name, from = 0) {
    const b = this.u8(name, from); const out = new Int16Array(b.length >> 1);
    for (let i = 0; i < out.length; i++) out[i] = (b[2 * i] << 24 >> 16) | b[2 * i + 1];
    return out;
  }
  // the first word / long at a label (signed)
  word(name) { const b = this.u8(name); return (b[0] << 24 >> 16) | b[1]; }
  long(name) { const b = this.u8(name); return (b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]; }
  length(name) { const [, n, pre] = this.#range(name); return n - pre; }
}
