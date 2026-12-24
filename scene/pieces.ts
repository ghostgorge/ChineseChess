/**
 * 棋子建模。
 * 经典：鼓形棋子 + 阴刻文字。
 * 立体：将帅、仕、象、马、战车、火炮、兵的小雕像，立于棋座上，座前嵌字牌。
 * 所有几何体按兵种缓存，同色棋子共享几何与材质。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Theme, SideLook, PieceSet } from './themes';
import { discTextures, glyphOf } from './textures';

export const DISC_R = 0.46, DISC_H = 0.25;

type Slot = 'main' | 'trim' | 'flesh' | 'dark';
type Parts = Partial<Record<Slot, THREE.BufferGeometry>>;

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** 收集零件并按材质合并 */
class Kit {
  private bag: Record<Slot, THREE.BufferGeometry[]> = { main: [], trim: [], flesh: [], dark: [] };
  add(slot: Slot, g: THREE.BufferGeometry, pos: [number, number, number] = [0, 0, 0], rot: [number, number, number] = [0, 0, 0], scale: [number, number, number] | number = 1) {
    const s = typeof scale === 'number' ? V(scale, scale, scale) : V(...scale);
    const m = new THREE.Matrix4().compose(V(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), s);
    let q = g.clone().applyMatrix4(m);
    if (q.index) q = q.toNonIndexed();
    for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal') q.deleteAttribute(k);
    this.bag[slot].push(q);
    return this;
  }
  build(): Parts {
    const out: Parts = {};
    for (const k of Object.keys(this.bag) as Slot[]) if (this.bag[k].length) out[k] = mergeGeometries(this.bag[k])!;
    return out;
  }
}

/** 沿曲线放样：每个控制点带半径，可压扁。用于兽身、颈、腿、象鼻 */
function loft(pts: number[][], seg = 16, rad = 12, flat = 1): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts.map(p => V(p[0], p[1], p[2])));
  const R = pts.map(p => p[3]), n = pts.length - 1;
  const frames = curve.computeFrenetFrames(seg, false);
  const pos: number[] = [], idx: number[] = [];
  const at = (t: number) => { const x = t * n, i = Math.min(n - 1, Math.floor(x)), f = x - i, s = f * f * (3 - 2 * f); return R[i] + (R[i + 1] - R[i]) * s; };
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, c = curve.getPoint(t), r = at(t);
    // 固定以 z 为扁平方向，避免 Frenet 标架翻转
    const T = frames.tangents[i], side = V(0, 0, 1).sub(T.clone().multiplyScalar(T.z)).normalize(), up = side.clone().cross(T).normalize();
    for (let j = 0; j < rad; j++) {
      const a = j / rad * Math.PI * 2, u = Math.cos(a) * r, v = Math.sin(a) * r * flat;
      pos.push(c.x + up.x * u + side.x * v, c.y + up.y * u + side.y * v, c.z + up.z * u + side.z * v);
    }
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < rad; j++) {
    const a = i * rad + j, b = i * rad + (j + 1) % rad, c = a + rad, d = b + rad;
    idx.push(a, b, c, b, d, c);
  }
  const cap = (i: number, dir: number) => {
    const c = curve.getPoint(i / seg), T = frames.tangents[i], r = at(i / seg), k = pos.length / 3;
    pos.push(c.x + T.x * dir * r * 0.55, c.y + T.y * dir * r * 0.55, c.z + T.z * dir * r * 0.55);
    for (let j = 0; j < rad; j++) { const a = i * rad + j, b = i * rad + (j + 1) % rad; dir < 0 ? idx.push(k, b, a) : idx.push(k, a, b); }
  };
  cap(0, -1); cap(seg, 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const lathe = (p: number[][], seg = 28) => new THREE.LatheGeometry(p.map(q => new THREE.Vector2(q[0], q[1])), seg);
const sph = (r: number, w = 18, h = 12) => new THREE.SphereGeometry(r, w, h);
const cyl = (a: number, b: number, h: number, s = 14) => new THREE.CylinderGeometry(a, b, h, s);
const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
const tor = (R: number, r: number, s = 28) => new THREE.TorusGeometry(R, r, 8, s);
const PI = Math.PI;

const B = 0.11; // 棋座高度

function wheel(k: Kit, x: number, y: number, z: number, r: number, spokes = 8) {
  k.add('dark', tor(r, r * 0.13), [x, y, z]).add('trim', tor(r * 0.93, r * 0.045), [x, y, z + Math.sign(z) * r * 0.1]);
  for (let i = 0; i < spokes / 2; i++) k.add('dark', box(r * 1.9, r * 0.11, r * 0.11), [x, y, z], [0, 0, i * PI / (spokes / 2)]);
  k.add('trim', cyl(r * 0.2, r * 0.24, r * 0.5), [x, y, z + Math.sign(z) * r * 0.08], [PI / 2, 0, 0]);
}
function head(k: Kit, y: number, r: number) {
  k.add('flesh', sph(r), [0, y, 0], [0, 0, 0], [0.94, 1.06, 0.96]);
  k.add('flesh', sph(r * 0.2), [r * 0.95, y - r * 0.05, 0]); // 鼻
  k.add('dark', sph(r * 0.13), [r * 0.86, y + r * 0.2, r * 0.36]).add('dark', sph(r * 0.13), [r * 0.86, y + r * 0.2, -r * 0.36]);
}

/** 雕像朝向 +x。各模型在 y=B 处落座 */
const BUILD: Record<string, () => Parts> = {
  // 将帅：披袍、冲天冠、四面靠旗、拄剑
  k() {
    const k = new Kit();
    k.add('main', lathe([[0, B], [0.27, B], [0.275, B + 0.03], [0.2, B + 0.2], [0.15, B + 0.34], [0.165, B + 0.44], [0.13, B + 0.51], [0.05, B + 0.54], [0, B + 0.54]], 32), [0, 0, 0], [0, 0, 0], [1, 1, 0.94]);
    k.add('trim', tor(0.272, 0.014), [0, B + 0.03, 0], [PI / 2, 0, 0], [1, 0.94, 1]).add('trim', tor(0.158, 0.022), [0, B + 0.33, 0], [PI / 2, 0, 0]);
    k.add('trim', box(0.02, 0.3, 0.075), [0.2, B + 0.17, 0], [0, 0, 0.32]);
    for (const s of [-1, 1]) {
      k.add('trim', sph(0.085), [0, B + 0.455, s * 0.15], [s * 0.5, 0, 0], [1, 0.62, 1]);
      k.add('main', loft([[0, B + 0.43, s * 0.17, 0.055], [0.1, B + 0.32, s * 0.17, 0.052], [0.215, B + 0.31, s * 0.05, 0.036]], 10, 10));
      k.add('flesh', sph(0.036), [0.235, B + 0.31, s * 0.025]);
    }
    k.add('flesh', box(0.022, 0.36, 0.05), [0.25, B + 0.14, 0]).add('trim', box(0.045, 0.026, 0.15), [0.25, B + 0.335, 0]).add('trim', sph(0.026), [0.25, B + 0.4, 0]).add('dark', cyl(0.014, 0.014, 0.07), [0.25, B + 0.365, 0]);
    head(k, B + 0.635, 0.105);
    k.add('dark', loft([[0.075, B + 0.585, 0, 0.055], [0.115, B + 0.5, 0, 0.04], [0.12, B + 0.42, 0, 0.012]], 10, 10, 1.1)); // 须
    k.add('trim', lathe([[0.112, B + 0.665], [0.122, B + 0.69], [0.105, B + 0.72], [0.085, B + 0.77], [0.045, B + 0.8], [0.02, B + 0.85], [0, B + 0.86]], 24));
    k.add('trim', box(0.02, 0.09, 0.09), [0.112, B + 0.72, 0], [0, 0, 0.12]).add('main', sph(0.022), [0.128, B + 0.735, 0]);
    k.add('main', loft([[0, B + 0.86, 0, 0.022], [-0.05, B + 0.93, 0, 0.034], [-0.13, B + 0.9, 0, 0.026], [-0.17, B + 0.8, 0, 0.006]], 14, 10)); // 红缨
    const flag = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.2, 0.055), new THREE.Vector2(0, 0.14)]);
    const fg = new THREE.ExtrudeGeometry(flag, { depth: 0.012, bevelEnabled: false });
    [[-0.62, 0.17], [-0.22, 0.07], [0.22, -0.07], [0.62, -0.17]].forEach(([a, z]) => { // 靠旗
      const m: [number, number, number] = [-0.13, B + 0.42, z * 0.6];
      k.add('trim', cyl(0.009, 0.009, 0.5, 8), [m[0] - 0.05, m[1] + 0.2 * Math.cos(a), m[2] - Math.sin(a) * 0.22], [a * 1.0, 0, 0.2]);
      k.add('main', fg, [m[0] - 0.1, m[1] + 0.29 * Math.cos(a), m[2] - Math.sin(a) * 0.31], [a, PI / 2 + (a > 0 ? 0.3 : -0.3) + PI * +(a > 0), 0]);
    });
    k.add('main', new THREE.CylinderGeometry(0.165, 0.285, 0.46, 20, 1, true, PI + 0.6, PI - 1.2), [-0.02, B + 0.27, 0]); // 披风
    return k.build();
  },
  // 仕士：长袍、展脚幞头、执笏
  a() {
    const k = new Kit();
    k.add('main', lathe([[0, B], [0.215, B], [0.22, B + 0.02], [0.165, B + 0.16], [0.115, B + 0.3], [0.125, B + 0.37], [0.095, B + 0.43], [0.04, B + 0.45], [0, B + 0.45]], 28));
    k.add('trim', tor(0.217, 0.012), [0, B + 0.022, 0], [PI / 2, 0, 0]).add('trim', tor(0.121, 0.017), [0, B + 0.27, 0], [PI / 2, 0, 0]);
    k.add('trim', box(0.012, 0.11, 0.11), [0.113, B + 0.355, 0], [0, 0, 0.12]); // 补子
    for (const s of [-1, 1]) {
      k.add('main', loft([[0, B + 0.37, s * 0.12, 0.045], [0.07, B + 0.27, s * 0.15, 0.056], [0.165, B + 0.285, s * 0.045, 0.05]], 10, 10));
      k.add('main', loft([[0.15, B + 0.27, s * 0.045, 0.05], [0.14, B + 0.17, s * 0.07, 0.034], [0.13, B + 0.1, s * 0.08, 0.008]], 8, 10));
    }
    k.add('flesh', sph(0.042), [0.19, B + 0.3, 0]).add('flesh', box(0.018, 0.21, 0.052), [0.205, B + 0.38, 0], [0, 0, -0.14]);
    head(k, B + 0.535, 0.092);
    k.add('dark', loft([[0.07, B + 0.485, 0, 0.032], [0.095, B + 0.41, 0, 0.006]], 6, 8));
    k.add('dark', cyl(0.094, 0.098, 0.062, 20), [0, B + 0.6, 0]).add('dark', sph(0.084), [-0.022, B + 0.645, 0], [0, 0, 0], [1, 0.72, 0.95]);
    k.add('trim', box(0.012, 0.03, 0.05), [0.094, B + 0.602, 0]);
    for (const s of [-1, 1]) k.add('dark', sph(0.1), [-0.05, B + 0.6, s * 0.19], [0, s * 0.12, 0], [0.24, 0.17, 1.15]); // 帽翅
    return k.build();
  },
  // 相象：战象披锦，背负宝塔
  b() {
    const k = new Kit();
    k.add('flesh', sph(0.2, 24, 16), [-0.045, B + 0.31, 0], [0, 0, 0.06], [1.22, 0.96, 0.93]);
    k.add('flesh', sph(0.125, 20, 14), [0.2, B + 0.385, 0], [0, 0, 0], [0.95, 1.08, 1]);
    k.add('flesh', loft([[0.27, B + 0.38, 0, 0.066], [0.335, B + 0.27, 0, 0.049], [0.335, B + 0.14, 0, 0.036], [0.375, B + 0.075, 0, 0.029], [0.43, B + 0.115, 0, 0.022]], 20, 12));
    for (const s of [-1, 1]) {
      k.add('flesh', sph(0.12, 18, 12), [0.145, B + 0.385, s * 0.135], [0, s * -0.5, s * 0.1], [0.85, 1.12, 0.17]);
      k.add('trim', loft([[0.275, B + 0.31, s * 0.055, 0.02], [0.345, B + 0.255, s * 0.085, 0.017], [0.42, B + 0.285, s * 0.08, 0.005]], 10, 8));
      k.add('dark', sph(0.014), [0.295, B + 0.43, s * 0.07]);
      for (const x of [-0.2, 0.085]) { k.add('flesh', cyl(0.06, 0.066, 0.24), [x, B + 0.12, s * 0.1]); k.add('trim', tor(0.065, 0.011, 20), [x, B + 0.05, s * 0.1], [PI / 2, 0, 0]); }
    }
    k.add('flesh', loft([[-0.275, B + 0.36, 0, 0.016], [-0.315, B + 0.24, 0, 0.012], [-0.3, B + 0.15, 0, 0.016]], 8, 8));
    k.add('main', new THREE.SphereGeometry(0.206, 28, 12, 0, PI * 2, 0, 1.42), [-0.05, B + 0.315, 0], [0, 0, 0.04], [0.92, 1.0, 1.0]); // 锦鞍
    k.add('trim', tor(0.196, 0.011, 36), [-0.05, B + 0.34, 0], [PI / 2, 0, 0], [0.94, 1.03, 1]);
    k.add('main', box(0.05, 0.07, 0.12), [0.255, B + 0.5, 0], [0, 0, -0.75]).add('trim', sph(0.02), [0.28, B + 0.505, 0]);
    // 宝塔
    k.add('trim', cyl(0.095, 0.105, 0.03, 8), [-0.05, B + 0.53, 0]).add('main', cyl(0.066, 0.076, 0.085, 8), [-0.05, B + 0.58, 0]);
    k.add('trim', new THREE.ConeGeometry(0.115, 0.055, 8), [-0.05, B + 0.645, 0]).add('main', cyl(0.045, 0.05, 0.05, 8), [-0.05, B + 0.685, 0]);
    k.add('trim', new THREE.ConeGeometry(0.08, 0.07, 8), [-0.05, B + 0.74, 0]).add('trim', sph(0.02), [-0.05, B + 0.785, 0]);
    return k.build();
  },
  // 马：扬蹄战马，面帘、鞍鞯
  n() {
    const k = new Kit();
    k.add('flesh', loft([[-0.24, B + 0.3, 0, 0.085], [-0.15, B + 0.335, 0, 0.128], [-0.02, B + 0.36, 0, 0.112], [0.1, B + 0.42, 0, 0.115], [0.16, B + 0.47, 0, 0.075]], 22, 16, 0.88));
    k.add('flesh', loft([[0.1, B + 0.43, 0, 0.1], [0.17, B + 0.55, 0, 0.074], [0.215, B + 0.665, 0, 0.056], [0.25, B + 0.715, 0, 0.05]], 16, 14, 0.75));
    k.add('flesh', loft([[0.215, B + 0.73, 0, 0.05], [0.27, B + 0.7, 0, 0.056], [0.34, B + 0.63, 0, 0.039], [0.385, B + 0.58, 0, 0.033]], 14, 12, 0.8));
    for (const s of [-1, 1]) {
      k.add('flesh', new THREE.ConeGeometry(0.02, 0.075, 8), [0.215, B + 0.79, s * 0.028], [s * 0.15, 0, 0.15]);
      k.add('dark', sph(0.011), [0.295, B + 0.705, s * 0.037]);
      // 后腿撑地
      k.add('flesh', loft([[-0.19, B + 0.3, s * 0.075, 0.075], [-0.14, B + 0.19, s * 0.085, 0.042], [-0.22, B + 0.1, s * 0.085, 0.026], [-0.2, B + 0.03, s * 0.085, 0.024]], 14, 10));
      k.add('dark', cyl(0.026, 0.034, 0.045, 10), [-0.198, B + 0.02, s * 0.085]);
      // 前腿腾空
      const up = s > 0 ? 0.05 : 0;
      k.add('flesh', loft([[0.12, B + 0.4, s * 0.07, 0.052], [0.23, B + 0.36 + up, s * 0.075, 0.034], [0.25, B + 0.24 + up, s * 0.075, 0.023], [0.2, B + 0.18 + up, s * 0.075, 0.021]], 14, 10));
      k.add('dark', cyl(0.022, 0.03, 0.04, 10), [0.185, B + 0.165 + up, s * 0.075], [0, 0, -0.7]);
      k.add('trim', box(0.02, 0.17, 0.012), [-0.02, B + 0.27, s * 0.118], [s * -0.12, 0, 0]).add('trim', tor(0.026, 0.008, 14), [-0.02, B + 0.175, s * 0.13]);
    }
    k.add('dark', loft([[0.235, B + 0.79, 0, 0.022], [0.155, B + 0.73, 0, 0.04], [0.09, B + 0.62, 0, 0.044], [0.03, B + 0.5, 0, 0.03]], 16, 10, 0.5)); // 鬃
    k.add('dark', loft([[-0.28, B + 0.36, 0, 0.026], [-0.36, B + 0.37, 0, 0.045], [-0.385, B + 0.24, 0, 0.042], [-0.36, B + 0.12, 0, 0.008]], 16, 10, 0.8));
    k.add('main', loft([[-0.13, B + 0.352, 0, 0.128], [-0.02, B + 0.372, 0, 0.122], [0.065, B + 0.41, 0, 0.124]], 10, 18, 0.93)); // 鞯
    k.add('trim', loft([[-0.09, B + 0.47, 0, 0.034], [-0.03, B + 0.455, 0, 0.05], [0.04, B + 0.5, 0, 0.03]], 8, 12, 1.5)); // 鞍
    k.add('trim', loft([[0.25, B + 0.755, 0, 0.026], [0.315, B + 0.69, 0, 0.032], [0.37, B + 0.625, 0, 0.02]], 8, 10, 0.95)); // 面帘
    k.add('main', loft([[0.25, B + 0.77, 0, 0.012], [0.255, B + 0.86, 0, 0.034], [0.215, B + 0.92, 0, 0.006]], 10, 10)); // 缨
    k.add('main', loft([[0.155, B + 0.44, 0, 0.098], [0.2, B + 0.52, 0, 0.074]], 5, 16, 0.86)); // 当胸
    return k.build();
  },
  // 车：驷马战车去马，华盖高张
  r() {
    const k = new Kit(), wy = B + 0.185;
    for (const s of [-1, 1]) wheel(k, -0.03, wy, s * 0.225, 0.18, 10);
    k.add('dark', cyl(0.02, 0.02, 0.46), [-0.03, wy, 0], [PI / 2, 0, 0]);
    k.add('main', box(0.38, 0.045, 0.32), [-0.02, B + 0.24, 0]);
    k.add('main', box(0.032, 0.17, 0.32), [0.155, B + 0.33, 0]);
    for (const s of [-1, 1]) { k.add('main', box(0.32, 0.125, 0.026), [-0.01, B + 0.31, s * 0.148]); k.add('trim', box(0.34, 0.018, 0.034), [-0.01, B + 0.378, s * 0.148]); }
    k.add('trim', box(0.04, 0.02, 0.34), [0.155, B + 0.42, 0]).add('trim', cyl(0.052, 0.052, 0.014, 20), [0.175, B + 0.335, 0], [0, 0, PI / 2]);
    for (const s of [-1, 1]) k.add('dark', loft([[0.12, B + 0.225, s * 0.07, 0.016], [0.3, B + 0.2, s * 0.06, 0.014], [0.41, B + 0.26, s * 0.05, 0.012]], 8, 8));
    k.add('trim', cyl(0.013, 0.013, 0.16, 8), [0.41, B + 0.262, 0], [PI / 2, 0, 0]);
    k.add('trim', cyl(0.014, 0.016, 0.44, 10), [-0.03, B + 0.46, 0]);
    k.add('main', lathe([[0.29, B + 0.6], [0.292, B + 0.635], [0.2, B + 0.7], [0.09, B + 0.735], [0, B + 0.745]], 24), [-0.03, 0, 0]); // 华盖
    k.add('main', new THREE.CircleGeometry(0.288, 24), [-0.03, B + 0.612, 0], [PI / 2, 0, 0]);
    k.add('trim', tor(0.291, 0.012, 36), [-0.03, B + 0.615, 0], [PI / 2, 0, 0]).add('trim', sph(0.03), [-0.03, B + 0.765, 0]).add('trim', sph(0.017), [-0.03, B + 0.805, 0]);
    for (let i = 0; i < 12; i++) { const a = i / 12 * PI * 2; k.add('trim', sph(0.014, 8, 6), [-0.03 + Math.cos(a) * 0.29, B + 0.585, Math.sin(a) * 0.29]); }
    return k.build();
  },
  // 炮砲：青铜将军炮，两轮炮架
  c() {
    const k = new Kit(), wy = B + 0.15;
    for (const s of [-1, 1]) { wheel(k, 0.02, wy, s * 0.185, 0.145); k.add('main', box(0.4, 0.085, 0.045), [-0.05, B + 0.2, s * 0.108], [0, 0, 0.3]); }
    k.add('dark', cyl(0.018, 0.018, 0.4), [0.02, wy, 0], [PI / 2, 0, 0]).add('main', box(0.09, 0.05, 0.2), [-0.22, B + 0.07, 0], [0, 0, 0.3]);
    const tilt = -PI / 2 + 0.42, o: [number, number, number] = [0.02, B + 0.31, 0];
    const at = (d: number): [number, number, number] => [o[0] + Math.cos(0.42) * d, o[1] + Math.sin(0.42) * d, 0];
    k.add('trim', lathe([[0, -0.24], [0.035, -0.235], [0.045, -0.2], [0.09, -0.19], [0.108, -0.15], [0.102, -0.02], [0.083, 0.12], [0.078, 0.25], [0.1, 0.275], [0.1, 0.32], [0.058, 0.325], [0.052, 0.2]], 28), o, [0, 0, tilt]);
    k.add('dark', new THREE.CircleGeometry(0.056, 20), at(0.3), [0, PI / 2, 0.42]);
    for (const d of [-0.12, 0.05, 0.18]) k.add('main', tor(d < 0 ? 0.107 : d < 0.1 ? 0.096 : 0.083, 0.014, 24), at(d), [0, PI / 2, 0.42]);
    k.add('trim', sph(0.034), at(-0.255));
    k.add('dark', loft([[-0.12, B + 0.345, 0, 0.007], [-0.14, B + 0.42, 0, 0.007], [-0.18, B + 0.445, 0, 0.006]], 8, 6)).add('main', sph(0.018), [-0.185, B + 0.447, 0]); // 引信
    for (const [x, z] of [[-0.16, -0.27], [-0.07, -0.28], [-0.115, -0.275]]) k.add('dark', sph(0.04), [x, B + 0.038 + (x === -0.115 ? 0.065 : 0), z]);
    return k.build();
  },
  // 兵卒：尖顶盔、圆盾、红缨枪
  p() {
    const k = new Kit();
    for (const s of [-1, 1]) k.add('dark', cyl(0.042, 0.05, 0.14, 12), [s * 0.035, B + 0.07, s * 0.055], [0, 0, s * 0.18]);
    k.add('main', lathe([[0, B + 0.1], [0.145, B + 0.1], [0.15, B + 0.115], [0.108, B + 0.24], [0.118, B + 0.31], [0.085, B + 0.365], [0.035, B + 0.38], [0, B + 0.38]], 22));
    k.add('trim', tor(0.112, 0.015, 24), [0, B + 0.225, 0], [PI / 2, 0, 0]).add('trim', tor(0.147, 0.009, 26), [0, B + 0.108, 0], [PI / 2, 0, 0]);
    head(k, B + 0.455, 0.083);
    k.add('trim', lathe([[0.1, B + 0.47], [0.105, B + 0.485], [0.088, B + 0.53], [0.04, B + 0.575], [0.014, B + 0.61], [0, B + 0.625]], 20)).add('main', loft([[0, B + 0.61, 0, 0.012], [-0.015, B + 0.655, 0, 0.026], [-0.05, B + 0.63, 0, 0.006]], 8, 8));
    k.add('main', loft([[0.0, B + 0.32, 0.1, 0.036], [0.08, B + 0.26, 0.14, 0.034], [0.13, B + 0.25, 0.13, 0.03]], 8, 8)); // 盾臂
    k.add('main', new THREE.SphereGeometry(0.24, 24, 8, 0, PI * 2, 0, 0.62), [-0.035, B + 0.235, 0.1], [0, -0.45, -PI / 2], [1, 1, 1]);
    k.add('trim', tor(0.139, 0.012, 28), [0.142, B + 0.235, 0.185], [0, PI / 2 - 0.45, 0]).add('trim', sph(0.032), [0.185, B + 0.235, 0.2]);
    k.add('main', loft([[0.0, B + 0.32, -0.1, 0.036], [0.05, B + 0.25, -0.17, 0.03], [0.1, B + 0.29, -0.18, 0.028]], 8, 8)).add('flesh', sph(0.03), [0.105, B + 0.295, -0.18]);
    k.add('dark', cyl(0.011, 0.011, 0.72, 8), [0.11, B + 0.37, -0.182]).add('trim', new THREE.ConeGeometry(0.027, 0.1, 8), [0.11, B + 0.78, -0.182], [0, 0, 0], [1, 1, 0.5]);
    k.add('main', new THREE.ConeGeometry(0.038, 0.075, 12), [0.11, B + 0.695, -0.182]);
    return k.build();
  },
};
export const FIGURE_H: Record<string, number> = { k: 1.18, a: 0.94, b: 1.04, n: 1.2, r: 1.05, c: 0.85, p: 1.06 };

/** 立体棋子的缩放；座基不变，人物略微放大更醒目 */
const FIG_SCALE: Record<string, number> = { k: 1.16, a: 1.16, b: 1.16, n: 1.18, r: 1.12, c: 1.26, p: 1.12 };

export interface PieceFactory {
  make(color: string, type: string): THREE.Group;
  dispose(): void;
}

export function createFactory(theme: Theme, set: PieceSet): PieceFactory {
  const trash: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => { trash.push(x); return x; };
  const phys = (o: THREE.MeshPhysicalMaterialParameters) => keep(new THREE.MeshPhysicalMaterial(o));

  // —— 经典棋子 ——
  const R = DISC_R, H = DISC_H;
  const drum = keep(lathe([[0, 0], [R * 0.84, 0], [R * 0.92, 0.012], [R * 0.985, H * 0.32], [R, H * 0.52], [R * 0.975, H * 0.76], [R * 0.93, H * 0.93], [R * 0.885, H * 0.99], [R * 0.86, H]], 56));
  const top = keep(new THREE.CircleGeometry(R * 0.862, 56)); top.rotateX(-PI / 2);
  const sideMat: Record<string, THREE.Material> = {}, topMat: Record<string, THREE.Material> = {};
  const look = (c: string): SideLook => (c === 'w' ? theme.red : theme.black);
  const sideOf = (c: string) => sideMat[c] ??= phys({ color: new THREE.Color(look(c).body).multiplyScalar(0.86), roughness: look(c).rough, metalness: look(c).metal, clearcoat: look(c).coat, clearcoatRoughness: 0.25 });
  const topOf = (c: string, t: string) => {
    const key = c + t;
    if (!topMat[key]) {
      const L = look(c), { map, bump } = discTextures(theme, L, glyphOf(c, t)); keep(map); keep(bump);
      topMat[key] = phys({ map, bumpMap: bump, bumpScale: 3.2, roughness: L.rough, metalness: L.metal, clearcoat: L.coat * 0.7, clearcoatRoughness: 0.3 });
    }
    return topMat[key];
  };

  // —— 立体棋子 ——
  const geo: Record<string, Parts> = {};
  const baseGeo = keep(lathe([[0, 0], [0.42, 0], [0.435, 0.014], [0.425, 0.04], [0.395, 0.052], [0.39, 0.07], [0.402, 0.082], [0.4, B - 0.008], [0.385, B], [0, B]], 44));
  const rimGeo = keep(tor(0.428, 0.011, 48)); rimGeo.rotateX(PI / 2); rimGeo.translate(0, 0.03, 0);
  let ringGeo: THREE.BufferGeometry | null = null;
  const plateGeo = keep(cyl(0.185, 0.2, 0.05, 36)), plateTop = keep(new THREE.CircleGeometry(0.183, 36)); plateTop.rotateX(-PI / 2);
  const mats: Record<string, Record<Slot | 'base', THREE.Material>> = {};
  const matsOf = (c: string) => {
    if (mats[c]) return mats[c];
    const L = look(c), glossy = theme.id === 'qingci' ? 0.18 : theme.id === 'xuanzhi' ? 0.5 : 0.36;
    return (mats[c] = {
      main: phys({ color: L.main, roughness: glossy, metalness: 0, clearcoat: L.coat * 0.8, clearcoatRoughness: 0.3, side: THREE.DoubleSide }),
      trim: phys({ color: L.trim, roughness: 0.3, metalness: L.trimMetal }),
      flesh: phys({ color: L.flesh, roughness: glossy + 0.12, metalness: 0, clearcoat: L.coat * 0.4, clearcoatRoughness: 0.4 }),
      dark: phys({ color: c === 'w' ? '#3a2018' : '#15171b', roughness: 0.55, metalness: 0.05 }),
      base: phys({ color: new THREE.Color(L.main).multiplyScalar(0.72), roughness: glossy, clearcoat: L.coat, clearcoatRoughness: 0.2 }),
    });
  };
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, recv = true) => { const x = new THREE.Mesh(g, m); x.castShadow = true; x.receiveShadow = recv; return x; };

  return {
    make(color, type) {
      const g = new THREE.Group();
      if (set === 'classic') {
        g.add(mesh(drum, sideOf(color)));
        const t = mesh(top, topOf(color, type)); t.position.y = H; t.castShadow = false; t.name = 'label'; g.add(t);
        return g;
      }
      const M = matsOf(color);
      if (!geo[type]) { geo[type] = BUILD[type](); Object.values(geo[type]).forEach(x => keep(x!)); }
      g.add(mesh(baseGeo, M.base), mesh(rimGeo, M.trim));
      const fig = new THREE.Group(); fig.name = 'figure';
      for (const s of Object.keys(geo[type]) as Slot[]) fig.add(mesh(geo[type][s]!, M[s]));
      const k = FIG_SCALE[type]; fig.scale.setScalar(k); fig.position.y = B * (1 - k);
      fig.position.z = type === 'k' ? -0.08 : -0.04; g.add(fig);
      // 字牌：始终朝向观者
      const label = new THREE.Group(); label.name = 'label';
      const tilt = new THREE.Group(); tilt.position.set(0, B + 0.07, 0.335); tilt.rotation.x = 0.72;
      const pt = mesh(plateTop, topOf(color, type)); pt.position.y = 0.0255; pt.castShadow = false;
      const ring = mesh(keepRing(), M.trim); ring.position.y = 0.022;
      tilt.add(mesh(plateGeo, M.base), pt, ring); label.add(tilt); g.add(label);
      return g;
    },
    dispose() { trash.forEach(t => t.dispose()); },
  };
  function keepRing() { return (ringGeo ??= (() => { const r = keep(tor(0.188, 0.014, 40)); r.rotateX(PI / 2); return r; })()); }
}
