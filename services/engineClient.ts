import EngineWorker from '../engine/worker?worker&inline';
import { runEngine, type EngineReply, type EngineRequest } from '../engine/worker';

let worker: Worker | null | undefined;
let seq = 0;
const waiting = new Map<number, { q: EngineRequest; ok: (r: EngineReply) => void }>();

function fallback() { // 个别环境禁用 Worker：退回主线程，缩短思考时间
  worker = null;
  for (const [id, w] of waiting) { waiting.delete(id); setTimeout(() => w.ok(runEngine({ ...w.q, timeMs: Math.min(w.q.timeMs ?? 700, 700) })), 30); }
}
function get(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    const w = new EngineWorker(); worker = w;
    w.onmessage = (e: MessageEvent<EngineReply>) => { const h = waiting.get(e.data.id); waiting.delete(e.data.id); h?.ok(e.data); };
    w.onerror = fallback;
  } catch { worker = null; }
  return worker ?? null;
}

export function askEngine(q: Omit<EngineRequest, 'id'>): Promise<EngineReply> {
  const req = { ...q, id: ++seq };
  return new Promise(ok => {
    waiting.set(req.id, { q: req, ok });
    const w = get();
    if (w) w.postMessage(req); else fallback();
  });
}
/** 丢弃正在进行的思考（新局、悔棋时） */
export function cancelEngine() {
  if (waiting.size && worker) { worker.terminate(); worker = undefined; waiting.clear(); }
}
