# MOTUS by SMFX — in the browser

**[Watch it here](https://jasper2-0.github.io/smfx_motus/)**

MOTUS by SMFX (Atari ST, Sommarhack 2019, 2nd in the combined demo/intro compo):
spkr (code), mOdmate (graphics), fiveofive (music), Xia.

This is a reconstruction, not a video: the 68000 source the authors published
([spkrsmfx/motuspublic](https://github.com/spkrsmfx/motuspublic)) transliterated to plain
JavaScript over a flat 2 MiB ST memory, one VBL at a time, with the YM2149 music played by
a chip model from the register writes the original makes.

Every frame from the TOS start to the end of the outtro (21,749 frames) was compared with
the original running in the Hatari emulator: all are identical in every pixel except three
(8 pixels in all). Nothing is minified or bundled.

Press **f** for fullscreen.

All credit for the demo belongs to SMFX. Method and verification: the
[demoscene-restoration](https://github.com/Jasper2-0/demoscene-restoration) monorepo.
