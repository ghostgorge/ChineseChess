/**
 * 对局状态机：人机、双人、残局、打谱四种模式共用。
 * 与 React 解耦，界面用 useSyncExternalStore 订阅；棋盘动画由 Stage 执行。
 */
import type { Stage, Marks } from '../scene/stage';
import type { Position } from '../engine/position';
import type { Goal, Level, Manual, Mode, MoveRec, Pos, Puzzle, Result, Seat, Side } from '../types';
import { START_FEN, applyMove, buildPosition, destinations, fromTo, judge, kingAt, other, piecesAfter, sideOf, toMove } from '../utils/xiangqi';
import { askEngine, cancelEngine } from './engineClient';
import { sfx } from './audio';
import { load, save } from './storage';
import { PUZZLES } from '../data/books';

export interface Progress { [id: string]: { best: number } }

export interface GameState {
  mode: Mode;
  startFen: string;
  moves: MoveRec[];
  /** 当前显示到第几步；小于 moves.length 表示在回看 */
  ply: number;
  turn: Side;
  /** 人执哪一方；双人模式为 null */
  human: Side | null;
  level: Level;
  seat: Seat;
  flipped: boolean;
  thinking: boolean;
  hinting: boolean;
  animating: boolean;
  check: boolean;
  result: Result | null;
  /** 结果弹层是否展示 */
  showResult: boolean;
  puzzle: Puzzle | null;
  solved: boolean;
  manual: Manual | Puzzle | null;
  playing: boolean;
  /** 双人限时：每方剩余秒数；null 为不限时 */
  clock: { w: number; b: number } | null;
  clockSet: number;
  engineInfo: { depth: number; score: number; fromBook: boolean } | null;
  notice: string;
  /** 误开新局时可恢复的上一局 */
  restorable: boolean;
  marks: Marks;
  /** 将军 / 绝杀大字 */
  flash: { text: string; key: number } | null;
}

const LEVEL_TIME: Record<Level, number> = { easy: 1000, medium: 1200, hard: 2800 };

export class Game {
  state: GameState;
  progress: Progress = load<Progress>('progress', {});
  private subs = new Set<() => void>();
  private stage: Stage | null = null;
  private pos: Position;
  private epoch = 0;
  private selected: Pos | null = null;
  private hintMove: string | null = null;
  private flashKey = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    const pref = load('game', { level: 'medium' as Level, seat: 'fixed' as Seat, clockSet: 0 });
    this.state = {
      mode: 'ai', startFen: START_FEN, moves: [], ply: 0, turn: 'w', human: 'w', level: pref.level, seat: pref.seat, flipped: false,
      thinking: false, hinting: false, animating: false, check: false, result: null, showResult: false, puzzle: null, solved: false, manual: null, playing: false,
      clock: null, clockSet: pref.clockSet, engineInfo: null, notice: '', restorable: false, marks: {}, flash: null,
    };
    this.pos = buildPosition(START_FEN, []);
    this.resume();
  }
  /** 每步存盘，刷新或误关后可接着下 */
  private persist() {
    const { mode, startFen, moves, human, seat, flipped, clock, puzzle, result } = this.state;
    save('session', mode === 'study' || result || !moves.length ? { moves: [] } : { mode, startFen, moves: moves.map(m => m.iccs), human, seat, flipped, clock, puzzle: puzzle?.id ?? null });
  }
  private resume() {
    const d = load('session', { mode: 'ai' as Mode, startFen: START_FEN, moves: [] as string[], human: 'w' as Side | null, seat: 'fixed' as Seat, flipped: false, clock: null as GameState['clock'], puzzle: null as string | null });
    if (!d.moves.length) return;
    const pos = buildPosition(d.startFen, []), moves: MoveRec[] = [];
    for (const m of d.moves) { const r = applyMove(pos, m); if (!r) return; moves.push(r); }
    const puzzle = d.puzzle ? PUZZLES.find(p => p.id === d.puzzle) ?? null : null;
    if (judge(pos) || (d.mode === 'endgame' && !puzzle)) return;
    this.pos = pos;
    this.state = { ...this.state, mode: d.mode, startFen: d.startFen, moves, ply: moves.length, turn: other(moves[moves.length - 1].side), human: d.human, seat: d.seat, flipped: d.flipped, clock: d.clock, puzzle, check: pos.checked };
  }

  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f); }; };
  snapshot = () => this.state;
  private set(p: Partial<GameState>) { this.state = { ...this.state, ...p }; this.subs.forEach(f => f()); }
  private savePref() { const { level, seat, clockSet } = this.state; save('game', { level, seat, clockSet }); }

  attach(stage: Stage | null) {
    this.stage = stage;
    if (!stage) return;
    stage.onSquare = (x, y) => this.click({ x, y });
    stage.onSfx = (s, p) => sfx(s, p);
    this.syncStage(false); this.applyView(); this.wake();
  }
  /** 舞台就绪（或退回平面棋盘）后，续走存盘的那一局 */
  wake() { this.runClock(); void this.maybeEngine(); }
  private say(notice: string) {
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.set({ notice, restorable: false }); this.noticeTimer = setTimeout(() => this.set({ notice: '', restorable: false }), 4200);
  }
  private flash(text: string) { this.set({ flash: { text, key: ++this.flashKey } }); }

  // ───────── 开局 ─────────

  private backup: Partial<GameState> & { mode: Mode; startFen: string; moves: MoveRec[] } | null = null;
  private begin(p: Partial<GameState> & { mode: Mode; startFen: string }) {
    const o = this.state, unfinished = o.mode !== 'study' && !o.result && o.moves.length >= 4;
    if (unfinished) { const { mode, startFen, moves, human, level, seat, flipped, clock, clockSet, puzzle } = o; this.backup = { mode, startFen, moves, human, level, seat, flipped, clock, clockSet, puzzle }; }
    this.epoch++; cancelEngine(); this.selected = null; this.hintMove = null;
    this.pos = buildPosition(p.startFen, []);
    this.set({
      moves: [], ply: 0, turn: sideOf(p.startFen), human: 'w', thinking: false, hinting: false, animating: false, check: this.pos.checked, result: null, showResult: false,
      puzzle: null, solved: false, manual: null, playing: false, clock: null, engineInfo: null, flash: null, ...p,
    });
    this.syncStage(true); this.applyView(); this.runClock();
    this.persist();
    if (unfinished) { this.say('上一局尚未下完'); this.set({ restorable: true }); }
    void this.maybeEngine();
  }
  restore() {
    const b = this.backup; if (!b) return; this.backup = null;
    this.epoch++; cancelEngine(); this.selected = null; this.hintMove = null; this.pos = buildPosition(b.startFen, b.moves);
    this.set({ manual: null, result: null, showResult: false, solved: false, thinking: false, hinting: false, animating: false, playing: false, flash: null, notice: '', restorable: false, puzzle: null, ...b,
      ply: b.moves.length, turn: b.moves.length ? other(b.moves[b.moves.length - 1].side) : sideOf(b.startFen), check: this.pos.checked });
    this.persist(); this.syncStage(true); this.applyView(); this.runClock(); void this.maybeEngine();
  }
  newAi(level: Level = this.state.level, human: Side = this.state.human ?? 'w') {
    this.begin({ mode: 'ai', startFen: START_FEN, level, human, flipped: human === 'b' }); this.savePref();
  }
  newPvp(clockSet = this.state.clockSet, seat = this.state.seat) {
    this.begin({ mode: 'pvp', startFen: START_FEN, human: null, flipped: false, seat, clockSet, clock: clockSet ? { w: clockSet, b: clockSet } : null }); this.savePref();
  }
  startPuzzle(puzzle: Puzzle) {
    const human = sideOf(puzzle.fen);
    this.begin({ mode: 'endgame', startFen: puzzle.fen, puzzle, human, flipped: human === 'b' });
  }
  study(manual: Manual | Puzzle, ply = 0) {
    const pos = buildPosition(manual.fen, []), moves: MoveRec[] = [];
    for (const m of manual.moves) { const r = applyMove(pos, m); if (!r) break; moves.push(r); }
    this.begin({ mode: 'study', startFen: manual.fen, manual, human: null, flipped: false });
    this.set({ moves }); this.goto(ply);
  }
  /** 从当前回看的局面起与电脑续弈 */
  playFromHere() {
    const s = this.state, fen = buildPosition(s.startFen, s.moves.slice(0, s.ply)).toFen(), human = sideOf(fen);
    this.begin({ mode: 'ai', startFen: fen, human, flipped: human === 'b' });
  }
  restart() {
    const s = this.state;
    if (s.mode === 'endgame' && s.puzzle) this.startPuzzle(s.puzzle);
    else if (s.mode === 'pvp') this.newPvp();
    else if (s.mode === 'study' && s.manual) this.study(s.manual);
    else this.newAi();
  }

  // ───────── 走子 ─────────

  private live() { const s = this.state; return s.mode !== 'study' && !s.result && s.ply === s.moves.length && !s.animating; }
  private canMove() { return this.live() && !this.state.thinking && (this.state.human === null || this.state.human === this.state.turn); }

  click(p: Pos) {
    if (!this.canMove()) { if (this.state.ply < this.state.moves.length && this.state.mode !== 'study') this.say('正在回看，回到最新一步后再走'); return; }
    const own = piecesAfter(this.state.startFen, this.state.moves).find(q => q.x === p.x && q.y === p.y && q.color === this.state.turn);
    if (own) {
      this.selected = this.selected && this.selected.x === p.x && this.selected.y === p.y ? null : p;
      if (this.selected) sfx('pick', 0.8);
      this.mark(); return;
    }
    if (!this.selected) return;
    const mv = toMove(this.selected, p);
    if (destinations(this.pos, this.selected).some(d => d.x === p.x && d.y === p.y)) { void this.commit(mv); return; }
    // 说明为什么不能走，避免困惑
    if (this.pos.checked) this.say('正被将军，须先应将'); else sfx('tick');
    this.selected = null; this.mark();
  }

  private async commit(iccs: string) {
    const s = this.state, ep = this.epoch, rec = applyMove(this.pos, iccs);
    if (!rec) return;
    this.selected = null; this.hintMove = null;
    const moves = [...s.moves, rec], { from, to } = fromTo(iccs);
    this.set({ moves, ply: moves.length, turn: other(s.turn), animating: true, check: false, hinting: false }); this.persist();
    this.stage?.mark({});
    await this.stage?.move(from, to);
    if (ep !== this.epoch) return;
    const result = judge(this.pos);
    this.set({ animating: false, check: rec.check });
    this.mark();
    if (result) { await this.finish(result); return; }
    if (rec.check) { this.flash('將軍'); sfx('check'); }
    if (s.mode === 'pvp' && s.seat === 'turn') { this.set({ flipped: this.state.turn === 'b' }); this.applyView(); }
    void this.maybeEngine();
  }

  private async maybeEngine() {
    const s = this.state;
    if (!this.live() || s.human === null || s.human === s.turn) return;
    const ep = this.epoch, t0 = Date.now();
    this.set({ thinking: true });
    const endgame = s.mode === 'endgame';
    const r = await askEngine({ fen: s.startFen, moves: s.moves.map(m => m.iccs), level: endgame ? 'hard' : s.level, timeMs: endgame ? 1800 : LEVEL_TIME[s.level], noBook: endgame });
    if (ep !== this.epoch) return;
    const rest = 520 - (Date.now() - t0); if (rest > 0) await new Promise(k => setTimeout(k, rest));
    if (ep !== this.epoch) return;
    this.set({ thinking: false, engineInfo: { depth: r.depth, score: r.score, fromBook: r.fromBook } });
    if (r.move) await this.commit(r.move);
  }

  private async finish(result: Result) {
    const s = this.state, ep = this.epoch;
    cancelEngine(); this.runClock(false);
    const loser = result.winner && other(result.winner);
    let solved = false;
    if (s.mode === 'endgame' && s.puzzle) {
      solved = result.winner === s.human || (s.puzzle.goal === 'draw' && result.winner === null);
      if (solved) {
        const n = Math.ceil(s.moves.length / 2) || 1, old = this.progress[s.puzzle.id]?.best;
        this.progress = { ...this.progress, [s.puzzle.id]: { best: old ? Math.min(old, n) : n } }; save('progress', this.progress);
      }
    }
    this.set({ result, solved, thinking: false, animating: true }); this.persist();
    if (result.reason === '绝杀' || result.reason === '困毙') this.flash(result.reason === '困毙' ? '困斃' : '絶殺');
    const good = result.winner === null ? 'draw' : s.human === null || result.winner === s.human ? 'win' : 'lose';
    sfx(s.mode === 'endgame' ? (solved ? 'win' : 'lose') : good);
    if (loser && result.reason !== '超时' && result.reason !== '认输') { const k = kingAt(this.pos, loser); await this.stage?.topple(k.x, k.y); }
    if (ep !== this.epoch) return;
    this.set({ animating: false, showResult: true });
  }

  // ───────── 对局操作 ─────────

  undo() {
    const s = this.state; if (s.mode === 'study' || !s.moves.length) return;
    if (s.animating && !s.result) return;
    let n = s.moves.length;
    if (s.human === null) n -= 1; else { n -= 1; while (n > 0 && s.moves[n].side !== s.human) n--; if (s.moves[n].side !== s.human) return; }
    this.epoch++; cancelEngine(); this.selected = null; this.hintMove = null;
    const moves = s.moves.slice(0, n); this.pos = buildPosition(s.startFen, moves);
    const turn: Side = moves.length ? other(moves[moves.length - 1].side) : sideOf(s.startFen);
    this.set({ moves, ply: n, turn, thinking: false, hinting: false, animating: false, result: null, showResult: false, solved: false, check: this.pos.checked, flash: null });
    if (s.mode === 'pvp' && s.seat === 'turn') { this.set({ flipped: turn === 'b' }); this.applyView(); }
    this.persist(); this.syncStage(true); this.runClock();
  }
  async hint() {
    const s = this.state; if (!this.canMove() || s.hinting) return;
    const pz = s.puzzle;
    if (pz && pz.verified && s.moves.every((m, i) => pz.moves[i] === m.iccs) && pz.moves[s.moves.length]) {
      this.hintMove = pz.moves[s.moves.length]; this.say('谱着提示'); this.mark(); return;
    }
    const ep = this.epoch, n = s.moves.length; this.set({ hinting: true });
    const r = await askEngine({ fen: s.startFen, moves: s.moves.map(m => m.iccs), level: 'hard', timeMs: 1500, noBook: s.mode === 'endgame' });
    if (ep !== this.epoch || this.state.moves.length !== n) return;
    this.hintMove = r.move || null; this.set({ hinting: false }); this.mark();
  }
  resign() {
    const s = this.state; if (!this.live()) return;
    void this.finish({ winner: s.human ? other(s.human) : other(s.turn), reason: '认输' });
  }
  offerDraw() {
    const s = this.state; if (!this.live() || s.thinking) return;
    if (s.mode === 'pvp') { void this.finish({ winner: null, reason: '双方议和' }); return; }
    const e = s.engineInfo, need = s.mode === 'endgame' ? 16 : 40;
    if (s.moves.length < need) { this.say('棋局尚早，电脑不同意和棋'); return; }
    if (e && !e.fromBook && e.score <= (s.mode === 'endgame' ? 60 : 25)) void this.finish({ winner: null, reason: '双方议和' });
    else this.say('电脑认为仍有机会，不同意和棋');
  }
  setLevel(level: Level) { this.set({ level }); this.savePref(); }
  setSeat(seat: Seat) { this.set({ seat, flipped: seat === 'turn' && this.state.turn === 'b' }); this.savePref(); this.applyView(); }
  flip() { this.set({ flipped: !this.state.flipped }); this.applyView(); }
  closeResult() { this.set({ showResult: false }); }

  // ───────── 回看与打谱 ─────────

  goto(ply: number) {
    const s = this.state; if (s.animating && s.mode !== 'study') return;
    const n = Math.max(0, Math.min(s.moves.length, ply)), one = n === s.ply + 1;
    this.selected = null; this.hintMove = null;
    if (s.mode === 'study' && s.animating) this.epoch++;
    const pos = buildPosition(s.startFen, s.moves.slice(0, n)); if (s.mode === 'study') this.pos = pos;
    const turn: Side = n ? other(s.moves[n - 1].side) : sideOf(s.startFen);
    this.set({ ply: n, check: n > 0 ? s.moves[n - 1].check : pos.checked, ...(s.mode === 'study' ? { turn } : {}) });
    if (one && this.stage) {
      const ep = ++this.epoch, { from, to } = fromTo(s.moves[n - 1].iccs);
      if (s.animating || this.stage.busy) this.stage.setPieces(piecesAfter(s.startFen, s.moves, n - 1), false);
      this.set({ animating: true }); this.stage.mark({});
      void this.stage.move(from, to).then(() => { if (ep !== this.epoch) return; this.set({ animating: false }); this.mark(); if (s.moves[n - 1].check) { sfx('check', 0.6); } });
    } else { this.set({ animating: false }); this.syncStage(true); }
  }
  togglePlay() {
    if (this.state.playing) { this.set({ playing: false }); return; }
    if (this.state.ply >= this.state.moves.length) this.goto(0);
    this.set({ playing: true }); void this.autoPlay();
  }
  private async autoPlay() {
    const src = this.state.manual;
    while (this.state.playing && this.state.manual === src && this.state.ply < this.state.moves.length) {
      this.goto(this.state.ply + 1);
      do await new Promise(k => setTimeout(k, 120)); while (this.state.animating);
      await new Promise(k => setTimeout(k, 650));
    }
    if (this.state.manual === src) this.set({ playing: false });
  }

  // ───────── 棋盘同步 ─────────

  private syncStage(animate: boolean) {
    this.stage?.setPieces(piecesAfter(this.state.startFen, this.state.moves, this.state.ply), animate); this.mark();
  }
  private applyView() { this.stage?.setFlip(this.state.flipped); this.stage?.setFacing(this.state.mode === 'pvp' && this.state.seat === 'face'); }
  private mark() {
    const s = this.state, m: Marks = {}, last = s.ply > 0 ? s.moves[s.ply - 1] : null;
    if (last) m.last = fromTo(last.iccs);
    if (this.selected) { m.selected = this.selected; m.targets = destinations(this.pos, this.selected); }
    if (this.hintMove) m.hint = fromTo(this.hintMove);
    const pos = s.ply === s.moves.length && s.mode !== 'study' ? this.pos : buildPosition(s.startFen, s.moves.slice(0, s.ply));
    if (pos.checked) m.check = kingAt(pos, pos.sd ? 'b' : 'w');
    this.set({ marks: m }); this.stage?.mark(m);
  }
  private runClock(on = true) {
    if (this.timer) clearInterval(this.timer); this.timer = null;
    if (!on || !this.state.clock) return;
    let last = Date.now();
    this.timer = setInterval(() => {
      const s = this.state, now = Date.now(), dt = (now - last) / 1000; last = now;
      if (!s.clock || s.result) { this.runClock(false); return; }
      if (!s.moves.length || s.animating) return; // 红方走出第一步后开始计时
      const left = Math.max(0, s.clock[s.turn] - dt); this.set({ clock: { ...s.clock, [s.turn]: left } });
      if (left <= 0) void this.finish({ winner: other(s.turn), reason: '超时' });
    }, 250);
  }
}
export const goalText = (g: Goal) => (g === 'win' ? '先手胜' : '先手和');
