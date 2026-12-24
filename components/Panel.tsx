import React, { useEffect, useRef, useState } from 'react';
import { Undo2, Lightbulb, Handshake, Flag, RotateCcw, SkipBack, ChevronLeft, ChevronRight, SkipForward, Play, Pause, Swords, BookOpen, FlipVertical2, List, Shuffle } from 'lucide-react';
import type { Game, GameState } from '../services/game';
import { goalText } from '../services/game';
import type { Level, PieceType, Puzzle, Seat, Side } from '../types';
import { glyphOf } from '../scene/textures';
import { bookById, PUZZLES, MANUALS } from '../data/books';

export const LEVELS: { id: Level; name: string; note: string }[] = [
  { id: 'easy', name: '低', note: '只看两步，偶有疏漏' },
  { id: 'medium', name: '中', note: '算度稳定，少有漏着' },
  { id: 'hard', name: '高', note: '全力思考约三秒' },
];
const SEATS: { id: Seat; name: string }[] = [{ id: 'fixed', name: '固定视角' }, { id: 'turn', name: '每步转盘' }, { id: 'face', name: '面对面' }];
const CLOCKS = [{ v: 0, name: '不限时' }, { v: 300, name: '5 分' }, { v: 600, name: '10 分' }, { v: 1200, name: '20 分' }];

export function Segment<T extends string | number>({ value, options, onChange, label }: { value: T; options: { id: T; name: string }[]; onChange: (v: T) => void; label: string }) {
  return <div className="seg" role="radiogroup" aria-label={label}>{options.map(o => <button key={o.id} role="radio" aria-checked={o.id === value} onClick={() => onChange(o.id)}>{o.name}</button>)}</div>;
}

const ORDER: PieceType[] = ['r', 'n', 'c', 'b', 'a', 'p', 'k'];
function Captured({ s, side }: { s: GameState; side: Side }) {
  const got = s.moves.slice(0, s.ply).filter(m => m.side === side && m.captured).map(m => m.captured!).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  const enemy = side === 'w' ? 'b' : 'w';
  return <div className={`caps ${enemy === 'w' ? 'red' : 'black'}`} aria-label={`已吃 ${got.length} 子`}>{got.map((t, i) => <i key={i}>{glyphOf(enemy, t)}</i>)}</div>;
}
const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

function Player({ s, side, name }: { s: GameState; side: Side; name: string }) {
  const active = !s.result && s.mode !== 'study' && s.turn === side;
  return (
    <div className={`player ${side === 'w' ? 'red' : 'black'} ${active ? 'on' : ''}`}>
      <span className="ava">{glyphOf(side, 'k')}</span>
      <div><b>{name}</b><Captured s={s} side={side} /></div>
      {s.clock ? <time className={s.clock[side] < 30 ? 'low' : ''}>{mmss(s.clock[side])}</time> : active && <em>{s.thinking ? <span className="dots">思考中<i /><i /><i /></span> : '走棋'}</em>}
    </div>
  );
}

function Moves({ s, game }: { s: GameState; game: Game }) {
  const ref = useRef<HTMLOListElement>(null), first = s.moves[0]?.side === 'b' ? 1 : 0;
  useEffect(() => { const box = ref.current, el = box?.querySelector<HTMLElement>('[aria-current]'); if (box) box.scrollTop = el ? el.offsetTop - box.clientHeight / 2 : 0; }, [s.ply, s.moves.length]);
  const src = s.mode === 'study' ? s.manual : null, cut = src && 'bookLen' in src && src.bookLen < s.moves.length ? src.bookLen : -1;
  const rows: (number | null)[][] = [];
  s.moves.forEach((_, i) => { const k = i + first; (rows[k >> 1] ??= first && k < 2 ? [null] : []).push(i); });
  return (
    <ol className="moves" ref={ref} aria-label="着法">
      {!s.moves.length && <li className="empty">{s.turn === 'w' ? '红方先行' : '黑方先行'}</li>}
      {rows.map((r, n) => <React.Fragment key={n}><li><span>{n + 1}</span>{r.map((i, k) => i === null ? <span key={k} className="gap">……</span> : (
        <button key={k} className={s.moves[i].side === 'w' ? 'red' : 'black'} aria-current={s.ply === i + 1 || undefined} onClick={() => game.goto(i + 1)}>{s.moves[i].text}</button>))}</li>
        {cut >= 0 && r.some(i => i === cut - 1) && <li className="cut">原谱至{s.moves[cut - 1].text}，后续为引擎续演</li>}</React.Fragment>)}
    </ol>
  );
}

const Act = ({ icon: I, children, ...p }: { icon: typeof Undo2; children: React.ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) => <button className="act" {...p}><I size={18} strokeWidth={1.8} /><span>{children}</span></button>;

function Stepper({ s, game }: { s: GameState; game: Game }) {
  return (
    <div className="step">
      <button aria-label="回到开头" disabled={!s.ply} onClick={() => game.goto(0)}><SkipBack size={18} /></button>
      <button aria-label="上一步" disabled={!s.ply} onClick={() => game.goto(s.ply - 1)}><ChevronLeft size={20} /></button>
      {s.mode === 'study' && <button className="go" aria-label={s.playing ? '暂停' : '自动演示'} onClick={() => game.togglePlay()}>{s.playing ? <Pause size={18} /> : <Play size={18} />}</button>}
      <button aria-label="下一步" disabled={s.ply >= s.moves.length} onClick={() => game.goto(s.ply + 1)}><ChevronRight size={20} /></button>
      <button aria-label="到最后" disabled={s.ply >= s.moves.length} onClick={() => game.goto(s.moves.length)}><SkipForward size={18} /></button>
    </div>
  );
}

export const neighbour = (p: { id: string; book: string }, d: number, list: { id: string; book: string }[]) => { const i = list.findIndex(q => q.id === p.id), n = list[i + d]; return n && n.book === p.book ? n : null; };
export const randomPuzzle = () => { const ok = PUZZLES.filter(p => p.verified); return ok[Math.floor(Math.random() * ok.length)]; };

export function Panel({ game, s, openLibrary }: { game: Game; s: GameState; openLibrary: () => void }) {
  const [list, setList] = useState(false);
  const lv = LEVELS.find(l => l.id === s.level)!;
  const bottom: Side = s.flipped ? 'b' : 'w', top: Side = s.flipped ? 'w' : 'b';
  const nameOf = (c: Side) => s.mode === 'study' || s.human === null ? (c === 'w' ? '红方' : '黑方') : c === s.human ? '你' : s.mode === 'endgame' ? '电脑' : `电脑 · ${lv.name}`;
  const pz = s.mode === 'endgame' ? s.puzzle : null, src = s.manual, isPuzzle = src && 'goal' in src;
  const busy = s.thinking || s.animating || !!s.result;
  const pool = src && !isPuzzle ? MANUALS : PUZZLES, cur = pz ?? src;
  const prev = cur && neighbour(cur, -1, pool), next = cur && neighbour(cur, 1, pool);
  const jump = (q: typeof prev) => { if (!q) return; if (pz) game.startPuzzle(q as Puzzle); else game.study(q as Puzzle); };

  return (
    <aside className={`panel ${s.mode} ${list ? 'listed' : ''}`}>
      {cur ? (
        <header className="head">
          <p>{bookById(cur.book).name}{'group' in cur && cur.group ? ` · ${cur.group}` : ''} · 第 {cur.no} 局</p>
          <h2>{cur.name}</h2>
          {'goal' in cur && <div className="tags"><span className="tag main">{goalText(cur.goal)}</span>{pz && game.progress[pz.id] && <span className="tag">已解 · 最少 {game.progress[pz.id].best} 步</span>}{!cur.verified && <span className="tag warn" title="引擎复核时黑方找到了更强的应着，原谱结论未必成立">结论存疑</span>}</div>}
        </header>
      ) : (
        <header className="head setup">
          {s.mode === 'ai' ? <>
            <div className="row"><span>棋力</span><Segment label="棋力" value={s.level} options={LEVELS} onChange={v => game.setLevel(v)} /></div>
            <small>{lv.note}</small>
            <div className="row"><span>先后</span><Segment label="执子" value={s.human ?? 'w'} options={[{ id: 'w' as Side, name: '执红先行' }, { id: 'b' as Side, name: '执黑后行' }]} onChange={v => game.newAi(s.level, v)} /></div>
          </> : <>
            <div className="row"><span>座次</span><Segment label="座次" value={s.seat} options={SEATS} onChange={v => game.setSeat(v)} /></div>
            <div className="row"><span>用时</span><Segment label="每方用时" value={s.clockSet} options={CLOCKS.map(c => ({ id: c.v, name: c.name }))} onChange={v => game.newPvp(v)} /></div>
          </>}
        </header>
      )}
      <Player s={s} side={top} name={nameOf(top)} />
      <Moves s={s} game={game} />
      <Player s={s} side={bottom} name={nameOf(bottom)} />
      <Stepper s={s} game={game} />
      <div className={`acts ${cur ? 'four' : ''}`}>
        {s.mode === 'study' ? <>
          {isPuzzle ? <Act icon={Swords} className="act primary" onClick={() => game.startPuzzle(src as Puzzle)}>挑战此局</Act> : <Act icon={Swords} className="act primary" disabled={s.ply >= s.moves.length && !!s.moves.length} onClick={() => game.playFromHere()}>从此续弈</Act>}
          <Act icon={ChevronLeft} disabled={!prev} onClick={() => jump(prev)}>上一局</Act>
          <Act icon={ChevronRight} disabled={!next} onClick={() => jump(next)}>下一局</Act>
          <Act icon={FlipVertical2} onClick={() => game.flip()}>翻转</Act>
          <Act icon={BookOpen} onClick={openLibrary}>书架</Act>
        </> : <>
          <Act icon={Undo2} disabled={!s.moves.length || (s.animating && !s.result)} onClick={() => game.undo()}>悔棋</Act>
          <Act icon={Lightbulb} disabled={busy || s.hinting} onClick={() => void game.hint()}>{s.hinting ? '推演中' : '提示'}</Act>
          {s.mode === 'endgame' && pz ? <>
            <Act icon={RotateCcw} onClick={() => game.restart()}>重来</Act>
            <Act icon={BookOpen} onClick={() => game.study(pz)}>看谱着</Act>
            <Act icon={ChevronLeft} disabled={!prev} onClick={() => jump(prev)}>上一局</Act>
            <Act icon={ChevronRight} disabled={!next} onClick={() => jump(next)}>下一局</Act>
            <Act icon={Handshake} disabled={busy} onClick={() => game.offerDraw()}>提和</Act>
            <Act icon={Shuffle} onClick={() => game.startPuzzle(randomPuzzle())}>随机</Act>
            <Act icon={FlipVertical2} className="act only-m" onClick={() => game.flip()}>翻转</Act>
          </> : <>
            <Act icon={Handshake} disabled={busy} onClick={() => game.offerDraw()}>{s.mode === 'pvp' ? '议和' : '提和'}</Act>
            <Act icon={Flag} disabled={busy || !s.moves.length} onClick={() => game.resign()}>认输</Act>
            <Act icon={FlipVertical2} onClick={() => game.flip()}>翻转</Act>
            <Act icon={RotateCcw} onClick={() => game.restart()}>新局</Act>
          </>}
        </>}
        <Act icon={List} className="act only-m" aria-expanded={list} onClick={() => setList(!list)}>着法</Act>
      </div>
    </aside>
  );
}
