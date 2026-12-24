import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Search, X, Check, Swords, BookOpen, Shuffle } from 'lucide-react';
import type { Book, Manual, Puzzle } from '../types';
import type { Game } from '../services/game';
import { goalText } from '../services/game';
import { BOOKS, PUZZLES, MANUALS, bookById } from '../data/books';
import { piecesAtEnd } from '../utils/xiangqi';
import { MiniBoard } from './MiniBoard';
import { Segment, randomPuzzle } from './Panel';

type Kind = Book['kind'];
type Entry = Puzzle | Manual;
type Filter = 'all' | 'win' | 'draw' | 'todo' | 'done';
const isPuzzle = (e: Entry): e is Puzzle => 'goal' in e;
const PAGE = 24;
/** 残局看起始局面；全局谱起手都一样，改看终局 */
const Thumb = ({ e }: { e: Entry }) => {
  const pieces = useMemo(() => (isPuzzle(e) ? undefined : piecesAtEnd(e.fen, e.moves)), [e]);
  return pieces ? <MiniBoard pieces={pieces} label={`${e.name} 终局`} /> : <MiniBoard fen={e.fen} label={e.name} />;
};

export function Library({ kind, setKind, game, onClose }: { kind: Kind; setKind: (k: Kind) => void; game: Game; onClose: () => void }) {
  const books = BOOKS.filter(b => b.kind === kind);
  const [pick, setPick] = useState<Record<Kind, string>>({ endgame: 'jhmj', game: 'jzmq' });
  const [query, setQuery] = useState(''), q = useDeferredValue(query.trim());
  const [filter, setFilter] = useState<Filter>('all'), [easy, setEasy] = useState(false);
  const [shown, setShown] = useState(PAGE), [open, setOpen] = useState<Entry | null>(null);
  const box = useRef<HTMLDivElement>(null), more = useRef<HTMLDivElement>(null);
  const book = bookById(pick[kind]), prog = game.progress;

  const list = useMemo(() => {
    const src: Entry[] = kind === 'endgame' ? PUZZLES : MANUALS;
    let r = src.filter(e => (q ? e.name.includes(q) || bookById(e.book).name.includes(q) || ('group' in e && e.group.includes(q)) : e.book === book.id));
    if (kind === 'endgame') {
      r = (r as Puzzle[]).filter(e => filter === 'all' || (filter === 'todo' ? !prog[e.id] : filter === 'done' ? !!prog[e.id] : e.goal === filter));
      if (easy) r = [...r].sort((a, b) => a.moves.length - b.moves.length);
    }
    return r;
  }, [kind, book.id, q, filter, easy, prog]);

  useEffect(() => { setShown(PAGE); if (box.current) box.current.scrollTop = 0; }, [kind, book.id, q, filter, easy]);
  useEffect(() => {
    const el = more.current; if (!el) return;
    const io = new IntersectionObserver(es => { if (es[0].isIntersecting) setShown(n => n + PAGE); }, { rootMargin: '400px' });
    io.observe(el); return () => io.disconnect();
  }, [list, shown]);
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') open ? setOpen(null) : onClose(); };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  }, [open, onClose]);

  const challenge = (p: Puzzle) => { game.startPuzzle(p); onClose(); };
  const read = (e: Entry) => { game.study(e); onClose(); };

  return (
    <section className="lib" role="dialog" aria-label="棋谱书架" ref={box}>
      <div className="lib-top">
        <h1>书架</h1>
        <Segment label="谱类" value={kind} options={[{ id: 'endgame' as Kind, name: '残局谱' }, { id: 'game' as Kind, name: '全局谱' }]} onChange={v => setKind(v)} />
        <label className="find"><Search size={18} /><input id="lib-search" type="search" placeholder="搜索局名，如 七星聚会" value={query} onChange={e => setQuery(e.target.value)} /></label>
        <button className="x" aria-label="关闭书架" onClick={onClose}><X /></button>
      </div>

      <div className="shelf" role="tablist" aria-label="古谱">
        {books.map(b => {
          const src: Entry[] = kind === 'endgame' ? PUZZLES : MANUALS, all = src.filter(e => e.book === b.id), done = all.filter(e => prog[e.id]).length;
          return (
            <button key={b.id} role="tab" aria-selected={!q && b.id === book.id} className="tome" style={{ '--c': b.cover } as React.CSSProperties} onClick={() => { setQuery(''); setPick({ ...pick, [kind]: b.id }); }}>
              <span className={`slip ${b.name.length > 6 ? 'long' : ''}`}>{b.name.replace(' · ', '')}</span><small>{done ? `${done} / ` : ''}{all.length} 局</small>
            </button>);
        })}
      </div>

      <div className="about">
        <div>{q ? <><h2>「{q}」</h2><p>在全部{kind === 'endgame' ? '残局谱' : '全局谱'}中找到 {list.length} 局</p></> : <><h2>{book.name}<i>{book.era}</i></h2><p>{book.intro}</p></>}</div>
        {kind === 'endgame' && <div className="filters">
          <Segment<Filter> label="筛选" value={filter} options={[{ id: 'all' as Filter, name: '全部' }, { id: 'win' as Filter, name: '先手胜' }, { id: 'draw' as Filter, name: '先手和' }, { id: 'todo' as Filter, name: '未解' }, { id: 'done' as Filter, name: '已解' }]} onChange={v => setFilter(v)} />
          <button className="chip" aria-pressed={easy} onClick={() => setEasy(!easy)}>由浅入深</button>
          <button className="chip" onClick={() => challenge(randomPuzzle())}><Shuffle size={15} />随机一局</button>
        </div>}
      </div>

      {list.length ? <ul className="cards">
        {list.slice(0, shown).map(e => (
          <li key={e.id}><button onClick={() => setOpen(e)}>
            <Thumb e={e} />
            <b>{e.name}</b>
            <span>{q ? bookById(e.book).name : 'group' in e && e.group ? e.group : `第 ${e.no} 局`}<em>{isPuzzle(e) ? goalText(e.goal) : `${Math.ceil(e.moves.length / 2)} 回合`}</em></span>
            {prog[e.id] && <i className="done" title="已解"><Check size={16} strokeWidth={3} /></i>}
          </button></li>))}
      </ul> : <p className="none">{filter === 'done' ? '此谱还没有解开的棋局。点开任意一局，选「挑战」即可开始。' : '没有找到符合条件的棋局，换个局名或筛选条件试试。'}</p>}
      {shown < list.length && <div ref={more} className="more">载入中</div>}

      {open && <div className="sheet" onClick={e => e.target === e.currentTarget && setOpen(null)}>
        <article role="dialog" aria-label={open.name}>
          <button className="x" aria-label="关闭" onClick={() => setOpen(null)}><X /></button>
          <Thumb e={open} />
          <div>
            <p>{bookById(open.book).name}{'group' in open && open.group ? ` · ${open.group}` : ''} · 第 {open.no} 局</p>
            <h2>{open.name}</h2>
            <dl>
              {isPuzzle(open) && <><dt>结论</dt><dd>{goalText(open.goal)}{!open.verified && '（存疑）'}</dd></>}
              {!isPuzzle(open) && <><dt>图示</dt><dd>终局局面</dd></>}
              <dt>先行</dt><dd>{open.fen.endsWith('b') ? '黑方' : '红方'}</dd>
              <dt>谱着</dt><dd>{isPuzzle(open) ? (open.bookLen < 5 ? `${open.bookLen} 着` : `${Math.ceil(open.bookLen / 2)} 回合`) : `${Math.ceil(open.moves.length / 2)} 回合`}{isPuzzle(open) && open.bookLen < open.moves.length && '，附引擎续演'}{isPuzzle(open) && open.bookLen < 5 && open.bookLen === open.moves.length && open.goal === 'draw' && '，原谱只记关键着'}</dd>
              {prog[open.id] && <><dt>战绩</dt><dd>已解，最少 {prog[open.id].best} 步</dd></>}
            </dl>
            {isPuzzle(open) && <p className="tip">{open.verified ? (open.goal === 'win' ? '你执先手，电脑全力防守。成杀即为过关。' : '你执先手，守住和局即为过关；电脑会全力求胜。') : '引擎复核时发现对方有更强的应着，原谱结论未必成立，可先看谱着再试。'}</p>}
            <div className="btns">
              {isPuzzle(open) && <button className="big" onClick={() => challenge(open)}><Swords size={18} />挑战</button>}
              <button className={isPuzzle(open) ? 'big ghost' : 'big'} onClick={() => read(open)}><BookOpen size={18} />{isPuzzle(open) ? '看谱着' : '打谱'}</button>
            </div>
          </div>
        </article>
      </div>}
    </section>
  );
}
