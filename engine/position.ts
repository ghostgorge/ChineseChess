/**
 * 局面表示与走法生成（引擎内部使用，也供界面层做规则判断）。
 *
 * 棋盘用 16x16 的一维数组，有效区为 rank 3..12、file 3..11，越界判断只需查表。
 * 棋子用编号 16..31（红）/ 32..47（黑）表示，便于按子遍历：
 *   +0 将  +1,2 士  +3,4 象  +5,6 马  +7,8 车  +9,10 炮  +11..15 兵
 */

export const K = 0, A = 1, B = 2, N = 3, R = 4, C = 5, P = 6;
export const RED = 0, BLACK = 1;

export const MATE = 10000;
export const WIN = MATE - 400;
export const BAN = MATE - 200;
export const MAX_PLY = 128;

/** 棋子编号 -> 兵种 */
export const TYPE_OF = new Uint8Array(48);
{
  const layout = [K, A, A, B, B, N, N, R, R, C, C, P, P, P, P, P];
  for (let i = 0; i < 16; i++) TYPE_OF[16 + i] = TYPE_OF[32 + i] = layout[i];
}
const SLOT_START = [0, 1, 3, 5, 7, 9, 11];
const SLOT_COUNT = [1, 2, 2, 2, 2, 2, 5];

export const sqOf = (file: number, rank: number) => ((rank + 3) << 4) + file + 3;
export const fileOf = (sq: number) => (sq & 15) - 3;
export const rankOf = (sq: number) => (sq >> 4) - 3;
export const mvOf = (from: number, to: number) => from | (to << 8);
export const srcOf = (mv: number) => mv & 255;
export const dstOf = (mv: number) => mv >> 8;

export const IN_BOARD = new Uint8Array(256);
const IN_FORT = new Uint8Array(256);
for (let r = 0; r < 10; r++) {
  for (let f = 0; f < 9; f++) {
    IN_BOARD[sqOf(f, r)] = 1;
    if (f >= 3 && f <= 5 && (r <= 2 || r >= 7)) IN_FORT[sqOf(f, r)] = 1;
  }
}

/** rank 0 为黑方底线，rank 9 为红方底线；side=0 红方在下 */
const homeHalf = (sq: number, sd: number) => (sq & 0x80) !== sd << 7;
const pawnForward = (sq: number, sd: number) => sq - 16 + (sd << 5);

const ORTH = [-16, -1, 1, 16];
const DIAG = [-17, -15, 15, 17];
const KNIGHT = [[-33, -31], [-18, 14], [-14, 18], [31, 33]];
/** 从目标格反查：马将军时，马腿位于目标格的斜角 */
const KNIGHT_CHECK = [[-33, -18], [-31, -14], [14, 31], [18, 33]];

// —— Zobrist ——
const Z_LO = new Int32Array(14 * 256);
const Z_HI = new Int32Array(14 * 256);
let Z_SIDE_LO = 0, Z_SIDE_HI = 0;
{
  let s = 0x2545f491;
  const rnd = () => {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    return Math.imul(s, 0x9e3779b1) | 0;
  };
  for (let i = 0; i < Z_LO.length; i++) { Z_LO[i] = rnd(); Z_HI[i] = rnd(); }
  Z_SIDE_LO = rnd(); Z_SIDE_HI = rnd();
}

/** 由评估模块注入的子力位置表：[兵种(红0-6/黑7-13)*256 + sq] */
export const PST_MG = new Int16Array(14 * 256);
export const PST_EG = new Int16Array(14 * 256);
/** 各兵种对局面阶段的贡献 */
export const PHASE_W = [0, 0, 0, 3, 6, 3, 1];
export const PHASE_MAX = 58;

const FEN_CH = 'kabnrcp';

export class Position {
  sd = RED;
  /** 格子上的棋子编号，0 为空 */
  sq = new Uint8Array(256);
  /** 棋子编号所在的格子，0 表示已被吃 */
  pc = new Uint8Array(48);
  lo = 0; hi = 0;
  mg = 0; eg = 0; // 红方视角的增量评分
  phase = 0;
  /** 搜索层数（距根） */
  dist = 0;

  // 走子历史，用于悔棋与重复检测
  n = 0;
  hMv = new Int32Array(2048);
  hCap = new Uint8Array(2048);
  hLo = new Int32Array(2048);
  hHi = new Int32Array(2048);
  hChk = new Uint8Array(2048);

  clear() {
    this.sq.fill(0); this.pc.fill(0);
    this.sd = RED; this.lo = this.hi = 0; this.mg = this.eg = 0; this.phase = 0;
    this.dist = 0; this.n = 0;
    this.hMv[0] = 0; this.hCap[0] = 0; this.hChk[0] = 0;
  }

  private put(no: number, s: number) {
    this.sq[s] = no; this.pc[no] = s;
    const t = TYPE_OF[no], idx = ((no < 32 ? t : t + 7) << 8) + s;
    this.lo ^= Z_LO[idx]; this.hi ^= Z_HI[idx];
    this.mg += PST_MG[idx]; this.eg += PST_EG[idx];
  }

  private take(no: number, s: number) {
    this.sq[s] = 0;
    const t = TYPE_OF[no], idx = ((no < 32 ? t : t + 7) << 8) + s;
    this.lo ^= Z_LO[idx]; this.hi ^= Z_HI[idx];
    this.mg -= PST_MG[idx]; this.eg -= PST_EG[idx];
  }

  fromFen(fen: string): this {
    this.clear();
    const [board, side] = fen.trim().split(/\s+/);
    const used = new Uint8Array(14);
    board.split('/').forEach((row, r) => {
      let f = 0;
      for (const ch of row) {
        if (ch >= '1' && ch <= '9') { f += +ch; continue; }
        let t = FEN_CH.indexOf(ch.toLowerCase());
        if (t < 0) { // 兼容 E(象) H(马) 记法
          if (ch.toLowerCase() === 'e') t = B; else if (ch.toLowerCase() === 'h') t = N; else continue;
        }
        const sd = ch < 'a' ? RED : BLACK;
        const k = used[sd * 7 + t]++;
        if (k < SLOT_COUNT[t] && f < 9 && r < 10) {
          this.put(16 + sd * 16 + SLOT_START[t] + k, sqOf(f, r));
          this.phase += PHASE_W[t];
        }
        f++;
      }
    });
    if (side === 'b') this.flipSide();
    this.hLo[0] = this.lo; this.hHi[0] = this.hi;
    this.hChk[0] = this.inCheck() ? 1 : 0;
    return this;
  }

  toFen(): string {
    let s = '';
    for (let r = 0; r < 10; r++) {
      let e = 0;
      for (let f = 0; f < 9; f++) {
        const no = this.sq[sqOf(f, r)];
        if (!no) { e++; continue; }
        if (e) { s += e; e = 0; }
        const ch = FEN_CH[TYPE_OF[no]];
        s += no < 32 ? ch.toUpperCase() : ch;
      }
      if (e) s += e;
      if (r < 9) s += '/';
    }
    return `${s} ${this.sd ? 'b' : 'w'}`;
  }

  private flipSide() { this.sd ^= 1; this.lo ^= Z_SIDE_LO; this.hi ^= Z_SIDE_HI; }

  /** sd 方的将是否正被攻击 */
  attackedKing(sd: number): boolean {
    const sq = this.sq, ks = this.pc[16 + (sd << 4)];
    if (!ks) return false;
    const opp = 32 - (sd << 4);
    // 兵
    let p = sq[pawnForward(ks, sd)];
    if (p >= opp + 11 && p < opp + 16) return true;
    p = sq[ks - 1]; if (p >= opp + 11 && p < opp + 16) return true;
    p = sq[ks + 1]; if (p >= opp + 11 && p < opp + 16) return true;
    // 马
    for (let i = 0; i < 4; i++) {
      if (sq[ks + DIAG[i]]) continue;
      p = sq[ks + KNIGHT_CHECK[i][0]]; if (p === opp + 5 || p === opp + 6) return true;
      p = sq[ks + KNIGHT_CHECK[i][1]]; if (p === opp + 5 || p === opp + 6) return true;
    }
    // 车、炮、将帅照面
    for (let i = 0; i < 4; i++) {
      const d = ORTH[i];
      let s = ks + d;
      while (IN_BOARD[s] && !sq[s]) s += d;
      if (!IN_BOARD[s]) continue;
      p = sq[s];
      if (p === opp + 7 || p === opp + 8 || p === opp) return true;
      s += d;
      while (IN_BOARD[s] && !sq[s]) s += d;
      if (!IN_BOARD[s]) continue;
      p = sq[s];
      if (p === opp + 9 || p === opp + 10) return true;
    }
    return false;
  }

  inCheck() { return this.attackedKing(this.sd); }

  /** s 上的棋子若被吃，sd 方能否吃回（保护判断，兑子排序用） */
  guarded(sd: number, s: number, except: number): boolean {
    const sq = this.sq, pc = this.pc, base = 16 + (sd << 4);
    if (homeHalf(s, sd)) {
      if (IN_FORT[s]) {
        for (let i = 0; i < 4; i++) {
          let p = sq[s + ORTH[i]]; if (p === base && s + ORTH[i] !== except) return true;
          p = sq[s + DIAG[i]]; if ((p === base + 1 || p === base + 2) && s + DIAG[i] !== except) return true;
        }
      }
      for (let i = 0; i < 4; i++) {
        const x = s + DIAG[i] * 2, p = sq[x];
        if ((p === base + 3 || p === base + 4) && x !== except && homeHalf(x, sd) && !sq[s + DIAG[i]]) return true;
      }
    } else {
      for (let d = -1; d <= 1; d += 2) {
        const p = sq[s + d];
        if (p >= base + 11 && p < base + 16 && s + d !== except) return true;
      }
    }
    const bk = pawnForward(s, sd ^ 1), bp = sq[bk];
    if (bp >= base + 11 && bp < base + 16 && bk !== except) return true;
    for (let i = 0; i < 4; i++) {
      if (sq[s + DIAG[i]]) continue;
      for (let j = 0; j < 2; j++) {
        const x = s + KNIGHT_CHECK[i][j], p = sq[x];
        if ((p === base + 5 || p === base + 6) && x !== except) return true;
      }
    }
    for (let k = 7; k <= 10; k++) {
      const x = pc[base + k];
      if (!x || x === except || x === s) continue;
      let d = 0;
      if ((x & 15) === (s & 15)) d = x > s ? -16 : 16;
      else if ((x >> 4) === (s >> 4)) d = x > s ? -1 : 1;
      else continue;
      let cnt = 0;
      for (let y = x + d; y !== s; y += d) if (sq[y] && y !== except) cnt++;
      if (cnt === (k < 9 ? 0 : 1)) return true;
    }
    return false;
  }

  /** 生成伪合法走法；capsOnly 时只生成吃子 */
  gen(out: Int32Array, capsOnly = false): number {
    const sq = this.sq, pc = this.pc, sd = this.sd;
    const own = 16 + (sd << 4), opp = 48 - own;
    let n = 0;
    const isOpp = (x: number) => (x & 48) === opp;
    // 将
    let s = pc[own];
    if (s) for (let i = 0; i < 4; i++) {
      const t = s + ORTH[i];
      if (!IN_FORT[t]) continue;
      const x = sq[t];
      if (x ? isOpp(x) : !capsOnly) out[n++] = s | (t << 8);
    }
    // 士
    for (let k = 1; k <= 2; k++) {
      s = pc[own + k]; if (!s) continue;
      for (let i = 0; i < 4; i++) {
        const t = s + DIAG[i];
        if (!IN_FORT[t]) continue;
        const x = sq[t];
        if (x ? isOpp(x) : !capsOnly) out[n++] = s | (t << 8);
      }
    }
    // 象
    for (let k = 3; k <= 4; k++) {
      s = pc[own + k]; if (!s) continue;
      for (let i = 0; i < 4; i++) {
        const eye = s + DIAG[i], t = eye + DIAG[i];
        if (!IN_BOARD[t] || !homeHalf(t, sd) || sq[eye]) continue;
        const x = sq[t];
        if (x ? isOpp(x) : !capsOnly) out[n++] = s | (t << 8);
      }
    }
    // 马
    for (let k = 5; k <= 6; k++) {
      s = pc[own + k]; if (!s) continue;
      for (let i = 0; i < 4; i++) {
        if (sq[s + ORTH[i]]) continue;
        for (let j = 0; j < 2; j++) {
          const t = s + KNIGHT[i][j];
          if (!IN_BOARD[t]) continue;
          const x = sq[t];
          if (x ? isOpp(x) : !capsOnly) out[n++] = s | (t << 8);
        }
      }
    }
    // 车
    for (let k = 7; k <= 8; k++) {
      s = pc[own + k]; if (!s) continue;
      for (let i = 0; i < 4; i++) {
        const d = ORTH[i];
        let t = s + d;
        while (IN_BOARD[t]) {
          const x = sq[t];
          if (x) { if (isOpp(x)) out[n++] = s | (t << 8); break; }
          if (!capsOnly) out[n++] = s | (t << 8);
          t += d;
        }
      }
    }
    // 炮
    for (let k = 9; k <= 10; k++) {
      s = pc[own + k]; if (!s) continue;
      for (let i = 0; i < 4; i++) {
        const d = ORTH[i];
        let t = s + d;
        while (IN_BOARD[t] && !sq[t]) { if (!capsOnly) out[n++] = s | (t << 8); t += d; }
        t += d;
        while (IN_BOARD[t]) {
          const x = sq[t];
          if (x) { if (isOpp(x)) out[n++] = s | (t << 8); break; }
          t += d;
        }
      }
    }
    // 兵
    for (let k = 11; k <= 15; k++) {
      s = pc[own + k]; if (!s) continue;
      let t = pawnForward(s, sd);
      if (IN_BOARD[t]) { const x = sq[t]; if (x ? isOpp(x) : !capsOnly) out[n++] = s | (t << 8); }
      if (!homeHalf(s, sd)) {
        for (let d = -1; d <= 1; d += 2) {
          t = s + d;
          if (IN_BOARD[t]) { const x = sq[t]; if (x ? isOpp(x) : !capsOnly) out[n++] = s | (t << 8); }
        }
      }
    }
    return n;
  }

  /** 走子；若走后己方被将则撤销并返回 false */
  make(mv: number): boolean {
    const from = mv & 255, to = mv >> 8;
    const no = this.sq[from], cap = this.sq[to];
    if (cap) { this.take(cap, to); this.pc[cap] = 0; this.phase -= PHASE_W[TYPE_OF[cap]]; }
    this.take(no, from); this.put(no, to);
    if (this.attackedKing(this.sd)) {
      this.take(no, to); this.put(no, from);
      if (cap) { this.put(cap, to); this.phase += PHASE_W[TYPE_OF[cap]]; }
      return false;
    }
    this.flipSide();
    const n = ++this.n;
    this.hMv[n] = mv; this.hCap[n] = cap;
    this.hLo[n] = this.lo; this.hHi[n] = this.hi;
    this.hChk[n] = this.attackedKing(this.sd) ? 1 : 0;
    this.dist++;
    return true;
  }

  unmake() {
    const mv = this.hMv[this.n], cap = this.hCap[this.n];
    this.n--; this.dist--;
    this.flipSide();
    const from = mv & 255, to = mv >> 8, no = this.sq[to];
    this.take(no, to); this.put(no, from);
    if (cap) { this.put(cap, to); this.phase += PHASE_W[TYPE_OF[cap]]; }
  }

  makeNull() {
    this.flipSide();
    const n = ++this.n;
    this.hMv[n] = 0; this.hCap[n] = 0; this.hLo[n] = this.lo; this.hHi[n] = this.hi; this.hChk[n] = 0;
    this.dist++;
  }
  unmakeNull() { this.n--; this.dist--; this.flipSide(); }

  /** 当前是否被将（走子时已缓存） */
  get checked() { return this.hChk[this.n] === 1; }

  legalMoves(): number[] {
    const buf = new Int32Array(128), n = this.gen(buf), res: number[] = [];
    for (let i = 0; i < n; i++) if (this.make(buf[i])) { this.unmake(); res.push(buf[i]); }
    return res;
  }

  /**
   * 重复检测。返回 0 表示无重复，否则为位标志：
   * 1=出现重复，2=己方长将，4=对方长将
   */
  repStatus(times = 1): number {
    let self = false, perp = true, oppPerp = true;
    for (let i = this.n; i > 0 && this.hMv[i] !== 0 && this.hCap[i] === 0; i--) {
      if (self) {
        perp = perp && this.hChk[i] === 1;
        if (this.hLo[i - 1] === this.lo && this.hHi[i - 1] === this.hi && --times === 0)
          return 1 + (perp ? 2 : 0) + (oppPerp ? 4 : 0);
      } else oppPerp = oppPerp && this.hChk[i] === 1;
      self = !self;
    }
    return 0;
  }
}
