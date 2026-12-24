/** 引擎线程：接收局面与走子历史，返回着法 */
import { Position } from './position';
import { Searcher } from './search';
import { chooseMove, fromIccs, toIccs, type Level } from './levels';

export interface EngineRequest { id: number; fen: string; moves: string[]; level: Level; timeMs?: number; noBook?: boolean }
export interface EngineReply { id: number; move: string; score: number; depth: number; nodes: number; fromBook: boolean }

let searcher: Searcher | null = null;
export function runEngine(q: EngineRequest): EngineReply {
  searcher ??= new Searcher();
  const pos = new Position().fromFen(q.fen);
  for (const m of q.moves) pos.make(fromIccs(m));
  pos.dist = 0;
  const c = chooseMove(searcher, pos, q.level, Math.random, { timeMs: q.timeMs, noBook: q.noBook });
  return { id: q.id, move: c.mv ? toIccs(c.mv) : '', score: c.score, depth: c.depth, nodes: c.nodes, fromBook: c.fromBook };
}

const scope = globalThis as unknown as { WorkerGlobalScope?: unknown; onmessage: unknown; postMessage: (m: unknown) => void };
if (typeof scope.WorkerGlobalScope !== 'undefined') scope.onmessage = (e: MessageEvent<EngineRequest>) => scope.postMessage(runEngine(e.data));
