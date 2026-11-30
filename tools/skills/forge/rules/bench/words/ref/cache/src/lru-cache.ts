const okTtl = (v: unknown): v is number => typeof v === 'number' && v > 0; // NaN fails, Infinity passes

export type EvictReason = 'capacity' | 'expired' | 'deleted';
export type OnEvict<K, V> = (key: K, value: V, reason: EvictReason) => void;
export interface LRUCacheOptions<K, V> {
  maxSize?: unknown;
  ttlMs?: unknown;
  now?: unknown;
  onEvict?: OnEvict<K, V> | undefined;
}
interface Entry<V> { v: V; exp: number }

export class LRUCache<K = unknown, V = unknown> {
  #max: number; #ttl: number; #now: () => number; #on: OnEvict<K, V> | undefined; #m = new Map<K, Entry<V>>(); // Map keeps insertion order: first = least recently used
  constructor({ maxSize, ttlMs, now = Date.now, onEvict }: LRUCacheOptions<K, V> = {}) {
    if (typeof maxSize !== 'number' || !Number.isInteger(maxSize) || maxSize <= 0) throw new RangeError('maxSize');
    if (ttlMs !== undefined && !okTtl(ttlMs)) throw new RangeError('ttlMs');
    if (typeof now !== 'function') throw new TypeError('now');
    if (onEvict !== undefined && typeof onEvict !== 'function') throw new TypeError('onEvict');
    this.#max = maxSize; this.#ttl = ttlMs ?? Infinity; this.#now = now as () => number; this.#on = onEvict;
  }
  #purge(): void {
    const t = this.#now(), out: [K, Entry<V>][] = [];
    for (const [k, e] of this.#m) if (t >= e.exp) out.push([k, e]);
    for (const [k] of out) this.#m.delete(k);
    for (const [k, e] of out) this.#on?.(k, e.v, 'expired');
  }
  #live(k: K): Entry<V> | undefined { const e = this.#m.get(k); if (!e) return undefined; if (this.#now() >= e.exp) { this.#m.delete(k); this.#on?.(k, e.v, 'expired'); return undefined; } return e; }
  set(key: K, value: V, { ttlMs }: { ttlMs?: unknown } = {}): this {
    if (ttlMs !== undefined && !okTtl(ttlMs)) throw new RangeError('ttlMs');
    this.#purge();
    this.#m.delete(key);
    this.#m.set(key, { v: value, exp: this.#now() + (ttlMs ?? this.#ttl) });
    const ev: [K, V][] = [];
    while (this.#m.size > this.#max) {
      const first = this.#m.entries().next();
      if (first.done) break;
      const [k, e] = first.value;
      this.#m.delete(k); ev.push([k, e.v]);
    }
    for (const [k, v] of ev) this.#on?.(k, v, 'capacity');
    return this;
  }
  get(key: K): V | undefined { const e = this.#live(key); if (!e) return undefined; this.#m.delete(key); this.#m.set(key, e); return e.v; }
  peek(key: K): V | undefined { return this.#live(key)?.v; }
  has(key: K): boolean { return this.#live(key) !== undefined; }
  delete(key: K): boolean { const e = this.#live(key); if (!e) return false; this.#m.delete(key); this.#on?.(key, e.v, 'deleted'); return true; }
  clear(): void {
    const t = this.#now(), all = [...this.#m]; this.#m.clear();
    for (const [k, e] of all) this.#on?.(k, e.v, t >= e.exp ? 'expired' : 'deleted');
  }
  get size(): number { this.#purge(); return this.#m.size; }
  keys(): K[] { this.#purge(); return [...this.#m.keys()].reverse(); }
}
