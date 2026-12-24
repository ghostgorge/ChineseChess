/** 三档难度：把搜索结果按难度转成一步棋 */
import { Position, fileOf, rankOf, mvOf, sqOf, WIN } from './position';
import { Searcher, type SearchInfo } from './search';
import { probeBook } from './book';

export type Level = 'easy' | 'medium' | 'hard';

export interface LevelSpec {
  depth?: number; timeMs: number;
  /** 候选着法与最佳着法的可接受分差（低难度用来制造失误） */
  slack: number;
  /** 看漏对方应手的概率 */
  blunder: number;
  book: boolean;
}
export const LEVELS: Record<Level, LevelSpec> = {
  easy: { depth: 2, timeMs: 1000, slack: 90, blunder: 0.16, book: true },
  medium: { depth: 5, timeMs: 1200, slack: 18, blunder: 0, book: true },
  hard: { timeMs: 2800, slack: 0, blunder: 0, book: true },
};

export const toIccs = (mv: number) => {
  const g = (s: number) => String.fromCharCode(97 + fileOf(s)) + (9 - rankOf(s));
  return g(mv & 255) + g(mv >> 8);
};
export const fromIccs = (m: string) => mvOf(sqOf(m.charCodeAt(0) - 97, 9 - +m[1]), sqOf(m.charCodeAt(2) - 97, 9 - +m[3]));

export interface Choice { mv: number; score: number; depth: number; nodes: number; fromBook: boolean }

export function chooseMove(s: Searcher, pos: Position, level: Level, rnd: () => number = Math.random, opts: { timeMs?: number; noBook?: boolean; onIter?: (i: SearchInfo) => void } = {}): Choice {
  const spec = LEVELS[level], legal = pos.legalMoves();
  if (spec.book && !opts.noBook) {
    const hits = probeBook(pos.toFen()).map(([m, w]) => [fromIccs(m), w] as const).filter(([m]) => legal.includes(m));
    if (hits.length) {
      let r = rnd() * hits.reduce((a, [, w]) => a + w, 0);
      for (const [m, w] of hits) if ((r -= w) <= 0) return { mv: m, score: 0, depth: 0, nodes: 0, fromBook: true };
    }
  }
  if (level === 'hard') {
    const r = s.think(pos, { timeMs: opts.timeMs ?? spec.timeMs, onIter: opts.onIter });
    return { mv: r.best, score: r.score, depth: r.depth, nodes: r.nodes, fromBook: false };
  }
  // 低 / 中：给所有着法评分，再在可接受分差内挑一步
  const careless = rnd() < spec.blunder;
  const r = s.think(pos, { depth: careless ? 1 : spec.depth, timeMs: spec.timeMs, multi: true });
  const top = r.root[0];
  let pick = top;
  if (top.score < WIN) {
    const slack = careless ? spec.slack * 2 : spec.slack;
    const pool = r.root.filter(m => m.score >= top.score - slack && m.score > -WIN);
    if (pool.length > 1) {
      const ws = pool.map(m => Math.exp((m.score - top.score) / (slack * 0.5 + 1)));
      let q = rnd() * ws.reduce((a, b) => a + b, 0);
      for (let i = 0; i < pool.length; i++) if ((q -= ws[i]) <= 0) { pick = pool[i]; break; }
    }
  }
  return { mv: pick.mv, score: pick.score, depth: r.depth, nodes: r.nodes, fromBook: false };
}
