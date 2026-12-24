/** 本机存取；无痕模式或被禁用时静默降级 */
export function load<T>(key: string, def: T): T {
  try { const s = localStorage.getItem('xq.' + key); return s ? { ...def, ...JSON.parse(s) } : def; } catch { return def; }
}
export function save(key: string, v: unknown) { try { localStorage.setItem('xq.' + key, JSON.stringify(v)); } catch { /* 忽略 */ } }
