import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import type { Duplex } from 'node:stream';
import { CdpMux, type CdpSocket } from './cdp.ts';
import { BrowserPoolState } from './pool.ts';
import {
	MOODLE_BROWSER_CONFIG_PATH,
	MOODLE_BROWSER_PREWARM_PATH,
	MOODLE_BROWSER_SESSION_PATH,
	MOODLE_BROWSER_WS_PATH,
	clampViewport,
	normalizeLoginMode,
	type BrowserConfigResponse,
	type CreateBrowserSessionRequest,
	type CreateBrowserSessionResponse
} from './protocol.ts';
import { MoodleRemoteSession, type ClientSocket } from './sessionController.ts';

const require = createRequire(import.meta.url);

interface NodeWsLike {
	readonly readyState: number;
	send(data: string | Uint8Array): void;
	close(code?: number, reason?: string): void;
	on(
		event: 'message',
		listener: (data: Buffer | ArrayBuffer | Buffer[], isBinary: boolean) => void
	): void;
	on(event: 'close', listener: () => void): void;
	on(event: 'error', listener: (err: Error) => void): void;
	on(event: 'open', listener: () => void): void;
}

interface WsModule {
	WebSocket: new (url: string) => NodeWsLike;
	WebSocketServer: new (opts: { noServer: true }) => {
		handleUpgrade(
			req: IncomingMessage,
			socket: Duplex,
			head: Buffer,
			cb: (ws: NodeWsLike) => void
		): void;
	};
}

function adaptNodeWs(ws: NodeWsLike): CdpSocket & ClientSocket {
	function addEventListener(type: 'message', listener: (ev: { data: unknown }) => void): void;
	function addEventListener(type: 'close', listener: () => void): void;
	function addEventListener(type: 'error', listener: (ev: unknown) => void): void;
	function addEventListener(type: string, listener: (ev: never) => void): void {
		if (type === 'message') {
			const cb = listener as unknown as (ev: { data: unknown }) => void;
			ws.on('message', (data, isBinary) => {
				const payload = isBinary
					? data instanceof Buffer
						? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
						: data
					: data.toString();
				cb({ data: payload });
			});
		} else if (type === 'close') {
			const cb = listener as unknown as () => void;
			ws.on('close', () => cb());
		} else if (type === 'error') {
			const cb = listener as unknown as (ev: unknown) => void;
			ws.on('error', (err) => cb(err));
		}
	}

	return {
		get readyState() {
			return ws.readyState;
		},
		send(data) {
			ws.send(data);
		},
		close(code, reason) {
			ws.close(code, reason);
		},
		addEventListener
	};
}

function findLocalChrome(): string | undefined {
	const candidates = [
		process.env.CHROME_PATH,
		'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
		'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
		process.env.LOCALAPPDATA
			? `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`
			: undefined,
		'/usr/bin/google-chrome',
		'/usr/bin/chromium',
		'/usr/bin/chromium-browser',
		'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
	];
	return candidates.find((p): p is string => typeof p === 'string' && existsSync(p));
}

/**
 * Local Vite dev/preview bridge for `/relay/x/moodle-browser/*`.
 * Reuses the exact same `BrowserPoolState`, `CdpMux`, and `MoodleRemoteSession` controller used in
 * Cloudflare Workers Durable Objects, backed by a single local headless Chrome instance.
 */
export class LocalMoodleBrowserBridge {
	readonly #pool = new BrowserPoolState({ maxBrowsers: 1, maxContextsPerBrowser: 8 });
	#chromeProc: ChildProcess | undefined;
	#cdp: CdpMux | undefined;
	#launching: Promise<CdpMux> | undefined;
	#standby: MoodleRemoteSession | null = null;
	#standbyWarming = false;
	#idleTimer: ReturnType<typeof setTimeout> | undefined;
	#active = 0;

	async handleHttp(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
		const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
		if (url.pathname === MOODLE_BROWSER_CONFIG_PATH) {
			const payload: BrowserConfigResponse = { turnstileSiteKey: null };
			res.statusCode = 200;
			res.setHeader('content-type', 'application/json');
			res.setHeader('cache-control', 'no-store');
			res.end(JSON.stringify(payload));
			return true;
		}
		if (url.pathname === MOODLE_BROWSER_PREWARM_PATH) {
			if (req.method !== 'POST') {
				res.statusCode = 405;
				res.end('Method not allowed');
				return true;
			}
			this.#prewarmStandby();
			res.statusCode = 204;
			res.setHeader('cache-control', 'no-store');
			res.end();
			return true;
		}
		if (url.pathname !== MOODLE_BROWSER_SESSION_PATH) return false;
		if (req.method !== 'POST') {
			res.statusCode = 405;
			res.end('Method not allowed');
			return true;
		}
		const chunks: Buffer[] = [];
		for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
		let body: Partial<CreateBrowserSessionRequest> = {};
		try {
			body = JSON.parse(
				Buffer.concat(chunks).toString('utf8')
			) as Partial<CreateBrowserSessionRequest>;
		} catch {
			// Default viewport/mode.
		}

		const viewport = clampViewport(body.viewport);
		const mode = normalizeLoginMode(body.mode);
		const ticketId = crypto.randomUUID();
		const outcome = this.#pool.acquire('local', viewport, mode, Date.now(), ticketId);
		if (!outcome.ok) {
			res.statusCode = outcome.reason === 'rate_limited' ? 429 : 503;
			res.setHeader('content-type', 'application/json');
			res.end(JSON.stringify({ error: outcome.reason }));
			return true;
		}

		void this.#ensureBrowser().catch(() => {});

		const payload: CreateBrowserSessionResponse = {
			ticket: ticketId,
			wsPath: `${MOODLE_BROWSER_WS_PATH}?ticket=${encodeURIComponent(ticketId)}`,
			queuePosition: outcome.queuePosition,
			estimatedWaitSec: outcome.estimatedWaitSec
		};
		res.statusCode = 200;
		res.setHeader('content-type', 'application/json');
		res.setHeader('cache-control', 'no-store');
		res.end(JSON.stringify(payload));
		return true;
	}

	attachUpgrade(httpServer: Server): void {
		const { WebSocketServer } = require('ws') as WsModule;
		const wss = new WebSocketServer({ noServer: true });

		httpServer.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
			const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
			if (url.pathname !== MOODLE_BROWSER_WS_PATH) return;

			const ticketId = url.searchParams.get('ticket') ?? '';
			const ticket = this.#pool.redeem(ticketId, Date.now());
			if (!ticket) {
				socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
				socket.destroy();
				return;
			}

			wss.handleUpgrade(req, socket, head, (ws) => {
				const adapted = adaptNodeWs(ws);
				this.#active++;
				clearTimeout(this.#idleTimer);

				let released = false;
				const release = () => {
					if (released) return;
					released = true;
					this.#pool.release(ticketId, Date.now());
					this.#active = Math.max(0, this.#active - 1);
					if (this.#active === 0) {
						this.#idleTimer = setTimeout(() => this.shutdown(), 30_000);
					}
				};

				if (
					ticket.mode === 'unimib' &&
					this.#standby &&
					!this.#standby.closed &&
					!this.#standby.claimed
				) {
					const claimed = this.#standby;
					this.#standby = null;
					if (claimed.attachClient(adapted, ticket.viewport, release)) {
						return;
					}
					void claimed.dispose();
				}

				void this.#ensureBrowser()
					.then((cdp) => {
						const session = new MoodleRemoteSession({
							cdp,
							client: adapted,
							viewport: ticket.viewport,
							mode: ticket.mode,
							onClosed: release
						});
						return session.start();
					})
					.catch((err) => {
						try {
							adapted.send(
								JSON.stringify({
									type: 'error',
									code: 'browser_unavailable',
									message: err instanceof Error ? err.message : 'Local Chrome unavailable'
								})
							);
							adapted.close(1011, 'browser_error');
						} catch {
							// Ignore.
						}
						release();
					});
			});
		});

		httpServer.on('close', () => this.shutdown());
	}

	shutdown(): void {
		clearTimeout(this.#idleTimer);
		if (this.#standby) {
			const s = this.#standby;
			this.#standby = null;
			void s.dispose();
		}
		this.#cdp?.close();
		this.#cdp = undefined;
		if (this.#chromeProc) {
			try {
				this.#chromeProc.kill();
			} catch {
				// Ignore.
			}
			this.#chromeProc = undefined;
		}
	}

	#prewarmStandby(): void {
		if (this.#standbyWarming) return;
		if (this.#standby && !this.#standby.closed && !this.#standby.claimed) return;
		this.#standbyWarming = true;
		clearTimeout(this.#idleTimer);
		void this.#ensureBrowser()
			.then((cdp) => {
				if (this.#standby && !this.#standby.closed && !this.#standby.claimed) return;
				const session = new MoodleRemoteSession({
					cdp,
					viewport: { width: 420, height: 740, dpr: 2 },
					mode: 'unimib',
					onClosed: () => {
						if (this.#standby === session) this.#standby = null;
					}
				});
				this.#standby = session;
				void session.start();
				if (this.#active === 0) {
					this.#idleTimer = setTimeout(() => this.shutdown(), 60_000);
				}
			})
			.catch(() => {})
			.finally(() => {
				this.#standbyWarming = false;
			});
	}

	async #ensureBrowser(): Promise<CdpMux> {
		if (this.#cdp && !this.#cdp.closed) return this.#cdp;
		this.#launching ??= this.#launchLocalChrome().finally(() => {
			this.#launching = undefined;
		});
		return this.#launching;
	}

	async #launchLocalChrome(): Promise<CdpMux> {
		const chromePath = findLocalChrome();
		if (!chromePath) {
			throw new Error(
				'No local Chrome executable found. Set CHROME_PATH or run under wrangler dev.'
			);
		}

		const proc = spawn(
			chromePath,
			[
				'--headless=new',
				'--remote-debugging-port=0',
				'--no-first-run',
				'--no-default-browser-check',
				'--disable-gpu',
				'--disable-background-networking',
				'--disable-extensions',
				'--disable-sync',
				'--mute-audio',
				'--window-size=480,720'
			],
			{ stdio: ['ignore', 'ignore', 'pipe'] }
		);
		this.#chromeProc = proc;

		const wsUrl = await new Promise<string>((resolve, reject) => {
			let stderr = '';
			const timer = setTimeout(
				() => reject(new Error('Timed out waiting for local Chrome CDP')),
				15_000
			);
			proc.stderr?.on('data', (chunk: Buffer) => {
				stderr += chunk.toString('utf8');
				const match = /DevTools listening on (ws:\/\/\S+)/.exec(stderr);
				if (match) {
					clearTimeout(timer);
					resolve(match[1]);
				}
			});
			proc.once('exit', (code) => {
				clearTimeout(timer);
				reject(new Error(`Local Chrome exited prematurely (${code})`));
			});
		});

		const { WebSocket } = require('ws') as WsModule;
		const ws = new WebSocket(wsUrl);
		await new Promise<void>((resolve, reject) => {
			ws.on('open', () => resolve());
			ws.on('error', (err) => reject(err));
		});

		const mux = new CdpMux(adaptNodeWs(ws));
		mux.onClose(() => {
			if (this.#cdp === mux) this.#cdp = undefined;
		});
		this.#cdp = mux;
		return mux;
	}
}
