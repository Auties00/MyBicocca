import type {
	CfContainer,
	CfDurableObjectState,
	CfExecutionContext,
	CfWebSocket,
	WorkerEnv
} from './cfTypes.ts';
import { BrowserPoolState, type IssuedTicket } from './pool.ts';
import {
	MOODLE_BROWSER_CONFIG_PATH,
	MOODLE_BROWSER_PREWARM_PATH,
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

const CONTAINER_PORT = 8080;
const HEALTH_POLL_FAST_ATTEMPTS = 40; // first 2 s polled every 50 ms
const HEALTH_POLL_FAST_INTERVAL_MS = 50;
const HEALTH_POLL_SLOW_INTERVAL_MS = 150;
const HEALTH_POLL_MAX_ATTEMPTS = 220; // up to ~29 s total for cold container image pull + boot
const PREWARM_DEBOUNCE_MS = 5_000;

function parsePositiveInt(raw: string | undefined, fallback: number): number {
	const n = Number(raw);
	return Number.isInteger(n) && n > 0 ? n : fallback;
}

/**
 * Entry point in the Cloudflare Worker for `/relay/x/moodle-browser/*`.
 * Enforces same-origin, delegates session creation, pre-warming & queue coordination to the
 * singleton `MoodlePoolCoordinator` DO, and routes active WebSockets to the assigned
 * container-backed `MoodleBrowserWorker` DO.
 */
export async function handleMoodleBrowserWorker(
	request: Request,
	env: WorkerEnv,
	ctx?: CfExecutionContext
): Promise<Response> {
	const site = request.headers.get('sec-fetch-site');
	if (site !== null && site !== 'same-origin') {
		return Response.json(
			{ error: 'cross_site', message: 'Only the app may start a remote sign-in session' },
			{ status: 403 }
		);
	}
	if (!env.MOODLE_POOL || !env.MOODLE_BROWSER) {
		return Response.json(
			{
				error: 'browser_unavailable',
				message: 'Remote browser container bindings are not configured on this worker'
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

	if (url.pathname === MOODLE_BROWSER_PREWARM_PATH) {
		if (request.method !== 'POST') {
			return Response.json({ error: 'method_not_allowed' }, { status: 405 });
		}
		const wakePromise = coordinator
			.fetch(new Request('https://pool.internal/prewarm', { method: 'POST' }))
			.catch(() => {});
		if (ctx) {
			ctx.waitUntil(wakePromise);
		} else {
			await wakePromise;
		}
		return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
	}

	if (url.pathname === MOODLE_BROWSER_SESSION_PATH) {
		if (request.method !== 'POST') {
			return Response.json({ error: 'method_not_allowed' }, { status: 405 });
		}
		return coordinator.fetch(request);
	}

	if (url.pathname === MOODLE_BROWSER_WS_PATH) {
		const ticket = url.searchParams.get('ticket') ?? '';
		if (!ticket) return new Response('Missing ticket', { status: 400 });

		// Ask coordinator whether this ticket already has a container assigned or must wait in queue.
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

		// Route directly to the assigned pooled container-backed BrowserWorker DO.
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
 * Singleton Durable Object managing best-fit container pooling (default 215 `standard-2`
 * containers × 48 isolated contexts = 10,320 simultaneous logins), proactive pre-warming, FIFO
 * queuing, IP rate limiting, and optional Cloudflare Turnstile verification.
 */
export class MoodlePoolCoordinator {
	readonly #state: CfDurableObjectState;
	readonly #env: WorkerEnv;
	readonly #pool: BrowserPoolState;
	readonly #queuedSockets = new Map<string, CfWebSocket>();
	readonly #lastWakeAt = new Map<string, number>();

	constructor(state: CfDurableObjectState, env: WorkerEnv) {
		this.#state = state;
		this.#env = env;
		this.#pool = new BrowserPoolState({
			maxBrowsers: parsePositiveInt(env.MOODLE_MAX_BROWSERS, 215),
			maxContextsPerBrowser: parsePositiveInt(env.MOODLE_MAX_CONTEXTS_PER_BROWSER, 48)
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

		if (url.pathname === '/prewarm' && request.method === 'POST') {
			this.#wakeBrowser(this.#pool.peekWarmTarget(), false);
			return new Response(null, { status: 204 });
		}

		if (url.pathname === '/release' && request.method === 'POST') {
			const { ticket, browserClosed } = (await request.json().catch(() => ({}))) as {
				ticket?: string;
				browserClosed?: string;
			};
			if (browserClosed) {
				this.#pool.removeBrowser(browserClosed);
				this.#lastWakeAt.delete(browserClosed);
			}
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
			const token = typeof body.turnstileToken === 'string' ? body.turnstileToken.trim() : '';
			if (!token) {
				// Start booting the target container while the user completes Turnstile verification.
				this.#wakeBrowser(this.#pool.peekWarmTarget(), false);
				return Response.json(
					{
						error: 'turnstile_required',
						turnstileSiteKey: this.#env.TURNSTILE_SITE_KEY,
						message: 'Verification required.'
					},
					{ status: 403, headers: { 'cache-control': 'no-store' } }
				);
			}
			const ok = await verifyTurnstile(this.#env.TURNSTILE_SECRET, token, ip);
			if (!ok) {
				return Response.json(
					{
						error: 'turnstile_failed',
						turnstileSiteKey: this.#env.TURNSTILE_SITE_KEY,
						message: 'Verification failed. Please try again.'
					},
					{ status: 403, headers: { 'cache-control': 'no-store' } }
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

		// Kick off container cold-boot immediately so it overlaps with the client's WS upgrade.
		if (outcome.ticket.browserId !== null) {
			this.#wakeBrowser(outcome.ticket.browserId, true);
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
		server.binaryType = 'arraybuffer';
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
			if (ticket.browserId !== null) {
				this.#wakeBrowser(ticket.browserId, true);
			}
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

	#wakeBrowser(browserId: string | null, force: boolean): void {
		if (!browserId || !this.#env.MOODLE_BROWSER) return;
		const now = Date.now();
		if (!force && now - (this.#lastWakeAt.get(browserId) ?? 0) < PREWARM_DEBOUNCE_MS) {
			return;
		}
		this.#lastWakeAt.set(browserId, now);
		const stub = this.#env.MOODLE_BROWSER.get(this.#env.MOODLE_BROWSER.idFromName(browserId));
		this.#state.waitUntil(
			stub
				.fetch(
					new Request(`https://worker.internal/wake?browserId=${encodeURIComponent(browserId)}`, {
						method: 'POST'
					})
				)
				.catch(() => {})
		);
	}
}

/**
 * Container-backed Durable Object managing ONE Cloudflare Container running headless Chromium and
 * `MoodleRemoteSession` (port 8080).
 *
 * - Coalesces cold starts across all concurrent sessions assigned to this container.
 * - Accepts non-blocking `POST /wake` pre-warm hints so the container boots while the user reads
 *   the E-learning step, solves Turnstile, or opens the remote sign-in tab.
 * - Bridges client WebSockets bidirectionally to the container's `/session` endpoint (so heavy
 *   DOM mirroring, CDP >1 MiB stylesheet fetches, and asset streaming stay inside the container's
 *   6 GiB RAM while keeping every outbound frame < 900 KB).
 * - Scales cleanly to $0/hr via a Durable Object Alarm `MOODLE_IDLE_BROWSER_CLOSE_MS` (default 60s)
 *   after the last active user disconnects (or if a pre-warmed container goes unused).
 */
export class MoodleBrowserWorker {
	readonly #state: CfDurableObjectState;
	readonly #env: WorkerEnv;
	readonly #idleCloseMs: number;
	readonly #sessionTtlMs: number;
	readonly #containerInactivityMs: number;

	#starting: Promise<CfContainer> | undefined;
	#monitoring = false;
	#browserId: string | undefined;
	#activeSessions = 0;

	constructor(state: CfDurableObjectState, env: WorkerEnv) {
		this.#state = state;
		this.#env = env;
		this.#idleCloseMs = parsePositiveInt(env.MOODLE_IDLE_BROWSER_CLOSE_MS, 60_000);
		this.#sessionTtlMs = parsePositiveInt(env.MOODLE_SESSION_TTL_MS, 240_000);
		// Safety net if DO restarts while container is running without an alarm firing.
		this.#containerInactivityMs = Math.max(this.#idleCloseMs + 60_000, 120_000);

		const container = state.container;
		if (container?.running && typeof container.setInactivityTimeout === 'function') {
			const applyTimeout = () =>
				container.setInactivityTimeout!(this.#containerInactivityMs).catch(() => {});
			if (typeof state.blockConcurrencyWhile === 'function') {
				void state.blockConcurrencyWhile(applyTimeout);
			} else {
				void applyTimeout();
			}
		}
	}

	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);
		if (url.pathname === '/wake' && request.method === 'POST') {
			return this.#handleWake(url);
		}

		if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
			return new Response('Expected WebSocket upgrade', { status: 426 });
		}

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
		server.binaryType = 'arraybuffer';
		server.accept();

		this.#activeSessions++;
		await this.#state.storage.deleteAlarm().catch(() => {});

		this.#state.waitUntil(this.#bridgeSession(server, ticket, viewport, mode));

		return new Response(null, { status: 101, webSocket: client } as ResponseInit);
	}

	/** Scales the companion Cloudflare Container cleanly to zero once idle for `idleCloseMs`. */
	async alarm(): Promise<void> {
		if (this.#activeSessions > 0) return;
		await this.#shutdownContainer();
	}

	/**
	 * Non-blocking container pre-warm triggered before the WebSocket connects. Starts the
	 * companion container if stopped and schedules the idle alarm so unused wakes still scale to $0.
	 */
	async #handleWake(url: URL): Promise<Response> {
		const browserId = url.searchParams.get('browserId');
		if (browserId) this.#browserId = browserId;

		const container = this.#state.container;
		if (!container) return new Response('ok');

		const wasRunning = container.running;
		if (!wasRunning) {
			container.start({
				enableInternet: true,
				env: {
					SESSION_TTL_MS: String(this.#sessionTtlMs)
				}
			});
			this.#observeContainerExit(container);
			if (typeof container.setInactivityTimeout === 'function') {
				this.#state.waitUntil(
					container.setInactivityTimeout(this.#containerInactivityMs).catch(() => {})
				);
			}
		} else {
			// Container is already up (a prior user may have claimed its initial standby tab);
			// ask it to ensure one pre-navigated elearning.unimib.it standby context is ready.
			this.#state.waitUntil(
				container
					.getTcpPort(CONTAINER_PORT)
					.fetch(new Request('http://container/prewarm', { method: 'POST' }))
					.then((res) => res.body?.cancel().catch(() => {}))
					.catch(() => {})
			);
		}
		// Keep a pre-warmed idle container alive while the user progresses through onboarding,
		// while still scaling back to $0 once idle for `idleCloseMs`.
		if (this.#activeSessions === 0) {
			await this.#state.storage.setAlarm(Date.now() + this.#idleCloseMs).catch(() => {});
		}
		return new Response('ok');
	}

	async #bridgeSession(
		clientWs: CfWebSocket,
		ticket: string,
		viewport: ViewportSpec,
		mode: MoodleLoginMode
	): Promise<void> {
		let released = false;
		let clientClosed = clientWs.readyState !== 1;
		let containerWs: CfWebSocket | null = null;
		const preConnectQueue: Array<string | ArrayBuffer | ArrayBufferView> = [];

		const release = () => {
			if (released) return;
			released = true;
			preConnectQueue.length = 0;
			this.#activeSessions = Math.max(0, this.#activeSessions - 1);
			if (this.#activeSessions === 0) {
				void this.#state.storage.setAlarm(Date.now() + this.#idleCloseMs);
			}
			void this.#notifyCoordinatorRelease(ticket);
		};

		const closePair = (code = 1000, reason = 'closed') => {
			try {
				if (containerWs && containerWs.readyState === 1) containerWs.close(code, reason);
			} catch {
				// Ignore closing socket.
			}
			try {
				if (clientWs.readyState === 1) clientWs.close(code, reason);
			} catch {
				// Ignore closing socket.
			}
			release();
		};

		const sendToClient = (payload: string | ArrayBuffer | ArrayBufferView) => {
			if (clientWs.readyState !== 1) return;
			try {
				clientWs.send(payload);
			} catch {
				closePair(1011, 'client_send_failed');
			}
		};

		const sendToContainer = (payload: string | ArrayBuffer | ArrayBufferView) => {
			if (!containerWs) {
				if (preConnectQueue.length < 16) preConnectQueue.push(payload);
				return;
			}
			if (containerWs.readyState !== 1) return;
			try {
				containerWs.send(payload);
			} catch {
				closePair(1011, 'upstream_send_failed');
			}
		};

		const dispatchFrame = (
			data: unknown,
			deliver: (payload: string | ArrayBuffer | ArrayBufferView) => void
		) => {
			if (typeof data === 'string' || data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
				deliver(data);
				return;
			}
			// Cloudflare Workers compatibility_date >= 2026-03-17 defaults WebSocket binary frames to Blob.
			if (typeof Blob !== 'undefined' && data instanceof Blob) {
				void data
					.arrayBuffer()
					.then((buf) => deliver(buf))
					.catch(() => {});
			}
		};

		clientWs.addEventListener('message', (ev) => {
			dispatchFrame(ev.data, sendToContainer);
		});

		clientWs.addEventListener('close', () => {
			clientClosed = true;
			closePair(1000, 'client_closed');
		});
		clientWs.addEventListener('error', () => {
			clientClosed = true;
			closePair(1011, 'client_error');
		});

		if (clientClosed) {
			release();
			return;
		}

		// Notify client immediately so it shows the starting state during container cold boot.
		try {
			clientWs.send(JSON.stringify({ type: 'status', phase: 'starting' }));
		} catch {
			release();
			return;
		}

		try {
			const container = await this.#ensureContainerReady();
			if (clientClosed || clientWs.readyState !== 1) {
				release();
				return;
			}

			const sessionUrl = new URL('http://container/session');
			sessionUrl.searchParams.set('w', String(viewport.width));
			sessionUrl.searchParams.set('h', String(viewport.height));
			sessionUrl.searchParams.set('dpr', String(viewport.dpr));
			sessionUrl.searchParams.set('mode', mode);

			const upstreamRes = await container
				.getTcpPort(CONTAINER_PORT)
				.fetch(new Request(sessionUrl.toString(), { headers: { Upgrade: 'websocket' } }));

			if (!upstreamRes.webSocket) {
				await upstreamRes.body?.cancel().catch(() => {});
				throw new Error(`Remote browser container rejected WebSocket (${upstreamRes.status})`);
			}

			containerWs = upstreamRes.webSocket;
			// Explicitly opt into ArrayBuffer frames (Cloudflare compatibility_date >= 2026-03-17
			// otherwise delivers binary asset frames as Blob).
			containerWs.binaryType = 'arraybuffer';
			containerWs.accept();

			if (clientClosed || clientWs.readyState !== 1) {
				closePair(1000, 'client_closed');
				return;
			}

			for (const queued of preConnectQueue.splice(0)) {
				if (containerWs.readyState === 1) containerWs.send(queued);
			}

			containerWs.addEventListener('message', (ev) => {
				if (clientWs.readyState !== 1) return;
				dispatchFrame(ev.data, sendToClient);
			});

			containerWs.addEventListener('close', (ev) => {
				const code =
					typeof ev?.code === 'number' && ev.code >= 1000 && ev.code < 5000 ? ev.code : 1000;
				closePair(code, ev?.reason ?? 'upstream_closed');
			});

			containerWs.addEventListener('error', () => {
				closePair(1011, 'upstream_error');
			});
		} catch (err) {
			if (!clientClosed && clientWs.readyState === 1) {
				try {
					clientWs.send(
						JSON.stringify({
							type: 'error',
							code: 'browser_unavailable',
							message:
								err instanceof Error ? err.message : 'Unable to start remote browser container.'
						})
					);
				} catch {
					// Ignore.
				}
			}
			closePair(1011, 'container_error');
		}
	}

	async #ensureContainerReady(): Promise<CfContainer> {
		const container = this.#state.container;
		if (!container) {
			throw new Error('Cloudflare Container binding is not enabled on MoodleBrowserWorker.');
		}
		this.#starting ??= this.#startAndWaitForHealth(container).finally(() => {
			this.#starting = undefined;
		});
		return this.#starting;
	}

	async #startAndWaitForHealth(container: CfContainer): Promise<CfContainer> {
		if (!container.running) {
			container.start({
				enableInternet: true,
				env: {
					SESSION_TTL_MS: String(this.#sessionTtlMs)
				}
			});
			this.#observeContainerExit(container);
		}
		if (typeof container.setInactivityTimeout === 'function') {
			await container.setInactivityTimeout(this.#containerInactivityMs).catch(() => {});
		}

		const port = container.getTcpPort(CONTAINER_PORT);
		let lastError: unknown;
		for (let attempt = 0; attempt < HEALTH_POLL_MAX_ATTEMPTS; attempt++) {
			if (this.#activeSessions <= 0) {
				throw new Error('All clients disconnected while remote browser container was starting.');
			}
			try {
				const res = await port.fetch('http://container/health');
				await res.body?.cancel().catch(() => {});
				if (res.ok) return container;
				lastError = new Error(`Container health check returned HTTP ${res.status}`);
			} catch (err) {
				lastError = err;
			}
			const intervalMs =
				attempt < HEALTH_POLL_FAST_ATTEMPTS
					? HEALTH_POLL_FAST_INTERVAL_MS
					: HEALTH_POLL_SLOW_INTERVAL_MS;
			await new Promise((resolve) => setTimeout(resolve, intervalMs));
		}
		throw new Error('Remote browser container did not become ready in time.', { cause: lastError });
	}

	#observeContainerExit(container: CfContainer): void {
		if (this.#monitoring) return;
		this.#monitoring = true;
		this.#state.waitUntil(
			container
				.monitor()
				.catch(() => {})
				.finally(() => {
					this.#monitoring = false;
					if (this.#activeSessions === 0 && this.#browserId) {
						void this.#notifyCoordinatorRelease(undefined, this.#browserId);
					}
				})
		);
	}

	async #shutdownContainer(): Promise<void> {
		const container = this.#state.container;
		if (container?.running) {
			await container.destroy().catch(() => {});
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
