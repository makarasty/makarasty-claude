const WILD = '*';

type Listener = (this: Emitter, ...args: unknown[]) => unknown;
interface Rec { fn: Listener; once: boolean; removed: boolean }

export class Emitter {
  #m = new Map<unknown, Rec[]>();
  #add(event: unknown, fn: unknown, once: boolean): () => boolean {
    if (typeof fn !== 'function') throw new TypeError('listener must be a function');
    const rec: Rec = { fn: fn as Listener, once, removed: false };
    const list = this.#m.get(event);
    if (list) list.push(rec); else this.#m.set(event, [rec]);
    return () => this.#remove(event, rec);
  }
  #remove(event: unknown, rec: Rec): boolean {
    if (rec.removed) return false;
    rec.removed = true;
    const l = this.#m.get(event);
    if (!l) return false;
    l.splice(l.indexOf(rec), 1); if (!l.length) this.#m.delete(event);
    return true;
  }
  on(event: unknown, fn: Listener): () => boolean { return this.#add(event, fn, false); }
  once(event: unknown, fn: Listener): () => boolean { return this.#add(event, fn, true); }
  off(event: unknown, fn: Listener): boolean {
    const l = this.#m.get(event); if (!l) return false;
    for (let i = l.length - 1; i >= 0; i--) { const rec = l[i]; if (rec !== undefined && rec.fn === fn) return this.#remove(event, rec); }
    return false;
  }
  listenerCount(event: unknown): number { return this.#m.get(event)?.length ?? 0; }
  emit(event: unknown, ...args: unknown[]): number {
    if (event === WILD) throw new Error('cannot emit the wildcard');
    const todo: [unknown, Rec, boolean][] = [...(this.#m.get(event) ?? []).map((r): [unknown, Rec, boolean] => [event, r, false]), ...(this.#m.get(WILD) ?? []).map((r): [unknown, Rec, boolean] => [event, r, true])];
    const errs: unknown[] = []; let n = 0;
    for (const [ev, r, wild] of todo) {
      if (r.removed) continue;
      if (r.once) this.#remove(wild ? WILD : ev, r);
      n++;
      try { r.fn.apply(this, wild ? [ev, ...args] : args); } catch (e) { errs.push(e); }
    }
    if (errs.length === 1) throw errs[0];
    if (errs.length) throw new AggregateError(errs, 'listeners threw');
    return n;
  }
}
