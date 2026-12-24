/** 程序化纹理：全部在画布上现算，不依赖外部图片 */
import * as THREE from 'three';
import type { Theme, SideLook } from './themes';

export const GLYPH_FONT = '"XQ Glyph","LXGW WenKai TC","KaiTi","STKaiti",serif';

// —— 值噪声 ——
const PERM = new Uint8Array(512);
{ let s = 7; for (let i = 0; i < 512; i++) { s = (s * 16807) % 2147483647; PERM[i] = s & 255; } }
const h2 = (x: number, y: number) => PERM[(PERM[x & 255] + y) & 511 & 255 | 0] / 255;
export function noise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = h2(xi, yi & 255), b = h2(xi + 1, yi & 255), c = h2(xi, (yi + 1) & 255), d = h2(xi + 1, (yi + 1) & 255);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x: number, y: number) => noise(x, y) * 0.55 + noise(x * 2.1, y * 2.1) * 0.28 + noise(x * 4.3, y * 4.3) * 0.17;

const rgb = (hex: string) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

type Kind = 'wood' | 'paper' | 'glaze' | 'lacquer' | 'felt' | 'stone' | 'silk';

/** 基底材质：在 base 与 dark 两色间按材质图案混合 */
export function surface(kind: Kind, base: string, dark: string, w: number, h: number, scale = 1): HTMLCanvasElement {
  const c = canvas(w, h), g = c.getContext('2d')!, im = g.createImageData(w, h), d = im.data;
  const A = rgb(base), B = rgb(dark), k = scale / 512;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = x * k * 8, Y = y * k * 8;
    let t: number, grain = 0;
    switch (kind) {
      case 'wood': {
        const warp = fbm(X * 0.9, Y * 0.16) * 5.5;
        const ring = Math.sin((X * 0.75 + warp) * 4.2) * 0.5 + 0.5;
        const pore = noise(X * 26, Y * 1.1);
        t = ring * ring * 0.42 + fbm(X * 7, Y * 0.35) * 0.4;
        grain = pore > 0.74 ? (pore - 0.74) * 1.1 : 0; t += grain;
        break;
      }
      case 'paper': {
        const fiber = noise(X * 14 + noise(X, Y) * 8, Y * 3) * 0.5 + noise(X * 3, Y * 16) * 0.5;
        t = fbm(X * 0.6, Y * 0.6) * 0.45 + (fiber > 0.72 ? 0.25 : 0) + noise(X * 40, Y * 40) * 0.12;
        break;
      }
      case 'glaze': {
        const crack = Math.abs(noise(X * 2.2 + 9, Y * 2.2) - 0.5), crack2 = Math.abs(noise(X * 3.7, Y * 3.7 + 5) - 0.5);
        t = fbm(X * 0.5, Y * 0.5) * 0.7 + (crack < 0.008 || crack2 < 0.006 ? 0.35 : 0);
        break;
      }
      case 'lacquer': t = fbm(X * 0.7, Y * 0.5) * 0.9 + noise(X * 30, Y * 30) * 0.05; break;
      case 'felt': t = fbm(X * 0.6, Y * 0.6) * 0.6 + noise(X * 50, Y * 50) * 0.35; break;
      case 'stone': {
        const v = Math.abs(fbm(X * 1.1 + 3, Y * 1.1) - 0.5);
        t = 0.75 - Math.min(0.5, v * 3) + noise(X * 9, Y * 9) * 0.12; break;
      }
      default: { // silk：缠枝暗纹
        const u = Math.sin(X * 3.2) * Math.sin(Y * 3.2), r = Math.hypot(((X * 1.02) % 2 + 2) % 2 - 1, ((Y * 1.02) % 2 + 2) % 2 - 1);
        t = 0.3 + (u > 0.55 ? 0.28 : 0) + (Math.abs(r - 0.62) < 0.05 ? 0.32 : 0) + noise(X * 60, Y * 8) * 0.16;
      }
    }
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const i = (y * w + x) * 4;
    d[i] = A[0] + (B[0] - A[0]) * t; d[i + 1] = A[1] + (B[1] - A[1]) * t; d[i + 2] = A[2] + (B[2] - A[2]) * t; d[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  return c;
}

const tex = (c: HTMLCanvasElement, srgb = true) => {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
};

/** 棋盘外廓（世界单位，格距为 1） */
export const BOARD_W = 9.36, BOARD_H = 10.36;

function drawGrid(g: CanvasRenderingContext2D, W: number, H: number, color: string, k: number, text = true) {
  const u = W / BOARD_W, X = (f: number) => W / 2 + (f - 4) * u, Y = (r: number) => H / 2 + (r - 4.5) * u;
  g.strokeStyle = g.fillStyle = color; g.lineCap = 'round';
  const ln = (x1: number, y1: number, x2: number, y2: number) => { g.beginPath(); g.moveTo(X(x1), Y(y1)); g.lineTo(X(x2), Y(y2)); g.stroke(); };
  g.lineWidth = u * 0.026 * k;
  for (let r = 0; r < 10; r++) ln(0, r, 8, r);
  for (let f = 1; f < 8; f++) { ln(f, 0, f, 4); ln(f, 5, f, 9); }
  ln(3, 0, 5, 2); ln(5, 0, 3, 2); ln(3, 7, 5, 9); ln(5, 7, 3, 9);
  g.lineWidth = u * 0.045 * k; g.strokeRect(X(0), Y(0), u * 8, u * 9);
  const o = 0.13; g.lineWidth = u * 0.06 * k; g.strokeRect(X(-o), Y(-o), u * (8 + 2 * o), u * (9 + 2 * o));
  // 兵炮位花点
  g.lineWidth = u * 0.026 * k;
  const mark = (f: number, r: number) => {
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      if (f + sx * 0.1 < 0 || f + sx * 0.1 > 8) continue;
      const x = X(f) + sx * u * 0.09, y = Y(r) + sy * u * 0.09;
      g.beginPath(); g.moveTo(x + sx * u * 0.17, y); g.lineTo(x, y); g.lineTo(x, y + sy * u * 0.17); g.stroke();
    }
  };
  for (const r of [3, 6]) for (let f = 0; f < 9; f += 2) mark(f, r);
  for (const r of [2, 7]) { mark(1, r); mark(7, r); }
  if (!text) return;
  g.font = `${u * 0.66}px ${GLYPH_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  const put = (s: string, f: number, rot: number) => { g.save(); g.translate(X(f), Y(4.5) + u * 0.02); g.rotate(rot); g.fillText(s, 0, 0); g.restore(); };
  put('楚', 1.2, 0); put('河', 2.5, 0); put('漢', 6.8, Math.PI); put('界', 5.5, Math.PI);
}

export function boardTextures(t: Theme, res = 1536) {
  const W = res, H = Math.round(res * BOARD_H / BOARD_W);
  const c = canvas(W, H), g = c.getContext('2d')!;
  g.drawImage(surface(t.board.kind, t.board.base, t.board.dark, W >> 1, H >> 1, 1.15), 0, 0, W, H);
  // 四周略暗，像被摩挲过的旧物
  const v = g.createRadialGradient(W / 2, H / 2, W * 0.35, W / 2, H / 2, W * 0.82);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, t.board.kind === 'paper' ? 'rgba(90,70,40,.16)' : 'rgba(0,0,0,.28)');
  g.fillStyle = v; g.fillRect(0, 0, W, H);
  if (t.board.kind === 'paper') inkHills(g, W, H);
  g.globalAlpha = t.board.lineMetal ? 1 : 0.92;
  drawGrid(g, W, H, t.board.line, 1);
  g.globalAlpha = 1;
  // 凹刻：线条处下陷
  const b = canvas(W >> 1, H >> 1), bg = b.getContext('2d')!;
  bg.fillStyle = '#fff'; bg.fillRect(0, 0, b.width, b.height);
  bg.filter = 'blur(1px)'; drawGrid(bg, b.width, b.height, '#000', 1.3); bg.filter = 'none';
  // 粗糙度(G) / 金属度(B)
  const m = canvas(W >> 1, H >> 1), mg = m.getContext('2d')!;
  mg.fillStyle = `rgb(0,${Math.round(t.board.rough * 255)},0)`; mg.fillRect(0, 0, m.width, m.height);
  if (t.board.lineMetal) drawGrid(mg, m.width, m.height, 'rgb(0,80,255)', 1);
  return { map: tex(c), bump: tex(b, false), orm: tex(m, false) };
}

/** 宣纸棋盘上的淡墨远山 */
function inkHills(g: CanvasRenderingContext2D, W: number, H: number) {
  for (const [flip, a] of [[false, 0.13], [true, 0.1]] as const) {
    for (let L = 0; L < 3; L++) {
      g.save(); if (flip) { g.translate(W, H); g.rotate(Math.PI); }
      const y0 = H * (0.1 + L * 0.065), grd = g.createLinearGradient(0, y0 - H * 0.06, 0, y0 + H * 0.13);
      grd.addColorStop(0, `rgba(40,52,58,${a + L * 0.02})`); grd.addColorStop(1, 'rgba(40,52,58,0)');
      g.fillStyle = grd; g.filter = 'blur(3px)'; g.beginPath(); g.moveTo(0, y0 + H * 0.15);
      for (let x = 0; x <= W; x += 6) g.lineTo(x, y0 - (fbm(x / W * (3 + L * 2) + L * 7 + (flip ? 31 : 0), L * 3.3) - 0.42) * H * 0.24);
      g.lineTo(W, y0 + H * 0.15); g.fill(); g.restore();
    }
  }
  g.filter = 'none';
}

const GLYPHS: Record<string, string> = {
  wk: '帥', wa: '仕', wb: '相', wn: '馬', wr: '車', wc: '炮', wp: '兵',
  bk: '將', ba: '士', bb: '象', bn: '馬', br: '車', bc: '砲', bp: '卒',
};
export const glyphOf = (color: string, type: string) => GLYPHS[color + type];

/** 棋子顶面：底色 + 圆环 + 阴刻文字；返回颜色与凹凸贴图 */
export function discTextures(t: Theme, look: SideLook, glyph: string, size = 384) {
  const c = canvas(size, size), g = c.getContext('2d')!, R = size / 2;
  const kind: Kind = t.id === 'tanmu' ? 'wood' : t.id === 'qingci' ? 'stone' : 'lacquer';
  const dark = new THREE.Color(look.body).multiplyScalar(t.id === 'tanmu' ? 0.72 : 0.78).getHexString();
  g.drawImage(surface(kind, look.body, '#' + dark, size >> 1, size >> 1, 1.6), 0, 0, size, size);
  const paint = (q: CanvasRenderingContext2D, ink: string, ring: string, k: number) => {
    q.strokeStyle = ring; q.lineWidth = size * 0.022 * k; q.beginPath(); q.arc(R, R, size * 0.415, 0, 7); q.stroke();
    q.fillStyle = q.strokeStyle = ink; q.font = `${size * 0.63}px ${GLYPH_FONT}`; q.textAlign = 'center'; q.textBaseline = 'alphabetic';
    const m = q.measureText(glyph), y = R + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
    q.lineWidth = size * 0.013 * k; q.lineJoin = 'round'; q.fillText(glyph, R, y); q.strokeText(glyph, R, y);
  };
  paint(g, look.ink, look.ring, 1);
  const b = canvas(size, size), bg = b.getContext('2d')!;
  bg.fillStyle = '#fff'; bg.fillRect(0, 0, size, size); bg.filter = `blur(${size / 190}px)`; paint(bg, '#000', '#333', 1.1);
  return { map: tex(c), bump: tex(b, false) };
}

export function tableTexture(t: Theme) {
  const x = tex(surface(t.table.kind, t.table.base, t.table.dark, 1024, 1024, 1));
  x.wrapS = x.wrapT = THREE.MirroredRepeatWrapping; x.repeat.set(5, 5);
  return x;
}

/** 投光花片：花窗、竹影、水光、灯笼 */
export function goboTexture(kind: Theme['gobo']): THREE.Texture {
  const S = 1024, c = canvas(S, S), g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, S, S);
  const soft = canvas(S, S), sg = soft.getContext('2d')!;
  if (kind === 'lattice') {
    g.strokeStyle = '#000'; g.lineWidth = 15;
    const n = 6, u = S / n;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) { // 冰裂 + 方胜纹
      const x = i * u, y = j * u;
      g.strokeRect(x + u * 0.18, y + u * 0.18, u * 0.64, u * 0.64);
      g.beginPath(); g.moveTo(x, y + u / 2); g.lineTo(x + u * 0.18, y + u / 2); g.moveTo(x + u * 0.82, y + u / 2); g.lineTo(x + u, y + u / 2);
      g.moveTo(x + u / 2, y); g.lineTo(x + u / 2, y + u * 0.18); g.moveTo(x + u / 2, y + u * 0.82); g.lineTo(x + u / 2, y + u); g.stroke();
    }
    g.lineWidth = 52; g.strokeRect(0, 0, S, S); g.beginPath(); g.moveTo(S / 2, 0); g.lineTo(S / 2, S); g.stroke();
  } else if (kind === 'bamboo') {
    let s = 11; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    g.strokeStyle = g.fillStyle = '#000';
    for (let i = 0; i < 6; i++) {
      const x0 = rnd() * S, lean = (rnd() - 0.5) * 200; g.lineWidth = 9 + rnd() * 9;
      g.beginPath(); g.moveTo(x0, 0); g.lineTo(x0 + lean, S); g.stroke();
      for (let k = 0; k < 13; k++) {
        const q = rnd(), px = x0 + lean * q, py = S * q, n = 3 + (rnd() * 3 | 0), base = rnd() < 0.5 ? 0.5 : 2.6;
        for (let j = 0; j < n; j++) {
          const a = base + (j - n / 2) * 0.42 + rnd() * 0.2, L = 90 + rnd() * 90;
          g.save(); g.translate(px, py); g.rotate(a); g.beginPath(); g.moveTo(0, 0);
          g.quadraticCurveTo(L * 0.35, -14, L, 0); g.quadraticCurveTo(L * 0.35, 14, 0, 0); g.fill(); g.restore();
        }
      }
    }
  } else if (kind === 'water') {
    const im = g.getImageData(0, 0, S, S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const X = x / 95, Y = y / 95, wx = noise(X * 0.8, Y * 0.8) * 2.4, wy = noise(X * 0.8 + 40, Y * 0.8) * 2.4;
      const a = Math.abs(noise(X + wx, Y + wy) - 0.5), b2 = Math.abs(noise(X * 1.3 + wy + 9, Y * 1.3 + wx) - 0.5);
      const v = 150 + 105 * Math.max(0, 1 - Math.min(a, b2) * 13), i = (y * S + x) * 4;
      im.data[i] = im.data[i + 1] = im.data[i + 2] = v;
    }
    g.putImageData(im, 0, 0);
  } else {
    const r = g.createRadialGradient(S / 2, S / 2, S * 0.1, S / 2, S / 2, S * 0.5);
    r.addColorStop(0, '#fff'); r.addColorStop(0.62, '#d8c8b8'); r.addColorStop(1, '#30201a');
    g.fillStyle = r; g.fillRect(0, 0, S, S);
  }
  // 半影柔化；中央（棋盘区）压低对比，保证棋子清晰
  sg.filter = `blur(${kind === 'bamboo' ? 7 : kind === 'lattice' ? 6 : 4}px)`; sg.drawImage(c, 0, 0); sg.filter = 'none';
  if (kind !== 'lantern') {
    const m = sg.createRadialGradient(S / 2, S / 2, S * 0.1, S / 2, S / 2, S * 0.52), a = kind === 'water' ? 0.45 : 0.76;
    m.addColorStop(0, `rgba(255,255,255,${a})`); m.addColorStop(0.45, `rgba(255,255,255,${a - 0.14})`); m.addColorStop(1, 'rgba(255,255,255,.12)');
    sg.fillStyle = m; sg.fillRect(0, 0, S, S);
  }
  const t = tex(soft); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}

/** 软圆点：粒子与接触阴影共用 */
export function dotTexture(): THREE.Texture {
  const c = canvas(64, 64), g = c.getContext('2d')!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.4, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64); return tex(c);
}
