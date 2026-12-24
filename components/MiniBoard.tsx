import React, { memo, useMemo } from 'react';
import type { Marks } from '../scene/stage';
import { parsePieces } from '../utils/xiangqi';
import type { Piece } from '../types';
import { glyphOf } from '../scene/textures';

/** 全局共用的棋盘底纹定义，挂载一次即可 */
export const BoardDefs = () => (
  <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
    <defs>
      <g id="xq-grid" fill="none" stroke="currentColor" strokeWidth=".045">
        {Array.from({ length: 10 }, (_, r) => <path key={r} d={`M0 ${r}H8`} />)}
        {Array.from({ length: 7 }, (_, f) => <path key={f} d={`M${f + 1} 0V4M${f + 1} 5V9`} />)}
        <path d="M0 0V9M8 0V9" /><path d="M3 0L5 2M5 0L3 2M3 7L5 9M5 7L3 9" /><rect x="-.16" y="-.16" width="8.32" height="9.32" strokeWidth=".08" />
      </g>
    </defs>
  </svg>
);

interface Props { fen?: string; pieces?: Piece[]; marks?: Marks; flipped?: boolean; onSquare?: (x: number, y: number) => void; label?: string }

/** SVG 平面棋盘：用于棋谱缩略图；设备不支持 WebGL 时也作为主棋盘 */
export const MiniBoard = memo(function MiniBoard({ fen, pieces, marks, flipped, onSquare, label }: Props) {
  const list = useMemo(() => pieces ?? parsePieces(fen ?? ''), [fen, pieces]);
  const t = (x: number, y: number) => (flipped ? [8 - x, 9 - y] : [x, y]);
  const ring = (p: { x: number; y: number }, cls: string, k: string) => { const [x, y] = t(p.x, p.y); return <circle key={k} className={cls} cx={x} cy={y} r=".52" />; };
  return (
    <svg className="mini" viewBox="-.75 -.75 9.5 10.5" role="img" aria-label={label ?? '棋盘'}
      onClick={onSquare && (e => {
        const b = e.currentTarget.getBoundingClientRect(), x = Math.round((e.clientX - b.left) / b.width * 9.5 - 0.75), y = Math.round((e.clientY - b.top) / b.height * 10.5 - 0.75);
        if (x >= 0 && x <= 8 && y >= 0 && y <= 9) { const [a, c] = t(x, y); onSquare(a, c); }
      })}>
      <use href="#xq-grid" />
      {marks?.last && [ring(marks.last.from, 'm-last', 'a'), ring(marks.last.to, 'm-last', 'b')]}
      {marks?.hint && [ring(marks.hint.from, 'm-hint', 'c'), ring(marks.hint.to, 'm-hint', 'd')]}
      {list.map(p => { const [x, y] = t(p.x, p.y); return (
        <g key={p.id} className={p.color === 'w' ? 'pc red' : 'pc black'} transform={`translate(${x} ${y})`}>
          <circle r=".46" /><circle className="in" r=".37" /><text y=".21" textAnchor="middle" fontSize=".6">{glyphOf(p.color, p.type)}</text>
        </g>); })}
      {marks?.selected && ring(marks.selected, 'm-sel', 'e')}
      {marks?.check && ring(marks.check, 'm-chk', 'f')}
      {marks?.targets?.map((q, i) => { const [x, y] = t(q.x, q.y); return q.capture ? <circle key={i} className="m-chk" cx={x} cy={y} r=".52" /> : <circle key={i} className="m-dot" cx={x} cy={y} r=".14" />; })}
    </svg>
  );
});
