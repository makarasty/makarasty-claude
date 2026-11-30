import type { AddressInfo } from 'node:net';
import { createServer, createTracker } from '../src/index.ts';

export interface FakeClock {
    (): number;
    set(iso: string): void;
    advance(ms: number): void;
}

export function fakeClock(startIso: string): FakeClock {
    let t = Date.parse(startIso);
    return Object.assign(() => t, {
        set: (iso: string) => { t = Date.parse(iso); },
        advance: (ms: number) => { t += ms; },
    });
}

// A parsed JSON response; the tests read fields off the body freely.
export interface Reply {
    status: number;
    body: any;
}

export async function startServer(clock: FakeClock) {
    const tracker = createTracker({ now: clock });
    const server = createServer({ tracker });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const call = async (method: string, path: string, body?: unknown): Promise<Reply> => {
        const res = await fetch(base + path, {
            method,
            headers: body === undefined ? {} : { 'content-type': 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        return { status: res.status, body: await res.json() };
    };
    return { call, close: () => new Promise<void>(resolve => server.close(() => resolve())) };
}
