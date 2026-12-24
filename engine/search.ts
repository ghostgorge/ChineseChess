/**
 * 搜索：迭代加深 PVS + 置换表 + 空着裁剪 + LMR + 静态搜索。
 */
import { Position, MATE, WIN, BAN, MAX_PLY, TYPE_OF, sqOf } from './position';
import { evaluate } from './evaluate';

const TT_BITS = 20;
const TT_SIZE = 1 << TT_BITS;
const TT_MASK = TT_SIZE - 1;
const EXACT = 1, LOWER = 2, UPPER = 3;

/** 粗略子力价值，仅用于吃子排序与裁剪 */
const VAL = [1000, 20, 20, 45, 95, 48, 15];
/** 静态搜索中的增益裁剪（分） */
const GAIN = [0, 220, 220, 480, 1000, 500, 220];

export interface SearchLimits {
  depth?: number;
  timeMs?: number;
  nodes?: number;
  /** 需要多个候选着法评分（低难度用于“犯错”） */
  multi?: boolean;
  onIter?: (info: SearchInfo) => void;
}
export interface SearchInfo { depth: number; score: number; pv: number[]; nodes: number; ms: number }
export interface RootMove { mv: number; score: number }
export interface SearchResult extends SearchInfo { best: number; root: RootMove[] }

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class Searcher {
  private ttLo = new Int32Array(TT_SIZE);
  private ttHi = new Int32Array(TT_SIZE);
  private ttMv = new Int32Array(TT_SIZE);
  /** score(16) | depth(8) | flag(2) | age(6) */
  private ttData = new Int32Array(TT_SIZE);
  private age = 0;

  private hist = new Int32Array(48 * 256);
  private kill = new Int32Array(MAX_PLY * 2);
  private counter = new Int32Array(48 * 256);
  private bufs: Int32Array[] = [];
  private scs: Int32Array[] = [];
  private evals = new Int32Array(MAX_PLY + 4);
  private pvT: Int32Array[] = [];
  private pvLen = new Int32Array(MAX_PLY + 2);
  private lmr = new Uint8Array(64 * 64);

  nodes = 0;
  private stop = false;
  private deadline = Infinity;
  private maxNodes = Infinity;
  pos!: Position;

  constructor() {
    for (let i = 0; i < MAX_PLY + 4; i++) {
      this.bufs.push(new Int32Array(128)); this.scs.push(new Int32Array(128));
      this.pvT.push(new Int32Array(MAX_PLY + 2));
    }
    for (let d = 1; d < 64; d++) for (let m = 1; m < 64; m++)
      this.lmr[d * 64 + m] = Math.max(0, Math.floor(0.35 + Math.log(d) * Math.log(m) / 2.1));
  }

  clear() {
    this.ttLo.fill(0); this.ttHi.fill(0); this.ttData.fill(0); this.ttMv.fill(0);
    this.hist.fill(0); this.kill.fill(0); this.counter.fill(0);
  }

  private drawValue() { return (this.pos.dist & 1) === 0 ? -8 : 8; }
  private repValue(st: number) {
    const v = (st & 2 ? this.pos.dist - BAN : 0) + (st & 4 ? BAN - this.pos.dist : 0);
    return v === 0 ? this.drawValue() : v;
  }

  private tick() {
    if ((++this.nodes & 1023) === 0 && (now() > this.deadline || this.nodes > this.maxNodes)) this.stop = true;
  }

  /** 吃子得失的保守估计：>=0 视为不亏 */
  private capScore(mv: number): number {
    const p = this.pos, from = mv & 255, to = mv >> 8;
    const v = VAL[TYPE_OF[p.sq[to]]], a = VAL[TYPE_OF[p.sq[from]]];
    if (v >= a) return v - (a >> 4) + 1;
    return p.guarded(p.sd ^ 1, to, 0) ? v - a : v - (a >> 4) + 1;
  }

  private quiesce(alpha: number, beta: number, qd: number): number {
    const p = this.pos;
    this.tick();
    if (this.stop) return 0;
    if (p.dist - MATE >= beta) return p.dist - MATE;
    const rs = p.repStatus(); if (rs) return this.repValue(rs);
    if (p.dist >= MAX_PLY - 2) return evaluate(p);

    const ply = p.dist, buf = this.bufs[ply], sc = this.scs[ply];
    const checked = p.checked;
    let best = -MATE, stand = -MATE, n: number;
    if (checked) {
      n = p.gen(buf);
      for (let i = 0; i < n; i++) {
        const mv = buf[i];
        sc[i] = p.sq[mv >> 8] ? 1e6 + this.capScore(mv) : this.hist[(p.sq[mv & 255] << 8) | (mv >> 8)];
      }
    } else {
      stand = evaluate(p);
      if (stand >= beta) return stand;
      best = stand; if (stand > alpha) alpha = stand;
      if (qd > 24) return best;
      n = p.gen(buf, true);
      let m = 0;
      for (let i = 0; i < n; i++) {
        const mv = buf[i], s = this.capScore(mv);
        if (s < 0) continue;
        if (stand + GAIN[TYPE_OF[p.sq[mv >> 8]]] + 150 < alpha) continue;
        buf[m] = mv; sc[m++] = s;
      }
      n = m;
    }
    for (let i = 0; i < n; i++) {
      let bi = i; for (let j = i + 1; j < n; j++) if (sc[j] > sc[bi]) bi = j;
      const mv = buf[bi]; buf[bi] = buf[i]; sc[bi] = sc[i];
      if (!p.make(mv)) continue;
      const v = -this.quiesce(-beta, -alpha, qd + 1);
      p.unmake();
      if (this.stop) return 0;
      if (v > best) { best = v; if (v >= beta) return v; if (v > alpha) alpha = v; }
    }
    return best === -MATE ? p.dist - MATE : best;
  }

  private search(depth: number, alpha: number, beta: number, cut: boolean, noNull = false): number {
    const p = this.pos, ply = p.dist;
    this.pvLen[ply] = 0;
    const checked = p.checked;
    if (checked) depth++;
    if (depth <= 0) return this.quiesce(alpha, beta, 0);
    this.tick();
    if (this.stop) return 0;
    if (ply - MATE >= beta) return ply - MATE;
    const rs = p.repStatus(); if (rs) return this.repValue(rs);
    if (ply >= MAX_PLY - 2) return evaluate(p);

    const isPv = beta - alpha > 1;
    // 置换表
    const slot = p.lo & TT_MASK;
    let ttMv = 0;
    if (this.ttLo[slot] === p.lo && this.ttHi[slot] === p.hi) {
      const d = this.ttData[slot]; ttMv = this.ttMv[slot];
      const td = (d >> 8) & 255, fl = (d >> 6) & 3; let sv = d >> 16;
      let ok = td >= depth;
      if (sv > WIN) { if (sv <= BAN) ok = ok && false; else { sv -= ply; ok = true; } }
      else if (sv < -WIN) { if (sv >= -BAN) ok = ok && false; else { sv += ply; ok = true; } }
      if (ok && !isPv) {
        if (fl === EXACT || (fl === LOWER && sv >= beta) || (fl === UPPER && sv <= alpha)) return sv;
      }
    }

    const ev = checked ? -MATE : evaluate(p);
    this.evals[ply] = ev;
    const improving = !checked && ply >= 2 && ev > this.evals[ply - 2];

    if (!isPv && !checked && Math.abs(beta) < WIN) {
      // 反向无用裁剪
      if (depth <= 6 && ev - 85 * (depth - (improving ? 1 : 0)) >= beta) return ev;
      // 空着裁剪：己方需有足够进攻子力，避免残局误判
      if (!noNull && depth >= 2 && ev >= beta && p.phase > 6) {
        const r = 2 + ((depth / 4) | 0) + Math.min(2, ((ev - beta) / 200) | 0);
        p.makeNull();
        const v = -this.search(depth - 1 - r, -beta, 1 - beta, !cut, true);
        p.unmakeNull();
        if (this.stop) return 0;
        if (v >= beta) {
          if (p.phase > 18 && depth < 9) return v > WIN ? beta : v;
          const vv = this.search(depth - 1 - r, beta - 1, beta, false, true);
          if (this.stop) return 0;
          if (vv >= beta) return vv;
        }
      }
      if (depth <= 2 && ev + 220 * depth < alpha) {
        const v = this.quiesce(alpha, beta, 0);
        if (v <= alpha) return v;
      }
    }
    if (!ttMv && depth >= 5 && (isPv || cut)) depth--;

    const buf = this.bufs[ply], sc = this.scs[ply];
    const n = p.gen(buf);
    const k1 = this.kill[ply * 2], k2 = this.kill[ply * 2 + 1];
    const last = p.hMv[p.n];
    const cm = last ? this.counter[(p.sq[last >> 8] << 8) | (last >> 8)] : 0;
    for (let i = 0; i < n; i++) {
      const mv = buf[i];
      if (mv === ttMv) sc[i] = 1 << 30;
      else if (p.sq[mv >> 8]) {
        const s = this.capScore(mv);
        sc[i] = s >= 0 ? (1 << 24) + s : -(1 << 20) + s;
      } else if (mv === k1) sc[i] = (1 << 23) + 1;
      else if (mv === k2) sc[i] = 1 << 23;
      else if (mv === cm) sc[i] = (1 << 22);
      else sc[i] = this.hist[(p.sq[mv & 255] << 8) | (mv >> 8)];
    }

    let best = -MATE, bestMv = 0, legal = 0;
    const alpha0 = alpha;
    for (let i = 0; i < n; i++) {
      let bi = i; for (let j = i + 1; j < n; j++) if (sc[j] > sc[bi]) bi = j;
      const mv = buf[bi], ms = sc[bi]; buf[bi] = buf[i]; sc[bi] = sc[i]; buf[i] = mv; sc[i] = ms;
      const isCap = p.sq[mv >> 8] !== 0;
      if (!p.make(mv)) continue;
      legal++;
      const gives = p.checked;
      if (!isPv && !checked && !gives && best > -WIN && legal > 1) {
        // 浅层晚着与无望着裁剪
        if (!isCap && depth <= 4 && legal > (improving ? 6 : 4) + depth * depth * 2) { p.unmake(); continue; }
        if (!isCap && depth <= 6 && ev + 110 + 95 * depth <= alpha) { p.unmake(); continue; }
        if (isCap && ms < 0 && depth <= 3) { p.unmake(); continue; }
      }
      let v: number;
      if (legal === 1) v = -this.search(depth - 1, -beta, -alpha, false);
      else {
        let r = 0;
        if (depth >= 3 && legal > (isPv ? 3 : 2) && (!isCap || ms < 0)) {
          r = this.lmr[Math.min(depth, 63) * 64 + Math.min(legal, 63)];
          if (checked || gives) r--;
          if (ms >= 1 << 22) r--;
          if (cut) r++;
          if (!improving) r++;
          if (isPv) r--;
          if (ms > 6000) r--;
          r = Math.max(0, Math.min(r, depth - 2));
        }
        v = -this.search(depth - 1 - r, -alpha - 1, -alpha, true);
        if (r > 0 && v > alpha && !this.stop) v = -this.search(depth - 1, -alpha - 1, -alpha, !cut);
        if (v > alpha && v < beta && isPv && !this.stop) v = -this.search(depth - 1, -beta, -alpha, false);
      }
      p.unmake();
      if (this.stop) return 0;
      if (v > best) {
        best = v;
        if (v > alpha) {
          bestMv = mv; alpha = v;
          if (isPv) {
            const pv = this.pvT[ply], ch = this.pvT[ply + 1], cl = this.pvLen[ply + 1];
            pv[0] = mv; for (let k = 0; k < cl; k++) pv[k + 1] = ch[k];
            this.pvLen[ply] = cl + 1;
          }
          if (v >= beta) {
            if (!isCap) {
              const b = Math.min(depth * depth + 2 * depth, 400);
              const h = (p.sq[mv & 255] << 8) | (mv >> 8);
              this.hist[h] += b * 16 - ((this.hist[h] * b) >> 9);
              for (let k = 0; k < i; k++) {
                const m2 = buf[k]; if (p.sq[m2 >> 8]) continue;
                const h2 = (p.sq[m2 & 255] << 8) | (m2 >> 8);
                this.hist[h2] -= b * 16 + ((this.hist[h2] * b) >> 9);
              }
              if (k1 !== mv) { this.kill[ply * 2 + 1] = k1; this.kill[ply * 2] = mv; }
              if (last) this.counter[(p.sq[last >> 8] << 8) | (last >> 8)] = mv;
            }
            break;
          }
        }
      }
    }
    if (legal === 0) return ply - MATE; // 困毙与将死同判负

    // 存表
    const old = this.ttData[slot];
    if (((old & 63) !== this.age) || ((old >> 8) & 255) <= depth + 2 || best >= beta === false && best > alpha0) {
      let sv = best; let ok = true;
      if (sv > WIN) { if (sv <= BAN) ok = bestMv !== 0; else sv += ply; }
      else if (sv < -WIN) { if (sv >= -BAN) ok = bestMv !== 0; else sv -= ply; }
      if (ok) {
        const fl = best >= beta ? LOWER : best > alpha0 ? EXACT : UPPER;
        this.ttLo[slot] = p.lo; this.ttHi[slot] = p.hi;
        this.ttMv[slot] = bestMv || ttMv;
        this.ttData[slot] = (sv << 16) | (Math.min(depth, 255) << 8) | (fl << 6) | this.age;
      }
    }
    return best;
  }

  private searchRoot(moves: RootMove[], depth: number, alpha: number, beta: number, multi: boolean): number {
    const p = this.pos;
    let best = -MATE;
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      if (!p.make(m.mv)) continue;
      let v: number;
      if (multi) v = -this.search(depth - 1, -MATE, MATE, false);
      else if (i === 0) v = -this.search(depth - 1, -beta, -alpha, false);
      else {
        const r = depth >= 4 && i > 5 && !p.checked ? 1 : 0;
        v = -this.search(depth - 1 - r, -alpha - 1, -alpha, true);
        if (v > alpha && r && !this.stop) v = -this.search(depth - 1, -alpha - 1, -alpha, true);
        if (v > alpha && v < beta && !this.stop) v = -this.search(depth - 1, -beta, -alpha, false);
      }
      p.unmake();
      if (this.stop) return best;
      if (multi) { m.score = v; if (v > best) best = v; continue; }
      if (v > best) {
        best = v;
        if (v > alpha || i === 0) {
          m.score = v;
          const pv = this.pvT[0], ch = this.pvT[1], cl = this.pvLen[1];
          pv[0] = m.mv; for (let k = 0; k < cl; k++) pv[k + 1] = ch[k];
          this.pvLen[0] = cl + 1;
          moves.splice(i, 1); moves.unshift(m);
          if (v > alpha) alpha = v;
          if (v >= beta) break;
        }
      }
    }
    return best;
  }

  think(pos: Position, lim: SearchLimits, exclude?: Set<number>): SearchResult {
    this.pos = pos; pos.dist = 0;
    this.nodes = 0; this.stop = false;
    const t0 = now();
    this.deadline = lim.timeMs ? t0 + lim.timeMs : Infinity;
    this.maxNodes = lim.nodes ?? Infinity;
    this.age = (this.age + 1) & 63;
    this.kill.fill(0);
    for (let i = 0; i < this.hist.length; i++) this.hist[i] >>= 2;

    let moves: RootMove[] = pos.legalMoves().map(mv => ({ mv, score: -MATE }));
    // 根节点剔除会导致自己长将判负 / 被禁止的着法
    const ok = moves.filter(m => {
      if (exclude?.has(m.mv)) return false;
      pos.make(m.mv); const st = pos.repStatus(2); pos.unmake();
      return !(st & 4 && !(st & 2));
    });
    if (ok.length) moves = ok;
    pos.dist = 0;
    const res: SearchResult = { best: moves[0]?.mv ?? 0, score: -MATE, depth: 0, pv: [], nodes: 0, ms: 0, root: moves };
    if (moves.length === 0) return res;
    const maxD = Math.min(lim.depth ?? 64, 64);
    let score = 0;
    for (let d = 1; d <= maxD; d++) {
      let a = -MATE, b = MATE, w = 30;
      if (d >= 5 && !lim.multi && Math.abs(score) < WIN) { a = score - w; b = score + w; }
      const snapshot = moves.slice();
      let v: number;
      for (;;) {
        v = this.searchRoot(moves, d, a, b, !!lim.multi);
        if (this.stop) break;
        if (v <= a && a > -MATE) { w *= 3; a = w > 900 ? -MATE : v - w; }
        else if (v >= b && b < MATE) { w *= 3; b = w > 900 ? MATE : v + w; }
        else break;
      }
      if (this.stop) {
        // 本层未完成：若首着已搜完并更新，仍可采用
        if (!lim.multi && v > -MATE && moves[0].mv !== snapshot[0].mv && v > a) { res.best = moves[0].mv; res.score = v; }
        break;
      }
      if (lim.multi) moves.sort((x, y) => y.score - x.score);
      score = v;
      res.best = moves[0].mv; res.score = v; res.depth = d;
      if (!lim.multi) res.pv = Array.from(this.pvT[0].subarray(0, this.pvLen[0]));
      res.nodes = this.nodes; res.ms = now() - t0;
      lim.onIter?.(res);
      if (Math.abs(v) > WIN && d >= MATE - Math.abs(v) + 1) break; // 已找到最短杀
      if (moves.length === 1 && d >= 6 && lim.timeMs) break;
      if (lim.timeMs && now() - t0 > lim.timeMs * 0.55) break;
    }
    res.nodes = this.nodes; res.ms = now() - t0; res.root = moves;
    pos.dist = 0;
    return res;
  }
}
export { sqOf };
