import { describe, expect, it } from 'vitest';
import { BOOKS, MANUALS, PUZZLES } from '../data/books';
import { START_FEN, applyMove, buildPosition, sideOf } from '../utils/xiangqi';

describe('棋谱数据', () => {
  it('编号唯一、每本书都有内容', () => {
    const ids = [...PUZZLES, ...MANUALS].map(p => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const b of BOOKS) expect((b.kind === 'endgame' ? PUZZLES : MANUALS).some(p => p.book === b.id), b.name).toBe(true);
  });
  it('每一步谱着都合法', () => {
    const bad: string[] = [];
    for (const p of [...PUZZLES, ...MANUALS]) { const pos = buildPosition(p.fen, []); if (!p.moves.length || !p.moves.every(m => applyMove(pos, m))) bad.push(`${p.id} ${p.name}`); }
    expect(bad).toEqual([]);
  });
  it('残局起始局面合法：双方各有一将，且轮走方不能直接吃将', () => {
    const bad = PUZZLES.filter(p => { const pos = buildPosition(p.fen, []), ks = p.fen.split(' ')[0]; const c = pos.attackedKing(pos.sd ^ 1); return ks.split('K').length !== 2 || ks.split('k').length !== 2 || c; });
    expect(bad.map(p => p.id)).toEqual([]);
  });
});

describe('中文记谱', () => {
  const text = (fen: string, m: string) => applyMove(buildPosition(fen, []), m)?.text;
  it('常规与同路双子', () => {
    expect(text(START_FEN, 'h2e2')).toBe('炮二平五'); expect(text(START_FEN, 'h0g2')).toBe('马二进三'); expect(text(START_FEN, 'c0e2')).toBe('相七进五');
    expect(text(START_FEN.replace(' w', ' b'), 'h9g7')).toBe('马８进７'); expect(text(START_FEN.replace(' w', ' b'), 'b7e7')).toBe('炮２平５');
    expect(text('3k5/9/9/4R4/9/9/4R4/9/9/5K3 w', 'e6e7')).toBe('前车进一'); expect(text('3k5/9/9/4R4/9/9/4R4/9/9/5K3 w', 'e3a3')).toBe('后车平九');
    expect(sideOf(START_FEN)).toBe('w');
  });
});
