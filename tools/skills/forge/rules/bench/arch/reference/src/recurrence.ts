import { ValidationError } from './errors.ts';

export type Recurrence =
    | { type: 'daily' }
    | { type: 'weekly'; days: number[] }
    | { type: 'monthly'; day: number }
    | { type: 'yearly' }
    | { type: 'interval'; days: number };

const DAY = 86400e3;
const isInt = (n: unknown, lo: number, hi: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= lo && n <= hi;

export function validateRecurrence(input: unknown): Recurrence | null {
    if (input === undefined || input === null) return null;
    if (typeof input !== 'object' || Array.isArray(input)) throw new ValidationError('recurrence must be an object');
    const r = input as Record<string, unknown>;
    if (r['type'] === 'daily') return { type: 'daily' };
    if (r['type'] === 'weekly') {
        const days = r['days'];
        if (!Array.isArray(days) || days.length === 0 || !days.every(d => isInt(d, 0, 6)) || new Set(days).size !== days.length) {
            throw new ValidationError('weekly recurrence needs days: distinct integers 0-6');
        }
        return { type: 'weekly', days: [...days] as number[] };
    }
    if (r['type'] === 'monthly') {
        const day = r['day'];
        if (!isInt(day, 1, 31)) throw new ValidationError('monthly recurrence needs day: integer 1-31');
        return { type: 'monthly', day };
    }
    if (r['type'] === 'yearly') return { type: 'yearly' };
    if (r['type'] === 'interval') {
        const days = r['days'];
        if (!isInt(days, 2, 365)) throw new ValidationError('interval recurrence needs days: integer 2-365');
        return { type: 'interval', days };
    }
    throw new ValidationError('unknown recurrence type');
}

const daysInMonth = (y: number, m: number): number => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

// Next due (ISO) strictly after `dueIso`, same time of day.
export function nextDue(dueIso: string, r: Recurrence): string | undefined {
    const d = new Date(dueIso);
    if (r.type === 'daily') return new Date(d.getTime() + DAY).toISOString();
    if (r.type === 'interval') return new Date(d.getTime() + r.days * DAY).toISOString();
    if (r.type === 'yearly') {
        const n = new Date(d); n.setUTCFullYear(d.getUTCFullYear() + 1);
        if (n.getUTCMonth() !== d.getUTCMonth()) n.setTime(Date.UTC(d.getUTCFullYear() + 1, 1, 28) + d.getTime() % DAY);
        return n.toISOString();
    }
    if (r.type === 'weekly') {
        for (let i = 1; i <= 7; i++) {
            const c = new Date(d.getTime() + i * DAY);
            if (r.days.includes(c.getUTCDay())) return c.toISOString();
        }
        return undefined;
    }
    const tod = d.getTime() % DAY + (d.getTime() < 0 ? DAY : 0);
    const y = d.getUTCFullYear(), m = d.getUTCMonth();
    for (let k = 0; k <= 1; k++) {
        const yy = y + Math.floor((m + k) / 12), mm = (m + k) % 12;
        const c = Date.UTC(yy, mm, Math.min(r.day, daysInMonth(yy, mm))) + tod;
        if (c > d.getTime()) return new Date(c).toISOString();
    }
    return undefined;
}
