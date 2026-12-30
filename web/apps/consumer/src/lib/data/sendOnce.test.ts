/*
 * What must not go out twice by mistake (sendOnce.ts, over the real vault and locks, on storage in memory):
 * one at a time in every tab, and one whose answer is lost, or whose page went away, is told of before
 * another goes out.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryLocks, memoryStorage, resetMemoryStorage } from '#lib/testing/memoryStorage.ts';
import type { Sent } from './sendOnce.ts';

vi.mock('#lib/data/idb.ts', async (original) => ({
	...(await original<typeof import('#lib/data/idb.ts')>()),
	...(await import('#lib/testing/memoryStorage.ts')).memoryIdb(),
	storageAnswered: () => answered
}));

const storage = memoryStorage();
/** When storage that was given up on answers. */
let answered = new Promise<void>(() => undefined);
const KEY = 'acct/a/sent/order';
const START = 1_000_000;
const HOUR = 3_600_000;
/** Later at every look, as a clock is. */
let clock = START;

interface Options {
	told?: readonly Sent<unknown>[];
	account?: string;
	finishes?: boolean;
	answered?: (value: 'yes' | 'lost') => boolean;
}

/** A tab: modules of its own over the shared storage and locks. */
async function tab() {
	vi.resetModules();
	const { SendOnce } = await import('./sendOnce.ts');
	const { accountStore } = await import('./accountStore.ts');
	const once = new SendOnce<string>('order', () => ++clock);
	/** Asks for `what` to be sent; the answer comes when one of its functions is called. */
	const press = (what: string, { told, account = 'a', finishes, answered }: Options = {}) => {
		let answer!: (value: 'yes' | 'lost') => void;
		let fail!: (error: Error) => void;
		const request = vi.fn(
			() =>
				new Promise<'yes' | 'lost'>((resolve, reject) => {
					answer = resolve;
					fail = reject;
				})
		);
		const result = once.send(account, { what, until: START + HOUR, told, finishes }, request, {
			answered: answered ?? ((value) => value === 'yes'),
			refused: (error) => (error as Error).message === 'no'
		});
		const end = result.then(
			(value) => value as string,
			(error: Error) => error
		);
		return {
			request,
			end,
			out: () => vi.waitFor(() => expect(request).toHaveBeenCalledOnce(), 9_000),
			answer: () => (answer('yes'), end),
			lose: () => (answer('lost'), end),
			refuse: () => (fail(new Error('no')), end),
			breakOff: () => (fail(new Error('network')), end)
		};
	};
	/** Sends `what`, whose answer is lost. */
	const lost = async (what: string, options?: Options) => {
		const one = press(what, options);
		await one.out();
		await one.lose();
	};
	const open = async () => (await once.unanswered('a')).map((sent) => sent.what);
	return { once, press, lost, open, accountStore };
}
type Press = ReturnType<Awaited<ReturnType<typeof tab>>['press']>;

/** What `press` was told instead of being sent. */
async function notSent({ end, request }: Press) {
	const error = (await end) as unknown as { name: string; underway: boolean; sent: Sent<string>[] };
	expect(request).not.toHaveBeenCalled();
	expect(error.name).toBe('SentAlreadyError');
	return { underway: error.underway, sent: error.sent.map((sent) => sent.what) };
}
const useLocks = (locks: unknown) =>
	Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
const full = () => new DOMException('x', 'QuotaExceededError');

beforeEach(() => {
	resetMemoryStorage();
	clock = START;
	answered = new Promise<void>(() => undefined);
	useLocks(memoryLocks());
});

describe('one at a time', () => {
	it('refuses a second while one is under way, here and in another tab, even by one who was told', async () => {
		const [here, there] = [await tab(), await tab()];
		const one = here.press('soup');
		await one.out();
		const told = [{ what: 'soup', at: clock, until: clock + HOUR }];
		for (const options of [{}, { told }]) {
			expect(await notSent(here.press('bread', options))).toEqual({
				underway: true,
				sent: ['soup']
			});
		}
		expect(await notSent(there.press('bread'))).toEqual({ underway: true, sent: ['soup'] });
		expect(await one.answer()).toBe('yes');
	}, 20_000);

	it('refuses a press that waited for one which went through meanwhile', async () => {
		const [here, there] = [await tab(), await tab()];
		const one = here.press('soup');
		await one.out();
		const two = there.press('soup');
		await new Promise((done) => setTimeout(done, 300));
		await one.answer();
		expect(await notSent(two)).toEqual({ underway: true, sent: ['soup'] });
		// Asked for after that, it is another one.
		await there.press('soup').out();
	});

	it('lets a press go that waited for one which was refused meanwhile', async () => {
		const [here, there] = [await tab(), await tab()];
		const one = here.press('soup');
		await one.out();
		const two = there.press('soup');
		await new Promise((done) => setTimeout(done, 300));
		await one.refuse();
		await two.out();
	});

	it('lets what finishes one sent before wait its turn and go, and holds the others back for it', async () => {
		const [here, there] = [await tab(), await tab()];
		await here.lost('soup');
		const told = await there.once.unanswered('a');
		const bread = there.press('bread', { told });
		await bread.out();
		const end = here.press('soup paid', { finishes: true });
		await new Promise((done) => setTimeout(done, 5_500));
		expect(end.request).not.toHaveBeenCalled();
		await bread.answer();
		await end.out();
		expect(await notSent(there.press('milk', { told }))).toMatchObject({ underway: true });
		await end.lose();
		expect(await here.open()).toEqual(['soup', 'soup paid']);
		expect(await notSent(there.press('milk', { told }))).toMatchObject({ underway: false });
	}, 20_000);

	it.each(['answer', 'refuse'] as const)('lets the next go once it got its %s', async (how) => {
		const { press, open } = await tab();
		const one = press('soup');
		await one.out();
		await one[how]();
		expect(await open()).toEqual([]);
		await press('soup').out();
	});
});

describe('one that was never answered', () => {
	it.each([
		['its answer is lost', (one: Press) => one.lose()],
		['its request breaks off', (one: Press) => one.breakOff()]
	])('is told of when %s, and only one who was told sends again', async (_, end) => {
		const { once, press, open } = await tab();
		const one = press('soup');
		await one.out();
		await end(one);
		expect(await open()).toEqual(['soup']);
		expect(await notSent(press('soup'))).toEqual({ underway: false, sent: ['soup'] });
		await press('soup', { told: await once.unanswered('a') }).out();
	});

	it('is told of when its answer cannot be read', async () => {
		const { press, open } = await tab();
		const one = press('soup', {
			answered: () => {
				throw new TypeError('made up');
			}
		});
		await one.out();
		await one.answer();
		expect(await open()).toEqual(['soup']);
	});

	it('is told of though another was answered in the same millisecond', async () => {
		const { press, lost, open } = await tab();
		const one = press('soup');
		await one.out();
		await one.answer();
		// The clock gives the same time again.
		clock = START;
		await lost('bread');
		expect(await open()).toEqual(['bread']);
	});

	it('is told of by the next page when this one was closed on the way', async () => {
		await (await tab()).press('soup').out();
		// Its locks went with it.
		useLocks(memoryLocks());
		const next = await tab();
		expect(await notSent(next.press('soup'))).toEqual({ underway: false, sent: ['soup'] });
		// The list shows that it went through.
		await next.once.settle('a', (await next.once.unanswered('a'))[0]!);
		expect(await next.open()).toEqual([]);
		await next.press('soup').out();
	});

	it.each(['answer', 'refuse'] as const)(
		'stays when another, sent anyway, got its %s',
		async (how) => {
			const { once, press, lost, open } = await tab();
			await lost('soup');
			const other = press('bread', { told: await once.unanswered('a') });
			await other.out();
			await other[how]();
			expect(await open()).toEqual(['soup']);
		}
	);

	it('is not passed by one who was told of another', async () => {
		const [here, there] = [await tab(), await tab()];
		await here.lost('soup');
		const told = await here.once.unanswered('a');
		await there.lost('bread', { told });
		expect(await notSent(here.press('soup', { told }))).toEqual({
			underway: false,
			sent: ['soup', 'bread']
		});
	});

	it('is waited for while under way, not told of', async () => {
		const [here, there] = [await tab(), await tab()];
		const one = here.press('soup');
		await one.out();
		const told = there.open();
		await one.answer();
		expect(await told).toEqual([]);
	});

	it('is forgotten once what it was for is over', async () => {
		const { press, lost, open } = await tab();
		await lost('soup');
		expect(await open()).toEqual(['soup']);
		clock = START + HOUR;
		expect(await open()).toEqual([]);
		expect(storage.stores.vault.has(KEY)).toBe(false);
		await press('soup').out();
	});

	it('takes no later one with it when it is settled', async () => {
		const { once, press, lost, open } = await tab();
		await lost('soup');
		const [soup] = await once.unanswered('a');
		await lost('bread', { told: [soup!] });
		let go!: () => void;
		storage.gate = { 'put:vault': new Promise<void>((done) => (go = done)) };
		const settling = once.settle('a', soup!);
		go();
		await settling;
		expect(await open()).toEqual(['bread']);
		expect(await notSent(press('bread'))).toEqual({ underway: false, sent: ['bread'] });
	});

	it('stays though the next, sent anyway within the same millisecond, went through', async () => {
		const { SendOnce } = await import('./sendOnce.ts');
		const once = new SendOnce<string>('order', () => START);
		const send = (answer: string, told?: readonly Sent<unknown>[]) =>
			once.send('a', { what: answer, until: START + HOUR, told }, async () => answer, {
				answered: (value) => value === 'yes',
				refused: () => false
			});
		await send('lost');
		await send('yes', await once.unanswered('a'));
		expect((await once.unanswered('a')).map(({ what }) => what)).toEqual(['lost']);
	});

	it.each([0, -HOUR])(
		'is forgotten with those before it, not with one sent since, the clock moved by %i ms',
		async (moved) => {
			const { SendOnce } = await import('./sendOnce.ts');
			let now = START + HOUR;
			const once = new SendOnce<string>('order', () => now);
			const lost = (what: string, told?: readonly Sent<unknown>[]) =>
				once.send('a', { what, until: START + 3 * HOUR, told }, async () => 'lost', {
					answered: () => false,
					refused: () => false
				});
			await lost('soup');
			const [soup] = await once.unanswered('a');
			await lost('bread', [soup!]);
			now += moved;
			let go!: () => void;
			storage.gate = { 'get:vault': new Promise<void>((done) => (go = done)) };
			const forgetting = once.forget('a');
			const told = once.unanswered('a');
			storage.gate = {};
			go();
			const next = lost('rice', await told);
			await Promise.all([forgetting, next]);
			expect((await once.unanswered('a')).map(({ what }) => what)).toEqual(['rice']);
		}
	);

	it.each([0, -60_000])(
		'is forgotten though storage tells of it late, not one sent since, the clock moved by %i ms',
		async (moved) => {
			vi.resetModules();
			const { SendOnce } = await import('./sendOnce.ts');
			const { StorageNotAnswering } = await import('./idb.ts');
			let now = START;
			const once = new SendOnce<string>('order', () => now);
			const lost = (what: string) =>
				once.send('a', { what, until: START + HOUR }, async () => 'lost', {
					answered: () => false,
					refused: () => false
				});
			await lost('soup');
			let answers!: () => void;
			answered = new Promise((done) => (answers = done));
			storage.fail = { 'get:vault': () => new StorageNotAnswering() };
			const forgetting = once.forget('a');
			now += moved;
			await lost('bread');
			storage.fail = {};
			answers();
			await forgetting;
			expect((await once.unanswered('a')).map(({ what }) => what)).toEqual(['bread']);
		},
		20_000
	);

	it('is of one account, encrypted, and goes with it at sign-out', async () => {
		const { press, lost, open, accountStore } = await tab();
		await lost('soup');
		await lost('soup', { account: 'b' });
		expect(storage.stores.vault.has(KEY)).toBe(true);
		expect(JSON.stringify(storage.stores.vault.get(KEY))).not.toContain('soup');
		await accountStore.wipe('a');
		expect(storage.stores.vault.has(KEY)).toBe(false);
		expect(await open()).toEqual([]);
		expect(await notSent(press('soup', { account: 'b' }))).toMatchObject({ sent: ['soup'] });
	});
});

describe('where storage does not work', () => {
	it('goes out where it is full, and this tab still tells of one never answered, until sign-out', async () => {
		storage.fail = { 'put:vault': full };
		const { press, lost, open, accountStore } = await tab();
		await lost('soup');
		expect(await notSent(press('soup'))).toEqual({ underway: false, sent: ['soup'] });
		expect(await open()).toEqual(['soup']);
		await accountStore.wipe('a');
		await press('soup').out();
	});

	it('goes out where it is blocked, its locks included', async () => {
		const blocked = () => new DOMException('x', 'SecurityError');
		storage.fail = { 'get:vault': blocked, 'put:vault': blocked, 'delete:vault': blocked };
		useLocks({ request: () => Promise.reject(blocked()) });
		const { press } = await tab();
		const one = press('soup');
		await one.out();
		expect(await notSent(press('soup'))).toEqual({ underway: true, sent: ['soup'] });
		await one.lose();
		expect(await notSent(press('soup'))).toEqual({ underway: false, sent: ['soup'] });
	});

	it('goes out where it never answers, after a moment', async () => {
		const never = new Promise<void>(() => undefined);
		storage.gate = { 'get:vault': never, 'put:vault': never };
		const { press } = await tab();
		const one = press('soup');
		await one.out();
		expect(await one.answer()).toBe('yes');
	}, 20_000);

	it.each(['hears from it late', 'gave up on it, and it answers after all'])(
		'refuses to send another unasked where a busy page %s',
		async (how) => {
			await (await tab()).lost('soup');
			const next = await tab();
			if (how === 'hears from it late') {
				storage.gate = { 'get:vault': new Promise((done) => setTimeout(done, 3_500)) };
			} else {
				const { StorageNotAnswering } = await import('./idb.ts');
				storage.fail = { 'get:vault': () => new StorageNotAnswering() };
				answered = new Promise((done) =>
					setTimeout(() => {
						storage.fail = {};
						done();
					}, 3_500)
				);
			}
			expect(await notSent(next.press('soup'))).toEqual({ underway: false, sent: ['soup'] });
			// One who was told sends another, and both are kept.
			await next.lost('bread', { told: await next.once.unanswered('a') });
			expect(await (await tab()).open()).toEqual(['soup', 'bread']);
		},
		20_000
	);

	it('keeps one that went through as never answered, for the other tabs too, until it is settled', async () => {
		const { once, press } = await tab();
		const one = press('soup');
		await one.out();
		await one.answer();
		const mark = once.keep('a', { what: 'soup', until: START + HOUR });
		expect(await notSent(press('bread'))).toEqual({ underway: false, sent: ['soup'] });
		const next = await tab();
		expect(await next.open()).toEqual(['soup']);
		await once.settle('a', mark);
		expect(await (await tab()).open()).toEqual([]);
	});

	it('forgets one settled while storage was still to keep it', async () => {
		const { once } = await tab();
		let done!: () => void;
		storage.gate = { 'get:vault': new Promise((resolve) => (done = resolve)) };
		const mark = once.keep('a', { what: 'soup', until: START + HOUR });
		const settled = once.settle('a', mark);
		storage.gate = {};
		done();
		await settled;
		expect(await (await tab()).open()).toEqual([]);
	});

	it('knows that one was answered though its mark could not be taken out', async () => {
		const { press } = await tab();
		const one = press('soup');
		await one.out();
		storage.fail = { 'delete:vault': full };
		await one.refuse();
		storage.fail = {};
		await press('soup').out();
	});

	it('refuses with nothing to show where another tab only keeps the lock', async () => {
		const locks = memoryLocks();
		useLocks(locks);
		void locks.request('mybicocca:sent:order:a', () => new Promise(() => undefined));
		expect(await notSent((await tab()).press('soup'))).toEqual({ underway: true, sent: [] });
	}, 20_000);
});
