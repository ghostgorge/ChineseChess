import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../services/game';
import { PUZZLES } from '../data/books';

vi.mock('../services/engineClient', () => ({ askEngine: vi.fn(async (q: { fen: string; moves: string[] }) => { const { buildPosition, toIccs } = await import('../utils/xiangqi'); const p = buildPosition(q.fen, []); for (const m of q.moves) { const { applyMove } = await import('../utils/xiangqi'); applyMove(p, m); } return { id: 1, move: toIccs(p.legalMoves()[0]), score: 0, depth: 1, nodes: 1, fromBook: false }; }), cancelEngine: vi.fn() }));
vi.mock('../services/audio', () => ({ sfx: vi.fn() }));

const at = (iccs: string) => ({ x: iccs.charCodeAt(0) - 97, y: 9 - +iccs[1] });
const play = async (g: Game, m: string) => { g.click(at(m.slice(0, 2))); g.click(at(m.slice(2))); await new Promise(r => setTimeout(r, 5)); };

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });

describe('对局流程', () => {
  let g: Game; beforeEach(() => { store.clear(); g = new Game(); });

  it('双人：轮流走子，不能替对方走，悔棋一次退一步', async () => {
    g.newPvp(0); await play(g, 'h2e2'); expect(g.state.turn).toBe('b');
    await play(g, 'h0g2'); expect(g.state.moves).toHaveLength(1);
    await play(g, 'h9g7'); expect(g.state.moves.map(m => m.text)).toEqual(['炮二平五', '马８进７']);
    g.undo(); expect(g.state.moves).toHaveLength(1); expect(g.state.turn).toBe('b');
  });
  it('双人：每步转盘时视角随走子方翻转', async () => {
    g.newPvp(0, 'turn'); await play(g, 'h2e2'); expect(g.state.flipped).toBe(true); await play(g, 'h9g7'); expect(g.state.flipped).toBe(false);
  });
  it('人机：电脑应着后轮到人，悔棋一次退回自己这步', async () => {
    g.newAi('easy', 'w'); await play(g, 'h2e2'); await new Promise(r => setTimeout(r, 700));
    expect(g.state.moves).toHaveLength(2); expect(g.state.turn).toBe('w'); g.undo(); expect(g.state.moves).toHaveLength(0);
  });
  it('残局：成杀后记录进度', async () => {
    const pz = { ...PUZZLES[0], id: 't-1', goal: 'win' as const, fen: '3k5/1R7/9/9/9/9/9/R8/9/4K4 w', moves: ['a2a9'] };
    g.startPuzzle(pz); await play(g, 'a2a9'); await new Promise(r => setTimeout(r, 20));
    expect(g.state.result).toEqual({ winner: 'w', reason: '绝杀' }); expect(g.state.solved).toBe(true); expect(g.progress['t-1'].best).toBe(1);
  });
  it('误点新局可以恢复', async () => {
    g.newPvp(0); for (const m of ['h2e2', 'h9g7', 'h0g2', 'i9h9']) await play(g, m);
    g.startPuzzle(PUZZLES[0]); expect(g.state.restorable).toBe(true); g.restore(); expect(g.state.mode).toBe('pvp'); expect(g.state.moves).toHaveLength(4); expect(g.state.turn).toBe('w');
  });
  it('刷新后接着下；下完的局不再恢复', async () => {
    g.newPvp(0); await play(g, 'h2e2'); await play(g, 'h9g7');
    const n = new Game(); expect(n.state.mode).toBe('pvp'); expect(n.state.moves).toHaveLength(2); expect(n.state.turn).toBe('w'); await play(n, 'h0g2'); expect(n.state.moves).toHaveLength(3);
    n.resign(); await new Promise(r => setTimeout(r, 5)); expect(new Game().state.moves).toHaveLength(0);
  });
  it('回看时不能走子，打谱可前后翻', async () => {
    g.newPvp(0); await play(g, 'h2e2'); await play(g, 'h9g7'); g.goto(1); await play(g, 'h0g2'); expect(g.state.moves).toHaveLength(2);
    g.study(PUZZLES[0], 3); expect(g.state.ply).toBe(3); g.goto(99); expect(g.state.ply).toBe(g.state.moves.length); expect(g.state.moves.length).toBe(PUZZLES[0].moves.length);
  });
});
