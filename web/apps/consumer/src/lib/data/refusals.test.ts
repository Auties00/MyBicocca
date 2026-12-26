/*
 * What the app makes of Esse3 and E-Learning refusing an account's saved password, key or private token
 * (accountSession.ts over the real accountStore, vault and locks, on storage in memory), in several tabs
 * and over several starts. Every answer is made up; nothing leaves this test.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckedService, Health } from '#lib/api/health.ts';
import type { Transport } from '#lib/api/transport.ts';
import { memoryLocks, memoryStorage, resetMemoryStorage } from '#lib/testing/memoryStorage.ts';
import type { Account } from './account.ts';

vi.mock('#lib/data/idb.ts', async (original) => ({
	...(await original<typeof import('#lib/data/idb.ts')>()),
	...(await import('#lib/testing/memoryStorage.ts')).memoryIdb()
}));

const learning = {
	userId: 7,
	username: 'm.rossi',
	lang: 'it',
	isSiteAdmin: false,
	maxUploadBytes: 0,
	quotaBytes: 0
};
const account = {
	id: 'a',
	username: 'm.rossi@campus.unimib.it',
	careers: [],
	learning
} as unknown as Account;

const refused = (errorcode: string) => () =>
	Response.json({ exception: 'x', errorcode, message: errorcode });
const siteInfo = () => Response.json({ userid: 7, username: 'm.rossi', lang: 'it' });

/** The two services as one browser reaches them. */
function services() {
	const state = {
		now: 10_000_000,
		health: { esse3: 'up', moodle: 'up' } as Record<CheckedService, Health>,
		mint: () => Response.json({ retErrMsg: 'x' }, { status: 401 }),
		esse3: () => new Response('[]'),
		/** What Moodle answers, by web service function; `site` the check of the key. */
		call: refused('invalidtoken'),
		site: refused('invalidtoken')
	};
	const sent = { mints: 0, esse3: 0, calls: 0, sites: 0, health: 0 };
	const transport: Transport = {
		fetch: () => async (input, init) => {
			const url = String(input instanceof Request ? input.url : input);
			if (url.includes('/login/jwt/new')) {
				sent.mints++;
				return state.mint();
			}
			if (url.includes('s3w.si.unimib.it')) {
				sent.esse3++;
				return state.esse3();
			}
			const body = init?.body;
			const asked =
				url + (typeof body === 'string' || body instanceof URLSearchParams ? String(body) : '');
			if (asked.includes('core_webservice_get_site_info')) {
				sent.sites++;
				return state.site();
			}
			sent.calls++;
			return state.call();
		},
		autologin: async () => 'made-up',
		health: async (service) => {
			sent.health++;
			return { health: state.health[service], age: 0 };
		}
	};
	return { state, sent, transport };
}

/** The account's session as a tab, or the next start, has it: modules of its own, one storage. */
async function tab({ state, transport }: ReturnType<typeof services>) {
	vi.resetModules();
	const { AccountSession } = await import('./accountSession.ts');
	const { accountStore } = await import('./accountStore.ts');
	const asked = vi.fn();
	const open = () =>
		AccountSession.open({
			transport,
			account: () => account,
			now: () => state.now,
			onReauthRequired: asked,
			onLearning: vi.fn()
		});
	let session = await open();
	const { toDataError } = await import('./errors.ts');
	const outcome = (run: Promise<unknown>) =>
		run.then(
			() => 'ok',
			(error: unknown) => {
				const said = toDataError(error);
				return said.kind === 'auth' ? said.reason : said.kind;
			}
		);
	return {
		asked,
		accountStore,
		/** The page puts another session in its place; `anew` once the student typed a password that works. */
		replace: async (anew = false) => {
			if (anew) session.forgetRefusals();
			session.retire();
			session = await open();
		},
		esse3: () => outcome(session.esse3.careers.getCareers()),
		moodle: () => outcome(session.moodle((api, auth) => api.course.getUsersCourses(7, auth)))
	};
}

beforeEach(async () => {
	resetMemoryStorage();
	Object.defineProperty(navigator, 'locks', { value: memoryLocks(), configurable: true });
	vi.resetModules();
	const { vault } = await import('./vault.ts');
	await vault.set('acct/a/account', account);
	await vault.set('acct/a/secrets', {
		password: 'saved',
		wsToken: 'key',
		privateToken: 'private',
		compassToken: 'canteen'
	});
});
afterEach(() => {
	Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
});

describe("Esse3 refusing the account's password", () => {
	it('hears it twice in all, from any number of requests, tabs and starts', async () => {
		const world = services();
		const [one, two] = [await tab(world), await tab(world)];
		const all = () => Promise.all([one.esse3(), one.esse3(), two.esse3(), two.esse3()]);
		expect(await all()).toEqual(Array(4).fill('unavailable'));
		expect(world.sent.mints).toBe(1);
		expect(one.asked).not.toHaveBeenCalled();
		world.state.now += 60_000;
		expect(await all()).toEqual(Array(4).fill('reauth_required'));
		expect(world.sent).toMatchObject({ mints: 2, health: 1 });
		expect(await (await tab(world)).esse3()).toBe('reauth_required');
		expect(world.sent.mints).toBe(2);
		expect((await one.accountStore.accounts()).needs).toEqual({ a: ['esse3'] });
	});

	it('hears it twice from a page load where the storage is full, however often the session is made anew', async () => {
		const world = services();
		const one = await tab(world);
		memoryStorage().fail = { 'put:vault': () => new DOMException('x', 'QuotaExceededError') };
		for (let i = 0; i < 3; i++) {
			expect(await one.esse3()).toBe('unavailable');
			await one.replace();
		}
		expect(world.sent.mints).toBe(1);
		world.state.now += 60_000;
		for (let i = 0; i < 3; i++) {
			expect(await one.esse3()).toBe('reauth_required');
			await one.replace();
		}
		expect(world.sent.mints).toBe(2);
		// The student typed one that works.
		world.state.mint = () => Response.json({ jwt: 'made.up.token' });
		await one.replace(true);
		expect(await one.esse3()).toBe('ok');
	});

	it('is an outage while Esse3 is down: nobody asked, nothing deleted', async () => {
		const world = services();
		world.state.health.esse3 = 'down';
		const one = await tab(world);
		for (let i = 0; i < 4; i++) {
			expect(await one.esse3()).toBe('unavailable');
			world.state.now += 60_000;
		}
		expect(world.sent.mints).toBe(1);
		expect(one.asked).not.toHaveBeenCalled();
		expect(await one.accountStore.accounts()).toMatchObject({ needs: {}, incomplete: [] });
		expect(await one.accountStore.secrets('a')).toMatchObject({
			password: 'saved',
			wsToken: 'key',
			privateToken: 'private',
			compassToken: 'canteen'
		});
	});

	it('leaves E-Learning alone', async () => {
		const world = services();
		world.state.call = () => Response.json([]);
		const one = await tab(world);
		expect(await one.esse3()).toBe('unavailable');
		world.state.now += 60_000;
		expect(await one.esse3()).toBe('reauth_required');
		expect(await one.moodle()).toBe('ok');
		expect(one.asked.mock.calls.every(([service]) => service === 'esse3')).toBe(true);
	});
});

describe('a booking', () => {
	it.each([
		['refused for want of a sign-in', () => new Response(null, { status: 401 })],
		['failed by the server', () => new Response(null, { status: 502 })]
	])('is sent once when %s', async (_name, answer) => {
		const world = services();
		world.state.esse3 = answer;
		let minted = 0;
		world.state.mint = () =>
			minted++ === 0
				? Response.json({ jwt: `h.${btoa(JSON.stringify({ iat: 1, exp: 301 }))}.s` })
				: Response.json({ retErrMsg: 'x' }, { status: 401 });
		vi.resetModules();
		const { AccountSession } = await import('./accountSession.ts');
		const session = await AccountSession.open({
			transport: world.transport,
			account: () => account,
			now: () => world.state.now,
			onReauthRequired: vi.fn(),
			onLearning: vi.fn()
		});
		await expect(
			session.esse3.examsCalendar.postExamCallEnrolledList(1, 2, 3, {
				activityChoiceId: 4,
				studentNote: null,
				studentEnrollmentType: null,
				callLogId: null,
				tagCode: null,
				actorCode: null,
				examType: null,
				compensatoryMeasures: []
			})
		).rejects.toBeDefined();
		expect(world.sent.esse3).toBe(1);
	});
});

describe('E-Learning refusing the key', () => {
	it('checks it once for every card and tab, then asks the student', async () => {
		const world = services();
		const [one, two] = [await tab(world), await tab(world)];
		expect(await Promise.all([one.moodle(), one.moodle(), two.moodle(), two.moodle()])).toEqual(
			Array(4).fill('reauth_required')
		);
		expect(world.sent.sites).toBe(1);
		expect(world.sent.health).toBe(1);
		expect((await one.accountStore.accounts()).needs).toEqual({ a: ['moodle'] });
		// Ended: the key is not sent again.
		const { calls } = world.sent;
		expect(await one.moodle()).toBe('reauth_required');
		expect(await (await tab(world)).moodle()).toBe('reauth_required');
		expect(world.sent).toMatchObject({ calls, sites: 1 });
	});

	it('finds a key that may just not do this one call: one check a minute, for all', async () => {
		const world = services();
		world.state.call = refused('accessexception');
		world.state.site = siteInfo;
		const [one, two] = [await tab(world), await tab(world)];
		for (const card of [one, two, one]) expect(await card.moodle()).toBe('forbidden');
		expect(await Promise.all([one.moodle(), two.moodle()])).toEqual(['forbidden', 'forbidden']);
		expect(world.sent.sites).toBe(1);
		world.state.now += 60_000;
		expect(await one.moodle()).toBe('forbidden');
		expect(world.sent.sites).toBe(2);
		expect(one.asked).not.toHaveBeenCalled();
	});

	it('is an outage while E-Learning is down, and over once it is back', async () => {
		const world = services();
		world.state.health.moodle = 'down';
		const one = await tab(world);
		expect(await one.moodle()).toBe('unavailable');
		world.state.now += 10 * 60_000;
		expect(await one.moodle()).toBe('unavailable');
		expect(one.asked).not.toHaveBeenCalled();
		world.state.call = () => Response.json([]);
		expect(await one.moodle()).toBe('ok');
		expect(await one.accountStore.secrets('a')).toMatchObject({ wsToken: 'key' });
	});

	it('asks after 15 minutes of refusals where nobody can tell whether it is up', async () => {
		const world = services();
		world.state.health.moodle = 'unknown';
		const one = await tab(world);
		expect(await one.moodle()).toBe('unavailable');
		world.state.now += 14 * 60_000;
		expect(await one.moodle()).toBe('unavailable');
		expect(one.asked).not.toHaveBeenCalled();
		world.state.now += 60_000;
		expect(await one.moodle()).toBe('reauth_required');
	});

	it('says nothing of a key the student got meanwhile', async () => {
		const world = services();
		const one = await tab(world);
		world.state.site = () => {
			void one.accountStore.updateSecrets('a', (current) => ({ ...current, wsToken: 'new' }));
			return refused('invalidtoken')();
		};
		expect(await one.moodle()).toBe('unavailable');
		expect(one.asked).not.toHaveBeenCalled();
		const kept = await one.accountStore.secrets('a');
		expect(kept?.wsToken).toBe('new');
		expect(kept?.keyRefusal).toBeUndefined();
	});

	it('ends nothing on an outage that also calls the key invalid once', async () => {
		const world = services();
		world.state.site = siteInfo;
		const one = await tab(world);
		// Called invalid once; asked once more, Moodle being up, it works.
		expect(await one.moodle()).toBe('unavailable');
		expect(one.asked).not.toHaveBeenCalled();
		world.state.call = () => Response.json([]);
		expect(await one.moodle()).toBe('ok');
		expect((await one.accountStore.secrets('a'))?.keyRefusal).toBeUndefined();
	});
});
