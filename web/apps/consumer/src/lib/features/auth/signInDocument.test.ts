import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Departure } from './signInDocument.ts';

const ORIGIN = 'https://mybicocca.example';
const SIGN_IN = '/login/moodle-remote?state=used&same=1';
const ONBOARDING = '/login?step=elearning';

/** One document of the tab, loaded at `at`, with SvelteKit listening after the guard as it does. */
async function documentAt(at: string, type = 'reload') {
	vi.resetModules();
	const listeners: Array<[string, (event: unknown) => void, boolean]> = [];
	let address = at;
	const reload = vi.fn();
	const replace = vi.fn();
	const back = vi.fn();
	vi.stubGlobal('window', {
		get location() {
			const { pathname, search } = new URL(address, ORIGIN);
			return { pathname, search, reload, replace };
		},
		addEventListener: (name: string, heard: (event: unknown) => void, how?: { capture: boolean }) =>
			listeners.push([name, heard, how?.capture ?? false])
	});
	vi.stubGlobal('history', {
		state: { kept: 'entry' },
		back,
		replaceState: (_state: unknown, _title: string, url: string) => (address = url)
	});
	vi.stubGlobal('performance', { now: () => 0, getEntriesByType: () => [{ type }] });
	const guard = await import('./signInDocument.ts');
	guard.installSignInDocument();
	/** What SvelteKit, listening after, loads and draws in this document. */
	const drawn: string[] = [];
	listeners.push(['popstate', () => drawn.push(address), false]);
	return {
		guard,
		reload,
		replace,
		back,
		drawn,
		address: () => address,
		/** The browser's back or forward to `to`, an entry of this document. */
		traverse(to: string) {
			address = to;
			let stopped = false;
			const event = { stopImmediatePropagation: () => (stopped = true) };
			const inOrder = [...listeners].sort((a, b) => Number(b[2]) - Number(a[2]));
			for (const [name, heard] of inOrder) if (name === 'popstate' && !stopped) heard(event);
		}
	};
}

const settled = () => new Promise((done) => setTimeout(done));

function departure(kept: Promise<boolean> = Promise.resolve(true)): Departure {
	return { state: 'fresh', url: '/login/moodle-remote?state=fresh&same=1', kept };
}

describe('the document of the E-Learning sign-in', () => {
	const kept = new Map<string, string>();
	beforeEach(() => {
		kept.clear();
		vi.stubGlobal('sessionStorage', {
			getItem: (key: string) => kept.get(key) ?? null,
			setItem: (key: string, value: string) => kept.set(key, value),
			removeItem: (key: string) => kept.delete(key)
		});
	});

	it('never draws the onboarding, nor any page of the app: it loads them again', async () => {
		for (const to of [ONBOARDING, '/login', '/calendar']) {
			const signIn = await documentAt(SIGN_IN);
			expect(signIn.guard.inSignInDocument()).toBe(true);
			signIn.traverse(to);
			await settled();
			expect(signIn.drawn).toEqual([]);
			expect(signIn.reload).toHaveBeenCalledOnce();
			expect(signIn.guard.belongsHere(SIGN_IN.split('?')[0])).toBe(false);
		}
	});

	it('is the only one to draw the sign-in', async () => {
		const page = await documentAt(ONBOARDING);
		expect(page.guard.belongsHere('/login')).toBe(true);
		expect(page.guard.belongsHere('/login/moodle-remote')).toBe(false);
		expect(page.guard.belongsHere('/login/moodle-remote/')).toBe(false);
		page.traverse(SIGN_IN);
		await settled();
		expect(page.drawn).toEqual([]);
		expect(page.reload).toHaveBeenCalledOnce();
	});

	it('loads under the new state, once the progress is sealed under it', async () => {
		const page = await documentAt(ONBOARDING);
		let seal: (kept: boolean) => void = () => {};
		const sealed = vi.fn(() => departure(new Promise((done) => (seal = done))));
		page.guard.onForwardToSignIn(sealed);
		page.traverse(SIGN_IN);
		await settled();
		expect(page.reload).not.toHaveBeenCalled();
		seal(true);
		await settled();
		expect(page.address()).toBe('/login/moodle-remote?state=fresh&same=1');
		expect(page.reload).toHaveBeenCalledOnce();
	});

	it('loads again at each press of back or forward meanwhile, without sealing or drawing', async () => {
		const page = await documentAt(ONBOARDING);
		const sealed = vi.fn(() => departure());
		page.guard.onForwardToSignIn(sealed);
		page.traverse(SIGN_IN);
		page.traverse(ONBOARDING);
		await settled();
		page.traverse('/login?step=courses&year=3');
		await settled();
		/* The onboarding's own entry never takes the sign-in's address. */
		expect(page.address()).toBe('/login?step=courses&year=3');
		expect(page.drawn).toEqual([ONBOARDING]);
		expect(sealed).toHaveBeenCalledOnce();
		expect(page.reload).toHaveBeenCalledTimes(2);

		const next = await documentAt('/login?step=courses&year=3');
		expect(next.guard.takeReturn()).toBe('fresh');
		expect(next.guard.takeReturn()).toBeUndefined();
		/* Replaced before it is done with it, the page after finds it too. */
		const replaced = await documentAt('/login?step=courses&year=3');
		expect(replaced.guard.takeReturn()).toBe('fresh');
		replaced.guard.dropReturn('another');
		expect(kept.get('moodle-return')).toBe('fresh');
		replaced.guard.dropReturn('fresh');
		expect(kept.size).toBe(0);
	});

	it('stays on the onboarding with nothing to seal, or nothing kept', async () => {
		for (const answer of [undefined, departure(Promise.resolve(false))]) {
			const page = await documentAt(ONBOARDING);
			page.guard.onForwardToSignIn(() => answer);
			page.traverse(SIGN_IN);
			await settled();
			expect(page.reload).not.toHaveBeenCalled();
			expect(page.back).toHaveBeenCalledOnce();
			page.traverse(ONBOARDING);
			expect(page.drawn).toEqual([ONBOARDING]);
			expect(page.guard.leavingDocument()).toBe(false);
		}
	});

	it('shows what is on screen by then when sealing fails late, the document not lost', async () => {
		const page = await documentAt(ONBOARDING);
		let seal: (kept: boolean) => void = () => {};
		page.guard.onForwardToSignIn(() => departure(new Promise((done) => (seal = done))));
		page.traverse(SIGN_IN);
		/* Back twice meanwhile, or a navigation SvelteKit was in: drawn as ever. */
		page.traverse(ONBOARDING);
		page.traverse('/login?step=courses&year=3');
		expect(page.guard.belongsHere('/login')).toBe(true);
		expect(page.guard.leavingDocument()).toBe(true);
		seal(false);
		await settled();
		expect(page.drawn).toEqual([ONBOARDING, '/login?step=courses&year=3']);
		expect(page.reload).not.toHaveBeenCalled();
		expect(page.back).not.toHaveBeenCalled();
		expect(page.guard.leavingDocument()).toBe(false);
	});

	/** A load asked for and not come, the same page fetched beside it answering after `ms` (never: undefined). */
	async function waiting(at: string, to: string, ms: number | undefined) {
		const probe = vi.fn(
			() => new Promise((done) => ms !== undefined && setTimeout(done, ms, new Response('')))
		);
		vi.stubGlobal('fetch', probe);
		const page = await documentAt(at);
		const slow = vi.fn();
		page.guard.onSlowToLeave(slow);
		page.guard.onForwardToSignIn(() => departure());
		page.traverse(to);
		await vi.advanceTimersByTimeAsync(0);
		expect(page.reload).toHaveBeenCalledTimes(1);
		return { ...page, slow, probe };
	}

	it('asks once more for a load that was stopped: its page answers, the load has not come', async () => {
		vi.useFakeTimers();
		try {
			for (const [at, to] of [
				[ONBOARDING, SIGN_IN],
				[SIGN_IN, ONBOARDING]
			]) {
				const page = await waiting(at, to, 200);
				await vi.advanceTimersByTimeAsync(5_199);
				expect(page.probe).toHaveBeenCalledExactlyOnceWith(to.replace('used', 'fresh'), {
					cache: 'no-store'
				});
				expect(page.reload).toHaveBeenCalledTimes(1);
				await vi.advanceTimersByTimeAsync(1);
				expect(page.reload).toHaveBeenCalledTimes(2);
				await vi.advanceTimersByTimeAsync(600_000);
				expect(page.reload).toHaveBeenCalledTimes(2);
				vi.clearAllTimers();
			}
		} finally {
			vi.useRealTimers();
		}
	});

	it('leaves a load alone while its page is slow for everyone, and says so at 12 s', async () => {
		vi.useFakeTimers();
		try {
			const page = await waiting(ONBOARDING, SIGN_IN, undefined);
			await vi.advanceTimersByTimeAsync(11_999);
			expect(page.slow).not.toHaveBeenCalled();
			await vi.advanceTimersByTimeAsync(1);
			expect(page.slow).toHaveBeenCalledOnce();
			/* Nor does the retry, until the page answers. */
			void page.guard.retryLeaving();
			await vi.advanceTimersByTimeAsync(600_000);
			expect(page.probe).toHaveBeenCalledTimes(2);
			expect(page.reload).toHaveBeenCalledTimes(1);

			vi.stubGlobal('fetch', async () => new Response('{}'));
			const retried = page.guard.retryLeaving();
			await vi.advanceTimersByTimeAsync(1_000);
			await retried;
			expect(page.reload).toHaveBeenCalledTimes(2);

			/* No network: nothing to ask again for. */
			vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('offline')));
			await page.guard.retryLeaving();
			await vi.advanceTimersByTimeAsync(10_000);
			expect(page.reload).toHaveBeenCalledTimes(2);
		} finally {
			vi.useRealTimers();
		}
	});

	it('leaves it to the last press which load is asked for again', async () => {
		vi.useFakeTimers();
		try {
			const page = await waiting(ONBOARDING, SIGN_IN, 2_000);
			await vi.advanceTimersByTimeAsync(5_000);
			page.traverse(ONBOARDING);
			await vi.advanceTimersByTimeAsync(0);
			expect(page.reload).toHaveBeenCalledTimes(2);
			await vi.advanceTimersByTimeAsync(6_999);
			expect(page.reload).toHaveBeenCalledTimes(2);
			await vi.advanceTimersByTimeAsync(1);
			expect(page.reload).toHaveBeenCalledTimes(3);
		} finally {
			vi.useRealTimers();
		}
	});

	it('leaves the moves within either side to SvelteKit', async () => {
		const page = await documentAt(ONBOARDING);
		page.traverse('/login?step=courses&year=3');
		expect(page.drawn).toEqual(['/login?step=courses&year=3']);
		expect(page.reload).not.toHaveBeenCalled();
	});

	it('names no state to a page opened anew at its address', async () => {
		kept.set('moodle-return', 'fresh');
		const page = await documentAt('/login', 'navigate');
		expect(page.guard.takeReturn()).toBeUndefined();
		expect(kept.size).toBe(0);
	});

	it('leaves no state behind for a later onboarding, whichever page the tab goes on to', async () => {
		kept.set('moodle-return', 'fresh');
		const page = await documentAt('/calendar');
		expect(kept.size).toBe(0);
		expect(page.guard.takeReturn()).toBeUndefined();
	});

	it('passes on a state not gone on from yet when Forward comes before the onboarding', async () => {
		kept.set('moodle-return', 'fresh');
		const page = await documentAt(ONBOARDING);
		page.traverse(SIGN_IN);
		await settled();
		expect(page.reload).toHaveBeenCalledOnce();
		expect(kept.get('moodle-return')).toBe('fresh');
		/* The sign-in's document leaves it for the page after. */
		await documentAt(SIGN_IN);
		expect(kept.get('moodle-return')).toBe('fresh');
	});

	it('goes back from the sign-in, or to the address when no page comes of it', async () => {
		vi.useFakeTimers();
		try {
			const stuck = await documentAt(SIGN_IN);
			stuck.guard.backFromSignIn('/login?step=elearning', 1500);
			expect(stuck.back).toHaveBeenCalledOnce();
			vi.advanceTimersByTime(1500);
			expect(stuck.replace).toHaveBeenCalledExactlyOnceWith('/login?step=elearning');

			/* The page it went back to is loading, however long that takes. */
			const slow = await documentAt(SIGN_IN);
			slow.guard.backFromSignIn('/login?step=elearning', 1500);
			slow.traverse(ONBOARDING);
			vi.advanceTimersByTime(60_000);
			expect(slow.replace).not.toHaveBeenCalled();
		} finally {
			vi.useRealTimers();
		}
	});
});
