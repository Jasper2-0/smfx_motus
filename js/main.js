// main.js — MOTUS in the browser: the port's frames on a canvas, the music from the YM2149
// model in an AudioWorklet, the show clock taken from the audio clock (CPU cycles since the
// show began, mapped to frames through the original's measured frame lengths).
import { WriteStreamPlayer } from './ym2149.js';
import { Show } from './show.js';
import { Data } from './data.js';
import { W, H, rgbOf } from './st/display.js';

const canvas = document.getElementById('c');
const ctx2d = canvas.getContext('2d');
const status = document.getElementById('status');
const startEl = document.getElementById('start');
const image = ctx2d.createImageData(W, H);
const LUT = new Uint32Array(512);
for (let c = 0; c < 512; c++) { const st = ((c >> 6) << 8) | (((c >> 3) & 7) << 4) | (c & 7); const [r, g, b] = rgbOf(st); LUT[c] = 0xff000000 | (b << 16) | (g << 8) | r; }
const px = new Uint32Array(image.data.buffer);

function draw(pic) {
  for (let i = 0; i < pic.length; i++) { const v = pic[i]; px[i] = LUT[((v >> 8) & 7) << 6 | ((v >> 4) & 7) << 3 | (v & 7)]; }
  ctx2d.putImageData(image, 0, 0);
}

async function inflate(buf) {
  const ds = new DecompressionStream('deflate');
  return new Uint8Array(await new Response(new Blob([buf]).stream().pipeThrough(ds)).arrayBuffer());
}

async function boot() {
  status.textContent = 'loading the music';
  const bytes = await inflate(await (await fetch('./assets/music.bin.z')).arrayBuffer());
  const music = new WriteStreamPlayer(bytes, 44100);
  status.textContent = 'loading the pictures';
  const data = new Data(await inflate(await (await fetch('./assets/data.bin.z')).arrayBuffer()));
  let show = new Show(music, data);
  draw(show.step());
  status.textContent = 'click to start';
  window.__motusReady = true;
  startEl.disabled = false;
  let audio = null; let node = null; let t0 = 0; let raf = 0;
  const play = async () => {
    if (!audio) {
      audio = new AudioContext();
      await audio.audioWorklet.addModule('./js/ym-worklet.js');
      node = new AudioWorkletNode(audio, 'ym-processor', { outputChannelCount: [2] });
      node.port.postMessage({ bytes: bytes.buffer.slice(0) });
      node.connect(audio.destination);
    }
    await audio.resume();
    show = new Show(music, data);
    node.port.postMessage({ play: true, fromCycle: 0 });
    t0 = audio.currentTime + (audio.outputLatency || audio.baseLatency || 0);
    document.body.classList.add('playing');
    window.__motus = { show: () => show, audio, t0, music, data };
    cancelAnimationFrame(raf);
    // the show clock is the audio clock; if it does not move (no output device: a headless
    // browser, an unplugged machine) for 300 ms, the wall clock takes over so the picture runs
    const w0 = performance.now(); let lastA = audio.currentTime; let lastMove = w0; let wall = false;
    const seconds = () => {
      const now = performance.now();
      if (audio.currentTime !== lastA) { lastA = audio.currentTime; lastMove = now; }
      else if (now - lastMove > 300) wall = true;
      return wall ? (now - w0) / 1000 : audio.currentTime - t0;
    };
    window.__motus.clock = () => ({ wall, seconds: seconds() });
    const tick = () => {
      const cyc = Math.max(0, seconds() * music.cpuHz);
      const target = Math.floor(music.frameAtCycle(cyc));
      let pic = null;
      while (show.frameNo < target && show.frameNo < music.frames - 1) pic = show.step();
      if (pic) draw(pic);
      if (show.frameNo >= music.frames - 1) { node.port.postMessage({ play: false }); document.body.classList.remove('playing'); startEl.textContent = 'play again'; return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  };
  startEl.addEventListener('click', play);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'f' || e.key === 'F') { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {}); }
    if ((e.key === ' ' || e.key === 'Enter') && !startEl.disabled) { e.preventDefault(); play(); }
  });
}
boot().catch((e) => { status.textContent = `failed to start: ${e.message}`; console.error(e); });
