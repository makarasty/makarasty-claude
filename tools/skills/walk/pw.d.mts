export interface PwRequest {
    method(): string;
    url(): string;
    postData(): string | null;
}
export interface PwRoute {
    request(): PwRequest;
    fallback(): Promise<void>;
    abort(errorCode?: string): Promise<void>;
}
export interface PwResponse {
    status(): number;
    url(): string;
    request(): PwRequest;
}
export interface PwConsoleMessage {
    type(): string;
    text(): string;
}
export interface PwWebSocket {
    url(): string;
    on(event: 'framesent', handler: () => void): unknown;
}
export interface PwHandle {
    evaluate<R>(fn: (el: HTMLElement) => R): Promise<Awaited<R>>;
    click(options?: {
        timeout?: number;
    }): Promise<void>;
    hover(options?: {
        timeout?: number;
    }): Promise<void>;
}
export interface PwPageEvents {
    console: PwConsoleMessage;
    pageerror: Error;
    response: PwResponse;
    websocket: PwWebSocket;
}
export interface PwScreenshotOptions {
    path?: string;
    animations?: 'disabled' | 'allow';
    fullPage?: boolean;
    clip?: {
        x: number;
        y: number;
        width: number;
        height: number;
    };
}
export interface PwContext {
    newPage(): Promise<PwPage>;
    close(): Promise<void>;
    storageState(options: {
        path: string;
        indexedDB?: boolean;
    }): Promise<unknown>;
    addInitScript<A>(script: (arg: A) => unknown, arg?: A): Promise<void>;
}
export interface PwPage {
    evaluate<R, A = undefined>(fn: (arg: A) => R, arg?: A): Promise<Awaited<R>>;
    evaluate(expression: string): Promise<unknown>;
    isClosed(): boolean;
    url(): string;
    goto(url: string, options?: {
        waitUntil?: 'domcontentloaded' | 'commit' | 'load';
    }): Promise<unknown>;
    waitForTimeout(ms: number): Promise<void>;
    setViewportSize(size: {
        width: number;
        height: number;
    }): Promise<void>;
    emulateMedia(options: {
        colorScheme: 'dark' | 'light';
    }): Promise<void>;
    screenshot(options?: PwScreenshotOptions): Promise<unknown>;
    $(selector: string): Promise<PwHandle | null>;
    $$(selector: string): Promise<PwHandle[]>;
    on<K extends keyof PwPageEvents>(event: K, handler: (arg: PwPageEvents[K]) => unknown): unknown;
    off<K extends keyof PwPageEvents>(event: K, handler: (arg: PwPageEvents[K]) => unknown): unknown;
    route(pattern: string, handler: (route: PwRoute) => unknown): Promise<void>;
    unroute(pattern: string, handler: (route: PwRoute) => unknown): Promise<void>;
    keyboard: {
        press(key: string): Promise<void>;
    };
    mouse: {
        move(x: number, y: number): Promise<void>;
    };
    context(): PwContext;
}
export interface PwContextOptions {
    viewport?: {
        width: number;
        height: number;
    };
    ignoreHTTPSErrors?: boolean;
    serviceWorkers?: 'block' | 'allow';
    storageState?: string;
}
export interface PwBrowser {
    newContext(options?: PwContextOptions): Promise<PwContext>;
    close(): Promise<void>;
}
export interface Playwright {
    chromium: {
        executablePath(): string;
        launch(options: {
            headless: boolean;
            executablePath?: string;
            args?: string[];
        }): Promise<PwBrowser>;
    };
}
/** True when a loaded module has the `chromium.launch` and `chromium.executablePath` walk calls. */
export declare function isPlaywright(m: unknown): m is Playwright;
