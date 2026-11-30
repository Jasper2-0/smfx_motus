// cranker.js — the demo's depacker, lib/cranker.s: bifat/tek's raw LZO decruncher for the
// 68000, label for label. Input: the cruncher's output, a 4-byte header ($b0 + the 24-bit
// unpacked length) then the LZO stream. Returns the number of bytes written.
//
// Register notes (from reading the 68000 code, so the byte/word moves need no masks here):
// d0/d1/d2 only ever hold small non-negative values when a byte is moved into their low
// byte, so `move.b (a0)+,dN` is a plain byte read; the computed jumps into the unrolled copy
// loops copy d1+3 (literal runs) and d2+2 (matches) bytes, as the source's comments say.
// EVIDENCE: motus.show [PROVEN]
export function crank(src, si, dst, di) {
  const start = di;
  si += 4;                                         // addq.l #4,a0
  let d0 = 0, d1 = 0, d2 = 17, a2 = 0;
  let pc;
  d1 = src[si++];
  if (d1 <= d2) pc = 'loop2';
  else {
    d1 -= d2;
    if (d1 < 4) pc = 'match_next';
    else { for (let i = 0; i < d1; i++) dst[di++] = src[si++]; pc = 'litrun'; }
  }
  for (;;) {
    switch (pc) {
      case 'zup':
        if (d1 === 0) {
          d1 = 15; d2 = src[si++];
          while (d2 === 0) { d1 += 255; d2 = src[si++]; }
          d1 += d2;
        }
        for (let i = 0; i < d1 + 3; i++) dst[di++] = src[si++];      // copy d1+3 bytes
        pc = 'litrun'; break;
      case 'litrun':
        d1 = src[si++];
        if (d1 > 15) { pc = 'match'; break; }
        a2 = di - 0x801 - (d1 >> 2) - (src[si++] << 2);
        dst[di++] = dst[a2++]; dst[di++] = dst[a2++]; dst[di++] = dst[a2++];
        pc = 'match_done'; break;
      case 'match_done':
        d1 &= 3;
        pc = d1 === 0 ? 'loop' : 'match_next'; break;
      case 'match_next':
        do { dst[di++] = src[si++]; d1--; } while (d1 !== 0);
        d1 = src[si++];
        pc = 'match'; break;
      case 'loop':
        d1 = src[si++];
        pc = 'loop2'; break;
      case 'loop2':
        pc = d1 <= 15 ? 'zup' : 'match'; break;
      case 'match':
        if (d1 > 63) {
          a2 = di - 1 - ((d1 & 31) >> 2) - (src[si++] << 3);
          d2 = (d1 >> 5) - 1;
          pc = 'copy_match'; break;
        }
        if (d1 > 31) {                               // .no1 -> .no11
          d2 = d1 & 31;
          if (d2 === 0) {
            d2 = 31; d1 = src[si++];
            while (d1 === 0) { d2 += 255; d1 = src[si++]; }
            d2 += d1;
          }
          d1 = src[si++];
          a2 = di - 1 - (d1 >> 2) - (src[si++] << 6);
          pc = 'copy_match'; break;
        }
        if (d1 > 15) {                               // .no2
          a2 = di - ((d1 & 8) << 11);
          d2 = d1 & 7;
          if (d2 === 0) {
            d1 = src[si++];
            while (d1 === 0) { d2 += 255; d1 = src[si++]; }
            d2 += d1 + 7;
          }
          d1 = src[si++];
          a2 -= (d1 >> 2) + (src[si++] << 6);
          if (a2 === di) return di - start;          // the end marker
          a2 -= 0x4000;
          pc = 'copy_match'; break;
        }
        // .no3
        a2 = di - 1 - (d1 >> 2) - (src[si++] << 2);
        dst[di++] = dst[a2++]; dst[di++] = dst[a2];
        pc = 'match_done'; break;
      case 'copy_match':
        for (let i = 0; i < d2 + 2; i++) dst[di++] = dst[a2++];      // copy d2+2 bytes
        d2 = 0;
        pc = 'match_done'; break;
      default: throw new Error(`cranker: bad state ${pc}`);
    }
  }
}

// the length the header promises
export const crankedLength = (src, si = 0) => (src[si + 1] << 16) | (src[si + 2] << 8) | src[si + 3];
