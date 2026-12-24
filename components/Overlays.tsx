import React from 'react';
import { X } from 'lucide-react';
import type { Game, GameState } from '../services/game';
import type { Puzzle } from '../types';
import { THEMES, type PieceSet, type ThemeId } from '../scene/themes';
import { Segment, neighbour } from './Panel';
import { PUZZLES } from '../data/books';

export interface Prefs { theme: ThemeId; set: PieceSet; view: 'tilt' | 'top'; dof: boolean; sound: boolean; motion: 'full' | 'fast' | 'off' }

export function Settings({ prefs, update, onClose }: { prefs: Prefs; update: (p: Partial<Prefs>) => void; onClose: () => void }) {
  return (
    <section className="settings" role="dialog" aria-label="外观与设置">
      <button className="x" aria-label="关闭设置" onClick={onClose}><X /></button>
      <h2>风格</h2>
      <div className="themes" role="radiogroup" aria-label="风格">
        {THEMES.map(t => <button key={t.id} role="radio" aria-checked={t.id === prefs.theme} onClick={() => update({ theme: t.id })}>
          <span className="sw" style={{ background: t.board.base, borderColor: t.board.frame, color: t.board.line }}>
            <i style={{ background: t.red.body, color: t.red.ink }}>帥</i><i style={{ background: t.black.body, color: t.black.ink }}>將</i></span>
          <b>{t.name}</b><small>{t.note}</small></button>)}
      </div>
      <div className="row"><span>棋子</span><Segment label="棋子" value={prefs.set} options={[{ id: 'classic' as PieceSet, name: '经典圆子' }, { id: 'figure' as PieceSet, name: '立体兵将' }]} onChange={set => update({ set })} /></div>
      <div className="row"><span>视角</span><Segment label="视角" value={prefs.view} options={[{ id: 'tilt' as const, name: '斜看' }, { id: 'top' as const, name: '俯视' }]} onChange={view => update({ view })} /></div>
      <div className="row"><span>动效</span><Segment label="动效" value={prefs.motion} options={[{ id: 'full' as const, name: '完整' }, { id: 'fast' as const, name: '快速' }, { id: 'off' as const, name: '关闭' }]} onChange={motion => update({ motion })} /></div>
      <div className="row"><span>景深</span><Segment label="景深" value={prefs.dof ? 1 : 0} options={[{ id: 1, name: '开' }, { id: 0, name: '关' }]} onChange={v => update({ dof: v === 1 })} /></div>
      <div className="row"><span>音效</span><Segment label="音效" value={prefs.sound ? 1 : 0} options={[{ id: 1, name: '开' }, { id: 0, name: '关' }]} onChange={v => update({ sound: v === 1 })} /></div>
      <p className="tip">拖动棋盘空处可转动视角，滚轮或双指可缩放。</p>
    </section>
  );
}

export function ResultCard({ game, s, openLibrary }: { game: Game; s: GameState; openLibrary: () => void }) {
  if (!s.showResult || !s.result) return null;
  const r = s.result, pz = s.puzzle, end = s.mode === 'endgame';
  const good = end ? s.solved : r.winner === null ? null : s.human === null || r.winner === s.human;
  const big = r.winner === null ? '和' : s.human === null ? (r.winner === 'w' ? '紅勝' : '黑勝') : good ? '勝' : '負';
  const line = end ? (s.solved ? `「${pz!.name}」已解，用 ${Math.ceil(s.moves.length / 2)} 步` : r.winner === null ? '此局须取胜才算过关' : '未能过关，再试一次') : r.winner === null ? '平分秋色' : s.human === null ? `${r.winner === 'w' ? '红方' : '黑方'}获胜` : good ? '你赢了这一局' : '电脑赢了这一局';
  const next = pz && neighbour(pz, 1, PUZZLES);
  return (
    <div className="result" role="dialog" aria-label="对局结果">
      <div className={good === false ? 'bad' : ''}>
        <strong>{big}</strong><h2>{line}</h2><p>{r.reason} · 共 {s.moves.length} 着</p>
        <div className="btns">
          {end && s.solved && next && <button className="big" onClick={() => game.startPuzzle(next as Puzzle)}>下一局</button>}
          <button className={end && s.solved && next ? 'big ghost' : 'big'} onClick={() => game.restart()}>{end ? '重来' : '再来一局'}</button>
          {end && !s.solved && <button className="big ghost" onClick={() => game.study(pz!)}>看谱着</button>}
          {end ? <button className="big ghost" onClick={openLibrary}>书架</button> : <button className="big ghost" onClick={() => game.closeResult()}>看棋盘</button>}
        </div>
      </div>
    </div>
  );
}
