/** 特效：粒子、碎块、冲击波、刀光、炮弹 */
import * as THREE from 'three';
import { dotTexture } from './textures';

const rnd = (a = 1, b = 0) => b + Math.random() * (a - b);

class Points {
  readonly obj: THREE.Points;
  private n: number; private head = 0; live = 0;
  private p: Float32Array; private c: Float32Array; private s: Float32Array; private a: Float32Array;
  private v: Float32Array; private life: Float32Array; private max: Float32Array; private s0: Float32Array; private g: Float32Array; private a0: Float32Array;
  constructor(n: number, additive: boolean, map: THREE.Texture) {
    this.n = n;
    this.p = new Float32Array(n * 3); this.c = new Float32Array(n * 3); this.v = new Float32Array(n * 3);
    this.s = new Float32Array(n); this.a = new Float32Array(n); this.life = new Float32Array(n); this.max = new Float32Array(n).fill(1);
    this.s0 = new Float32Array(n); this.g = new Float32Array(n); this.a0 = new Float32Array(n);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); geo.setAttribute('color', new THREE.BufferAttribute(this.c, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(this.s, 1)); geo.setAttribute('alpha', new THREE.BufferAttribute(this.a, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: map }, k: { value: 800 } }, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: 'attribute float size,alpha;attribute vec3 color;varying vec4 vc;uniform float k;void main(){vc=vec4(color,alpha);vec4 m=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*m;gl_PointSize=size*k/-m.z;}',
      fragmentShader: 'varying vec4 vc;uniform sampler2D map;void main(){float a=texture2D(map,gl_PointCoord).a*vc.a;if(a<.004)discard;gl_FragColor=vec4(vc.rgb,a);}',
    });
    this.obj = new THREE.Points(geo, mat); this.obj.frustumCulled = false; this.obj.renderOrder = 5;
  }
  setScale(k: number) { (this.obj.material as THREE.ShaderMaterial).uniforms.k.value = k; }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, col: THREE.Color, size: number, life: number, grav: number, alpha = 1) {
    const i = this.head; this.head = (i + 1) % this.n;
    this.p.set([x, y, z], i * 3); this.v.set([vx, vy, vz], i * 3); this.c.set([col.r, col.g, col.b], i * 3);
    this.s0[i] = size; this.life[i] = this.max[i] = life; this.g[i] = grav; this.a0[i] = alpha;
  }
  step(dt: number, grow: number, drag: number) {
    this.live = 0; const dk = Math.exp(-drag * dt);
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.a[i] = 0; this.s[i] = 0; continue; }
      this.life[i] -= dt; this.live++;
      const t = Math.max(0, this.life[i] / this.max[i]), j = i * 3;
      this.v[j] *= dk; this.v[j + 2] *= dk; this.v[j + 1] = this.v[j + 1] * dk - this.g[i] * dt;
      this.p[j] += this.v[j] * dt; this.p[j + 1] = Math.max(0.03, this.p[j + 1] + this.v[j + 1] * dt); this.p[j + 2] += this.v[j + 2] * dt;
      this.a[i] = this.a0[i] * (t < 0.7 ? t / 0.7 : 1) * Math.min(1, (1 - t) * 12); this.s[i] = this.s0[i] * (1 + grow * (1 - t));
    }
    for (const k of ['position', 'color', 'size', 'alpha']) this.obj.geometry.attributes[k].needsUpdate = true;
  }
}

export class Effects {
  readonly root = new THREE.Group();
  private fire: Points; private dust: Points;
  private chunk: THREE.InstancedMesh;
  private bits: { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; w: THREE.Vector3; s: number; life: number }[] = [];
  private bitHead = 0;
  private rings: { m: THREE.Mesh; t: number; dur: number; size: number }[] = [];
  private arcs: { m: THREE.Mesh; t: number; dur: number }[] = [];
  private flash = new THREE.PointLight('#ffb066', 0, 9, 1.6);
  private M = new THREE.Matrix4(); private Q = new THREE.Quaternion(); private S = new THREE.Vector3();
  smokeColor = new THREE.Color('#8d8276');

  constructor() {
    const dot = dotTexture();
    this.fire = new Points(420, true, dot); this.dust = new Points(420, false, dot);
    const g = new THREE.DodecahedronGeometry(0.085, 0); g.scale(1, 0.62, 0.8);
    this.chunk = new THREE.InstancedMesh(g, new THREE.MeshPhysicalMaterial({ roughness: 0.45, clearcoat: 0.3 }), 150);
    this.chunk.castShadow = true; this.chunk.frustumCulled = false; this.chunk.visible = false;
    for (let i = 0; i < 150; i++) { this.bits.push({ p: new THREE.Vector3(0, -9, 0), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), s: 0, life: 0 }); this.chunk.setColorAt(i, new THREE.Color('#fff')); }
    this.root.add(this.fire.obj, this.dust.obj, this.chunk, this.flash);
    const rg = new THREE.PlaneGeometry(2, 2); rg.rotateX(-Math.PI / 2);
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(rg, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color('#fff') }, a: { value: 0 }, w: { value: 0.1 } },
        vertexShader: 'varying vec2 u;void main(){u=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: 'varying vec2 u;uniform vec3 c;uniform float a,w;void main(){float r=length(u);float d=smoothstep(1.,.97,r)*smoothstep(1.-w*3.,.97,r);gl_FragColor=vec4(c,d*d*a);}',
      })); m.visible = false; m.renderOrder = 4; this.root.add(m); this.rings.push({ m, t: 1, dur: 1, size: 1 });
    }
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color('#fff') }, t: { value: 0 } },
        vertexShader: 'varying vec2 u;void main(){u=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: `varying vec2 u;uniform vec3 c;uniform float t;void main(){float r=length(u),an=atan(u.y,u.x)/3.14159;
          float head=mix(-.9,1.1,min(1.,t*1.8));float tail=smoothstep(head-1.1,head,an)*step(an,head);
          float thick=.17*smoothstep(-1.,0.,an)*smoothstep(1.,.2,an)+.02;float band=smoothstep(thick,0.,abs(r-.8));
          gl_FragColor=vec4(mix(c,vec3(1.),band*.7),band*tail*(1.-t*t)*1.4);}`,
      })); m.visible = false; m.renderOrder = 8; this.root.add(m); this.arcs.push({ m, t: 1, dur: 1 });
    }
  }
  get active() { return this.fire.live > 0 || this.dust.live > 0 || this.chunk.visible || this.rings.some(r => r.m.visible) || this.arcs.some(r => r.m.visible) || this.flash.intensity > 0.02; }
  setScale(px: number) { this.fire.setScale(px); this.dust.setScale(px); }

  puff(p: THREE.Vector3, n = 10, power = 1, col = this.smokeColor) {
    for (let i = 0; i < n; i++) {
      const a = rnd(Math.PI * 2), s = rnd(1.3, 0.5) * power, c = col.clone().multiplyScalar(rnd(1.15, 0.8));
      this.dust.emit(p.x + Math.cos(a) * 0.3, 0.06, p.z + Math.sin(a) * 0.3, Math.cos(a) * s, rnd(0.5, 0.1) * power, Math.sin(a) * s, c, rnd(0.32, 0.16) * Math.sqrt(power), rnd(0.75, 0.4), 0, 0.42);
    }
  }
  trail(p: THREE.Vector3, col = this.smokeColor) {
    this.dust.emit(p.x + rnd(0.12, -0.12), p.y + rnd(0.1), p.z + rnd(0.12, -0.12), rnd(0.3, -0.3), rnd(0.5, 0.1), rnd(0.3, -0.3), col, rnd(0.26, 0.14), rnd(0.6, 0.3), 0, 0.4);
  }
  ember(p: THREE.Vector3, col: THREE.Color, n = 1) {
    for (let i = 0; i < n; i++) this.fire.emit(p.x, p.y, p.z, rnd(0.5, -0.5), rnd(0.6, -0.1), rnd(0.5, -0.5), col, rnd(0.2, 0.08), rnd(0.35, 0.15), 0, 0.9);
  }
  sparks(p: THREE.Vector3, col: THREE.Color, n = 24, power = 1) {
    for (let i = 0; i < n; i++) {
      const a = rnd(Math.PI * 2), s = rnd(4.2, 1.2) * power;
      this.fire.emit(p.x, p.y, p.z, Math.cos(a) * s, rnd(4, 1) * power, Math.sin(a) * s, col, rnd(0.1, 0.045), rnd(0.55, 0.25), 9, 1);
    }
  }
  explode(p: THREE.Vector3) {
    const A = new THREE.Color('#ff7a1c'), Bc = new THREE.Color('#ffd27a'), C = new THREE.Color('#4a413b');
    for (let i = 0; i < 46; i++) {
      const a = rnd(Math.PI * 2), e = rnd(1.5), s = rnd(2.4, 0.5);
      this.fire.emit(p.x, p.y + 0.12, p.z, Math.cos(a) * Math.cos(e) * s, Math.sin(e) * s * 1.2, Math.sin(a) * Math.cos(e) * s, Math.random() < 0.5 ? A : Bc, rnd(0.75, 0.3), rnd(0.42, 0.18), -1.2, 0.85);
    }
    for (let i = 0; i < 26; i++) {
      const a = rnd(Math.PI * 2), s = rnd(1.3, 0.2);
      this.dust.emit(p.x, p.y + 0.2, p.z, Math.cos(a) * s, rnd(1.7, 0.5), Math.sin(a) * s, C.clone().multiplyScalar(rnd(1.7, 0.8)), rnd(0.85, 0.4), rnd(1.15, 0.6), -0.4, 0.5);
    }
    this.sparks(p, Bc, 30, 1.15); this.light(p, '#ff9a4a', 60);
  }
  light(p: THREE.Vector3, col: string, k: number) { this.flash.color.set(col); this.flash.position.set(p.x, p.y + 0.8, p.z); this.flash.intensity = k; }

  /** 棋子碎裂：两种颜色的碎块沿受力方向飞散 */
  shatter(p: THREE.Vector3, cols: THREE.Color[], dir: THREE.Vector3, n = 26, power = 1) {
    this.chunk.visible = true;
    for (let i = 0; i < n; i++) {
      const k = this.bitHead; this.bitHead = (k + 1) % this.bits.length; const b = this.bits[k], a = rnd(Math.PI * 2), q = rnd(0.36);
      b.p.set(p.x + Math.cos(a) * q, p.y + rnd(0.5, 0.06), p.z + Math.sin(a) * q);
      b.v.set(Math.cos(a) * rnd(2.2, 0.4) + dir.x * rnd(3.4, 0.6), rnd(4.2, 1.6), Math.sin(a) * rnd(2.2, 0.4) + dir.z * rnd(3.4, 0.6)).multiplyScalar(power);
      b.r.set(rnd(6), rnd(6), rnd(6)); b.w.set(rnd(14, -14), rnd(14, -14), rnd(14, -14)); b.s = rnd(1.35, 0.4); b.life = rnd(1.35, 0.85);
      this.chunk.setColorAt(k, cols[Math.random() < 0.72 ? 0 : cols.length - 1]);
    }
    this.chunk.instanceColor!.needsUpdate = true;
  }
  ring(p: THREE.Vector3, col: string, size = 1.6, dur = 0.5) {
    const r = this.rings.find(x => !x.m.visible) ?? this.rings[0];
    r.t = 0; r.dur = dur; r.size = size; r.m.visible = true; r.m.position.set(p.x, 0.035, p.z); ((r.m.material as THREE.ShaderMaterial).uniforms.c.value as THREE.Color).set(col);
  }
  slash(p: THREE.Vector3, col: string, cam: THREE.Camera, roll = 0) {
    const r = this.arcs.find(x => !x.m.visible) ?? this.arcs[0];
    r.t = 0; r.dur = 0.34; r.m.visible = true; r.m.position.set(p.x, 0.5, p.z); r.m.quaternion.copy(cam.quaternion); r.m.rotateZ(roll);
    ((r.m.material as THREE.ShaderMaterial).uniforms.c.value as THREE.Color).set(col);
  }

  step(dt: number) {
    this.fire.step(dt, 0.5, 2.6); this.dust.step(dt, 1.6, 2.4);
    this.flash.intensity = this.flash.intensity > 0.05 ? this.flash.intensity * Math.exp(-11 * dt) : 0;
    if (this.chunk.visible) {
      let live = 0;
      this.bits.forEach((b, i) => {
        if (b.life > 0) {
          live++; b.life -= dt; b.v.y -= 13 * dt; b.p.addScaledVector(b.v, dt);
          if (b.p.y < 0.05 && Math.abs(b.p.x) < 4.95 && Math.abs(b.p.z) < 5.45) { b.p.y = 0.05; b.v.y *= -0.38; b.v.x *= 0.62; b.v.z *= 0.62; b.w.multiplyScalar(0.5); }
          b.r.x += b.w.x * dt; b.r.y += b.w.y * dt; b.r.z += b.w.z * dt;
        }
        const s = b.life > 0 ? b.s * Math.min(1, b.life / 0.3) : 0;
        this.chunk.setMatrixAt(i, this.M.compose(b.p, this.Q.setFromEuler(b.r), this.S.setScalar(s)));
      });
      this.chunk.instanceMatrix.needsUpdate = true; if (!live) this.chunk.visible = false;
    }
    for (const r of this.rings) if (r.m.visible) {
      r.t += dt / r.dur; if (r.t >= 1) { r.m.visible = false; continue; }
      const e = 1 - (1 - r.t) ** 3; r.m.scale.setScalar(0.3 + r.size * e);
      const u = (r.m.material as THREE.ShaderMaterial).uniforms; u.a.value = (1 - r.t) * 0.95; u.w.value = 0.12 * (1 - r.t) + 0.03;
    }
    for (const r of this.arcs) if (r.m.visible) {
      r.t += dt / r.dur; if (r.t >= 1) { r.m.visible = false; continue; }
      (r.m.material as THREE.ShaderMaterial).uniforms.t.value = r.t;
    }
  }
}
