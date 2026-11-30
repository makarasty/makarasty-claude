import { ValidationError } from './errors.ts';
import { validateRecurrence } from './recurrence.ts';
import type { Recurrence } from './recurrence.ts';

const MAX_TITLE = 200;

export interface NewTask {
    userId: string;
    title: string;
    due: string | null;
    recurrence: Recurrence | null;
}
export interface ListFilter {
    userId?: string | undefined;
    done?: boolean | undefined;
}

function parseDue(due: unknown): string | null {
    if (due === undefined || due === null) return null;
    const ms = typeof due === 'string' ? Date.parse(due) : NaN;
    if (Number.isNaN(ms)) throw new ValidationError('due must be an ISO 8601 date string');
    return new Date(ms).toISOString();
}

export function validateNewTask(input: unknown): NewTask {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new ValidationError('task must be an object');
    }
    const { userId, title, due, recurrence: rawRecurrence } = input as Record<string, unknown>;
    if (typeof userId !== 'string' || userId.trim() === '') {
        throw new ValidationError('userId is required');
    }
    if (typeof title !== 'string' || title.trim() === '') {
        throw new ValidationError('title is required');
    }
    if (title.trim().length > MAX_TITLE) {
        throw new ValidationError(`title must be at most ${MAX_TITLE} characters`);
    }
    const parsedDue = parseDue(due);
    const recurrence = validateRecurrence(rawRecurrence);
    if (recurrence && parsedDue === null) throw new ValidationError('a recurring task needs a due date');
    return { userId: userId.trim(), title: title.trim(), due: parsedDue, recurrence };
}

export function validateListFilter(filter: Record<string, unknown> = {}): ListFilter {
    const { userId, done } = filter;
    if (userId !== undefined && typeof userId !== 'string') {
        throw new ValidationError('userId filter must be a string');
    }
    if (done !== undefined && typeof done !== 'boolean') {
        throw new ValidationError('done filter must be true or false');
    }
    return { userId, done };
}
