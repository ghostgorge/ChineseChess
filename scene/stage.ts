/**
 * 棋局舞台：棋盘、棋子、灯光、镜头、景深后期，以及走子 / 攻击编排。
 * 只在画面有变化时渲染，静止时不占用 GPU。
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Theme, PieceSet } from './themes';
import { boardTextures, tableTexture, goboTexture, surface, BOARD_W, BOARD_H } from './textures';
import { createFactory, FIGURE_H, DISC_H, type PieceFactory } from './pieces';
import { Effects } from './fx';

export interface ScenePiece { id: number; color: string; type: string; x: number; y: number }
export interface Marks {
  selected?: { x: number; y: number } | null;
  targets?: { x: number; y: number; capture: boolean }[];
  last?: { from: { x: number; y: number }; to: { x: number; y: number } } | null;
  check?: { x: number; y: number } | null;
  hint?: { from: { x: number; y: number }; to: { x: number; y: number } } | null;
}
export type Sfx = 'pick' | 'place' | 'slide' | 'hit' | 'cannon' | 'boom' | 'stomp' | 'slash' | 'gallop';
export interface Insets { left: number; right: number; top: number; bottom: number }

interface Node { id: number; color: string; type: string; x: number; y: number; g: THREE.Group; yaw: number }

const wx = (x: number) => x - 4, wz = (y: number) => y - 4.5;
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const easeIn = (t: number) => t * t * t;
const easeIO = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const lin = (t: number) => t;

export class Stage {
  onSquare: ((x: number, y: number) => void) | null = null;
  onSfx: (s: Sfx, power?: number) => void = () => {};
  /** 动作倍速；0 表示直接到位（减少动态效果） */
  speed = 1;

  private r: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(27, 1, 1, 90);
  private world = new THREE.Group();
  private decor = new THREE.Group();
  private marks = new THREE.Group();
  private fx = new Effects();
  private key = new THREE.SpotLight('#fff', 1, 0, 0.72, 0.5, 2);
  private hemi = new THREE.HemisphereLight();
  private factory!: PieceFactory;
  private theme!: Theme;
  private set: PieceSet = 'classic';
  private nodes = new Map<number, Node>();
  private tweens: { t: number; dur: number; fn: (k: number) => void; ease: (t: number) => number; done: () => void }[] = [];
  private dirty = true; private raf = 0; private last = 0; private dead = false;
  private pulse: ((t: number) => void)[] = [];
  private trash: { dispose(): void }[] = [];

  // 镜头
  private view: 'tilt' | 'top' = 'tilt';
  private az = 0; private azT = 0; private el = 0.9; private elT = 0.9; private dist = 24; private distT = 24;
  private userAz = 0; private userEl = 0; private userZoom = 1;
  private off = { x: 0, y: 0 }; private offT = { x: 0, y: 0 };
  private look = new THREE.Vector3(); private push = 0; private shake = 0;
  private insets: Insets = { left: 0, right: 0, top: 0, bottom: 0 };
  private w = 1; private h = 1;

  // 后期
  private rt: THREE.WebGLRenderTarget | null = null;
  private post!: THREE.ShaderMaterial; private quad!: THREE.Mesh; private ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private dof = true; private slow = 0; private tier = 0; private ema = 0.016; private focusPull = 0; private focusAt = new THREE.Vector3();
  /** 自动降级后通知界面 */
  onDegrade: (() => void) | null = null; autoQuality = true;

  constructor(private canvas: HTMLCanvasElement) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.r.toneMapping = THREE.ACESFilmicToneMapping;
    this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene.add(this.world, this.decor, this.marks, this.fx.root, this.hemi, this.key, this.key.target);
    this.key.castShadow = true;
    const s = this.key.shadow; s.mapSize.set(2048, 2048); s.camera.near = 6; s.camera.far = 32; s.bias = -0.0004; s.normalBias = 0.018; s.radius = 5; s.intensity = 0.82;
    this.initPost(); this.bindInput();
    this.last = performance.now(); this.raf = requestAnimationFrame(this.loop);
  }

  dispose() {
    this.dead = true; cancelAnimationFrame(this.raf); this.factory?.dispose(); this.trash.forEach(t => t.dispose());
    this.rt?.dispose(); this.r.dispose(); this.unbind();
  }

  // ───────────────────────── 场景搭建 ─────────────────────────

  setTheme(t: Theme, set: PieceSet) {
    const themeChanged = this.theme !== t;
    this.theme = t; this.set = set;
    if (themeChanged) this.buildWorld();
    const old = this.factory; this.factory = createFactory(t, set);
    for (const n of this.nodes.values()) { this.world.remove(n.g); n.g = this.spawn(n.color, n.type, n.yaw); n.g.position.set(wx(n.x), 0, wz(n.y)); this.world.add(n.g); }
    old?.dispose(); this.invalidate();
  }

  private buildWorld() {
    const t = this.theme, own = <T extends { dispose(): void }>(x: T) => { this.trash.push(x); return x; };
    this.trash.forEach(x => x.dispose()); this.trash = []; this.decor.clear();
    this.scene.background = new THREE.Color(t.fog); this.scene.fog = new THREE.Fog(t.fog, 26, 52);
    this.r.toneMappingExposure = t.light.exposure;
    this.key.color.set(t.light.key); this.key.intensity = t.light.keyI * 2.3; this.key.map = own(goboTexture(t.gobo));
    this.hemi.color.set(t.light.fill); this.hemi.groundColor.set(t.light.envBottom); this.hemi.intensity = t.light.fillI;
    this.fx.smokeColor.set(t.board.kind === 'lacquer' ? '#8a5a44' : t.board.kind === 'glaze' ? '#cfe6da' : t.board.kind === 'paper' ? '#6f6a62' : '#d8b68a');
    // 环境反射：渐变穹顶 + 柔光窗
    const es = new THREE.Scene(), dome = new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, uniforms: { a: { value: new THREE.Color(t.light.envTop) }, b: { value: new THREE.Color(t.light.envBottom) } },
      vertexShader: 'varying float h;void main(){h=normalize(position).y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'varying float h;uniform vec3 a,b;void main(){gl_FragColor=vec4(mix(b*.55,a*.85,smoothstep(-.25,.85,h)),1.);}',
    }));
    es.add(dome);
    for (const [x, y, z, s, k] of [[-11, 7, -7, 5, 4.5], [11, 6, 2, 3.4, 3], [3, 7, 12, 4, 2.5]]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(s, s), new THREE.MeshBasicMaterial({ color: new THREE.Color(t.light.key).multiplyScalar(k), side: THREE.DoubleSide }));
      p.position.set(x, y, z); p.lookAt(0, 0, 0); es.add(p);
    }
    const pm = new THREE.PMREMGenerator(this.r), env = pm.fromScene(es, 0.03); pm.dispose(); own(env);
    this.scene.environment = env.texture; this.scene.environmentIntensity = t.light.env;

    // 桌面
    const tableTex = own(tableTexture(t));
    const table = new THREE.Mesh(own(new THREE.PlaneGeometry(110, 110)), own(new THREE.MeshPhysicalMaterial({ map: tableTex, roughness: t.table.rough, metalness: 0, clearcoat: t.table.kind === 'stone' ? 0.5 : 0, clearcoatRoughness: 0.35 })));
    table.rotation.x = -Math.PI / 2; table.position.y = -0.62; table.receiveShadow = true; this.decor.add(table);
    // 棋盘
    const bt = boardTextures(t); own(bt.map); own(bt.bump); own(bt.orm);
    const frame = new THREE.Mesh(own(new RoundedBoxGeometry(BOARD_W + 0.5, 0.56, BOARD_H + 0.5, 4, 0.1)), own(this.frameMat(t, own)));
    frame.position.y = -0.3; frame.castShadow = frame.receiveShadow = true;
    const face = new THREE.Mesh(own(new THREE.PlaneGeometry(BOARD_W, BOARD_H)), own(new THREE.MeshPhysicalMaterial({
      map: bt.map, bumpMap: bt.bump, bumpScale: t.board.lineMetal ? -2 : 2.2, roughnessMap: bt.orm, metalnessMap: bt.orm, roughness: 1, metalness: t.board.lineMetal ? 1 : 0,
      clearcoat: t.board.coat * 0.6, clearcoatRoughness: 0.28,
    })));
    face.rotation.x = -Math.PI / 2; face.receiveShadow = true; this.decor.add(frame, face);
    const trim = new THREE.Mesh(own(this.trimGeo()), own(new THREE.MeshPhysicalMaterial({ color: t.red.trim, metalness: t.id === 'xuanzhi' ? 0 : 0.8, roughness: 0.35 })));
    trim.position.y = -0.012; if (t.id !== 'xuanzhi') this.decor.add(trim);
    this.props(own);
  }
  private frameMat(t: Theme, own: <T extends { dispose(): void }>(x: T) => T) {
    const c = new THREE.CanvasTexture(surface(t.board.kind === 'paper' ? 'wood' : t.board.kind === 'lacquer' ? 'lacquer' : t.board.kind === 'glaze' ? 'stone' : 'wood', t.board.frame, t.board.frameDark, 512, 512, 1.4)); c.colorSpace = THREE.SRGBColorSpace; own(c);
    return new THREE.MeshPhysicalMaterial({ map: c, roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.25 });
  }
  private trimGeo() {
    const s = new THREE.Shape(), rect = (p: THREE.Path, w: number, h: number) => { p.moveTo(-w, -h); p.lineTo(w, -h); p.lineTo(w, h); p.lineTo(-w, h); p.closePath(); };
    rect(s, BOARD_W / 2 + 0.05, BOARD_H / 2 + 0.05); const hole = new THREE.Path(); rect(hole, BOARD_W / 2, BOARD_H / 2); s.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.022, bevelEnabled: false }); g.rotateX(-Math.PI / 2); return g;
  }
  /** 案头小物：茶盏与线装棋谱，落在焦外 */
  private props(own: <T extends { dispose(): void }>(x: T) => T) {
    const t = this.theme, add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, ry = 0, p: THREE.Object3D = this.decor) => { const o = new THREE.Mesh(own(g), own(m)); o.position.set(x, y, z); o.rotation.y = ry; o.castShadow = o.receiveShadow = true; p.add(o); return o; };
    const pts = (a: number[][]) => a.map(q => new THREE.Vector2(q[0], q[1]));
    const glaze = new THREE.MeshPhysicalMaterial({ color: t.id === 'qingci' ? '#e4f2ea' : t.id === 'jinqi' ? '#1d1a1a' : '#eef0ea', roughness: 0.15, clearcoat: 1, side: THREE.DoubleSide });
    const Y = -0.62, cx = 7.3, cz = -3.6;
    add(new THREE.LatheGeometry(pts([[0, 0], [0.8, 0.02], [1.15, 0.16], [1.18, 0.2], [0.8, 0.07], [0, 0.06]]), 48), glaze, cx, Y, cz);
    add(new THREE.LatheGeometry(pts([[0, 0.08], [0.34, 0.08], [0.36, 0.16], [0.62, 0.42], [0.76, 0.82], [0.8, 0.98], [0.76, 0.97], [0.7, 0.8], [0.55, 0.44], [0.2, 0.24], [0, 0.22]]), 48), glaze, cx, Y, cz);
    add(new THREE.CircleGeometry(0.71, 40).rotateX(-Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: '#8a4a12', roughness: 0.05, clearcoat: 1 }), cx, Y + 0.8, cz);
    const cover = document.createElement('canvas'); cover.width = 256; cover.height = 340; const g = cover.getContext('2d')!;
    g.fillStyle = t.id === 'jinqi' ? '#7d1a12' : '#23385a'; g.fillRect(0, 0, 256, 340); g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(232, 0); g.lineTo(232, 340); for (const y of [36, 125, 215, 304]) { g.moveTo(232, y); g.lineTo(256, y); } g.stroke();
    g.fillStyle = '#efe6cf'; g.fillRect(20, 20, 50, 200); g.strokeStyle = '#222'; g.lineWidth = 1.5; g.strokeRect(25, 25, 40, 190);
    g.fillStyle = '#1c1a17'; g.font = '34px "XQ Glyph","LXGW WenKai TC",KaiTi,serif'; g.textAlign = 'center'; [...'橘中秘'].forEach((c, i) => g.fillText(c, 45, 72 + i * 46));
    const ct = own(new THREE.CanvasTexture(cover)); ct.colorSpace = THREE.SRGBColorSpace;
    const paper = own(new THREE.MeshStandardMaterial({ color: '#e9dcc0', roughness: 0.95 })), skin = own(new THREE.MeshStandardMaterial({ map: ct, roughness: 0.8 }));
    for (const [i, ry] of [[0, 0.32], [1, 0.16]]) { const b = new THREE.Mesh(own(new THREE.BoxGeometry(2.4, 0.26, 3.2)), [paper, paper, skin, skin, paper, paper]); b.position.set(-7.5, Y + 0.13 + i * 0.27, -4.1); b.rotation.y = ry; b.castShadow = b.receiveShadow = true; this.decor.add(b); }
  }

  // ───────────────────────── 棋子 ─────────────────────────

  private restYaw(c: string) { return c === 'w' ? 0.85 : 0.85 + Math.PI; }
  private spawn(color: string, type: string, yaw: number) {
    const g = this.factory.make(color, type), f = g.getObjectByName('figure'); if (f) f.rotation.y = yaw;
    this.orient(g, color);
    return g;
  }

  /** 同步到给定局面；已存在的棋子滑动到位，用于悔棋、跳步 */
  setPieces(list: ScenePiece[], animate = true) {
    this.finishAll();
    const keep = new Set(list.map(p => p.id));
    for (const [id, n] of this.nodes) if (!keep.has(id)) { this.world.remove(n.g); this.nodes.delete(id); }
    list.forEach((p, i) => {
      const n = this.nodes.get(p.id);
      if (n && n.type === p.type && n.color === p.color) {
        if (n.x !== p.x || n.y !== p.y) {
          const a = n.g.position.clone(), b = new THREE.Vector3(wx(p.x), 0, wz(p.y)); n.x = p.x; n.y = p.y;
          if (animate) void this.tween(0.32, k => { n.g.position.lerpVectors(a, b, k); n.g.position.y = Math.sin(k * Math.PI) * 0.35; }, easeIO); else n.g.position.copy(b);
        }
        return;
      }
      if (n) this.world.remove(n.g);
      const yaw = this.restYaw(p.color), g = this.spawn(p.color, p.type, yaw); g.position.set(wx(p.x), 0, wz(p.y)); this.world.add(g);
      this.nodes.set(p.id, { ...p, g, yaw });
      if (animate && this.speed) { g.visible = false; void this.tween(0.42 + i * 0.012, k => { const q = Math.max(0, (k * (0.42 + i * 0.012) - i * 0.012) / 0.42); g.visible = q > 0; g.position.y = (1 - easeOut(q)) * 2.2; }, lin); }
    });
    this.invalidate();
  }

  private at(x: number, y: number) { for (const n of this.nodes.values()) if (n.x === x && n.y === y) return n; return null; }

  /** 走子动画；吃子时按兵种编排攻击 */
  async move(from: { x: number; y: number }, to: { x: number; y: number }) {
    const n = this.at(from.x, from.y); if (!n) return;
    const v = this.at(to.x, to.y); n.x = to.x; n.y = to.y;
    const A = new THREE.Vector3(wx(from.x), 0, wz(from.y)), B = new THREE.Vector3(wx(to.x), 0, wz(to.y));
    const dir = B.clone().sub(A), len = dir.length(); dir.normalize();
    const fig = n.g.getObjectByName('figure'), hop = this.set === 'figure', g = n.g;
    const pos = (k: number, h: number) => { g.position.lerpVectors(A, B, k); g.position.y = h; };
    if (v) this.nodes.delete(v.id);
    if (!this.speed) { g.position.copy(B); if (v) this.world.remove(v.g); this.invalidate(); return; }
    g.position.copy(A);
    if (fig) await this.turn(n, Math.atan2(-dir.z, dir.x), 0.16);

    if (!v) {
      const h = n.type === 'n' ? 0.85 : n.type === 'r' || n.type === 'c' ? (hop ? 0.03 : 0.3) : 0.38, dur = 0.24 + Math.min(len, 8) * 0.035;
      this.onSfx(n.type === 'r' || n.type === 'c' ? 'slide' : n.type === 'n' ? 'gallop' : 'pick', 0.6);
      await this.tween(dur, k => {
        pos(k, Math.sin(k * Math.PI) * h);
        if (fig && n.type === 'n') fig.rotation.z = Math.cos(k * Math.PI) * 0.35 * Math.min(1, 6 * k * (1 - k) + 0.3);
        if (hop && (n.type === 'r' || n.type === 'c')) this.fx.trail(g.position);
      }, easeIO);
      if (fig) fig.rotation.z = 0;
      this.onSfx('place', 0.7); this.fx.puff(B, 7, 0.55); void this.squash(g);
      if (fig) void this.turn(n, this.restYaw(n.color), 0.25);
      return;
    }

    const cols = [new THREE.Color((v.color === 'w' ? this.theme.red : this.theme.black)[hop ? 'main' : 'body']), new THREE.Color((v.color === 'w' ? this.theme.red : this.theme.black)[hop ? 'trim' : 'ink'])];
    const spark = this.theme.id === 'xuanzhi' ? '#fff1d8' : '#ffd890';
    this.focusAt.copy(B); void this.tween(0.3, k => { this.push = k; }, easeOut);
    const strike = (power: number, sfx: Sfx, flyDir = dir) => {
      this.onSfx(sfx, power); this.world.remove(v.g); this.shake = 0.13 * power;
      const c = B.clone(); c.y = 0.18; this.fx.shatter(c, cols, flyDir, Math.round(26 * Math.min(power, 1.3)), 0.85 + power * 0.2);
      this.fx.sparks(c, new THREE.Color(spark), 20, power); this.fx.puff(B, 12, 1.2 * power); this.fx.ring(B, spark, 1.4 * power, 0.45);
    };
    const cower = () => void this.tween(0.16, k => { v.g.rotation.x = Math.sin(k * 25) * 0.05; }, lin);

    switch (n.type) {
      case 'c': { // 炮：瞄准、后坐、曲射、爆炸，再跃入阵地
        const back = A.clone().addScaledVector(dir, -0.14);
        await this.tween(0.16, k => { g.position.lerpVectors(A, back, k); if (fig) fig.rotation.z = k * 0.12; else g.position.y = k * 0.12; }, easeOut);
        const muzzle = A.clone().addScaledVector(dir, 0.42); muzzle.y = hop ? 0.62 : 0.3;
        this.onSfx('cannon', 1); this.shake = 0.07; this.fx.light(muzzle, '#ffb35c', 34);
        for (let i = 0; i < 12; i++) { this.fx.ember(muzzle, new THREE.Color(i % 2 ? '#ff8a2c' : '#ffe0a0'), 2); this.fx.trail(muzzle, new THREE.Color('#a79c90')); }
        void this.tween(0.3, k => { g.position.lerpVectors(A, back, Math.sin(Math.min(1, k * 1.6) * Math.PI) * 1.6 * (1 - k)); if (fig) fig.rotation.z = 0.12 * (1 - k); }, easeOut);
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), new THREE.MeshStandardMaterial({ color: '#1c1a19', emissive: '#ff5a14', emissiveIntensity: 1.6, roughness: 0.6 })); ball.castShadow = true; this.scene.add(ball);
        const H = 0.9 + len * 0.17, end = B.clone(); end.y = 0.25;
        await this.tween(0.3 + len * 0.032, k => {
          ball.position.lerpVectors(muzzle, end, k); ball.position.y += Math.sin(k * Math.PI) * H; this.fx.trail(ball.position, new THREE.Color('#776d64')); this.fx.ember(ball.position, new THREE.Color('#ff8a2c'), 2);
        }, lin);
        this.scene.remove(ball); ball.geometry.dispose(); (ball.material as THREE.Material).dispose();
        strike(1.35, 'boom', new THREE.Vector3(dir.x * 0.4, 0, dir.z * 0.4)); this.fx.explode(end);
        await this.wait(0.2); this.onSfx('gallop', 0.4);
        await this.tween(0.36 + len * 0.012, k => pos(k, Math.sin(k * Math.PI) * (0.7 + len * 0.06)), easeIO);
        this.onSfx('place', 1); this.fx.puff(B, 9, 0.8); break;
      }
      case 'r': { // 车：蓄势后撤，直线冲撞
        const back = A.clone().addScaledVector(dir, -0.2);
        await this.tween(0.17, k => { g.position.lerpVectors(A, back, k); g.position.y = hop ? 0 : 0.05 * k; if (fig) fig.rotation.z = -0.1 * k; }, easeOut);
        this.onSfx('slide', 1.3); cower();
        const hit = B.clone().addScaledVector(dir, -0.55); let done = false;
        await this.tween(0.15 + len * 0.028, k => {
          g.position.lerpVectors(back, hit, k); g.position.y = hop ? 0 : 0.05; if (fig) fig.rotation.z = -0.1 + 0.16 * k; this.fx.trail(g.position); this.fx.trail(g.position);
          if (k > 0.98 && !done) { done = true; }
        }, easeIn);
        strike(1.15, 'hit', dir.clone().multiplyScalar(1.5));
        await this.tween(0.26, k => { g.position.lerpVectors(hit, B, k); if (fig) fig.rotation.z = 0.06 * (1 - k); g.position.y = hop ? 0 : 0.05 * (1 - k); }, easeOut); break;
      }
      case 'n': { // 马：腾跃踏击
        await this.tween(0.14, k => { g.position.y = -0.0 + k * 0.04; g.scale.set(1 + 0.05 * k, 1 - 0.1 * k, 1 + 0.05 * k); }, easeOut); g.scale.setScalar(1);
        this.onSfx('gallop', 1); cower();
        await this.tween(0.42, k => { pos(easeIO(k), Math.sin(k ** 1.25 * Math.PI) * 1.75); if (fig) fig.rotation.z = 0.55 * Math.cos(k * Math.PI); else g.rotation.set(dir.z * 0.4 * Math.sin(k * 6.28), 0, -dir.x * 0.4 * Math.sin(k * 6.28)); }, lin);
        g.rotation.set(0, 0, 0); if (fig) fig.rotation.z = 0; strike(1.1, 'hit'); break;
      }
      case 'b': { // 象：高跃重踏，震动四邻
        await this.tween(0.2, k => { g.scale.set(1 + 0.08 * k, 1 - 0.14 * k, 1 + 0.08 * k); }, easeOut); g.scale.setScalar(1); cower();
        await this.tween(0.5, k => pos(easeIO(Math.min(1, k * 1.15)), k < 0.62 ? easeOut(k / 0.62) * 2 : 2 * (1 - easeIn((k - 0.62) / 0.38))), lin);
        strike(1.3, 'stomp'); this.fx.ring(B, spark, 3.2, 0.7);
        for (const o of this.nodes.values()) if (o !== n) { const d = Math.hypot(o.x - n.x, o.y - n.y); if (d < 3) void this.tween(0.3, k => { o.g.position.y = Math.max(0, Math.sin(k * Math.PI)) * (0.2 - d * 0.05); }, lin); }
        break;
      }
      default: { // 将、仕、兵：突进一击，刀光过处
        const back = A.clone().addScaledVector(dir, -0.16), near = B.clone().addScaledVector(dir, -0.62);
        await this.tween(0.17, k => { g.position.lerpVectors(A, back, k); g.position.y = 0.12 * k; if (fig) fig.rotation.z = 0.14 * k; }, easeOut); cower();
        await this.tween(0.13, k => { g.position.lerpVectors(back, near, k); g.position.y = 0.12 + 0.12 * k; if (fig) fig.rotation.z = 0.14 - 0.42 * k; }, easeIn);
        this.fx.slash(B, n.color === 'w' ? '#ff9a5c' : '#bfe0ff', this.cam, Math.random() * 2 - 1); this.onSfx('slash', 1); await this.wait(0.07);
        strike(n.type === 'k' ? 1.15 : 0.9, 'hit');
        await this.tween(0.26, k => { g.position.lerpVectors(near, B, k); g.position.y = 0.24 + Math.sin(k * Math.PI) * 0.22 - 0.24 * k; if (fig) fig.rotation.z = -0.28 * (1 - k); }, easeIO);
        this.onSfx('place', 0.9); this.fx.puff(B, 6, 0.6);
      }
    }
    g.position.copy(B); void this.squash(g);
    void this.tween(0.5, k => { this.push = 1 - k; }, easeIO);
    if (fig) void this.turn(n, this.restYaw(n.color), 0.3);
    await this.wait(0.12);
  }

  /** 绝杀：败方主将倾倒，镜头推近 */
  async topple(x: number, y: number) {
    const n = this.at(x, y); if (!n || !this.speed) return;
    this.focusAt.set(wx(x), 0, wz(y)); void this.tween(0.9, k => { this.push = k * 1.7; }, easeIO);
    const s = n.color === 'w' ? 1 : -1;
    await this.wait(0.35);
    await this.tween(0.55, k => { n.g.rotation.z = s * 1.45 * easeIn(k); n.g.position.y = 0.36 * Math.sin(k * Math.PI * 0.5); }, lin);
    this.onSfx('stomp', 0.8); this.shake = 0.08; this.fx.puff(n.g.position, 16, 1.2); this.fx.ring(n.g.position, '#ff8a5c', 2.4, 0.7);
    await this.wait(0.8); void this.tween(1, k => { this.push = 1.7 * (1 - k); }, easeIO);
  }

  private squash(g: THREE.Group) { return this.tween(0.2, k => { const q = Math.sin(k * Math.PI) * 0.07; g.scale.set(1 + q, 1 - q * 1.4, 1 + q); }, lin); }
  private turn(n: Node, yaw: number, dur: number) {
    const f = n.g.getObjectByName('figure'); if (!f) return Promise.resolve();
    const a = f.rotation.y; let d = (yaw - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
    n.yaw = yaw; if (Math.abs(d) < 0.02) return Promise.resolve();
    return this.tween(dur, k => { f.rotation.y = a + d * k; }, easeIO);
  }

  // ───────────────────────── 标记 ─────────────────────────

  mark(m: Marks) {
    this.targets = m.targets ?? [];
    this.marks.traverse(o => { const q = o as THREE.Mesh; if (q.isMesh) { q.geometry.dispose(); (q.material as THREE.Material).dispose(); } }); this.marks.clear(); this.pulse = [];
    for (const n of this.nodes.values()) if (n.g.userData.lift) { n.g.userData.lift = false; n.g.position.y = 0; }
    const t = this.theme; if (!t) return;
    const flat = (g: THREE.BufferGeometry, col: string, op: number, x: number, y: number, h = 0.012) => {
      g.rotateX(-Math.PI / 2); const o = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, depthWrite: false, toneMapped: false, fog: false }));
      o.position.set(wx(x), h, wz(y)); o.renderOrder = 2; this.marks.add(o); return o;
    };
    if (m.last) {
      flat(new THREE.RingGeometry(0.2, 0.26, 40), t.marker, 0.75, m.last.from.x, m.last.from.y); flat(new THREE.CircleGeometry(0.07, 20), t.marker, 0.75, m.last.from.x, m.last.from.y);
      for (let i = 0; i < 4; i++) flat(new THREE.RingGeometry(0.505, 0.56, 12, 1, i * Math.PI / 2 + 0.32, Math.PI / 2 - 0.64), t.marker, 0.95, m.last.to.x, m.last.to.y);
    }
    if (m.selected) {
      const s = flat(new THREE.RingGeometry(0.46, 0.55, 48), t.marker, 0.95, m.selected.x, m.selected.y), n = this.at(m.selected.x, m.selected.y);
      if (n) n.g.userData.lift = true;
      this.pulse.push(k => { (s.material as THREE.MeshBasicMaterial).opacity = 0.7 + Math.sin(k * 5) * 0.25; if (n && n.g.userData.lift) n.g.position.y = 0.16 + Math.sin(k * 3.2) * 0.03; });
    }
    for (const q of m.targets ?? []) {
      if (q.capture) { const o = flat(new THREE.RingGeometry(0.49, 0.58, 44), t.danger, 0.95, q.x, q.y); this.pulse.push(k => o.scale.setScalar(1 + Math.sin(k * 5) * 0.035)); }
      else { flat(new THREE.CircleGeometry(0.125, 28), t.marker, 0.95, q.x, q.y); flat(new THREE.RingGeometry(0.16, 0.185, 32), t.marker, 0.5, q.x, q.y); }
    }
    if (m.check) { const a = flat(new THREE.RingGeometry(0.46, 0.66, 48), t.danger, 0.8, m.check.x, m.check.y); this.pulse.push(k => { a.scale.setScalar(1 + (k * 1.1 % 1) * 0.5); (a.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - (k * 1.1 % 1)); }); }
    if (m.hint) {
      const a = m.hint.from, b = m.hint.to, L = Math.hypot(b.x - a.x, b.y - a.y), s = new THREE.Shape(), e = L - 0.12;
      s.moveTo(0.1, -0.055); s.lineTo(e - 0.34, -0.075); s.lineTo(e - 0.38, -0.2); s.lineTo(e, 0); s.lineTo(e - 0.38, 0.2); s.lineTo(e - 0.34, 0.075); s.lineTo(0.1, 0.055);
      const o = flat(new THREE.ShapeGeometry(s), t.marker, 0.9, a.x, a.y, 0.3); (o.material as THREE.MeshBasicMaterial).depthTest = false; o.renderOrder = 9; o.rotation.y = Math.atan2(-(b.y - a.y), b.x - a.x);
      this.pulse.push(k => { (o.material as THREE.MeshBasicMaterial).opacity = 0.62 + Math.sin(k * 4) * 0.22; });
    }
    this.invalidate();
  }

  // ───────────────────────── 镜头 ─────────────────────────

  setView(v: 'tilt' | 'top') { this.view = v; this.userAz = this.userEl = 0; this.userZoom = 1; this.fit(); }
  setFlip(f: boolean) {
    const az = f ? Math.PI : 0; if (Math.abs(az - this.azT) < 0.01) return; this.azT = az; this.userAz = 0; this.fit();
    for (const n of this.nodes.values()) { const lb = n.g.getObjectByName('label'); if (lb) { const a = lb.rotation.y, b = this.labelYaw(n.color); void this.tween(0.6, k => { lb.rotation.y = a + (b - a) * k; }, easeIO); } }
  }
  /** 对坐：黑方字牌转向对面 */
  setFacing(v: boolean) { if (this.facing === v) return; this.facing = v; for (const n of this.nodes.values()) this.orient(n.g, n.color); this.invalidate(); }
  private facing = false;
  private orient(g: THREE.Group, color: string) { const lb = g.getObjectByName('label'); if (lb) lb.rotation.y = this.labelYaw(color); }
  private labelYaw(color: string) { return this.azT + (this.facing && color === 'b' ? Math.PI : 0); }
  setInsets(i: Insets) { this.insets = i; this.fit(); }
  setQuality(dof: boolean) { if (this.dof === dof && (this.rt || !dof)) return; this.dof = dof; this.slow = 0; if (dof) this.setTier(0); this.resize(); }
  /** 画质档：0 全开；1 关景深；2 阴影减半、像素比 1；3 再降分辨率 */
  private setTier(t: number) {
    this.tier = t; const size = t >= 2 ? 1024 : 2048;
    if (this.key.shadow.mapSize.x !== size) { this.key.shadow.mapSize.set(size, size); this.key.shadow.map?.dispose(); this.key.shadow.map = null; }
  }
  resize() {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1, dpr = Math.min(window.devicePixelRatio || 1, this.dof ? 2 : this.tier >= 3 ? 0.6 : this.tier === 2 ? 1 : 1.5);
    this.w = w; this.h = h; this.r.setPixelRatio(dpr); this.r.setSize(w, h, false); this.cam.aspect = w / h;
    this.rt?.dispose(); this.rt = null;
    if (this.dof) {
      const W = Math.round(w * dpr), H = Math.round(h * dpr);
      this.rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(W, H, THREE.UnsignedIntType) });
      const u = this.post.uniforms; u.tC.value = this.rt.texture; u.tD.value = this.rt.depthTexture; u.asp.value = w / h;
    }
    this.fx.setScale(h * dpr / (2 * Math.tan(this.cam.fov * Math.PI / 360)));
    this.fit(true);
  }
  /** 求能把棋盘完整放进可用区域的机位与画面偏移 */
  private fit(snap = false) {
    const { left, right, top, bottom } = this.insets, rw = Math.max(80, this.w - left - right), rh = Math.max(80, this.h - top - bottom), portrait = rw / rh < 0.95;
    this.elT = this.view === 'top' ? 1.555 : portrait ? 1.14 : this.set === 'figure' ? 0.84 : 0.92;
    const el = THREE.MathUtils.clamp(this.elT + this.userEl, 0.5, 1.555), c = new THREE.PerspectiveCamera(this.cam.fov, this.w / this.h, 1, 200), p = new THREE.Vector3();
    const probe = (d: number) => {
      c.position.set(0, Math.sin(el) * d, Math.cos(el) * d); c.lookAt(0, 0, 0); c.updateMatrixWorld(); c.updateProjectionMatrix(); const b = new THREE.Box2();
      for (const x of [-1, 1]) for (const z of [-1, 1]) for (const y of [-0.5, 0]) { p.set(x * (BOARD_W / 2 + 0.28), y, z * (BOARD_H / 2 + 0.28)).project(c); b.expandByPoint(new THREE.Vector2(p.x, p.y)); }
      if (this.set === 'figure') { p.set(4, 1.05, -4.5).project(c); b.expandByPoint(new THREE.Vector2(p.x, p.y)); } return b;
    };
    let lo = 8, hi = 120; const fx = rw / this.w * 0.985, fy = rh / this.h * 0.985;
    for (let i = 0; i < 26; i++) { const d = (lo + hi) / 2, b = probe(d); if ((b.max.x - b.min.x) / 2 > fx || (b.max.y - b.min.y) / 2 > fy) lo = d; else hi = d; }
    const b = probe(hi), cx = (b.max.x + b.min.x) / 2, cy = (b.max.y + b.min.y) / 2, rx = (left + rw / 2) / this.w * 2 - 1, ry = 1 - (top + rh / 2) / this.h * 2;
    this.distT = hi * this.userZoom; this.offT = { x: -(rx - cx) * this.w / 2, y: (ry - cy) * this.h / 2 };
    if (snap) { this.dist = this.distT; this.el = el; this.az = this.azT + this.userAz; this.off = { ...this.offT }; }
    this.invalidate();
  }
  private moveCam(dt: number): boolean {
    const f = this.speed ? 1 - Math.exp(-dt * 5.5) : 1, el = THREE.MathUtils.clamp(this.elT + this.userEl, 0.5, 1.555), az = this.azT + this.userAz;
    const busy = Math.abs(this.dist - this.distT) > 0.004 || Math.abs(this.el - el) > 0.0004 || Math.abs(this.az - az) > 0.0004 || Math.abs(this.off.x - this.offT.x) + Math.abs(this.off.y - this.offT.y) > 0.2 || this.shake > 0.001 || this.push > 0;
    this.dist += (this.distT - this.dist) * f; this.el += (el - this.el) * f; this.az += (az - this.az) * f; this.off.x += (this.offT.x - this.off.x) * f; this.off.y += (this.offT.y - this.off.y) * f;
    const d = this.dist * (1 - 0.05 * this.push), ch = Math.cos(this.el); this.look.copy(this.focusAt).multiplyScalar(0.12 * this.push);
    this.cam.position.set(this.look.x + Math.sin(this.az) * ch * d, this.look.y + Math.sin(this.el) * d, this.look.z + Math.cos(this.az) * ch * d);
    this.cam.up.set(-Math.sin(this.az), 0.02, -Math.cos(this.az)).normalize(); if (this.el < 1.4) this.cam.up.set(0, 1, 0);
    this.cam.lookAt(this.look);
    // 主光随观者转动，避免高光压在棋盘上
    const side = THREE.MathUtils.smoothstep(this.el, 1.15, 1.5), lx = 9.5 + side * 5, lz = 4.2 + side * 2; // 俯视时灯位外移
    this.key.position.set(Math.cos(this.az) * -lx + Math.sin(this.az) * lz, 15, Math.sin(this.az) * lx + Math.cos(this.az) * lz);
    if (this.shake > 0.001) { this.cam.position.x += (Math.random() - 0.5) * this.shake; this.cam.position.y += (Math.random() - 0.5) * this.shake; this.shake *= Math.exp(-9 * dt); }
    this.cam.setViewOffset(this.w, this.h, this.off.x, this.off.y, this.w, this.h);
    const fog = this.scene.fog as THREE.Fog | null; if (fog) { fog.near = d + 2; fog.far = d + 28; }
    this.cam.far = d + 60; this.cam.near = Math.max(1, d - 22); this.cam.updateProjectionMatrix();
    return busy;
  }

  // ───────────────────────── 输入 ─────────────────────────

  private unbind = () => {};
  private bindInput() {
    const c = this.canvas; let down: { x: number; y: number; az: number; el: number; moved: boolean; id: number } | null = null; const pts = new Map<number, { x: number; y: number }>(); let pinch = 0;
    const pd = (e: PointerEvent) => { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pts.size === 1) down = { x: e.clientX, y: e.clientY, az: this.userAz, el: this.userEl, moved: false, id: e.pointerId }; else if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y) * this.userZoom; if (down) down.moved = true; } };
    const pm = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) { if (e.pointerType === 'mouse') c.style.cursor = this.pick(e.clientX, e.clientY) ? 'pointer' : 'default'; return; }
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) { const [a, b] = [...pts.values()]; this.userZoom = THREE.MathUtils.clamp(pinch / Math.hypot(a.x - b.x, a.y - b.y), 0.45, 1.3); this.fit(); return; }
      if (!down || down.id !== e.pointerId) return; const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (!down.moved && Math.hypot(dx, dy) > (e.pointerType === 'mouse' ? 7 : 14)) { down.moved = true; c.setPointerCapture(e.pointerId); }
      if (down.moved) { this.userAz = THREE.MathUtils.clamp(down.az - dx * 0.005, -0.9, 0.9); this.userEl = THREE.MathUtils.clamp(down.el + dy * 0.005, 0.5 - this.elT, 1.555 - this.elT); this.invalidate(); }
    };
    const pu = (e: PointerEvent) => { pts.delete(e.pointerId); if (down && down.id === e.pointerId) { if (!down.moved && e.type === 'pointerup') { const q = this.pick(e.clientX, e.clientY); if (q) this.onSquare?.(q.x, q.y); } down = null; } };
    const wh = (e: WheelEvent) => { e.preventDefault(); this.userZoom = THREE.MathUtils.clamp(this.userZoom * Math.exp(e.deltaY * 0.0011), 0.45, 1.3); this.fit(); };
    const vis = () => { this.last = performance.now(); this.invalidate(); };
    c.addEventListener('pointerdown', pd); c.addEventListener('pointermove', pm); c.addEventListener('pointerup', pu); c.addEventListener('pointercancel', pu); c.addEventListener('wheel', wh, { passive: false }); document.addEventListener('visibilitychange', vis);
    this.unbind = () => { c.removeEventListener('pointerdown', pd); c.removeEventListener('pointermove', pm); c.removeEventListener('pointerup', pu); c.removeEventListener('pointercancel', pu); c.removeEventListener('wheel', wh); document.removeEventListener('visibilitychange', vis); };
  }
  private targets: { x: number; y: number }[] = [];
  /** 屏幕坐标 -> 棋盘交叉点；立体棋子按其身体高度命中，但被前排棋子挡住的合法落点优先 */
  pick(cx: number, cy: number): { x: number; y: number } | null {
    const b = this.canvas.getBoundingClientRect(), v = new THREE.Vector2((cx - b.left) / b.width * 2 - 1, 1 - (cy - b.top) / b.height * 2), rc = new THREE.Raycaster(); rc.setFromCamera(v, this.cam);
    const o = rc.ray.origin, d = rc.ray.direction; let best: { x: number; y: number } | null = null, bt = Infinity, take: { x: number; y: number } | null = null, tt = Infinity;
    const isTarget = (x: number, y: number) => this.targets.some(q => q.x === x && q.y === y);
    for (const n of this.nodes.values()) { // 与竖直圆柱求交
      const px = o.x - wx(n.x), pz = o.z - wz(n.y), H = this.set === 'figure' ? FIGURE_H[n.type] * 0.9 : DISC_H, R = 0.4;
      const a = d.x * d.x + d.z * d.z, B2 = px * d.x + pz * d.z, C = px * px + pz * pz - R * R, D = B2 * B2 - a * C;
      let t0 = (0 - o.y) / d.y, t1 = (H - o.y) / d.y; if (t0 > t1) [t0, t1] = [t1, t0];
      if (a > 1e-9) { if (D < 0) continue; const q = Math.sqrt(D); t0 = Math.max(t0, (-B2 - q) / a); t1 = Math.min(t1, (-B2 + q) / a); } else if (C > 0) continue;
      if (t0 > t1) continue;
      if (t0 < bt) { bt = t0; best = { x: n.x, y: n.y }; }
      if (t0 < tt && isTarget(n.x, n.y)) { tt = t0; take = { x: n.x, y: n.y }; }
    }
    const t = -o.y / d.y, X = Math.round(o.x + d.x * t + 4), Y = Math.round(o.z + d.z * t + 4.5);
    const ground = X >= 0 && X <= 8 && Y >= 0 && Y <= 9 && Math.hypot(o.x + d.x * t - wx(X), o.z + d.z * t - wz(Y)) < 0.5 ? { x: X, y: Y } : null;
    if (ground && isTarget(X, Y)) return ground;
    // 点在前排棋子的底座上，仍算选它
    if (best && ground && ground.x === best.x && ground.y === best.y) return best;
    return take ?? best ?? ground;
  }
  /** 棋盘坐标 -> 屏幕坐标（供测试与浮层定位） */
  project(x: number, y: number, h = 0) { const p = new THREE.Vector3(wx(x), h, wz(y)).project(this.cam), b = this.canvas.getBoundingClientRect(); return { x: b.left + (p.x + 1) / 2 * b.width, y: b.top + (1 - p.y) / 2 * b.height }; }

  // ───────────────────────── 循环与后期 ─────────────────────────

  invalidate() { this.dirty = true; }
  private tween(dur: number, fn: (k: number) => void, ease = easeIO) { return new Promise<void>(res => { if (!this.speed) { fn(1); this.invalidate(); res(); return; } this.tweens.push({ t: 0, dur: dur / this.speed, fn, ease, done: res }); }); }
  private wait(s: number) { return this.tween(s, () => {}, lin); }
  private finishAll() { let guard = 0; while (this.tweens.length && guard++ < 60) { const q = this.tweens; this.tweens = []; q.forEach(t => { t.fn(1); t.done(); }); } this.push = 0; for (const n of this.nodes.values()) { n.g.position.set(wx(n.x), 0, wz(n.y)); n.g.rotation.set(0, 0, 0); n.g.scale.setScalar(1); n.g.visible = true; const f = n.g.getObjectByName('figure'); if (f) f.rotation.z = 0; } }
  get busy() { return this.tweens.length > 0; }

  private loop = (now: number) => {
    if (this.dead) return; this.raf = requestAnimationFrame(this.loop);
    const raw = (now - this.last) / 1000, active = this.tweens.length > 0 || this.fx.active; this.last = now;
    // 偶发卡顿不跳帧；持续低帧率则按真实时间推进，动作不会变成慢镜头
    if (active && raw < 2) this.ema += (raw - this.ema) * 0.25;
    const dt = Math.min(raw, Math.max(0.05, this.ema * 1.2), 0.8);
    for (const t of [...this.tweens]) { t.t += dt; const k = Math.min(1, t.t / t.dur); t.fn(t.ease(k)); if (k >= 1) { const i = this.tweens.indexOf(t); if (i >= 0) this.tweens.splice(i, 1); t.done(); } }
    for (let r = dt; r > 0 && this.fx.active; r -= 0.05) this.fx.step(Math.min(r, 0.05));
    if (this.pulse.length) this.pulse.forEach(f => f(now / 1000));
    const cam = this.moveCam(dt);
    if (!this.theme || !(this.dirty || active || cam || this.pulse.length)) return;
    this.dirty = false; this.render();
    // 连续掉帧则逐级降画质，保证流畅
    if (this.autoQuality && active && raw < 2 && this.tier < 3) {
      this.slow = raw > 0.12 ? this.slow + 5 : raw > 0.042 ? this.slow + 1 : Math.max(0, this.slow - 2);
      if (this.slow > 24) { this.slow = 0; this.setTier(this.tier + 1); if (this.dof) { this.dof = false; this.onDegrade?.(); } this.resize(); }
    }
  };
  private render() {
    if (!this.dof || !this.rt) { this.r.setRenderTarget(null); this.r.render(this.scene, this.cam); return; }
    this.r.setRenderTarget(this.rt); this.r.render(this.scene, this.cam); this.r.setRenderTarget(null);
    const u = this.post.uniforms, top = this.el > 1.35; this.focusPull += (Math.min(1, this.push) - this.focusPull) * 0.2;
    const d0 = this.cam.position.length(), d1 = this.cam.position.distanceTo(this.focusAt);
    u.near.value = this.cam.near; u.far.value = this.cam.far; u.focus.value = d0 + (d1 - d0) * this.focusPull; u.range.value = top ? 9 : THREE.MathUtils.lerp(4.0, 2.1, this.focusPull); u.maxR.value = THREE.MathUtils.lerp(0.011, 0.0085, this.focusPull);
    this.r.render(this.quadScene, this.ortho);
  }
  private quadScene = new THREE.Scene();
  private initPost() {
    this.post = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: { tC: { value: null }, tD: { value: null }, near: { value: 1 }, far: { value: 100 }, focus: { value: 20 }, range: { value: 4 }, maxR: { value: 0.01 }, asp: { value: 1 } },
      vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: `varying vec2 u;uniform sampler2D tC,tD;uniform float near,far,focus,range,maxR,asp;
        float z(vec2 p){float d=texture2D(tD,p).x;return near*far/(far-d*(far-near));}
        float coc(float q){return clamp((abs(q-focus)-range)/5.5,0.,1.);}
        void main(){float z0=z(u),c0=coc(z0);vec3 acc=texture2D(tC,u).rgb;float w=1.;float j=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)*6.2832;
          // 光圈采样：黄金角螺旋
          for(int i=1;i<30;i++){float r=sqrt(float(i)/30.),a=float(i)*2.39996+j;vec2 o=vec2(cos(a),sin(a)*asp)*r*maxR;vec2 p=u+o*max(c0,.55);float zs=z(p),cs=coc(zs);
            float k=zs<z0?cs:min(c0,1.);k=smoothstep(r*.55-.15,r*.55+.15,k)*step(.012,max(c0,cs));vec3 s=texture2D(tC,p).rgb;k*=1.+min(2.,dot(s,vec3(.25)))*.6;acc+=s*k;w+=k;}
          vec3 c=acc/w;float v=length((u-.5)*vec2(.95,1.));c*=1.-smoothstep(.42,.86,v)*.42;gl_FragColor=vec4(c,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.post); this.quad.frustumCulled = false; this.quadScene.add(this.quad);
  }
}
