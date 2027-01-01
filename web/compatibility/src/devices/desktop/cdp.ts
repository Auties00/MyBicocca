// A connection of our own to one Chromium tab's DevTools, beside chromedriver's. Page calls go
// through it: chromedriver runs one command at a time per session and runs a script again in the
// next document when the first unloads, so a long call held through chromedriver would hold the next
// scenario too, and a call through it could be repeated. Here a call that is abandoned holds nothing.
// Node's own WebSocket client; the address comes from the session's `debuggerAddress`.

/** A DevTools error, named by the method that failed (`Runtime.evaluate: Execution context was destroyed.`). */
export class CdpError extends Error {
	override name = 'CdpError';
	/** DevTools' number for it (JSON-RPC's), where the browser answered with an error. */
	readonly code: number | undefined;
	constructor(message: string, code?: number) {
		super(message);
		this.code = code;
	}
}

/** A command the browser did not answer in the time it was given. */
export class CdpNoAnswer extends CdpError {}

/**
 * The DevTools target id of a chromedriver window handle: chromedriver up to 110 prefixes it with
 * `CDwindow-` (session.cc's kWindowHandlePrefix, gone from 111); later ones give the id itself.
 */
export function targetIdOf(handle: string): string {
	return handle.replace(/^CDwindow-/, '');
}

export class CdpTarget {
	#socket: WebSocket;
	#next = 1;
	#pending = new Map<
		number,
		{ resolve: (value: unknown) => void; reject: (error: CdpError) => void }
	>();
	#closed = false;
	#listeners = new Map<string, Set<(params: Record<string, unknown>) => void>>();

	private constructor(socket: WebSocket) {
		this.#socket = socket;
		socket.addEventListener('message', (event) => {
			const message = JSON.parse(String(event.data)) as {
				id?: number;
				method?: string;
				params?: Record<string, unknown>;
				result?: unknown;
				error?: { code: number; message: string };
			};
			if (message.method)
				for (const listener of this.#listeners.get(message.method) ?? [])
					listener(message.params ?? {});
			const waiting = message.id === undefined ? undefined : this.#pending.get(message.id);
			if (!waiting) return;
			this.#pending.delete(message.id!);
			if (message.error) waiting.reject(new CdpError(message.error.message, message.error.code));
			else waiting.resolve(message.result);
		});
		socket.addEventListener('close', () => this.#end());
		socket.addEventListener('error', () => this.#end());
	}

	#end() {
		this.#closed = true;
		for (const waiting of this.#pending.values())
			waiting.reject(new CdpError('CDP connection closed: the tab or its browser is gone'));
		this.#pending.clear();
	}

	get closed() {
		return this.#closed;
	}

	/** Calls `listener` with each event `method` (`Page.javascriptDialogOpening`) this tab sends. */
	on(method: string, listener: (params: Record<string, unknown>) => void) {
		const set = this.#listeners.get(method) ?? new Set();
		set.add(listener);
		this.#listeners.set(method, set);
	}

	/** The browser's targets (tabs, workers, its own pages), as its DevTools list them. */
	static async targets(
		debuggerAddress: string,
		timeout = 10_000
	): Promise<{ id: string; type: string; url: string; webSocketDebuggerUrl?: string }[]> {
		const host = debuggerAddress.replace(/^localhost(?=:)/, '127.0.0.1');
		return (await (
			await fetch(`http://${host}/json/list`, { signal: AbortSignal.timeout(timeout) })
		).json()) as { id: string; type: string; url: string; webSocketDebuggerUrl?: string }[];
	}

	/** Connects to the tab of a chromedriver window handle (either form, see `targetIdOf`). */
	static async connect(
		debuggerAddress: string,
		handle: string,
		timeout = 10_000
	): Promise<CdpTarget> {
		const id = targetIdOf(handle);
		const host = debuggerAddress.replace(/^localhost(?=:)/, '127.0.0.1');
		const target = (await CdpTarget.targets(debuggerAddress, timeout)).find((t) => t.id === id);
		if (!target?.webSocketDebuggerUrl)
			throw new CdpError(`CDP connection closed: no tab ${id} at ${debuggerAddress}`);
		const socket = new WebSocket(target.webSocketDebuggerUrl.replace('localhost', '127.0.0.1'));
		await new Promise<void>((resolve, reject) => {
			const timer = setTimeout(
				() => reject(new CdpError(`No DevTools answer from ${host}`)),
				timeout
			);
			socket.addEventListener('open', () => (clearTimeout(timer), resolve()), { once: true });
			socket.addEventListener(
				'error',
				() => (clearTimeout(timer), reject(new CdpError(`CDP connection closed: ${host}`))),
				{ once: true }
			);
		});
		return new CdpTarget(socket);
	}

	/** Sends a command; it fails after `timeout` ms without an answer (default: never). */
	send<T>(method: string, params: object = {}, timeout?: number): Promise<T> {
		if (this.#closed) return Promise.reject(new CdpError('CDP connection closed'));
		const id = this.#next++;
		return new Promise<T>((resolve, reject) => {
			if (timeout !== undefined)
				setTimeout(() => {
					if (!this.#pending.delete(id)) return;
					reject(new CdpNoAnswer(`${method}: no answer in ${timeout} ms`));
				}, timeout).unref();
			this.#pending.set(id, {
				resolve: resolve as (value: unknown) => void,
				reject: (error) => reject(new CdpError(`${method}: ${error.message}`, error.code))
			});
			this.#socket.send(JSON.stringify({ id, method, params }));
		});
	}

	close() {
		if (!this.#closed) this.#socket.close();
		this.#end();
	}
}

/** Where the driver's Chromium takes DevTools connections. */
export function debuggerAddress(s: WebdriverIO.Browser, browser: string): string {
	const options = (s.capabilities[
		(browser === 'msedge'
			? 'ms:edgeOptions'
			: 'goog:chromeOptions') as keyof typeof s.capabilities
	] ?? {}) as { debuggerAddress?: string };
	if (!options.debuggerAddress) throw Error('The driver gave no DevTools address');
	return options.debuggerAddress;
}

/** Questions about targets' windows, through one target's DevTools connection (TabStrips). */
export function askWindows(address: string) {
	return async (through: string, ask: (ask: (targetId: string) => Promise<unknown>) => Promise<void>) => {
		const page = await CdpTarget.connect(address, through);
		try {
			await ask((targetId) => page.send('Browser.getWindowForTarget', { targetId }, 10_000));
		} finally {
			page.close();
		}
	};
}
