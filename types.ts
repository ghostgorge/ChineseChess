export type Side = 'w' | 'b';
/** 兵种，沿用 FEN 字母：k 将 a 士 b 象 n 马 r 车 c 炮 p 兵 */
export type PieceType = 'k' | 'a' | 'b' | 'n' | 'r' | 'c' | 'p';
export interface Pos { x: number; y: number }
export interface Piece extends Pos { id: number; color: Side; type: PieceType }

export type Mode = 'ai' | 'pvp' | 'endgame' | 'study';
export type Level = 'easy' | 'medium' | 'hard';
export type Goal = 'win' | 'draw';

/** 一步棋（ICCS 坐标，如 h2e2）及其展示信息 */
export interface MoveRec { iccs: string; text: string; side: Side; captured: PieceType | null; check: boolean }

export interface Result { winner: Side | null; reason: string }

export interface Puzzle {
  id: string; book: string; no: number; name: string; fen: string; goal: Goal;
  /** 经引擎验证可达成目标；false 表示古谱着法存疑 */
  verified: boolean;
  moves: string[];
  /** 前多少着出自原谱，其余为引擎续演 */
  bookLen: number;
}
export interface Manual { id: string; book: string; group: string; no: number; name: string; fen: string; moves: string[] }
export interface Book { id: string; name: string; kind: 'endgame' | 'game'; era: string; intro: string; cover: string }

/** 双人对战时的棋盘朝向 */
export type Seat = 'fixed' | 'turn' | 'face';
