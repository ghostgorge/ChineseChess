/** 规则工具：在引擎的 Position 之上提供界面需要的接口 */
import { Position, fileOf, rankOf, srcOf, dstOf, TYPE_OF, RED } from '../engine/position';
import { toIccs, fromIccs } from '../engine/levels';
import type { MoveRec, Piece, PieceType, Pos, Result, Side } from '../types';

export const START_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w';
export { toIccs, fromIccs };

export const sideOf = (fen: string): Side => (fen.split(' ')[1] === 'b' ? 'b' : 'w');
export const other = (s: Side): Side => (s === 'w' ? 'b' : 'w');
export const fromTo = (iccs: string): { from: Pos; to: Pos } => ({
  from: { x: iccs.charCodeAt(0) - 97, y: 9 - +iccs[1] },
  to: { x: iccs.charCodeAt(2) - 97, y: 9 - +iccs[3] },
});
export const toMove = (a: Pos, b: Pos) => String.fromCharCode(97 + a.x) + (9 - a.y) + String.fromCharCode(97 + b.x) + (9 - b.y);

/** 由 FEN 生成带稳定编号的棋子列表 */
export function parsePieces(fen: string): Piece[] {
  const out: Piece[] = [];
  fen.split(' ')[0].split('/').forEach((row, y) => {
    let x = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '9') { x += +ch; continue; }
      out.push({ id: out.length, color: ch < 'a' ? 'w' : 'b', type: ch.toLowerCase() as PieceType, x, y }); x++;
    }
  });
  return out;
}
/** 从起始局面依次走子后的棋子列表（编号保持不变，供动画追踪） */
export function piecesAfter(fen: string, moves: { iccs: string }[], ply = moves.length): Piece[] {
  let list = parsePieces(fen);
  for (let i = 0; i < ply; i++) {
    const { from, to } = fromTo(moves[i].iccs);
    list = list.filter(p => !(p.x === to.x && p.y === to.y)).map(p => (p.x === from.x && p.y === from.y ? { ...p, ...to } : p));
  }
  return list;
}

const NAMES: Record<Side, Record<PieceType, string>> = {
  w: { k: '帅', a: '仕', b: '相', n: '马', r: '车', c: '炮', p: '兵' },
  b: { k: '将', a: '士', b: '象', n: '马', r: '车', c: '炮', p: '卒' },
};
export const pieceName = (c: Side, t: PieceType) => NAMES[c][t];
const CN = '一二三四五六七八九', AR = '１２３４５６７８９';
const TYPES: PieceType[] = ['k', 'a', 'b', 'n', 'r', 'c', 'p'];

/** 中文纵线记谱，如「炮二平五」「前车进１」 */
export function moveText(pos: Position, mv: number): string {
  const from = srcOf(mv), to = dstOf(mv), no = pos.sq[from], red = no < 32, side: Side = red ? 'w' : 'b';
  const type = TYPES[TYPE_OF[no]], num = red ? CN : AR, name = NAMES[side][type];
  const file = (s: number) => (red ? 8 - fileOf(s) : fileOf(s));
  const fwd = (s: number) => (red ? 9 - rankOf(s) : rankOf(s)); // 越大越靠前
  let head = name + num[file(from)];
  if (type !== 'k' && type !== 'a' && type !== 'b') {
    const base = red ? 16 : 32, mates: number[] = [];
    for (let i = base; i < base + 16; i++) if (TYPES[TYPE_OF[i]] === type && pos.pc[i]) mates.push(pos.pc[i]);
    const col = mates.filter(s => fileOf(s) === fileOf(from)).sort((a, b) => fwd(b) - fwd(a));
    if (col.length > 1) {
      const files = [...new Set(mates.map(fileOf))].filter(f => mates.filter(s => fileOf(s) === f).length > 1);
      if (type === 'p' && files.length > 1) { // 两路各有多兵：自右向左、自前向后编号
        const order = mates.filter(s => files.includes(fileOf(s))).sort((a, b) => file(a) - file(b) || fwd(b) - fwd(a));
        head = num[order.indexOf(from)] + name;
      } else if (col.length > 3) head = num[col.indexOf(from)] + name;
      else head = (col.length === 2 ? ['前', '后'] : ['前', '中', '后'])[col.indexOf(from)] + name;
    }
  }
  const dy = fwd(to) - fwd(from);
  if (dy === 0) return `${head}平${num[file(to)]}`;
  const straight = type === 'k' || type === 'r' || type === 'c' || type === 'p';
  return `${head}${dy > 0 ? '进' : '退'}${straight ? num[Math.abs(dy) - 1] : num[file(to)]}`;
}

/** 在 pos 上走一步并返回记录；非法则返回 null */
export function applyMove(pos: Position, iccs: string): MoveRec | null {
  const mv = fromIccs(iccs);
  if (!pos.legalMoves().includes(mv)) return null;
  const text = moveText(pos, mv), cap = pos.sq[dstOf(mv)], side: Side = pos.sd === RED ? 'w' : 'b';
  pos.make(mv); pos.dist = 0;
  return { iccs, text, side, captured: cap ? TYPES[TYPE_OF[cap]] : null, check: pos.checked };
}

export function buildPosition(fen: string, moves: { iccs: string }[]): Position {
  const p = new Position().fromFen(fen);
  for (const m of moves) p.make(fromIccs(m.iccs));
  p.dist = 0; return p;
}

export const destinations = (pos: Position, from: Pos): { x: number; y: number; capture: boolean }[] =>
  pos.legalMoves().map(m => ({ m, ...fromTo(toIccs(m)) })).filter(q => q.from.x === from.x && q.from.y === from.y)
    .map(q => ({ ...q.to, capture: pos.sq[dstOf(q.m)] !== 0 }));

export function kingAt(pos: Position, side: Side): Pos {
  const s = pos.pc[side === 'w' ? 16 : 32]; return { x: fileOf(s), y: rankOf(s) };
}

/** 终局判定：绝杀、困毙、重复（长将判负）、长时间无吃子、双方无进攻子力 */
export function judge(pos: Position): Result | null {
  const mover: Side = pos.sd === RED ? 'b' : 'w';
  if (pos.legalMoves().length === 0) return { winner: mover, reason: pos.checked ? '绝杀' : '困毙' };
  const rep = pos.repStatus(2);
  if (rep) {
    const self = (rep & 2) !== 0, opp = (rep & 4) !== 0;
    if (self && !opp) return { winner: mover, reason: '长将判负' };
    if (opp && !self) return { winner: other(mover), reason: '长将判负' };
    return { winner: null, reason: '三次重复局面' };
  }
  let quiet = 0; for (let i = pos.n; i > 0 && !pos.hCap[i]; i--) quiet++;
  if (quiet >= 120) return { winner: null, reason: '六十回合未吃子' };
  let atk = 0; for (const b of [16, 32]) for (let i = 5; i < 16; i++) if (pos.pc[b + i]) atk++;
  if (!atk) return { winner: null, reason: '双方均无进攻子力' };
  return null;
}
export const piecesAtEnd = (fen: string, moves: string[]) => piecesAfter(fen, moves.map(iccs => ({ iccs })));
