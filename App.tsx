import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Bot, Users, Puzzle as PuzzleIcon, BookOpen, Palette } from 'lucide-react';
import { Stage } from './scene/stage';
import { themeById } from './scene/themes';
import { Game } from './services/game';
import { setSound, unlockAudio } from './services/audio';
import { load, save } from './services/storage';
import { piecesAfter } from './utils/xiangqi';
import { BoardDefs, MiniBoard } from './components/MiniBoard';
import { Library } from './components/Library';
import { Panel } from './components/Panel';
import { ResultCard, Settings, type Prefs } from './components/Overlays';
import type { Book } from './types';

const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const DEFAULTS: Prefs = { theme: 'tanmu', set: 'figure', view: 'tilt', dof: true, sound: true, motion: reduced ? 'off' : 'full' };
const NARROW = '(max-width: 900px) and (orientation: portrait), (max-width: 600px)';
const SPEED = { full: 1, fast: 1.9, off: 0 };

export default function App() {
  const game = useMemo(() => new Game(), []);
  const s = useSyncExternalStore(game.subscribe, game.snapshot);
  const [prefs, setPrefs] = useState<Prefs>(() => load('prefs', DEFAULTS));
  const [lib, setLib] = useState<Book['kind'] | null>(null), [settings, setSettings] = useState(false), [flat, setFlat] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null), stage = useRef<Stage | null>(null), root = useRef<HTMLDivElement>(null);
  const update = useCallback((p: Partial<Prefs>) => setPrefs(o => { const n = { ...o, ...p }; save('prefs', n); return n; }), []);
  const theme = themeById(prefs.theme);

  // 建立舞台：先等刻字字体就绪，再生成棋子贴图
  useEffect(() => {
    let st: Stage | null = null, off = false;
    const font = document.fonts?.load ? Promise.race([document.fonts.load('48px "XQ Glyph"', '帥將'), new Promise(r => setTimeout(r, 3000))]) : Promise.resolve();
    void font.catch(() => {}).then(() => {
      if (off || !canvas.current) return;
      try { st = new Stage(canvas.current); } catch { setFlat(true); game.wake(); return; }
      stage.current = st; st.speed = 0; st.setTheme(theme, prefs.set); st.setQuality(prefs.dof); st.setView(prefs.view); layout(); st.resize();
      st.speed = SPEED[prefs.motion]; st.onDegrade = () => update({ dof: false });
      game.attach(st); if (import.meta.env.DEV || location.hash === '#debug') Object.assign(window, { __xq: { game, stage: st } });
      document.documentElement.dataset.ready = '1';
    });
    const unlock = () => unlockAudio(); addEventListener('pointerdown', unlock, { once: true });
    return () => { off = true; game.attach(null); st?.dispose(); stage.current = null; };
    // 舞台只建一次，后续设置由下面的 effect 同步
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const layout = useCallback(() => {
    const el = root.current, st = stage.current; if (!el || !st) return;
    const wide = !matchMedia(NARROW).matches, rail = el.querySelector('.rail')!.getBoundingClientRect(), panel = el.querySelector('.panel')!.getBoundingClientRect();
    st.setInsets(wide ? { left: rail.right, right: innerWidth - panel.left, top: 8, bottom: 8 } : { left: 4, right: 4, top: rail.bottom, bottom: innerHeight - panel.top });
  }, []);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(() => { layout(); stage.current?.resize(); }); if (root.current) { ro.observe(root.current); }
    const po = new ResizeObserver(() => layout()); const p = root.current?.querySelector('.panel'); if (p) po.observe(p);
    return () => { ro.disconnect(); po.disconnect(); };
  }, [layout]);

  useLayoutEffect(() => {
    const r = document.documentElement; for (const [k, v] of Object.entries(theme.css)) r.style.setProperty(k, v); r.style.colorScheme = theme.css['--scheme'];
  }, [theme]);
  const first = useRef(true);
  useEffect(() => { if (first.current) return; stage.current?.setTheme(theme, prefs.set); stage.current?.setView(prefs.view); }, [theme, prefs.set, prefs.view]);
  useEffect(() => { if (!first.current) stage.current?.setQuality(prefs.dof); }, [prefs.dof]);
  useEffect(() => { setSound(prefs.sound); if (stage.current) stage.current.speed = SPEED[prefs.motion]; }, [prefs.sound, prefs.motion]);
  useEffect(() => { first.current = false; }, []);

  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (lib || (e.target as HTMLElement).closest?.('input,[role=radiogroup]')) return;
      if (e.key === 'ArrowLeft') game.goto(game.state.ply - 1); else if (e.key === 'ArrowRight') game.goto(game.state.ply + 1);
      else if (e.key === ' ' && game.state.mode === 'study') { e.preventDefault(); game.togglePlay(); } else if (e.key === 'z' && (e.ctrlKey || e.metaKey)) game.undo();
    };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  }, [game, lib]);

  const tab = lib ? (lib === 'endgame' ? 'endgame' : 'study') : s.mode;
  const openLib = useCallback((k?: Book['kind']) => setLib(k ?? (s.mode === 'study' && s.manual && !('goal' in s.manual) ? 'game' : 'endgame')), [s.mode, s.manual]);
  const NAV = [
    { id: 'ai', name: '人机', icon: Bot, go: () => { setLib(null); if (s.mode !== 'ai') game.newAi(); } },
    { id: 'pvp', name: '双人', icon: Users, go: () => { setLib(null); if (s.mode !== 'pvp') game.newPvp(); } },
    { id: 'endgame', name: '残局', icon: PuzzleIcon, go: () => setLib('endgame') },
    { id: 'study', name: '棋谱', icon: BookOpen, go: () => setLib('game') },
  ];
  const flatPieces = useMemo(() => (flat ? piecesAfter(s.startFen, s.moves, s.ply) : undefined), [flat, s.startFen, s.moves, s.ply]);

  return (
    <div className="app" ref={root}>
      <BoardDefs />
      {flat ? <div className="flat"><MiniBoard pieces={flatPieces} marks={s.marks} flipped={s.flipped} onSquare={(x, y) => game.click({ x, y })} /></div> : <canvas ref={canvas} className="stage" aria-label="棋盘" />}

      <nav className="rail" aria-label="模式">
        <h1 aria-label="中国象棋">{[...'中國象棋'].map(c => <span key={c}>{c}</span>)}</h1>
        <div>{NAV.map(n => <button key={n.id} aria-current={tab === n.id ? 'page' : undefined} onClick={n.go}><n.icon size={20} strokeWidth={1.7} /><span>{n.name}</span></button>)}</div>
        <button className="look" aria-expanded={settings} onClick={() => setSettings(!settings)}><Palette size={20} strokeWidth={1.7} /><span>风格</span></button>
      </nav>

      <Panel game={game} s={s} openLibrary={() => openLib()} />

      {s.flash && <div className="flash" key={s.flash.key} aria-live="assertive">{[...s.flash.text].map((c, i) => <span key={i} style={{ animationDelay: `${i * 0.09}s` }}>{c}</span>)}</div>}
      {s.notice && <div className="toast" role="status">{s.notice}{s.restorable && <button onClick={() => game.restore()}>恢复上一局</button>}</div>}
      <ResultCard game={game} s={s} openLibrary={() => openLib('endgame')} />
      {settings && <Settings prefs={prefs} update={update} onClose={() => setSettings(false)} />}
      {lib && <Library kind={lib} setKind={setLib} game={game} onClose={() => setLib(null)} />}
    </div>
  );
}
