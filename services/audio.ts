/** 音效全部用 WebAudio 合成，无需音频文件 */
import type { Sfx } from '../scene/stage';

let ctx: AudioContext | null = null, out: GainNode | null = null, noiseBuf: AudioBuffer | null = null, on = true;
export const setSound = (v: boolean) => { on = v; };

function ready(): AudioContext | null {
  if (!on) return null;
  try {
    if (!ctx) {
      ctx = new AudioContext(); out = ctx.createGain(); out.gain.value = 0.55;
      const c = ctx.createDynamicsCompressor(); out.connect(c); c.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch { return null; }
}
/** 需在用户手势内调用一次以解锁音频 */
export const unlockAudio = () => void ready();

function tone(f0: number, f1: number, dur: number, vol: number, type: OscillatorType = 'sine', at = 0) {
  const c = ctx!, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(out!); o.start(t); o.stop(t + dur + 0.02);
}
function noise(f0: number, f1: number, q: number, dur: number, vol: number, type: BiquadFilterType = 'bandpass', at = 0) {
  const c = ctx!, t = c.currentTime + at, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  s.buffer = noiseBuf; s.loop = true; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(out!); s.start(t, Math.random()); s.stop(t + dur + 0.02);
}
const gong = (f: number, vol: number, at = 0) => [1, 1.48, 2.09, 2.74, 3.6].forEach((k, i) => tone(f * k, f * k * 0.985, 1.9 - i * 0.28, vol / (i + 1.3), 'sine', at));

export function sfx(s: Sfx | 'check' | 'win' | 'lose' | 'draw' | 'tick', p = 1) {
  if (!ready()) return;
  switch (s) {
    case 'pick': tone(620, 420, 0.06, 0.16 * p, 'triangle'); noise(2600, 1800, 2, 0.04, 0.12 * p); break;
    case 'place': tone(240, 120, 0.13, 0.6 * p, 'triangle'); tone(880, 520, 0.05, 0.2 * p); noise(1900, 900, 1.2, 0.06, 0.4 * p); break;
    case 'slide': noise(500, 1500, 0.8, 0.28, 0.18 * p); break;
    case 'gallop': [0, 0.08, 0.2].forEach(t => { tone(190, 90, 0.07, 0.32 * p, 'triangle', t); noise(900, 500, 1.5, 0.04, 0.16 * p, 'bandpass', t); }); break;
    case 'hit': tone(170, 48, 0.28, 0.85 * p); noise(3200, 500, 0.8, 0.2, 0.62 * p); noise(5200, 2600, 3, 0.3, 0.16 * p, 'bandpass', 0.05); break;
    case 'slash': noise(1400, 7200, 1.6, 0.17, 0.42 * p); break;
    case 'cannon': tone(130, 34, 0.42, 1 * p); noise(1300, 120, 0.6, 0.36, 0.75 * p, 'lowpass'); break;
    case 'boom': tone(88, 26, 0.75, 1 * p); noise(2400, 80, 0.5, 0.8, 0.85 * p, 'lowpass'); break;
    case 'stomp': tone(95, 28, 0.5, 1 * p); noise(700, 90, 0.7, 0.36, 0.6 * p, 'lowpass'); break;
    case 'check': gong(196, 0.42); noise(4000, 2200, 2, 0.12, 0.2); break;
    case 'win': [392, 494, 587, 784].forEach((f, i) => { tone(f, f, 0.55, 0.2, 'triangle', i * 0.13); tone(f * 2, f * 2, 0.4, 0.06, 'sine', i * 0.13); }); gong(147, 0.3, 0.52); break;
    case 'lose': [330, 294, 247, 196].forEach((f, i) => tone(f, f * 0.98, 0.6, 0.18, 'triangle', i * 0.2)); break;
    case 'draw': [330, 392, 330].forEach((f, i) => tone(f, f, 0.5, 0.17, 'triangle', i * 0.18)); break;
    case 'tick': tone(1100, 900, 0.03, 0.12, 'triangle'); break;
  }
}
