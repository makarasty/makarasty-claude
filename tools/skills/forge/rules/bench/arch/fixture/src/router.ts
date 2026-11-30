export interface RouteContext {
    params: Record<string, string>;
    query: URLSearchParams;
    body: unknown;
}
export interface RouteResult {
    status: number;
    body: unknown;
}
export type Handler = (ctx: RouteContext) => RouteResult | Promise<RouteResult>;

interface Route {
    method: string;
    re: RegExp;
    keys: string[];
    handler: Handler;
}

// Minimal path router: "/tasks/:id/complete" -> params { id }.
export function createRouter() {
    const routes: Route[] = [];
    return {
        add(method: string, path: string, handler: Handler): void {
            const keys: string[] = [];
            const source = path.replace(/:([A-Za-z]+)/g, (_, key: string) => {
                keys.push(key);
                return '([^/]+)';
            });
            routes.push({ method, re: new RegExp(`^${source}/?$`), keys, handler });
        },
        match(method: string, pathname: string): { handler: Handler; params: Record<string, string> } | null {
            for (const route of routes) {
                if (route.method !== method) continue;
                const m = route.re.exec(pathname);
                if (!m) continue;
                const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1] ?? '')]));
                return { handler: route.handler, params };
            }
            return null;
        },
    };
}
