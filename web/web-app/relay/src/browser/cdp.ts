/** Minimal WebSocket surface shared between Cloudflare Workers WebSockets and Node `ws`. */
export interface CdpSocket {
	readonly readyState: number;
	send(data: string | Uint8Array): void;
	close(code?: number, reason?: string): void;
	addEventListener(type: 'message', listener: (ev: { data: unknown }) => void): void;
	addEventListener(type: 'close', listener: () => void): void;
	addEventListener(type: 'error', listener: (ev: unknown) => void): void;
}

interface PendingCall {
	resolve: (value: Record<string, unknown>) => void;
	reject: (error: Error) => void;
	timer: ReturnType<typeof setTimeout>;
}

type EventHandler = (params: Record<string, unknown>) => void;

const CALL_TIMEOUT_MS = 25_000;

/**
 * Lightweight zero-dependency Chrome DevTools Protocol JSON-RPC multiplexer over a single browser
 * WebSocket. Supports flat `sessionId` routing so many isolated `BrowserContext`s can share one
 * Chromium instance concurrently.
 */
export class CdpMux {
	readonly #ws: CdpSocket;
	#nextId = 1;
	#closed = false;
	readonly #pending = new Map<number, PendingCall>();
	readonly #sessionListeners = new Map<string, Map<string, Set<EventHandler>>>();
	readonly #closeListeners = new Set<() => void>();

	constructor(ws: CdpSocket) {
		this.#ws = ws;
		ws.addEventListener('message', (ev) => this.#onMessage(ev.data));
		ws.addEventListener('close', () => this.#handleClose('CDP socket closed'));
		ws.addEventListener('error', () => this.#handleClose('CDP socket error'));
	}

	get closed(): boolean {
		return this.#closed;
	}

	onClose(handler: () => void): () => void {
		if (this.#closed) {
			handler();
			return () => {};
		}
		this.#closeListeners.add(handler);
		return () => this.#closeListeners.delete(handler);
	}

	send<T = Record<string, unknown>>(
		method: string,
		params: Record<string, unknown> = {},
		sessionId?: string
	): Promise<T> {
		if (this.#closed) return Promise.reject(new Error(`CDP closed before ${method}`));
		const id = this.#nextId++;
		const payload: Record<string, unknown> = { id, method, params };
		if (sessionId !== undefined) payload.sessionId = sessionId;

		return new Promise<T>((resolve, reject) => {
			const timer = setTimeout(() => {
				this.#pending.delete(id);
				reject(new Error(`CDP call ${method} timed out`));
			}, CALL_TIMEOUT_MS);
			this.#pending.set(id, {
				resolve: resolve as (value: Record<string, unknown>) => void,
				reject,
				timer
			});
			try {
				this.#ws.send(JSON.stringify(payload));
			} catch (err) {
				clearTimeout(timer);
				this.#pending.delete(id);
				reject(err instanceof Error ? err : new Error(String(err)));
			}
		});
	}

	onEvent(sessionId: string, method: string, handler: EventHandler): () => void {
		let byMethod = this.#sessionListeners.get(sessionId);
		if (!byMethod) {
			byMethod = new Map();
			this.#sessionListeners.set(sessionId, byMethod);
		}
		let set = byMethod.get(method);
		if (!set) {
			set = new Set();
			byMethod.set(method, set);
		}
		set.add(handler);
		return () => {
			set?.delete(handler);
			if (set?.size === 0) byMethod?.delete(method);
			if (byMethod?.size === 0) this.#sessionListeners.delete(sessionId);
		};
	}

	clearSession(sessionId: string): void {
		this.#sessionListeners.delete(sessionId);
	}

	close(): void {
		if (this.#closed) return;
		this.#handleClose('CDP closed by caller');
		try {
			this.#ws.close(1000, 'shutdown');
		} catch {
			// Ignore close races.
		}
	}

	#onMessage(raw: unknown): void {
		let text: string;
		if (typeof raw === 'string') {
			text = raw;
		} else if (raw instanceof ArrayBuffer) {
			text = new TextDecoder().decode(raw);
		} else if (ArrayBuffer.isView(raw)) {
			text = new TextDecoder().decode(raw);
		} else {
			return;
		}
		let msg: Record<string, unknown>;
		try {
			msg = JSON.parse(text) as Record<string, unknown>;
		} catch {
			return;
		}

		if (typeof msg.id === 'number') {
			const call = this.#pending.get(msg.id);
			if (!call) return;
			this.#pending.delete(msg.id);
			clearTimeout(call.timer);
			if (msg.error && typeof msg.error === 'object') {
				const errMsg = (msg.error as { message?: string }).message ?? 'CDP error';
				call.reject(new Error(errMsg));
			} else {
				call.resolve((msg.result as Record<string, unknown>) ?? {});
			}
			return;
		}

		if (typeof msg.method === 'string' && typeof msg.sessionId === 'string') {
			const handlers = this.#sessionListeners.get(msg.sessionId)?.get(msg.method);
			if (!handlers) return;
			const params = (msg.params as Record<string, unknown>) ?? {};
			for (const handler of handlers) {
				try {
					handler(params);
				} catch {
					// Keep the mux alive if one listener throws.
				}
			}
		}
	}

	#handleClose(reason: string): void {
		if (this.#closed) return;
		this.#closed = true;
		const error = new Error(reason);
		for (const call of this.#pending.values()) {
			clearTimeout(call.timer);
			call.reject(error);
		}
		this.#pending.clear();
		this.#sessionListeners.clear();
		for (const listener of this.#closeListeners) {
			try {
				listener();
			} catch {
				// Ignore listener errors.
			}
		}
		this.#closeListeners.clear();
	}
}
