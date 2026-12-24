/**
 * 局面评估：子力位置表（开中局 / 残局两套，按剩余子力插值）+ 若干结构特征。
 * 全部是线性项，权重由 weights.ts 提供（训练方法见 README）。
 */
import {
  Position, TYPE_OF, IN_BOARD, PST_MG, PST_EG, PHASE_MAX, sqOf, K, A, B, N, R, C, P,
} from './position';
import { PST_WEIGHTS, FEATURE_WEIGHTS } from './weights';

export const FEATURE_NAMES = [
  'tempo', 'rookMob', 'rookTrap', 'knightMob', 'knightTrap', 'cannonMob',
  'hollowCannon', 'hollowCannonRook', 'doubleScreen', 'bottomCannon',
  'rookFort', 'knightFort', 'cannonFort', 'pawnFort',
  'rookVsA', 'knightVsA', 'pawnVsA', 'rookVsB', 'cannonVsB', 'pawnVsB', 'cannonHasA',
  'pairRR', 'pairNN', 'pairCC', 'pairRN', 'pairRC', 'pairNC',
  'pawnLink', 'pawnCrossed', 'kingFileRook', 'attackers', 'loneKing',
] as const;
export const NF = FEATURE_NAMES.length;
const [
  TEMPO, RMOB, RTRAP, NMOB, NTRAP, CMOB, HOLLOW, HOLLOWR, DSCREEN, BOTTOM,
  RFORT, NFORT, CFORT, PFORT, RVA, NVA, PVA, RVB, CVB, PVB, CHA,
  RR, NN, CC, RN, RC, NC, PLINK, PCROSS, KFR, ATK, LONE,
] = FEATURE_NAMES.map((_, i) => i);

const F_MG = new Int16Array(NF), F_EG = new Int16Array(NF);

export function loadWeights(pst: readonly (readonly number[])[], feat: readonly (readonly number[])[]) {
  // pst[t*2+phase] 为红方视角 10x5（左右对称，只存 0..4 路）
  for (let t = 0; t < 7; t++) for (let ph = 0; ph < 2; ph++) {
    const src = pst[t * 2 + ph], dst = ph ? PST_EG : PST_MG;
    for (let r = 0; r < 10; r++) for (let f = 0; f < 9; f++) {
      const v = src[r * 5 + (f > 4 ? 8 - f : f)];
      dst[(t << 8) + sqOf(f, r)] = v;
      dst[((t + 7) << 8) + sqOf(f, 9 - r)] = -v;
    }
  }
  for (let i = 0; i < NF; i++) { F_MG[i] = feat[i]?.[0] ?? 0; F_EG[i] = feat[i]?.[1] ?? 0; }
}
loadWeights(PST_WEIGHTS, FEATURE_WEIGHTS);

/** 双方九宫：FORT[0] 红方九宫，FORT[1] 黑方九宫 */
const FORT = [new Uint8Array(256), new Uint8Array(256)];
for (let r = 0; r < 3; r++) for (let f = 3; f <= 5; f++) {
  FORT[1][sqOf(f, r)] = 1; FORT[0][sqOf(f, 9 - r)] = 1;
}
const ORTH = [-16, -1, 1, 16];
const KNIGHT = [[-33, -31], [-18, 14], [-14, 18], [31, 33]];

export const F = new Int32Array(NF);

/** 计算特征（红减黑），结果写入 F */
export function features(pos: Position) {
  const { sq, pc } = pos;
  F.fill(0);
  F[TEMPO] = pos.sd ? -1 : 1;
  for (let sd = 0; sd < 2; sd++) {
    const g = sd ? -1 : 1;
    const own = 16 + (sd << 4), opp = 48 - own;
    const fort = FORT[sd ^ 1], ek = pc[opp];
    const oa = (pc[opp + 1] ? 1 : 0) + (pc[opp + 2] ? 1 : 0);
    const ob = (pc[opp + 3] ? 1 : 0) + (pc[opp + 4] ? 1 : 0);
    let nr = 0, nn = 0, nc = 0, np = 0;

    for (let k = 7; k <= 8; k++) {
      const s = pc[own + k]; if (!s) continue; nr++;
      let mob = 0, fh = 0;
      for (let i = 0; i < 4; i++) {
        const d = ORTH[i]; let t = s + d;
        while (IN_BOARD[t]) {
          if (fort[t]) fh++;
          const x = sq[t];
          if (x) { if ((x & 48) === opp) mob++; break; }
          mob++; t += d;
        }
      }
      F[RMOB] += g * mob; if (mob < 4) F[RTRAP] += g;
      F[RFORT] += g * fh;
      if (ek && (s & 15) === (ek & 15)) F[KFR] += g;
    }
    for (let k = 5; k <= 6; k++) {
      const s = pc[own + k]; if (!s) continue; nn++;
      let mob = 0, fh = 0;
      for (let i = 0; i < 4; i++) {
        if (sq[s + ORTH[i]]) continue;
        for (let j = 0; j < 2; j++) {
          const t = s + KNIGHT[i][j];
          if (!IN_BOARD[t]) continue;
          if ((sq[t] & 48) !== own) mob++;
          if (fort[t]) fh++;
        }
      }
      F[NMOB] += g * mob; if (mob < 2) F[NTRAP] += g;
      F[NFORT] += g * fh;
    }
    for (let k = 9; k <= 10; k++) {
      const s = pc[own + k]; if (!s) continue; nc++;
      let mob = 0, fh = 0;
      for (let i = 0; i < 4; i++) {
        const d = ORTH[i]; let t = s + d;
        while (IN_BOARD[t] && !sq[t]) { mob++; t += d; }
        t += d;
        while (IN_BOARD[t]) { if (fort[t]) fh++; if (sq[t]) break; t += d; }
      }
      F[CMOB] += g * mob; F[CFORT] += g * fh;
      if (ek) {
        const sameF = (s & 15) === (ek & 15), sameR = (s >> 4) === (ek >> 4);
        if (sameF || sameR) {
          const d = sameF ? (ek > s ? 16 : -16) : (ek > s ? 1 : -1);
          let cnt = 0;
          for (let t = s + d; t !== ek; t += d) if (sq[t]) cnt++;
          if (cnt === 0) {
            if (sameF) { F[HOLLOW] += g; if (nr) F[HOLLOWR] += g; } else F[BOTTOM] += g;
          } else if (cnt === 2 && sameF) F[DSCREEN] += g;
        }
      }
    }
    for (let k = 11; k <= 15; k++) {
      const s = pc[own + k]; if (!s) continue; np++;
      const crossed = (s & 0x80) === sd << 7;
      if (!crossed) continue;
      F[PCROSS] += g;
      const x = sq[s + 1]; if (x >= own + 11 && x < own + 16) F[PLINK] += g;
      const fw = s - 16 + (sd << 5);
      if (fort[fw]) F[PFORT] += g;
      if (fort[s - 1]) F[PFORT] += g;
      if (fort[s + 1]) F[PFORT] += g;
    }
    const ma = 2 - oa, mb = 2 - ob;
    F[RVA] += g * ma * nr; F[NVA] += g * ma * nn; F[PVA] += g * ma * np;
    F[RVB] += g * mb * nr; F[CVB] += g * mb * nc; F[PVB] += g * mb * np;
    F[CHA] += g * nc * ((pc[own + 1] ? 1 : 0) + (pc[own + 2] ? 1 : 0));
    if (nr === 2) F[RR] += g; if (nn === 2) F[NN] += g; if (nc === 2) F[CC] += g;
    if (nr && nn) F[RN] += g; if (nr && nc) F[RC] += g; if (nn && nc) F[NC] += g;
    F[ATK] += g * Math.min(nr * 2 + nn + nc, 4);
    if (oa + ob === 0) F[LONE] += g;
  }
}

/** 子力不足时向和棋收缩（分母 16） */
function scale(pos: Position, strong: number): number {
  const { pc } = pos, own = 16 + (strong << 4), opp = 48 - own;
  let nr = 0, nn = 0, nc = 0, np = 0;
  if (pc[own + 5]) nn++; if (pc[own + 6]) nn++;
  if (pc[own + 7]) nr++; if (pc[own + 8]) nr++;
  if (pc[own + 9]) nc++; if (pc[own + 10]) nc++;
  for (let k = 11; k <= 15; k++) if (pc[own + k]) np++;
  if (nr) {
    if (nr + nn + nc + np > 1) return 16;
    // 单车难胜士象全 / 单车对单车
    let d = 0; for (let k = 1; k <= 4; k++) if (pc[opp + k]) d++;
    return pc[opp + 7] || pc[opp + 8] ? 4 : d === 4 ? 4 : 16;
  }
  const minor = nn + nc;
  let ax = 0; for (let k = 1; k <= 4; k++) if (pc[own + k]) ax++;
  if (minor === 0 && np === 0) return 0;
  let def = 0; for (let k = 1; k <= 10; k++) if (pc[opp + k]) def += k > 4 ? 2 : 1;
  if (minor === 0 && np === 1) return def >= 1 ? 3 : 10;
  if (minor === 1 && np === 0) {
    if (nc && ax === 0) return 1;
    return def >= 2 ? 2 : 10;
  }
  if (minor === 1 && np === 1) return def >= 4 ? 6 : 14;
  return 16;
}

export function phaseOf(pos: Position) { return Math.min(pos.phase, PHASE_MAX); }

/** 走子方视角的评分，兵约 100 分 */
export function evaluate(pos: Position): number {
  features(pos);
  let mg = pos.mg, eg = pos.eg;
  for (let i = 0; i < NF; i++) {
    const v = F[i];
    if (v) { mg += v * F_MG[i]; eg += v * F_EG[i]; }
  }
  const ph = pos.phase > PHASE_MAX ? PHASE_MAX : pos.phase;
  let v = ((mg * ph + eg * (PHASE_MAX - ph)) / PHASE_MAX) | 0;
  if (ph < 20) v = (v * scale(pos, v > 0 ? 0 : 1)) >> 4;
  return pos.sd ? -v : v;
}

export { K, A, B, N, R, C, P, TYPE_OF };
