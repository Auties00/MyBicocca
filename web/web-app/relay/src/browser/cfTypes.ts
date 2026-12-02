/**
 * Minimal ambient interfaces for Cloudflare Workers bindings (`BROWSER`, Durable Objects,
 * `WebSocketPair`) so `relay` typechecks cleanly under `tsc -p relay` without adding external
 * type packages, while remaining 100% compatible with the Cloudflare Workers runtime.
 */

export interface CfWebSocket {
	readonly readyState: number;
	accept(): void;
	send(message: string | ArrayBuffer | ArrayBufferView): void;
	close(code?: number, reason?: string): void;
	addEventListener(type: 'message', listener: (ev: { data: unknown }) => void): void;
	addEventListener(type: 'close', listener: () => void): void;
	addEventListener(type: 'error', listener: (ev: unknown) => void): void;
}

export interface CfWebSocketResponse extends Response {
	readonly webSocket: CfWebSocket | null;
}

export interface CfBrowserConnection {
	readonly sessionId?: string;
	readonly webSocket: {
		fetch(input: RequestInfo | URL, init?: RequestInit): Promise<CfWebSocketResponse>;
	};
}

export interface CfBrowserBinding {
	launch?(options?: { keep_alive?: number }): Promise<CfBrowserConnection>;
	fetch(input: RequestInfo | URL, init?: RequestInit): Promise<CfWebSocketResponse>;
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
	waitUntil(promise: Promise<unknown>): void;
}

export interface WorkerEnv {
	BROWSER?: CfBrowserBinding;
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
