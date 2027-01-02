import type { MoodleLoginMode, ViewportSpec } from './protocol.ts';

export interface PoolConfig {
	/** Hard cap on concurrent Cloudflare Container instances (default 215 `standard-2` containers). */
	maxBrowsers: number;
	/** Isolated `BrowserContext`s per container instance (default 48 -> 10,320 simultaneous logins). */
	maxContextsPerBrowser: number;
	/** Max queued tickets waiting for a slot before returning `pool_full`. */
	maxQueueSize: number;
	/** Sliding-window IP rate limit: max session starts per window. */
	rateLimitPerIp: number;
	rateLimitWindowMs: number;
	/** Time-to-live for an unredeemed slot ticket before it is automatically reclaimed. */
	ticketTtlMs: number;
}

export const DEFAULT_POOL_CONFIG: PoolConfig = {
	maxBrowsers: 215,
	maxContextsPerBrowser: 48,
	maxQueueSize: 2000,
	rateLimitPerIp: 30,
	rateLimitWindowMs: 10 * 60_000,
	ticketTtlMs: 30_000
};

export interface BrowserSlotInfo {
	browserId: string;
	activeContexts: number;
}

export interface IssuedTicket {
	ticket: string;
	browserId: string | null;
	viewport: ViewportSpec;
	mode: MoodleLoginMode;
	createdAt: number;
	redeemed: boolean;
}

export type AcquireOutcome =
	| {
			ok: true;
			ticket: IssuedTicket;
			queuePosition: number;
			estimatedWaitSec: number;
	  }
	| {
			ok: false;
			reason: 'rate_limited' | 'pool_full';
	  };

/**
 * Pure state machine for best-fit bin-packed Chromium pooling + FIFO queue + IP rate limiting.
 *
 * Best-fit bin packing routes new users to the **fullest non-full warm browser** so lightly loaded
 * browsers drain to 0 contexts and shut down quickly — minimizing both peak concurrent browsers and
 * total billed browser-hours.
 */
export class BrowserPoolState {
	readonly #config: PoolConfig;
	readonly #browsers = new Map<string, number>();
	readonly #tickets = new Map<string, IssuedTicket>();
	readonly #queue: string[] = [];
	readonly #ipHits = new Map<string, number[]>();

	constructor(config: Partial<PoolConfig> = {}) {
		this.#config = { ...DEFAULT_POOL_CONFIG, ...config };
	}

	get config(): PoolConfig {
		return this.#config;
	}

	activeBrowsers(): BrowserSlotInfo[] {
		return [...this.#browsers.entries()].map(([browserId, activeContexts]) => ({
			browserId,
			activeContexts
		}));
	}

	queueLength(): number {
		return this.#queue.length;
	}

	/** Reclaims unredeemed expired tickets so abandoned tabs never leak slots. */
	pruneExpired(now: number): string[] {
		const freedBrowsers: string[] = [];
		for (const [id, ticket] of this.#tickets) {
			if (!ticket.redeemed && now - ticket.createdAt > this.#config.ticketTtlMs) {
				this.#tickets.delete(id);
				const qIdx = this.#queue.indexOf(id);
				if (qIdx !== -1) this.#queue.splice(qIdx, 1);
				if (ticket.browserId !== null) {
					this.#decrementBrowser(ticket.browserId);
					freedBrowsers.push(ticket.browserId);
				}
			}
		}
		if (freedBrowsers.length > 0) this.#promoteQueue(now);
		return freedBrowsers;
	}

	acquire(
		ip: string,
		viewport: ViewportSpec,
		mode: MoodleLoginMode,
		now: number,
		ticketId: string
	): AcquireOutcome {
		this.pruneExpired(now);

		// Per-IP sliding window rate limit
		const cutoff = now - this.#config.rateLimitWindowMs;
		const hits = (this.#ipHits.get(ip) ?? []).filter((t) => t > cutoff);
		if (hits.length >= this.#config.rateLimitPerIp) {
			this.#ipHits.set(ip, hits);
			return { ok: false, reason: 'rate_limited' };
		}
		hits.push(now);
		this.#ipHits.set(ip, hits);

		const browserId = this.#pickOrAllocateBrowser();
		if (browserId !== null) {
			const ticket: IssuedTicket = {
				ticket: ticketId,
				browserId,
				viewport,
				mode,
				createdAt: now,
				redeemed: false
			};
			this.#tickets.set(ticketId, ticket);
			return { ok: true, ticket, queuePosition: 0, estimatedWaitSec: 0 };
		}

		if (this.#queue.length >= this.#config.maxQueueSize) {
			return { ok: false, reason: 'pool_full' };
		}

		const ticket: IssuedTicket = {
			ticket: ticketId,
			browserId: null,
			viewport,
			mode,
			createdAt: now,
			redeemed: false
		};
		this.#tickets.set(ticketId, ticket);
		this.#queue.push(ticketId);
		const position = this.#queue.length;
		return {
			ok: true,
			ticket,
			queuePosition: position,
			estimatedWaitSec: this.#estimateWaitSec(position)
		};
	}

	/** Marks a ticket as redeemed when the WebSocket connects. Returns undefined if invalid/expired. */
	redeem(ticketId: string, now: number): IssuedTicket | undefined {
		this.pruneExpired(now);
		const ticket = this.#tickets.get(ticketId);
		if (!ticket || ticket.redeemed) return undefined;
		ticket.redeemed = true;
		return ticket;
	}

	/** Reads a ticket's current status (e.g. queue position or assigned browser). */
	getTicket(ticketId: string): {
		ticket: IssuedTicket;
		queuePosition: number;
		estimatedWaitSec: number;
	} | null {
		const ticket = this.#tickets.get(ticketId);
		if (!ticket) return null;
		const idx = this.#queue.indexOf(ticketId);
		const queuePosition = idx === -1 ? 0 : idx + 1;
		return {
			ticket,
			queuePosition,
			estimatedWaitSec: this.#estimateWaitSec(queuePosition)
		};
	}

	/** Releases a slot when a user finishes logging in or disconnects; promotes queued tickets. */
	release(ticketId: string, now: number): IssuedTicket[] {
		const ticket = this.#tickets.get(ticketId);
		if (!ticket) return [];
		this.#tickets.delete(ticketId);
		const qIdx = this.#queue.indexOf(ticketId);
		if (qIdx !== -1) {
			this.#queue.splice(qIdx, 1);
			return [];
		}
		if (ticket.browserId !== null) {
			this.#decrementBrowser(ticket.browserId);
		}
		return this.#promoteQueue(now);
	}

	/** Marks a browser as completely shut down (e.g. idle alarm or crash recovery). */
	removeBrowser(browserId: string): void {
		this.#browsers.delete(browserId);
	}

	/**
	 * Predicts the exact container ID the next `acquire()` will assign (fullest warm container with
	 * remaining capacity, else the lowest unused `browser-<n>` slot) without mutating pool state.
	 */
	peekWarmTarget(): string | null {
		let bestId: string | null = null;
		let bestLoad = -1;
		for (const [id, load] of this.#browsers) {
			if (load < this.#config.maxContextsPerBrowser && load > bestLoad) {
				bestId = id;
				bestLoad = load;
			}
		}
		if (bestId !== null) return bestId;
		return this.#nextFreeBrowserId();
	}

	/** Best-fit bin packing: pick the fullest warm browser with free capacity, else allocate lowest unused slot. */
	#pickOrAllocateBrowser(): string | null {
		let bestId: string | null = null;
		let bestLoad = -1;
		for (const [id, load] of this.#browsers) {
			if (load < this.#config.maxContextsPerBrowser && load > bestLoad) {
				bestId = id;
				bestLoad = load;
			}
		}
		if (bestId !== null) {
			this.#browsers.set(bestId, bestLoad + 1);
			return bestId;
		}
		const id = this.#nextFreeBrowserId();
		if (id !== null) {
			this.#browsers.set(id, 1);
			return id;
		}
		return null;
	}

	#nextFreeBrowserId(): string | null {
		if (this.#browsers.size >= this.#config.maxBrowsers) return null;
		for (let i = 1; i <= this.#config.maxBrowsers; i++) {
			const id = `browser-${i}`;
			if (!this.#browsers.has(id)) return id;
		}
		return null;
	}

	#decrementBrowser(browserId: string): void {
		const current = this.#browsers.get(browserId) ?? 0;
		if (current <= 1) {
			this.#browsers.set(browserId, 0);
		} else {
			this.#browsers.set(browserId, current - 1);
		}
	}

	#promoteQueue(now: number): IssuedTicket[] {
		const promoted: IssuedTicket[] = [];
		while (this.#queue.length > 0) {
			const browserId = this.#pickOrAllocateBrowser();
			if (browserId === null) break;
			const nextId = this.#queue.shift()!;
			const ticket = this.#tickets.get(nextId);
			if (!ticket) {
				this.#decrementBrowser(browserId);
				continue;
			}
			ticket.browserId = browserId;
			ticket.createdAt = now;
			promoted.push(ticket);
		}
		return promoted;
	}

	#estimateWaitSec(position: number): number {
		if (position <= 0) return 0;
		const totalCapacity = Math.max(
			1,
			this.#config.maxBrowsers * this.#config.maxContextsPerBrowser
		);
		// Assume ~25s average login duration per active slot.
		return Math.max(2, Math.ceil((position / totalCapacity) * 25));
	}
}
