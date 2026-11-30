import http from 'node:http';
import { AppError, NotFoundError, ValidationError } from './errors.ts';
import { createRouter } from './router.ts';
import type { createTracker } from './index.ts';

const MAX_BODY = 1024 * 1024;

function readJson(req: http.IncomingMessage): Promise<unknown> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        let size = 0;
        req.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > MAX_BODY) {
                reject(new ValidationError('request body too large'));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => {
            if (size === 0) return resolve(undefined);
            try {
                resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
            } catch {
                reject(new ValidationError('request body is not valid JSON'));
            }
        });
        req.on('error', reject);
    });
}

// PUT /users/:userId/reminders reads { offsetsMinutes }; anything that is not an object has none.
const offsetsOf = (body: unknown): unknown => (typeof body === 'object' && body !== null ? (body as Record<string, unknown>)['offsetsMinutes'] : undefined);

function parseBool(value: string | null): boolean | undefined {
    if (value === null) return undefined;
    if (value === 'true') return true;
    if (value === 'false') return false;
    throw new ValidationError('done must be "true" or "false"');
}

function send(res: http.ServerResponse, status: number, body: unknown): void {
    const text = JSON.stringify(body);
    res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) });
    res.end(text);
}

export function createServer({ tracker }: { tracker: ReturnType<typeof createTracker> }): http.Server {
    const router = createRouter();

    router.add('GET', '/health', () => ({ status: 200, body: { ok: true } }));
    router.add('POST', '/tasks', ({ body }) => ({ status: 201, body: tracker.createTask(body) }));
    router.add('GET', '/tasks', ({ query }) => ({
        status: 200,
        body: {
            tasks: tracker.listTasks({
                userId: query.get('userId') ?? undefined,
                done: parseBool(query.get('done')),
            }),
        },
    }));
    router.add('GET', '/tasks/:id', ({ params }) => ({ status: 200, body: tracker.getTask(params['id'] ?? '') }));
    router.add('POST', '/tasks/:id/complete', ({ params }) => ({ status: 200, body: tracker.completeTask(params['id'] ?? '') }));

    router.add('PUT', '/users/:userId/reminders', ({ params, body }) => ({ status: 200, body: { userId: params['userId'], offsetsMinutes: tracker.setReminderOffsets(params['userId'] ?? '', offsetsOf(body)) } }));
    router.add('GET', '/users/:userId/reminders', ({ params }) => ({ status: 200, body: { userId: params['userId'], offsetsMinutes: tracker.getReminderOffsets(params['userId'] ?? '') } }));
    router.add('POST', '/users/:userId/reminders/poll', ({ params }) => ({ status: 200, body: { reminders: tracker.pollReminders(params['userId'] ?? '') } }));

    return http.createServer(async (req, res) => {
        try {
            const url = new URL(req.url ?? '/', 'http://localhost');
            const method = req.method ?? 'GET';
            const route = router.match(method, url.pathname);
            if (!route) throw new NotFoundError(`no route for ${method} ${url.pathname}`);
            const body = method === 'POST' || method === 'PUT' ? await readJson(req) : undefined;
            const result = await route.handler({ params: route.params, query: url.searchParams, body });
            send(res, result.status, result.body);
        } catch (err) {
            if (err instanceof AppError) {
                send(res, err.status, { error: { code: err.code, message: err.message } });
            } else {
                console.error(err);
                send(res, 500, { error: { code: 'internal_error', message: 'internal error' } });
            }
        }
    });
}
