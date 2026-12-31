/* eslint-disable svelte/prefer-svelte-reactivity -- every map is replaced whole, never changed in place */
import type { PullPage } from '@mybicocca/lab-server/protocol';
import { ApiError, pullPage } from '#lib/api.ts';
import {
	github,
	stateOf,
	UsedUp,
	type Budget,
	type GitHub,
	type Pull,
	type Run
} from './github.ts';

const MINUTE = 60_000;
/** How soon the clock asks again: later if GitHub's requests wouldn't last. */
const SOONEST_MS = 3 * MINUTE;
/** What passed, or never ran, changes only if someone starts it again. */
const KEEP_SETTLED_MS = 45 * MINUTE;
/** Checks show up only a while after a push. */
const FRESH_MS = 15 * MINUTE;
const KEEP_PAGE_MS = 5 * MINUTE;
/** Requests left for when a person asks, and for others at the same address. */
const SPARE = 15;
const STORED = 'mybicocca-admin-checks';

interface Checked {
	atMs: number;
	runs: Run[];
}

interface Page extends PullPage {
	atMs: number;
	/** What it was read for; with anything else it is out of date. */
	of: string;
}

type Stored = Pick<Storage, 'getItem' | 'setItem'>;

/** The open pull requests with their checks and previews, shared by the pages that show them. */
export class Pulls {
	list = $state.raw<Pull[]>();
	/** When the list was last read. */
	atMs = $state(0);
	looking = $state(false);
	problem = $state<string>();
	/** By commit. */
	#checks = $state.raw<ReadonlyMap<string, Checked>>(new Map());
	/** By the number of the pull request. */
	#pages = $state.raw<ReadonlyMap<number, Page>>(new Map());
	#nextMs = 0;
	#budget: Budget = { left: Infinity, untilMs: 0 };
	#reading: Promise<void> | undefined;
	readonly #github: GitHub;
	readonly #pageOf: typeof pullPage;
	readonly #store: Stored | undefined;

	constructor(from = github, pageOf = pullPage, store = kept()) {
		this.#github = from;
		this.#pageOf = pageOf;
		this.#store = store;
		try {
			const stored = JSON.parse(store?.getItem(STORED) ?? '[]') as [string, Checked][];
			this.#checks = new Map(stored);
		} catch {
			// Written by another version; it is all asked for again.
		}
	}

	/** Undefined until GitHub told. */
	runs(pull: Pull): Run[] | undefined {
		return this.#checks.get(pull.sha)?.runs;
	}

	page(pull: Pull): PullPage | undefined {
		return this.#pages.get(pull.number);
	}

	/** Reads what may have changed; `asked` for by the person rather than by the clock. */
	async look({ asked = false, pages = false } = {}): Promise<void> {
		if (asked || Date.now() >= this.#nextMs)
			await (this.#reading ??= this.#read(asked).finally(() => (this.#reading = undefined)));
		if (pages) await this.#readPages();
	}

	async #read(asked: boolean): Promise<void> {
		const now = Date.now();
		this.looking = true;
		try {
			const { pulls, budget } = await this.#github.pulls();
			this.#budget = budget;
			this.list = pulls;
			this.atMs = now;
			const due = pulls.filter((p) => this.#due(p, now, asked));
			await Promise.all(due.map((p) => this.#readRuns(p.sha)));
			this.problem = undefined;
			this.#nextMs = this.#next(now);
		} catch (e) {
			this.problem = e instanceof Error ? e.message : String(e);
			this.#nextMs = now + SOONEST_MS;
			if (!(e instanceof UsedUp)) return;
			this.#nextMs = e.untilMs;
			const time = new Date(e.untilMs).toLocaleTimeString('en-GB', { timeStyle: 'short' });
			this.problem += ` until ${time}`;
		} finally {
			this.#keep();
			this.looking = false;
		}
	}

	/** Whether its checks may be others by now: someone can approve or repeat them at any time. */
	#due(pull: Pull, now: number, asked = false): boolean {
		const known = this.#checks.get(pull.sha);
		if (!known) return true;
		const state = stateOf(known.runs);
		const settled = state === 'passed' || (state === 'none' && !asked);
		if (!settled || (state === 'none' && now - pull.updatedAtMs < FRESH_MS)) return true;
		return now - known.atMs > KEEP_SETTLED_MS;
	}

	/** So that what GitHub still answers lasts until it counts anew. */
	#next(now: number): number {
		const soon = now + SOONEST_MS;
		const each = 1 + (this.list ?? []).filter((p) => this.#due(p, soon)).length;
		const times = Math.floor((this.#budget.left - SPARE) / each);
		if (times < 1) return this.#budget.untilMs;
		return Math.max(soon, now + (this.#budget.untilMs - now) / times);
	}

	async #readRuns(sha: string): Promise<void> {
		const { runs, budget } = await this.#github.runs(sha);
		// They don't come back in the order they were sent.
		if (budget.left < this.#budget.left) this.#budget = budget;
		this.#checks = new Map([...this.#checks, [sha, { atMs: Date.now(), runs }]]);
	}

	/** They are extra: without them the pull requests are still worth showing. */
	async #readPages(): Promise<void> {
		await Promise.all(
			(this.list ?? []).map(async (pull) => {
				const { number, sha } = pull;
				const of = JSON.stringify([sha, this.runs(pull)]);
				const known = this.#pages.get(number);
				if (known?.of === of && Date.now() - known.atMs < KEEP_PAGE_MS) return;
				try {
					const page = { ...(await this.#pageOf(number, sha)), of, atMs: Date.now() };
					this.#pages = new Map([...this.#pages, [number, page]]);
				} catch (e) {
					if (!(e instanceof ApiError)) throw e;
				}
			})
		);
	}

	#keep(): void {
		if (!this.list) return;
		const open = new Set(this.list.map((p) => p.sha));
		this.#checks = new Map([...this.#checks].filter(([sha]) => open.has(sha)));
		try {
			this.#store?.setItem(STORED, JSON.stringify([...this.#checks]));
		} catch {
			// Full or not allowed: it is asked for again next time.
		}
	}
}

/** Undefined where the browser keeps nothing. */
function kept(): Stored | undefined {
	try {
		return localStorage;
	} catch {
		return undefined;
	}
}

let shared: Pulls | undefined;

/** The same for every page. */
export const openPulls = (): Pulls => (shared ??= new Pulls());

/** Looks again now and then while the page is seen, until the returned function is called. */
export function watching(pulls: Pulls, options?: { pages?: boolean }): () => void {
	const look = () => void (document.hidden || pulls.look(options));
	look();
	const timer = setInterval(look, MINUTE);
	document.addEventListener('visibilitychange', look);
	return () => {
		clearInterval(timer);
		document.removeEventListener('visibilitychange', look);
	};
}
