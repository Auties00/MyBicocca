import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve as resolvePath } from 'node:path';
import type { Duplex } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { CdpMux, type CdpSocket } from '../src/browser/cdp.ts';
import { clampViewport, normalizeLoginMode } from '../src/browser/protocol.ts';
import { MoodleRemoteSession, type ClientSocket } from '../src/browser/sessionController.ts';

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
	WebSocket: new (url: string, opts?: { maxPayload?: number }) => NodeWsLike;
	WebSocketServer: new (opts: { noServer: true; maxPayload?: number }) => {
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

export function findChromeExecutable(): string | undefined {
	const candidates = [
		process.env.CHROME_PATH,
		'/headless-shell/headless-shell',
		'/opt/chrome-headless-shell/chrome-headless-shell',
		'/usr/bin/chromium',
		'/usr/bin/chromium-browser',
		'/usr/bin/google-chrome',
		'/usr/bin/google-chrome-stable',
		'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
		'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
		process.env.LOCALAPPDATA
			? `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`
			: undefined,
		'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
	];
	return candidates.find((p): p is string => typeof p === 'string' && existsSync(p));
}

interface ChromeInstance {
	readonly id: number;
	readonly proc: ChildProcess;
	readonly cdp: CdpMux;
	readonly userDataDir: string;
	activeSessions: number;
	standbySessions: number;
	idleTimer: ReturnType<typeof setTimeout> | undefined;
}

const DEFAULT_MAX_CONTEXTS_PER_CHROME = 24;
const DEFAULT_MAX_CHROMES = 3;
const EXTRA_CHROME_IDLE_MS = 15_000;
const STANDBY_MIN_INTERVAL_MS = 2_000;
const DEFAULT_STANDBY_VIEWPORT = { width: 420, height: 740, dpr: 2 } as const;

interface ChromeLease {
	readonly instance: ChromeInstance;
	promoteToActive: () => void;
	release: () => void;
}

/**
 * In-container Chromium manager hosting up to `maxContextsPerChrome` isolated `BrowserContext`s
 * per Chromium process (best-fit bin-packed across up to `maxChromes` processes inside a single
 * Cloudflare Container instance).
 */
class LocalChromiumPool {
	readonly #wsMod: WsModule;
	readonly #maxContextsPerChrome: number;
	readonly #maxChromes: number;
	readonly #instances: ChromeInstance[] = [];
	#launching: Promise<ChromeInstance> | undefined;
	#nextId = 1;
	#shuttingDown = false;

	constructor(wsMod: WsModule, maxContextsPerChrome: number, maxChromes: number) {
		this.#wsMod = wsMod;
		this.#maxContextsPerChrome = maxContextsPerChrome;
		this.#maxChromes = maxChromes;
	}

	stats(): { browsers: number; activeSessions: number; standbySessions: number } {
		let activeSessions = 0;
		let standbySessions = 0;
		for (const inst of this.#instances) {
			activeSessions += inst.activeSessions;
			standbySessions += inst.standbySessions;
		}
		return { browsers: this.#instances.length, activeSessions, standbySessions };
	}

	/** Pre-warms a single Chromium instance on startup so the first user connects without extra wait. */
	prewarm(): void {
		if (this.#shuttingDown || this.#instances.length > 0 || this.#launching) return;
		void this.#spawnOnce().catch(() => {
			// Will retry with full error propagation on the first incoming session.
		});
	}

	async acquire(asStandby = false): Promise<ChromeLease> {
		if (this.#shuttingDown) throw new Error('Container is shutting down.');

		// Best-fit bin packing: pick the fullest live Chromium with remaining capacity.
		let best: ChromeInstance | undefined;
		for (const inst of this.#instances) {
			if (inst.cdp.closed) continue;
			const load = inst.activeSessions + inst.standbySessions;
			const bestLoad = best ? best.activeSessions + best.standbySessions : -1;
			if (load < this.#maxContextsPerChrome && load > bestLoad) {
				best = inst;
			}
		}

		if (!best) {
			if (this.#instances.length < this.#maxChromes) {
				best = await this.#spawnOnce();
			} else {
				// Over soft limit: fall back to the least-loaded live instance rather than rejecting.
				best = this.#instances
					.filter((i) => !i.cdp.closed)
					.sort(
						(a, b) => a.activeSessions + a.standbySessions - (b.activeSessions + b.standbySessions)
					)[0];
				if (!best) best = await this.#spawnOnce();
			}
		}

		if (best.idleTimer) {
			clearTimeout(best.idleTimer);
			best.idleTimer = undefined;
		}

		let isStandby = asStandby;
		if (isStandby) {
			best.standbySessions++;
		} else {
			best.activeSessions++;
		}

		let released = false;
		const inst = best;
		return {
			instance: inst,
			promoteToActive: () => {
				if (released || !isStandby) return;
				isStandby = false;
				inst.standbySessions = Math.max(0, inst.standbySessions - 1);
				inst.activeSessions++;
			},
			release: () => {
				if (released) return;
				released = true;
				if (isStandby) {
					inst.standbySessions = Math.max(0, inst.standbySessions - 1);
				} else {
					inst.activeSessions = Math.max(0, inst.activeSessions - 1);
				}
				// Reclaim extra burst Chromium processes once idle; keep 1 warm while container lives.
				if (inst.activeSessions === 0 && inst.standbySessions === 0 && this.#instances.length > 1) {
					inst.idleTimer = setTimeout(() => {
						if (
							inst.activeSessions === 0 &&
							inst.standbySessions === 0 &&
							this.#instances.length > 1
						) {
							this.#teardownInstance(inst);
						}
					}, EXTRA_CHROME_IDLE_MS);
				}
			}
		};
	}

	async shutdown(): Promise<void> {
		this.#shuttingDown = true;
		const all = [...this.#instances];
		this.#instances.length = 0;
		for (const inst of all) {
			this.#teardownInstance(inst);
		}
	}

	async #spawnOnce(): Promise<ChromeInstance> {
		this.#launching ??= this.#spawnChromium().finally(() => {
			this.#launching = undefined;
		});
		return this.#launching;
	}

	async #spawnChromium(): Promise<ChromeInstance> {
		const exe = findChromeExecutable();
		if (!exe) {
			throw new Error('No Chromium executable found (set CHROME_PATH or install chromium).');
		}

		const userDataDir = mkdtempSync(join(tmpdir(), 'mb-chrome-'));
		const isHeadlessShell = /headless[-_]shell/i.test(exe);
		const args = [
			...(isHeadlessShell ? [] : ['--headless=new']),
			'--no-sandbox',
			'--disable-setuid-sandbox',
			'--disable-dev-shm-usage',
			'--disable-gpu',
			'--disable-software-rasterizer',
			'--no-first-run',
			'--no-default-browser-check',
			'--disable-background-networking',
			'--disable-background-timer-throttling',
			'--disable-backgrounding-occluded-windows',
			'--disable-breakpad',
			'--disable-component-update',
			'--disable-crash-reporter',
			'--disable-default-apps',
			'--disable-domain-reliability',
			'--disable-extensions',
			'--disable-features=Translate,BackForwardCache,AcceptCHFrame,MediaRouter,OptimizationHints,AudioServiceOutOfProcess',
			'--disable-hang-monitor',
			'--disable-ipc-flooding-protection',
			'--disable-renderer-backgrounding',
			'--disable-sync',
			'--metrics-recording-only',
			'--mute-audio',
			'--password-store=basic',
			'--use-mock-keychain',
			'--remote-debugging-address=127.0.0.1',
			'--remote-debugging-port=0',
			`--user-data-dir=${userDataDir}`,
			'about:blank'
		];

		const proc = spawn(exe, args, { stdio: ['ignore', 'ignore', 'pipe'] });
		let wsUrl: string;
		try {
			wsUrl = await new Promise<string>((resolve, reject) => {
				let stderrBuf = '';
				const timer = setTimeout(() => {
					reject(
						new Error(`Timed out waiting for Chromium DevTools endpoint (${stderrBuf.slice(-300)})`)
					);
				}, 15_000);

				proc.stderr?.on('data', (chunk: Buffer) => {
					stderrBuf += chunk.toString();
					const match = /DevTools listening on (ws:\/\/[^\s]+)/.exec(stderrBuf);
					if (match) {
						clearTimeout(timer);
						resolve(match[1]);
					}
				});
				proc.once('error', (err) => {
					clearTimeout(timer);
					reject(err);
				});
				proc.once('exit', (code) => {
					clearTimeout(timer);
					reject(
						new Error(`Chromium exited prematurely with code ${code}: ${stderrBuf.slice(-300)}`)
					);
				});
			});
		} catch (err) {
			try {
				proc.kill('SIGKILL');
			} catch {
				// Ignore.
			}
			this.#cleanupDir(userDataDir);
			throw err;
		}

		// Localhost CDP frames can exceed 1 MiB (e.g. Moodle's 1.87 MB `styles.php` from CSS.getStyleSheetText).
		const rawWs = new this.#wsMod.WebSocket(wsUrl, { maxPayload: 16 * 1024 * 1024 });
		await new Promise<void>((resolve, reject) => {
			rawWs.on('open', resolve);
			rawWs.on('error', reject);
		});

		const cdp = new CdpMux(adaptNodeWs(rawWs));
		const instance: ChromeInstance = {
			id: this.#nextId++,
			proc,
			cdp,
			userDataDir,
			activeSessions: 0,
			standbySessions: 0,
			idleTimer: undefined
		};

		const remove = () => {
			const idx = this.#instances.indexOf(instance);
			if (idx !== -1) this.#instances.splice(idx, 1);
			if (instance.idleTimer) {
				clearTimeout(instance.idleTimer);
				instance.idleTimer = undefined;
			}
			this.#cleanupDir(userDataDir);
		};

		cdp.onClose(remove);
		proc.once('exit', () => {
			if (!cdp.closed) cdp.close();
			remove();
		});

		this.#instances.push(instance);
		return instance;
	}

	#teardownInstance(inst: ChromeInstance): void {
		if (inst.idleTimer) {
			clearTimeout(inst.idleTimer);
			inst.idleTimer = undefined;
		}
		const idx = this.#instances.indexOf(inst);
		if (idx !== -1) this.#instances.splice(idx, 1);
		try {
			if (!inst.cdp.closed) inst.cdp.close();
		} catch {
			// Ignore.
		}
		try {
			inst.proc.kill('SIGTERM');
		} catch {
			// Ignore.
		}
		this.#cleanupDir(inst.userDataDir);
	}

	#cleanupDir(dir: string): void {
		try {
			rmSync(dir, { recursive: true, force: true });
		} catch {
			// Ignore locked temp files while process exits.
		}
	}
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
	const n = Number(raw);
	return Number.isInteger(n) && n > 0 ? n : fallback;
}

export interface ContainerServerOptions {
	port?: number;
	host?: string;
	maxContextsPerChrome?: number;
	maxChromes?: number;
	sessionTtlMs?: number;
	prewarm?: boolean;
}

/**
 * Starts the HTTP + WebSocket remote-browser container server (port 8080 by default).
 * - `GET /health` reports container readiness for Cloudflare Durable Object `getTcpPort(8080)`.
 * - `WS /session?w=...&h=...&dpr=...&mode=...` launches an isolated `BrowserContext` inside local
 *   headless Chromium and runs `MoodleRemoteSession` (PhantomStream DOM mirroring).
 */
export function createContainerServer(options: ContainerServerOptions = {}): {
	server: Server;
	pool: LocalChromiumPool;
	close: () => Promise<void>;
} {
	const wsMod = require('ws') as WsModule;
	const wss = new wsMod.WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
	const maxContextsPerChrome =
		options.maxContextsPerChrome ??
		parsePositiveInt(process.env.MAX_CONTEXTS_PER_CHROME, DEFAULT_MAX_CONTEXTS_PER_CHROME);
	const maxChromes =
		options.maxChromes ?? parsePositiveInt(process.env.MAX_CHROMES, DEFAULT_MAX_CHROMES);
	const sessionTtlMs =
		options.sessionTtlMs ?? parsePositiveInt(process.env.SESSION_TTL_MS, 240_000);

	const pool = new LocalChromiumPool(wsMod, maxContextsPerChrome, maxChromes);

	// Single exclusively-claimable pre-navigated standby session per container so users clicking
	// "Sign in with UniMiB" attach directly to an already-loaded elearning.unimib.it tab.
	let standby: { session: MoodleRemoteSession; lease: ChromeLease } | null = null;
	let standbyWarming = false;
	let lastStandbyStartedAt = 0;
	let closing = false;

	const ensureStandby = (): void => {
		if (closing || standbyWarming) return;
		if (standby && !standby.session.closed && !standby.session.claimed) return;
		const now = Date.now();
		if (now - lastStandbyStartedAt < STANDBY_MIN_INTERVAL_MS) return;
		standbyWarming = true;
		lastStandbyStartedAt = now;

		void (async () => {
			let lease: ChromeLease | undefined;
			try {
				lease = await pool.acquire(true);
				if (closing || (standby && !standby.session.closed && !standby.session.claimed)) {
					lease.release();
					return;
				}
				const entryLease = lease;
				let entryRef: { session: MoodleRemoteSession; lease: ChromeLease } | null = null;
				const session = new MoodleRemoteSession({
					cdp: entryLease.instance.cdp,
					viewport: DEFAULT_STANDBY_VIEWPORT,
					mode: 'unimib',
					sessionTtlMs,
					onClosed: () => {
						if (standby === entryRef) standby = null;
						entryLease.release();
					}
				});
				entryRef = { session, lease: entryLease };
				standby = entryRef;
				void session.start();
			} catch {
				lease?.release();
			} finally {
				standbyWarming = false;
			}
		})();
	};

	const server = createServer((req: IncomingMessage, res: ServerResponse) => {
		const url = new URL(req.url ?? '/', 'http://container');
		if (url.pathname === '/health') {
			const stats = pool.stats();
			res.statusCode = 200;
			res.setHeader('content-type', 'application/json');
			res.setHeader('cache-control', 'no-store');
			res.end(JSON.stringify({ ok: true, ...stats }));
			return;
		}
		if (url.pathname === '/prewarm' && req.method === 'POST') {
			ensureStandby();
			res.statusCode = 204;
			res.setHeader('cache-control', 'no-store');
			res.end();
			return;
		}
		res.statusCode = 404;
		res.setHeader('content-type', 'text/plain');
		res.end('Not found');
	});

	server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
		const url = new URL(req.url ?? '/', 'http://container');
		if (url.pathname !== '/session' && url.pathname !== '/relay/x/moodle-browser/ws') {
			socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
			socket.destroy();
			return;
		}

		const viewport = clampViewport({
			width: Number(url.searchParams.get('w')),
			height: Number(url.searchParams.get('h')),
			dpr: Number(url.searchParams.get('dpr'))
		});
		const mode = normalizeLoginMode(url.searchParams.get('mode'));

		wss.handleUpgrade(req, socket, head, (ws) => {
			let clientClosed = ws.readyState !== 1;
			let sessionStarted = false;
			ws.on('close', () => {
				clientClosed = true;
			});

			void (async () => {
				// Fast path: exclusively claim the pre-navigated standby session if available.
				if (mode === 'unimib' && standby && !standby.session.closed && !standby.session.claimed) {
					const claimed = standby;
					standby = null;
					claimed.lease.promoteToActive();
					if (!clientClosed && claimed.session.attachClient(adaptNodeWs(ws), viewport)) {
						return;
					}
					void claimed.session.dispose();
					if (clientClosed || ws.readyState !== 1) return;
				}

				let lease: ChromeLease | undefined;
				try {
					lease = await pool.acquire(false);
					if (clientClosed || ws.readyState !== 1) {
						lease.release();
						return;
					}
					sessionStarted = true;
					const session = new MoodleRemoteSession({
						cdp: lease.instance.cdp,
						client: adaptNodeWs(ws),
						viewport,
						mode,
						sessionTtlMs,
						onClosed: () => lease?.release()
					});
					await session.start();
				} catch (err) {
					if (!sessionStarted) lease?.release();
					if (!clientClosed && ws.readyState === 1) {
						try {
							ws.send(
								JSON.stringify({
									type: 'error',
									code: 'browser_unavailable',
									message:
										err instanceof Error ? err.message : 'Unable to start remote Chromium session.'
								})
							);
							ws.close(1011, 'browser_error');
						} catch {
							// Ignore closing socket.
						}
					}
				}
			})();
		});
	});

	if (options.prewarm !== false) {
		ensureStandby();
	}

	const close = async (): Promise<void> => {
		closing = true;
		if (standby) {
			const s = standby;
			standby = null;
			await s.session.dispose().catch(() => {});
		}
		await pool.shutdown();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	};

	return { server, pool, close };
}

const isMain =
	process.argv[1] !== undefined &&
	pathToFileURL(resolvePath(process.argv[1])).href === import.meta.url;

if (isMain) {
	const port = parsePositiveInt(process.env.PORT, 8080);
	const host = process.env.HOST ?? '0.0.0.0';
	const { server, close } = createContainerServer({ port, host, prewarm: true });

	server.listen(port, host, () => {
		console.log(`[moodle-browser-container] listening on http://${host}:${port}`);
	});

	const onSignal = () => {
		void close().finally(() => process.exit(0));
	};
	process.on('SIGTERM', onSignal);
	process.on('SIGINT', onSignal);
}
