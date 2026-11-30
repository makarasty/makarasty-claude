import type { Recurrence } from './recurrence.ts';

export interface Task {
    id: string;
    userId: string;
    title: string;
    due: string | null;
    recurrence: Recurrence | null;
    nextTaskId: string | null;
    done: boolean;
    createdAt: string;
    completedAt: string | null;
}

// In-memory storage. Insertion order is the creation order.
export function createStore() {
    const tasks = new Map<string, Task>();
    return {
        insert(task: Task): Task {
            tasks.set(task.id, task);
            return task;
        },
        get(id: string): Task | undefined {
            return tasks.get(id);
        },
        all(): Task[] {
            return [...tasks.values()];
        },
    };
}
