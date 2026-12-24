import { describe, expect, it } from 'vitest';
import { Position } from '../engine/position';
import { Searcher } from '../engine/search';
import { chooseMove, fromIccs, toIccs } from '../engine/levels';
import { probeBook } from '../engine/book';
import { START_FEN, applyMove, buildPosition, destinations, judge } from '../utils/xiangqi';

const perft = (p: Position, d: number): number => {
  const b = new Int32Array(128), n = p.gen(b); let c = 0;
  for (let i = 0; i < n; i++) { if (!p.make(b[i])) continue; c += d <= 1 ? 1 : perft(p, d - 1); p.unmake(); }
  return c;
};
const dests = (fen: string, x: number, y: number) => destinations(new Position().fromFen(fen), { x, y }).length;

describe('走法生成', () => {
  it('初始局面 perft 与公认数值一致', () => {
    const p = new Position().fromFen(START_FEN);
    expect([1, 2, 3].map(d => perft(p, d))).toEqual([44, 1920, 79666]);
    expect(p.toFen()).toBe(START_FEN);
  });
  it('蹩马腿、塞象眼、牵制', () => {
    expect(dests('3k5/9/9/9/9/9/9/4P4/4N4/5K3 w', 4, 8)).toBe(4);          // 前方有兵，只剩左右两侧
    expect(dests('3k5/9/9/9/9/9/3P5/4B4/9/5K3 w', 4, 7)).toBe(3);          // 左前象眼被塞
    expect(dests('4k4/4a4/9/9/9/9/4R4/9/9/4K4 w', 4, 6)).toBe(15);         // 士隔在中间，车可自由离线
    expect(dests('3k5/9/9/9/4r4/9/4R4/9/9/4K4 w', 4, 6)).toBe(4);          // 车被牵制，只能沿中路走
  });
});

describe('胜负判定', () => {
  it('绝杀与困毙都判负', () => {
    expect(judge(new Position().fromFen('R2k5/1R7/9/9/9/9/9/9/9/4K4 b'))).toEqual({ winner: 'w', reason: '绝杀' });
    expect(judge(new Position().fromFen('3k5/9/3P5/9/9/9/9/9/9/4K4 b'))).toEqual({ winner: 'w', reason: '困毙' });
    expect(judge(new Position().fromFen('3k5/9/4P4/9/9/9/9/9/9/4K4 b'))).toBeNull();
  });
  it('单方长将判负，双方不变判和', () => {
    const pos = buildPosition('4k4/9/9/9/9/9/9/R8/9/3K5 w', []);
    for (const m of ['a2e2', 'e9f9']) expect(applyMove(pos, m), m).not.toBeNull();
    let r = judge(pos); for (const m of ['e2f2', 'f9e9', 'f2e2', 'e9f9', 'e2f2', 'f9e9', 'f2e2', 'e9f9']) { if (r) break; applyMove(pos, m); r = judge(pos); }
    expect(r).toEqual({ winner: 'b', reason: '长将判负' });
    const q = buildPosition(START_FEN, []); let k = judge(q);
    for (let i = 0; i < 3 && !k; i++) for (const m of ['h0g2', 'h9g7', 'g2h0', 'g7h9']) { if (!k) { applyMove(q, m); k = judge(q); } }
    expect(k).toEqual({ winner: null, reason: '三次重复局面' });
  });
});

describe('电脑棋手', () => {
  it('三档都走合法着法，开局库着法合法', () => {
    const p = new Position().fromFen(START_FEN), legal = p.legalMoves();
    expect(probeBook(START_FEN).length).toBeGreaterThan(0);
    for (const [m] of probeBook(START_FEN)) expect(legal).toContain(fromIccs(m));
    for (const lv of ['easy', 'medium', 'hard'] as const) expect(legal).toContain(chooseMove(new Searcher(), p, lv, Math.random, { timeMs: 150, noBook: true }).mv);
  });
  it('能吃白送的车', () => {
    const p = new Position().fromFen('3k5/9/9/9/r7R/9/9/9/9/4K4 w');
    expect(toIccs(new Searcher().think(p, { depth: 5 }).best)).toBe('i5a5');
  });
  it('中、高档一步杀必定走出', () => {
    for (const lv of ['medium', 'hard'] as const) {
      const p = new Position().fromFen('3k5/1R7/9/9/9/9/9/R8/9/4K4 w');
      p.make(chooseMove(new Searcher(), p, lv, Math.random, { timeMs: 300, noBook: true }).mv);
      expect(p.legalMoves()).toHaveLength(0);
    }
  });
});
