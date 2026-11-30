import { createIdGenerator } from './ids.ts';
import { createReminderService } from './reminders.ts';
import { createStore } from './store.ts';
import { createTaskService } from './tasks.ts';

// `now` returns the current time as epoch milliseconds; tests pass a fake clock.
export function createTracker({ now = Date.now }: { now?: () => number } = {}) {
    const store = createStore();
    return { ...createTaskService({ store, now, nextId: createIdGenerator() }), ...createReminderService({ store, now }) };
}

export { createServer } from './server.ts';
export { AppError, ConflictError, NotFoundError, ValidationError } from './errors.ts';
