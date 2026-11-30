import { ConflictError, NotFoundError } from './errors.ts';
import { nextDue } from './recurrence.ts';
import type { Task, createStore } from './store.ts';
import { validateListFilter, validateNewTask } from './validate.ts';

// Tasks with a due date come first, earliest first; tasks without one go last.
// Equal keys keep creation order (Array.prototype.sort is stable).
function byDue(a: Task, b: Task): number {
    if (a.due === b.due) return 0;
    if (a.due === null) return 1;
    if (b.due === null) return -1;
    return a.due < b.due ? -1 : 1;
}

export interface TaskServiceDeps {
    store: ReturnType<typeof createStore>;
    now: () => number;
    nextId: () => string;
}

export function createTaskService({ store, now, nextId }: TaskServiceDeps) {
    const snapshot = (task: Task): Task => ({ ...task });

    function createTask(input: unknown): Task {
        const data = validateNewTask(input);
        const task: Task = {
            id: nextId(),
            userId: data.userId,
            title: data.title,
            due: data.due,
            recurrence: data.recurrence,
            nextTaskId: null,
            done: false,
            createdAt: new Date(now()).toISOString(),
            completedAt: null,
        };
        store.insert(task);
        return snapshot(task);
    }

    function getTask(id: string): Task {
        const task = store.get(id);
        if (!task) throw new NotFoundError(`task ${id} not found`);
        return snapshot(task);
    }

    function listTasks(filter: Record<string, unknown> = {}): Task[] {
        const { userId, done } = validateListFilter(filter);
        return store
            .all()
            .filter(t => (userId === undefined || t.userId === userId) && (done === undefined || t.done === done))
            .sort(byDue)
            .map(snapshot);
    }

    function completeTask(id: string): Task {
        const task = store.get(id);
        if (!task) throw new NotFoundError(`task ${id} not found`);
        if (task.done) throw new ConflictError(`task ${id} is already completed`);
        task.done = true;
        task.completedAt = new Date(now()).toISOString();
        if (task.recurrence && task.due !== null) {
            const next = createTask({ userId: task.userId, title: task.title, due: nextDue(task.due, task.recurrence), recurrence: task.recurrence });
            task.nextTaskId = next.id;
        }
        return snapshot(task);
    }

    return { createTask, getTask, listTasks, completeTask };
}
