/**
 * Minimal ambient interfaces for Cloudflare Workers & Containers bindings (Durable Objects,
 * `ctx.container`, `WebSocketPair`) so `relay` typechecks cleanly under `tsc -p relay` without
 * extra type packages while matching the Cloudflare Workers runtime.
 */

export interface CfWebSocket {
	readonly readyState: number;
	binaryType?: 'blob' | 'arraybuffer';
	accept(): void;
	send(message: string | ArrayBuffer | ArrayBufferView): void;
	close(code?: number, reason?: string): void;
	addEventListener(type: 'message', listener: (ev: { data: unknown }) => void): void;
	addEventListener(
		type: 'close',
		listener: (ev?: { code?: number; reason?: string }) => void
	): void;
	addEventListener(type: 'error', listener: (ev: unknown) => void): void;
}

export interface CfWebSocketResponse extends Response {
	readonly webSocket: CfWebSocket | null;
}

export interface CfContainerTcpPort {
	fetch(input: RequestInfo | URL, init?: RequestInit): Promise<CfWebSocketResponse>;
}

export interface CfContainerStartOptions {
	enableInternet?: boolean;
	env?: Record<string, string>;
	entrypoint?: string[];
}

export interface CfContainer {
	readonly running: boolean;
	start(options?: CfContainerStartOptions): void;
	getTcpPort(port: number): CfContainerTcpPort;
	destroy(error?: unknown): Promise<void>;
	monitor(): Promise<void>;
	setInactivityTimeout?(durationMs: number): Promise<void>;
}

export interface CfDurableObjectId {
	toString(): string;
}

export interface CfDurableObjectStub {
	fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface CfDurableObjectNamespace {
	idFromName(name: string): CfDurableObjectId;
	get(id: CfDurableObjectId): CfDurableObjectStub;
}

export interface CfDurableObjectStorage {
	setAlarm(scheduledTime: number | Date): Promise<void>;
	deleteAlarm(): Promise<void>;
}

export interface CfDurableObjectState {
	readonly id: CfDurableObjectId;
	readonly storage: CfDurableObjectStorage;
	readonly container?: CfContainer;
	waitUntil(promise: Promise<unknown>): void;
	blockConcurrencyWhile?<T>(callback: () => Promise<T>): Promise<T>;
}

export interface CfExecutionContext {
	waitUntil(promise: Promise<unknown>): void;
}

export interface WorkerEnv {
	MOODLE_POOL?: CfDurableObjectNamespace;
	MOODLE_BROWSER?: CfDurableObjectNamespace;
	MOODLE_MAX_BROWSERS?: string;
	MOODLE_MAX_CONTEXTS_PER_BROWSER?: string;
	MOODLE_IDLE_BROWSER_CLOSE_MS?: string;
	MOODLE_SESSION_TTL_MS?: string;
	TURNSTILE_SECRET?: string;
	TURNSTILE_SITE_KEY?: string;
}

declare global {
	// Provided natively in Cloudflare Workers runtime.
	var WebSocketPair: {
		new (): { 0: CfWebSocket; 1: CfWebSocket };
	};
}
