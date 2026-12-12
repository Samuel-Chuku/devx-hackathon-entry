// Minimal EventEmitter for readable-stream (pulled in by hash-base).
type L = (...a: any[]) => void;
export class EventEmitter {
  private _ev: Record<string, L[]> = {};
  on(e: string, f: L) { (this._ev[e] ??= []).push(f); return this; }
  addListener(e: string, f: L) { return this.on(e, f); }
  prependListener(e: string, f: L) { (this._ev[e] ??= []).unshift(f); return this; }
  once(e: string, f: L) { const w: L = (...a) => { this.removeListener(e, w); f(...a); }; return this.on(e, w); }
  removeListener(e: string, f: L) { this._ev[e] = (this._ev[e] ?? []).filter((x) => x !== f); return this; }
  off(e: string, f: L) { return this.removeListener(e, f); }
  removeAllListeners(e?: string) { if (e) delete this._ev[e]; else this._ev = {}; return this; }
  emit(e: string, ...a: any[]) { const l = this._ev[e]; if (!l?.length) return false; [...l].forEach((f) => f.apply(this, a)); return true; }
  listeners(e: string) { return [...(this._ev[e] ?? [])]; }
  listenerCount(e: string) { return (this._ev[e] ?? []).length; }
  static listenerCount(em: EventEmitter, e: string) { return em.listenerCount(e); }
}
export default EventEmitter;
(EventEmitter as any).EventEmitter = EventEmitter;
