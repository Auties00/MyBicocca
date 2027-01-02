import { atMost } from './accountWrites.ts';
import { storageAnswered, StorageNotAnswering } from './idb.ts';
import { withLock, type Holds } from './locks.ts';
import { vault } from './vault.ts';

/** Something sent: what the page says of it, and nothing more. */
export interface Sent<D> {
	what: D;
	/** When it was sent, in epoch milliseconds; tells it from the others. */
	at: number;
	/** When what it was for is over: from then on it is forgotten. */
	until: number;
}

/** What is kept with the account. */
interface Kept<D> {
	/** Under way, or never answered. */
	open: Sent<D>[];
	/** The last one that went through, and when that was known. */
	last?: Sent<D> & { answered: number };
}

/** What is known of those sent (`#known`). */
interface Known<D> extends Kept<D> {
	reading: Promise<Kept<D> | undefined>;
	late?: Promise<Sent<D>[] | undefined>;
}

/** Not sent: one of its kind is under way, or was sent and never answered. */
export class SentAlreadyError extends Error {
	override readonly name = 'SentAlreadyError';

	constructor(
		/** Those already sent; empty where it can't be told what is under way. */
		readonly sent: readonly Sent<unknown>[],
		/** One was still under way when this was asked for: it can't be sent anyway either. */
		readonly underway: boolean
	) {
		super('One was sent already');
	}
}

/** How long storage that gives no answer may keep the student waiting, each time it is asked. */
const STORAGE_MS = 2_000;
/** And before something is sent: rather a longer wait than one sent twice with nobody told. */
const CHECK_MS = 6_000;
/** And another tab's lock: longer than one that only looks can hold it. */
const LOCK_MS = 5_000;
/** Longer than any request waits for its answer. */
const ANSWER_MS = 60_000;

/** What this tab knows itself, by the key it is kept under: all there is where storage is blocked or full. */
interface Here {
	out?: Sent<unknown>;
	/** Never answered, and not (yet) kept. */
	open: Sent<unknown>[];
	/** What became of these is known, whatever is still kept: by `at`. */
	over: Set<number>;
	/** All it sent, by `at`: the clock doesn't tell which came first when it stands still or is set back. */
	sent: Set<number>;
}
const tab = new Map<string, Here>();

const prefix = (accountId: string) => `acct/${accountId}/sent/`;

/** Forgets what this tab knows of an account that signs out; what is kept goes with the account. */
export function forgetSent(accountId: string): void {
	for (const key of tab.keys()) if (key.startsWith(prefix(accountId))) tab.delete(key);
}

/**
 * Sends what must not go out twice by mistake (a booking, an order, a payment): one of its kind per
 * account at a time, in all tabs. It is kept with the account from before it is sent until what became of
 * it is known, so that a page reloaded, closed or replaced meanwhile, and one whose answer was lost, still
 * tell the student that it may have gone through. Another is sent then only by a student who was told.
 *
 * Where storage is blocked or full it is sent all the same: only this tab knows of it then. So is it where
 * storage is too slow to say within six seconds what was sent before, and then nobody is told of that.
 */
export class SendOnce<D> {
	readonly #name: string;
	readonly #now: () => number;

	constructor(name: string, now: () => number = () => Date.now()) {
		this.#name = name;
		this.#now = now;
	}

	/**
	 * Sends `what` with `request`, though those in `told` were never answered. It counts as unanswered
	 * unless `answered` says that the result tells what became of it, or `refused` that the error does: it
	 * was refused, or never left.
	 *
	 * What `finishes` one sent before, as the confirmation of a payment, isn't held back by those never
	 * answered: it waits until none is under way, and goes. No other goes out meanwhile, as with all sent.
	 *
	 * @throws SentAlreadyError When one was under way as this was asked for, or was never answered and
	 * isn't in `told`.
	 */
	async send<T>(
		accountId: string,
		{
			what,
			until,
			told = [],
			finishes = false
		}: { what: D; until: number; told?: readonly Sent<unknown>[]; finishes?: boolean },
		request: () => Promise<T>,
		{
			answered,
			refused
		}: { answered: (result: T) => boolean; refused: (error: unknown) => boolean }
	): Promise<T> {
		const key = this.#key(accountId);
		const here = this.#here(key);
		if (here.out) throw new SentAlreadyError([here.out], true);
		let at = this.#now();
		// Not the time of one sent before, over or told of: it would count as that one.
		while (here.sent.has(at) || here.over.has(at) || told.some((known) => known.at === at)) at++;
		here.sent.add(at);
		const mark: Sent<D> = { what, at, until };
		here.out = mark;
		let mine = false;
		const run = async (holds: Holds) => {
			mine = true;
			const { open, last, reading } = await this.#known(key, CHECK_MS);
			// Asked for before the last one's answer was known: a second press of the same. A clock set back
			// since says nothing.
			if (!finishes && last && mark.at < last.answered && last.answered <= this.#now()) {
				throw new SentAlreadyError([last], true);
			}
			if (!finishes && open.some(({ at }) => !told.some((known) => known.at === at))) {
				throw new SentAlreadyError(open, false);
			}
			let stored = false;
			const writing = reading
				.then((kept) => vault.set(key, { ...kept, open: [...(kept?.open ?? []), mark] }))
				.then(() => {
					stored = true;
					here.open = here.open.filter(({ at }) => at !== mark.at);
				})
				.catch(() => undefined);
			await atMost(writing, STORAGE_MS);
			let became: 'unknown' | 'through' | 'nothing' = 'unknown';
			try {
				if (!holds()) {
					// The page was left meanwhile, and another may send by now: this one never leaves.
					became = 'nothing';
					throw new StorageNotAnswering();
				}
				const result = await request();
				if (answered(result)) became = 'through';
				return result;
			} catch (error) {
				if (became === 'unknown' && refused(error)) became = 'nothing';
				throw error;
			} finally {
				if (became === 'unknown') {
					if (!stored) here.open.push(mark);
				} else {
					here.over.add(mark.at);
					const last =
						became === 'through' ? { last: { ...mark, answered: this.#now() } } : undefined;
					// Before the lock goes, so that whoever waits for it finds it so.
					await atMost(
						writing.then(() => this.#tidy(key, last)),
						STORAGE_MS
					);
				}
			}
		};
		try {
			return await this.#locked(accountId, run, { waitMs: finishes ? ANSWER_MS : LOCK_MS });
		} catch (error) {
			if (mine || !(error instanceof StorageNotAnswering)) throw error;
			// Another tab has the lock.
			throw new SentAlreadyError((await this.#known(key)).open, true);
		} finally {
			here.out = undefined;
		}
	}

	/**
	 * Keeps `what` as one never answered: it went through, and what came of it since isn't known. Those who
	 * wait for it tell the student at once; storage may take a while.
	 */
	keep(accountId: string, { what, until }: { what: D; until: number }): Sent<D> {
		const key = this.#key(accountId);
		const here = this.#here(key);
		let at = this.#now();
		while (here.sent.has(at) || here.over.has(at)) at++;
		const mark: Sent<D> = { what, at, until };
		here.sent.add(at);
		here.open.push(mark);
		const write = async () => {
			const kept = await vault.get<Kept<D>>(key);
			// Settled meanwhile.
			if (!this.#isOpen(mark, here)) return;
			await vault.set(key, { ...kept, open: [...(kept?.open ?? []), mark] });
			here.open = here.open.filter((one) => one !== mark);
		};
		void this.#locked(accountId, () => atMost(write(), STORAGE_MS), {
			waitMs: ANSWER_MS,
			without: true
		}).catch(() => undefined);
		return mark;
	}

	/**
	 * What was sent and never answered; one still under way is waited for. So is storage that is slow to
	 * say, unless this tab knows of one itself: a page busy drawing hears of it late, and must not take
	 * that for none.
	 */
	async unanswered(accountId: string): Promise<Sent<D>[]> {
		const key = this.#key(accountId);
		for (;;) {
			const { open, late } = await this.#locked(
				accountId,
				async () => {
					const known = await this.#known(key);
					await atMost(this.#tidy(key), STORAGE_MS);
					return known;
				},
				{ waitMs: ANSWER_MS, without: true }
			);
			if (!late || open.length > 0) return open;
			// Without the lock: whoever sends meanwhile waits for it only so long.
			const said = await late;
			if (said) return said;
		}
	}

	/** Those never answered of the ones sent before this was asked, however late storage tells of them. */
	async unansweredSoFar(accountId: string): Promise<Sent<D>[]> {
		const key = this.#key(accountId);
		const before = new Set(this.#here(key).sent);
		const now = this.#now();
		const open = await this.unanswered(accountId);
		const { sent } = this.#here(key);
		const end = this.#now();
		// This tab knows which of its own came before; of another tab's, only the time tells. One still to
		// come was sent before the clock was set back.
		return open.filter(({ at }) => before.has(at) || (!sent.has(at) && (at <= now || at > end)));
	}

	/** Forgets those sent so far: the account they were for is linked no more. */
	async forget(accountId: string): Promise<void> {
		for (const one of await this.unansweredSoFar(accountId)) await this.settle(accountId, one);
	}

	/** Forgets `sent`: what became of it is known. The others stay. */
	async settle(accountId: string, sent: Sent<D>): Promise<void> {
		const key = this.#key(accountId);
		this.#here(key).over.add(sent.at);
		await this.#locked(accountId, () => atMost(this.#tidy(key), STORAGE_MS), {
			waitMs: ANSWER_MS,
			without: true
		});
	}

	/**
	 * Those never answered whose time isn't over, and the last that went through, with the `reading` they
	 * are from; only what this tab knows where storage doesn't say within `waitMs`. Then `late` are those it
	 * tells of in the end, or nothing if it is to be asked again, now that it answers.
	 */
	async #known(key: string, waitMs = STORAGE_MS): Promise<Known<D>> {
		const here = this.#here(key);
		const openOf = (kept?: Kept<D>) => {
			const open = [...(kept?.open ?? [])];
			for (const mark of here.open as Sent<D>[]) {
				if (!open.some(({ at }) => at === mark.at)) open.push(mark);
			}
			return open.filter((mark) => this.#isOpen(mark, here));
		};
		const end = Date.now() + waitMs;
		for (;;) {
			const reading = vault.get<Kept<D>>(key);
			const reads = reading.then(
				(kept) => ({ kept }),
				(error) => (error instanceof StorageNotAnswering ? undefined : { kept: undefined })
			);
			const late = reads.then(async (said) => {
				if (said) return openOf(said.kept);
				await storageAnswered();
				return undefined;
			});
			const read = await atMost(reads, end - Date.now());
			if (read.ended && read.value) {
				const { kept } = read.value;
				return { open: openOf(kept), last: kept?.last, reading };
			}
			// Given up on: asked again if it answers in time.
			if (!read.ended || !(await atMost(late, end - Date.now())).ended) {
				return { open: openOf(), reading, late };
			}
		}
	}

	#isOpen({ at, until }: Sent<unknown>, here: Here): boolean {
		return this.#now() < until && !here.over.has(at);
	}

	/** Takes what is over out of what is kept, and puts in the one that went through just now. */
	async #tidy(key: string, through?: Pick<Kept<D>, 'last'>): Promise<void> {
		const here = this.#here(key);
		here.open = here.open.filter((mark) => this.#isOpen(mark, here));
		try {
			const kept = await vault.get<Kept<D>>(key);
			if (!kept && !through) return;
			const open = (kept?.open ?? []).filter((mark) => this.#isOpen(mark, here));
			// Of use only to a press that waited for the lock meanwhile.
			const recent = kept?.last && Math.abs(this.#now() - kept.last.answered) < ANSWER_MS;
			const last = through?.last ?? (recent ? kept.last : undefined);
			if (open.length === 0 && !last) await vault.delete(key);
			else if (through || open.length !== kept?.open.length || last !== kept.last) {
				await vault.set(key, last ? { open, last } : { open });
			}
		} catch {
			// This tab knows; the next look tries again.
		}
	}

	/** Holds the lock of the account's sends; a browser that refuses locks with its storage has none. */
	async #locked<T>(
		accountId: string,
		run: (holds: Holds) => Promise<T>,
		wait: { waitMs: number; without?: boolean }
	): Promise<T> {
		let started = false;
		const start = (holds: Holds) => {
			started = true;
			return run(holds);
		};
		try {
			return await withLock(`sent:${this.#name}:${accountId}`, start, wait);
		} catch (error) {
			if (started || !(error instanceof DOMException) || error.name !== 'SecurityError')
				throw error;
			return run(() => true);
		}
	}

	#here(key: string): Here {
		let here = tab.get(key);
		if (!here) tab.set(key, (here = { open: [], over: new Set(), sent: new Set() }));
		return here;
	}

	#key(accountId: string): string {
		return prefix(accountId) + this.#name;
	}
}
