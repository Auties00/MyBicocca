import { CdpMux, type CdpSocket } from './cdp.ts';
import type { CfBrowserBinding, CfDurableObjectState, CfWebSocket, WorkerEnv } from './cfTypes.ts';
import { BrowserPoolState, type IssuedTicket } from './pool.ts';
import {
	MOODLE_BROWSER_CONFIG_PATH,
	MOODLE_BROWSER_SESSION_PATH,
	MOODLE_BROWSER_WS_PATH,
	clampViewport,
	normalizeLoginMode,
	type BrowserConfigResponse,
	type CreateBrowserSessionRequest,
	type CreateBrowserSessionResponse,
	type MoodleLoginMode,
	type ViewportSpec
} from './protocol.ts';
import { MoodleRemoteSession } from './sessionController.ts';

function parsePositiveInt(raw: string | undefined, fallback: number): number {
	const n = Number(raw);
	return Number.isInteger(n) && n > 0 ? n : fallback;
}

/**
 * Entry point in the Cloudflare Worker for `/relay/x/moodle-browser/*`.
 * Enforces same-origin, delegates session creation & queue coordination to the singleton
 * `MoodlePoolCoordinator` DO, and routes active WebSockets to the assigned `MoodleBrowserWorker` DO.
 */
export async function handleMoodleBrowserWorker(
	request: Request,
	env: WorkerEnv
): Promise<Response> {
	const site = request.headers.get('sec-fetch-site');
	if (site !== null && site !== 'same-origin') {
		return Response.json(
			{ error: 'cross_site', message: 'Only the app may start a remote sign-in session' },
			{ status: 403 }
		);
	}
	if (!env.MOODLE_POOL || !env.MOODLE_BROWSER || !env.BROWSER) {
		return Response.json(
			{
				error: 'browser_unavailable',
				message: 'Cloudflare Browser Run bindings are not configured on this worker'
			},
			{ status: 503 }
		);
	}

	const url = new URL(request.url);

	if (url.pathname === MOODLE_BROWSER_CONFIG_PATH) {
		if (request.method !== 'GET') {
			return Response.json({ error: 'method_not_allowed' }, { status: 405 });
		}
		const payload: BrowserConfigResponse = {
			turnstileSiteKey:
				env.TURNSTILE_SECRET && env.TURNSTILE_SITE_KEY ? env.TURNSTILE_SITE_KEY : null
		};
		return Response.json(payload, { headers: { 'cache-control': 'no-store' } });
	}

	const coordinator = env.MOODLE_POOL.get(env.MOODLE_POOL.idFromName('global'));

	if (url.pathname === MOODLE_BROWSER_SESSION_PATH) {
		if (request.method !== 'POST') {
			return Response.json({ error: 'method_not_allowed' }, { status: 405 });
		}
		return coordinator.fetch(request);
	}

	if (url.pathname === MOODLE_BROWSER_WS_PATH) {
		const ticket = url.searchParams.get('ticket') ?? '';
		if (!ticket) return new Response('Missing ticket', { status: 400 });

		// Ask coordinator whether this ticket already has a browser assigned or must wait in queue.
		const lookupRes = await coordinator.fetch(
			new Request(`https://pool.internal/lookup?ticket=${encodeURIComponent(ticket)}`)
		);
		if (!lookupRes.ok) return new Response('Invalid or expired ticket', { status: 404 });

		const info = (await lookupRes.json()) as {
			browserId: string | null;
			viewport: ViewportSpec;
			mode: MoodleLoginMode;
		};

		if (info.browserId === null) {
			// Ticket is queued: hold WebSocket on coordinator until a slot opens and upgrades/notifies.
			return coordinator.fetch(request);
		}

		// Route directly to the assigned pooled BrowserWorker DO.
		const workerStub = env.MOODLE_BROWSER.get(env.MOODLE_BROWSER.idFromName(info.browserId));
		const forwardUrl = new URL(request.url);
		forwardUrl.searchParams.set('browserId', info.browserId);
		forwardUrl.searchParams.set('w', String(info.viewport.width));
		forwardUrl.searchParams.set('h', String(info.viewport.height));
		forwardUrl.searchParams.set('dpr', String(info.viewport.dpr));
		forwardUrl.searchParams.set('mode', info.mode);
		return workerStub.fetch(new Request(forwardUrl, request));
	}

	return new Response('Not found', { status: 404 });
}

/**
 * Singleton Durable Object managing best-fit Chromium pooling, hard concurrency caps (default 10
 * browsers × 8 contexts = 80 concurrent users at $0 extra concurrency), FIFO queuing, IP rate
 * limiting, and optional Cloudflare Turnstile verification.
 */
export class MoodlePoolCoordinator {
	readonly #env: WorkerEnv;
	readonly #pool: BrowserPoolState;
	readonly #queuedSockets = new Map<string, CfWebSocket>();

	constructor(_state: CfDurableObjectState, env: WorkerEnv) {
		this.#env = env;
		this.#pool = new BrowserPoolState({
			maxBrowsers: parsePositiveInt(env.MOODLE_MAX_BROWSERS, 10),
			maxContextsPerBrowser: parsePositiveInt(env.MOODLE_MAX_CONTEXTS_PER_BROWSER, 8)
		});
	}

	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);

		if (url.pathname === '/lookup') {
			const ticketId = url.searchParams.get('ticket') ?? '';
			const found = this.#pool.getTicket(ticketId);
			if (!found) return new Response('Not found', { status: 404 });
			return Response.json({
				browserId: found.ticket.browserId,
				viewport: found.ticket.viewport,
				mode: found.ticket.mode,
				queuePosition: found.queuePosition,
				estimatedWaitSec: found.estimatedWaitSec
			});
		}

		if (url.pathname === '/release' && request.method === 'POST') {
			const { ticket, browserClosed } = (await request.json().catch(() => ({}))) as {
				ticket?: string;
				browserClosed?: string;
			};
			if (browserClosed) this.#pool.removeBrowser(browserClosed);
			if (ticket) {
				const promoted = this.#pool.release(ticket, Date.now());
				this.#notifyPromoted(promoted);
			}
			return new Response('ok');
		}

		if (url.pathname === MOODLE_BROWSER_SESSION_PATH && request.method === 'POST') {
			return this.#handleCreateSession(request);
		}

		if (url.pathname === MOODLE_BROWSER_WS_PATH) {
			return this.#handleQueuedWebSocket(request);
		}

		return new Response('Not found', { status: 404 });
	}

	async #handleCreateSession(request: Request): Promise<Response> {
		const body = (await request.json().catch(() => ({}))) as Partial<CreateBrowserSessionRequest>;
		const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';

		if (this.#env.TURNSTILE_SECRET && this.#env.TURNSTILE_SITE_KEY) {
			const token = typeof body.turnstileToken === 'string' ? body.turnstileToken : '';
			const ok = await verifyTurnstile(this.#env.TURNSTILE_SECRET, token, ip);
			if (!ok) {
				return Response.json(
					{ error: 'turnstile_failed', message: 'Verification failed. Please try again.' },
					{ status: 403 }
				);
			}
		}

		const viewport = clampViewport(body.viewport);
		const mode = normalizeLoginMode(body.mode);
		const ticketId = crypto.randomUUID();
		const outcome = this.#pool.acquire(ip, viewport, mode, Date.now(), ticketId);

		if (!outcome.ok) {
			const status = outcome.reason === 'rate_limited' ? 429 : 503;
			return Response.json(
				{
					error: outcome.reason,
					message:
						outcome.reason === 'rate_limited'
							? 'Too many sign-in attempts. Please wait a few minutes.'
							: 'Sign-in queue is currently full. Please try again shortly.'
				},
				{ status }
			);
		}

		const response: CreateBrowserSessionResponse = {
			ticket: ticketId,
			wsPath: `${MOODLE_BROWSER_WS_PATH}?ticket=${encodeURIComponent(ticketId)}`,
			queuePosition: outcome.queuePosition,
			estimatedWaitSec: outcome.estimatedWaitSec
		};
		return Response.json(response, { headers: { 'cache-control': 'no-store' } });
	}

	#handleQueuedWebSocket(request: Request): Response {
		const url = new URL(request.url);
		const ticketId = url.searchParams.get('ticket') ?? '';
		const info = this.#pool.getTicket(ticketId);
		if (!info) return new Response('Invalid ticket', { status: 404 });

		const pair = new WebSocketPair();
		const client = pair[0];
		const server = pair[1];
		server.accept();

		if (info.ticket.browserId !== null) {
			// Promoted right before WS connected; tell client to reconnect straight to its assigned slot.
			server.send(JSON.stringify({ type: 'status', phase: 'starting', position: 0 }));
			server.close(4001, 'slot_ready');
			return new Response(null, { status: 101, webSocket: client } as ResponseInit);
		}

		this.#queuedSockets.set(ticketId, server);
		server.send(
			JSON.stringify({
				type: 'status',
				phase: 'queued',
				position: info.queuePosition,
				estimatedWaitSec: info.estimatedWaitSec
			})
		);

		server.addEventListener('close', () => {
			if (this.#queuedSockets.get(ticketId) === server) {
				this.#queuedSockets.delete(ticketId);
				const current = this.#pool.getTicket(ticketId);
				// Only release if still queued (not promoted and handed off).
				if (current && current.ticket.browserId === null) {
					this.#pool.release(ticketId, Date.now());
				}
			}
		});

		return new Response(null, { status: 101, webSocket: client } as ResponseInit);
	}

	#notifyPromoted(promoted: IssuedTicket[]): void {
		for (const ticket of promoted) {
			const ws = this.#queuedSockets.get(ticket.ticket);
			if (!ws) continue;
			this.#queuedSockets.delete(ticket.ticket);
			try {
				ws.send(JSON.stringify({ type: 'status', phase: 'starting', position: 0 }));
				// Custom close code 4001 tells client its slot is ready -> reconnects to /ws?ticket=...
				ws.close(4001, 'slot_ready');
			} catch {
				// Ignore already-closed client.
			}
		}
		// Refresh remaining queue positions.
		for (const [ticketId, ws] of this.#queuedSockets) {
			const info = this.#pool.getTicket(ticketId);
			if (!info) continue;
			try {
				ws.send(
					JSON.stringify({
						type: 'status',
						phase: 'queued',
						position: info.queuePosition,
						estimatedWaitSec: info.estimatedWaitSec
					})
				);
			} catch {
				// Ignore.
			}
		}
	}
}

/**
 * Per-Chromium Durable Object hosting up to `MOODLE_MAX_CONTEXTS_PER_BROWSER` concurrent isolated
 * `MoodleRemoteSession` instances on ONE Cloudflare Browser Run Chromium session.
 * Scales to zero via a Durable Object Alarm 15 seconds after the last user leaves.
 */
export class MoodleBrowserWorker {
	readonly #state: CfDurableObjectState;
	readonly #env: WorkerEnv;
	readonly #idleCloseMs: number;
	readonly #sessionTtlMs: number;

	#cdp: CdpMux | undefined;
	#launching: Promise<CdpMux> | undefined;
	#browserId: string | undefined;
	#activeSessions = 0;
	readonly #waitingSockets = new Set<CfWebSocket>();

	constructor(state: CfDurableObjectState, env: WorkerEnv) {
		this.#state = state;
		this.#env = env;
		this.#idleCloseMs = parsePositiveInt(env.MOODLE_IDLE_BROWSER_CLOSE_MS, 25_000);
		this.#sessionTtlMs = parsePositiveInt(env.MOODLE_SESSION_TTL_MS, 240_000);
	}

	async fetch(request: Request): Promise<Response> {
		if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
			return new Response('Expected WebSocket upgrade', { status: 426 });
		}

		const url = new URL(request.url);
		const ticket = url.searchParams.get('ticket') ?? '';
		const browserId = url.searchParams.get('browserId') ?? this.#state.id.toString();
		this.#browserId = browserId;

		const viewport = clampViewport({
			width: Number(url.searchParams.get('w')),
			height: Number(url.searchParams.get('h')),
			dpr: Number(url.searchParams.get('dpr'))
		});
		const mode = normalizeLoginMode(url.searchParams.get('mode'));

		const pair = new WebSocketPair();
		const client = pair[0];
		const server = pair[1];
		server.accept();

		this.#activeSessions++;
		await this.#state.storage.deleteAlarm().catch(() => {});

		this.#state.waitUntil(this.#runSession(server, ticket, browserId, viewport, mode));

		return new Response(null, { status: 101, webSocket: client } as ResponseInit);
	}

	/** Scales this browser instance cleanly to zero once idle for `IDLE_BROWSER_CLOSE_MS`. */
	async alarm(): Promise<void> {
		if (this.#activeSessions > 0) return;
		await this.#shutdownBrowser();
	}

	async #runSession(
		serverWs: CfWebSocket,
		ticket: string,
		_browserId: string,
		viewport: ViewportSpec,
		mode: MoodleLoginMode
	): Promise<void> {
		let released = false;
		let sessionStarted = false;
		let clientClosed = serverWs.readyState !== 1;
		const release = () => {
			if (released) return;
			released = true;
			this.#waitingSockets.delete(serverWs);
			this.#activeSessions = Math.max(0, this.#activeSessions - 1);
			if (this.#activeSessions === 0) {
				void this.#state.storage.setAlarm(Date.now() + this.#idleCloseMs);
			}
			void this.#notifyCoordinatorRelease(ticket);
		};

		serverWs.addEventListener('close', () => {
			clientClosed = true;
			this.#waitingSockets.delete(serverWs);
			if (!sessionStarted) release();
		});

		if (clientClosed) {
			release();
			return;
		}

		this.#waitingSockets.add(serverWs);
		try {
			const cdp = await this.#ensureBrowser();
			this.#waitingSockets.delete(serverWs);
			if (clientClosed || serverWs.readyState !== 1) {
				release();
				return;
			}
			sessionStarted = true;
			const session = new MoodleRemoteSession({
				cdp,
				client: serverWs,
				viewport,
				mode,
				sessionTtlMs: this.#sessionTtlMs,
				onClosed: release
			});
			await session.start();
		} catch (err) {
			this.#waitingSockets.delete(serverWs);
			if (!clientClosed && serverWs.readyState === 1) {
				const isRateLimit = isRateLimitError(err);
				try {
					serverWs.send(
						JSON.stringify({
							type: 'error',
							code: isRateLimit ? 'rate_limited' : 'browser_unavailable',
							message: err instanceof Error ? err.message : 'Unable to launch remote browser.'
						})
					);
					serverWs.close(1011, 'browser_error');
				} catch {
					// Ignore.
				}
			}
			release();
		}
	}

	async #ensureBrowser(): Promise<CdpMux> {
		if (this.#cdp && !this.#cdp.closed) return this.#cdp;
		this.#launching ??= this.#launchBrowser().finally(() => {
			this.#launching = undefined;
		});
		return this.#launching;
	}

	async #launchBrowser(): Promise<CdpMux> {
		const binding = this.#env.BROWSER;
		if (!binding) throw new Error('BROWSER binding missing');

		const socket = await openCloudflareBrowserSocket(binding, {
			shouldContinue: () => this.#activeSessions > 0,
			onRateLimitWait: (delayMs) => {
				const payload = JSON.stringify({
					type: 'status',
					phase: 'queued',
					position: 1,
					estimatedWaitSec: Math.max(2, Math.ceil(delayMs / 1000))
				});
				for (const ws of this.#waitingSockets) {
					if (ws.readyState === 1) {
						try {
							ws.send(payload);
						} catch {
							// Ignore closing socket.
						}
					}
				}
			}
		});
		const mux = new CdpMux(socket);
		mux.onClose(() => {
			if (this.#cdp === mux) this.#cdp = undefined;
		});
		this.#cdp = mux;
		return mux;
	}

	async #shutdownBrowser(): Promise<void> {
		const cdp = this.#cdp;
		this.#cdp = undefined;
		if (cdp && !cdp.closed) {
			await cdp.send('Browser.close').catch(() => {});
			cdp.close();
		}
		if (this.#browserId) {
			await this.#notifyCoordinatorRelease(undefined, this.#browserId);
		}
	}

	async #notifyCoordinatorRelease(ticket?: string, browserClosed?: string): Promise<void> {
		if (!this.#env.MOODLE_POOL) return;
		const coordinator = this.#env.MOODLE_POOL.get(this.#env.MOODLE_POOL.idFromName('global'));
		await coordinator
			.fetch(
				new Request('https://pool.internal/release', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ ticket, browserClosed })
				})
			)
			.catch(() => {});
	}
}

const LAUNCH_RETRY_BACKOFF_MS = [4_000, 7_000, 10_000] as const;

function isRateLimitError(err: unknown): boolean {
	if (!err || typeof err !== 'object') return false;
	const status = (err as { status?: unknown }).status;
	if (status === 429) return true;
	const msg = err instanceof Error ? err.message : String(err);
	return /\b429\b|rate limit/i.test(msg);
}

function isDailyTimeLimitError(err: unknown): boolean {
	const msg = err instanceof Error ? err.message : String(err);
	return /time limit/i.test(msg);
}

function readRetryAfterMs(err: unknown): number | null {
	if (!err || typeof err !== 'object') return null;
	const headers = (err as { headers?: { get?: (name: string) => string | null } }).headers;
	const raw = headers?.get?.('retry-after') ?? headers?.get?.('Retry-After');
	if (!raw) return null;
	const sec = Number(raw);
	if (Number.isFinite(sec) && sec > 0 && sec <= 25) return Math.ceil(sec * 1000);
	return null;
}

async function openCloudflareBrowserSocket(
	binding: CfBrowserBinding,
	options: {
		shouldContinue: () => boolean;
		onRateLimitWait?: (delayMs: number) => void;
	}
): Promise<CdpSocket> {
	// Preferred 2026 typed Browser Run binding API: launch({ keepAlive }) -> webSocket.fetch(...)
	if (typeof binding.launch === 'function') {
		for (let attempt = 0; ; attempt++) {
			try {
				const conn = await binding.launch({ keepAlive: 60_000 });
				const res = await conn.webSocket.fetch('https://browser-binding.invalid', {
					headers: { Upgrade: 'websocket' }
				});
				if (!res.webSocket) throw new Error('Cloudflare Browser Run did not return a WebSocket');
				res.webSocket.accept();
				return res.webSocket;
			} catch (err) {
				if (
					attempt >= LAUNCH_RETRY_BACKOFF_MS.length ||
					!isRateLimitError(err) ||
					isDailyTimeLimitError(err) ||
					!options.shouldContinue()
				) {
					throw err;
				}
				const delayMs = readRetryAfterMs(err) ?? LAUNCH_RETRY_BACKOFF_MS[attempt];
				options.onRateLimitWait?.(delayMs);
				await new Promise((resolve) => setTimeout(resolve, delayMs));
				if (!options.shouldContinue()) {
					throw new Error('Client disconnected while waiting for remote browser.', { cause: err });
				}
			}
		}
	}

	// Legacy fallback: acquire session + connectDevtools
	const acq = await binding.fetch('http://fake.host/v1/acquire?keep_alive=30000');
	if (!acq.ok) throw new Error(`Browser acquire failed (${acq.status})`);
	const { sessionId } = (await acq.json()) as { sessionId: string };
	const res = await binding.fetch(
		`http://fake.host/v1/connectDevtools?browser_session=${encodeURIComponent(sessionId)}`,
		{ headers: { Upgrade: 'websocket' } }
	);
	if (!res.webSocket) throw new Error('Browser connectDevtools did not return a WebSocket');
	res.webSocket.accept();
	return res.webSocket;
}

async function verifyTurnstile(secret: string, token: string, ip: string): Promise<boolean> {
	if (!token) return false;
	try {
		const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({ secret, response: token, remoteip: ip })
		});
		const data = (await res.json()) as { success?: boolean };
		return data.success === true;
	} catch {
		return false;
	}
}
