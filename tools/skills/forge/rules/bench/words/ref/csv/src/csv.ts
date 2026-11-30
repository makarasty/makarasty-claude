function chkDelim(d: unknown): asserts d is string { if (typeof d !== 'string' || d.length !== 1 || '"\r\n'.includes(d)) throw new RangeError('delimiter'); }

export function parse(text: unknown, { delimiter = ',' }: { delimiter?: unknown } = {}): string[][] {
  if (typeof text !== 'string') throw new TypeError('text');
  chkDelim(delimiter);
  const src: string = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
  const rows: string[][] = []; let row: string[] = [], i = 0; const n = src.length;
  const atEnd = (): boolean => i >= n || src[i] === delimiter || src[i] === '\n' || (src[i] === '\r' && src[i + 1] === '\n');
  while (i < n) {
    let f = '';
    if (src[i] === '"') {
      i++; let closed = false;
      while (i < n) {
        if (src[i] === '"') { if (src[i + 1] === '"') { f += '"'; i += 2; } else { i++; closed = true; break; } } else f += src[i++];
      }
      if (!closed) throw new SyntaxError('unterminated quote');
      if (!atEnd()) throw new SyntaxError('junk after quote');
    } else {
      while (!atEnd()) f += src[i++];
    }
    row.push(f);
    if (i >= n) { rows.push(row); break; }
    if (src[i] === delimiter) { i++; if (i >= n) { row.push(''); rows.push(row); } continue; }
    i += src[i] === '\r' ? 2 : 1; rows.push(row); row = [];
  }
  return rows;
}
const q = (v: unknown, d: string): string => { const s = v == null ? '' : String(v); return /["\r\n]/.test(s) || s.includes(d) ? `"${s.replaceAll('"', '""')}"` : s; };
export function stringify(rows: readonly (readonly unknown[])[], { delimiter = ',' }: { delimiter?: unknown } = {}): string {
  chkDelim(delimiter);
  return rows.map(r => r.length === 1 && (r[0] == null || String(r[0]) === '') ? '""' : r.map(v => q(v, delimiter)).join(delimiter)).join('\r\n');
}
