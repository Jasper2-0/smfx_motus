// ym-worklet.js — the music in the audio thread: the extracted YM2149 write stream played
// through the chip model (ym2149.js) at the context's sample rate.
import { WriteStreamPlayer } from './ym2149.js';

class YmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.player = null; this.playing = false;
    this.port.onmessage = (e) => {
      if (e.data.bytes) { this.player = new WriteStreamPlayer(new Uint8Array(e.data.bytes), sampleRate); }
      if (e.data.play !== undefined) { this.playing = e.data.play; if (e.data.fromCycle !== undefined && this.player) this.player.seek(e.data.fromCycle); }
    };
  }
  process(_, outputs) {
    const out = outputs[0];
    if (!this.player || !this.playing) return true;
    const ch = out[0]; this.player.render(ch);
    for (let i = 0; i < ch.length; i++) ch[i] *= 0.9;
    for (let c = 1; c < out.length; c++) out[c].set(ch);
    return true;
  }
}
registerProcessor('ym-processor', YmProcessor);
