import endgameText from './endgames.txt?raw';
import manualText from './manuals.txt?raw';
import type { Book, Manual, Puzzle } from '../types';
import { START_FEN } from '../utils/xiangqi';

/**
 * 古谱目录。棋局与着法取自公开的 XQF 语料（来源见 README），
 * 每局残局均由外部引擎复核过结论，无法确认的在界面上标为「存疑」。
 */
export const BOOKS: Book[] = [
  { id: 'jhmj', name: '江湖名局', kind: 'endgame', era: '清代流传', cover: '#7c2318', intro: '街头棋摊的经典排局：七星聚会、野马操田、蚯蚓降龙、千里独行并称四大名局，见于《百局象棋谱》《竹香斋象戏谱》《心武残编》等谱。看似易胜，正着多为和棋。' },
  { id: 'qyqq', name: '适情雅趣', kind: 'endgame', era: '明 · 徐芝 1570 年', cover: '#23405e', intro: '现存规模最大的明代古谱，徐芝选编、陈学礼校正。所收残局以连杀为主，弃子入局，构思奇巧，素有「象棋杀法大全」之称。' },
  { id: 'jzm', name: '橘中秘', kind: 'endgame', era: '明 · 朱晋桢', cover: '#5a4218', intro: '后两卷为实用残局谱，讲车、马、炮、兵各种组合的胜和之法，是练残局基本功的首选。' },
  { id: 'lksj', name: '烂柯神机', kind: 'endgame', era: '清代', cover: '#2f4a38', intro: '清代排局谱。局面紧凑，常需连续弃子方能抢先成杀，难度偏高，宜在熟悉基本杀法后挑战。' },
  { id: 'jzmq', name: '橘中秘 · 全局', kind: 'game', era: '明 · 朱晋桢', cover: '#5a4218', intro: '前两卷为全局谱，分得先、让先、让左马、让双马四类，以顺手炮、列手炮的攻杀见长。' },
  { id: 'mhp', name: '梅花谱', kind: 'game', era: '清 · 王再越', cover: '#6b2438', intro: '以屏风马破当头炮的名著，奠定了马炮相争的布局格局。' },
  { id: 'fmhp', name: '反梅花谱', kind: 'game', era: '清代', cover: '#33475f', intro: '针对《梅花谱》而作，演示当头炮如何攻破屏风马。' },
  { id: 'zcd', name: '自出洞来无敌手', kind: 'game', era: '古谱', cover: '#3f3a5c', intro: '以书名七字分部，每字一种炮法，各五局。' },
  { id: 'jpsbb', name: '金鹏十八变', kind: 'game', era: '古谱', cover: '#7a4a1c', intro: '分得先、让先、让马等类，与《橘中秘》同属斗炮局的代表。' },
  { id: 'syyj', name: '石杨遗局', kind: 'game', era: '古谱', cover: '#2e5552', intro: '对局谱，多见屏风马、单提马对当头炮，着法稳健，以和局居多。' },
  { id: 'wsmhp', name: '吴氏梅花谱', kind: 'game', era: '古谱', cover: '#5c2f4a', intro: '以让先屏风马为主线，拆解当头炮与士角炮诸局。' },
  { id: 'tlyj', name: '韬略元机', kind: 'game', era: '清代', cover: '#4a4a2a', intro: '收让先、让双先诸局，可见饶子棋的争先之法。' },
  { id: 'slgj', name: '事林广记', kind: 'game', era: '宋末元初 · 陈元靓', cover: '#4d3b2c', intro: '书中所载象棋全局着法，是目前所见最早的一批。' },
];
export const bookById = (id: string) => BOOKS.find(b => b.id === id)!;

const chunk = (s: string) => s.match(/.{4}/g) ?? [];

function parse<T>(text: string, row: (book: string, c: string[]) => T): T[] {
  const out: T[] = []; let book = '';
  for (const l of text.split('\n')) { if (l[0] === '@') book = l.slice(1).trim(); else if (l) out.push(row(book, l.split('|'))); }
  return out;
}
export const PUZZLES: Puzzle[] = parse(endgameText, (book, [no, name, goal, ok, fen, mv]) => ({
  id: `${book}-${no}`, book, no: +no, name, goal: goal === 'w' ? 'win' : 'draw', verified: ok === '1', fen,
  // 「*」之后是引擎续演：原谱只记关键几着，补到成杀为止
  moves: chunk(mv.replace('*', '')), bookLen: mv.split('*')[0].length / 4,
}));
export const MANUALS: Manual[] = parse(manualText, (book, [no, name, group, fen, mv]) => ({
  id: `${book}-${no}`, book, no: +no, name, group, fen: fen || START_FEN, moves: chunk(mv),
}));
