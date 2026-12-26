import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ResolvedPathname } from '$app/types';

type Navigation = { from: { url: URL } | null; type: string; complete: Promise<void> };

/** The tab's history, and what the page on screen asked to be told of navigations. */
const tab = vi.hoisted(() => ({
	entries: [] as { href: string; state: Record<string, unknown> }[],
	at: 0,
	/** A guard on the page keeps the student there. */
	guarded: false,
	leaving: undefined as ((navigation: Navigation) => void) | undefined,
	told: undefined as ((navigation: Navigation) => void) | undefined
}));

vi.mock('$app/navigation', () => ({
	afterNavigate: (callback: (navigation: Navigation) => void) => (tab.told = callback),
	onNavigate: (callback: (navigation: Navigation) => void) => (tab.leaving = callback),
	goto: async (href: string, options: { replace?: boolean }) => {
		expect(options).toEqual({ replace: true });
		arrive(href, 'goto', () => (tab.entries[tab.at] = { href, state: {} }));
	}
}));

const popped = new EventTarget();
vi.stubGlobal('window', popped);
vi.stubGlobal('location', {
	get pathname() {
		return url(tab.entries[tab.at].href).pathname;
	},
	get search() {
		return url(tab.entries[tab.at].href).search;
	}
});
vi.stubGlobal('history', {
	get state() {
		return tab.entries[tab.at].state;
	},
	replaceState: (state: Record<string, unknown>) => (tab.entries[tab.at].state = state),
	back: () => back()
});

const url = (href: string) => new URL(href, 'https://mybicocca.example');
const here = () => tab.entries.map(({ href }) => href).slice(0, tab.at + 1);

let helper: typeof import('./leavePage.ts');
let leave: (href: ResolvedPathname) => Promise<void>;

/** A document starts on the entry: its modules first, then the router, which writes the entry anew. */
async function start() {
	vi.resetModules();
	helper = await import('./leavePage.ts');
	arrive('', 'enter', () => (tab.entries[tab.at].state = {}));
}

/** Another page takes the screen: a new one asks anew, once it is there. */
function arrive(href: string, type: string, move: () => void) {
	const from = type === 'enter' ? null : { url: url(tab.entries[tab.at].href) };
	const navigation = { from, type, complete: Promise.resolve() };
	if (from) tab.leaving?.(navigation);
	move();
	leave = helper.pageLeaver();
	tab.told?.(navigation);
}

const open = (href: string) =>
	arrive(href, 'link', () => {
		// The router keeps its own things in each entry.
		tab.entries.splice(tab.at + 1, Infinity, { href, state: { router: href } });
		tab.at += 1;
	});

function back() {
	if (!tab.guarded) arrive('', 'popstate', () => (tab.at -= 1));
	popped.dispatchEvent(new Event('popstate'));
	// The router goes forward again to the page that kept the student.
	if (tab.guarded) popped.dispatchEvent(new Event('popstate'));
}

const HOME = '/services/library' as ResolvedPathname;
const ACCOUNT = '/services/library/account' as ResolvedPathname;
const LOGIN = '/services/library/login' as ResolvedPathname;

beforeEach(async () => {
	tab.entries = [{ href: '/services', state: {} }];
	tab.at = 0;
	tab.guarded = false;
	tab.leaving = undefined;
	await start();
});

describe('leaving a page once its work is done', () => {
	it('goes back to the page it was opened from, which stays in the history once', async () => {
		open(HOME);
		open(ACCOUNT);
		await leave(HOME);
		expect(here()).toEqual(['/services', HOME]);
	});

	it('goes back to that page also when it stood on one of its views', async () => {
		open(`${HOME}?view=map`);
		open(ACCOUNT);
		await leave(HOME);
		expect(here()).toEqual(['/services', `${HOME}?view=map`]);
	});

	it('gives its place to a page it was not opened from', async () => {
		open('/services/library/libraries');
		open(LOGIN);
		await leave(HOME);
		expect(here()).toEqual(['/services', '/services/library/libraries', HOME]);
	});

	it('gives its place when the address was opened in the app as the first one', async () => {
		tab.entries = [{ href: ACCOUNT, state: {} }];
		await start();
		await leave(HOME);
		expect(here()).toEqual([HOME]);
	});

	it('still knows the page before after another page was opened and left again', async () => {
		open(HOME);
		open(ACCOUNT);
		open(LOGIN);
		await leave(ACCOUNT);
		expect(here()).toEqual(['/services', HOME, ACCOUNT]);
		await leave(HOME);
		expect(here()).toEqual(['/services', HOME]);
	});

	it('still knows it after the page was loaded again', async () => {
		open(HOME);
		open(ACCOUNT);
		await start();
		await leave(HOME);
		expect(here()).toEqual(['/services', HOME]);
	});

	it('does not take what a page loaded again was opened from for the next page', async () => {
		open(HOME);
		open(LOGIN);
		vi.resetModules();
		helper = await import('./leavePage.ts');
		tab.entries[tab.at].state = {};
		// Left before the page itself was there.
		tab.entries.push({ href: ACCOUNT, state: {} });
		tab.at += 1;
		leave = helper.pageLeaver();
		await leave(HOME);
		expect(here()).toEqual(['/services', HOME, LOGIN, HOME]);
	});

	it('drops it when Back is pressed before the page loaded again is there', async () => {
		open(HOME);
		open(ACCOUNT);
		vi.resetModules();
		helper = await import('./leavePage.ts');
		tab.at -= 1;
		popped.dispatchEvent(new Event('popstate'));
		// The router does not listen yet, and writes the address it started on.
		tab.entries[tab.at] = { href: ACCOUNT, state: {} };
		leave = helper.pageLeaver();
		await leave(HOME);
		expect(here()).toEqual(['/services', HOME]);
	});

	it('leaves another entry of the same address what that one was opened from', async () => {
		open(HOME);
		open(ACCOUNT);
		const own = { ...tab.entries[tab.at].state };
		open(HOME);
		open(LOGIN);
		open(ACCOUNT);
		vi.resetModules();
		helper = await import('./leavePage.ts');
		tab.at -= 3;
		popped.dispatchEvent(new Event('popstate'));
		leave = helper.pageLeaver();
		expect(tab.entries[tab.at].state).toEqual(own);
	});

	it('still knows the list after its items were opened one in place of the other', async () => {
		open(HOME);
		open(`${HOME}/1`);
		await helper.replacePage(`${HOME}/2` as ResolvedPathname);
		await helper.replacePage(`${HOME}/3` as ResolvedPathname);
		expect(here()).toEqual(['/services', HOME, `${HOME}/3`]);
		await leave(HOME);
		expect(here()).toEqual(['/services', HOME]);
	});

	it('settles also when a guard keeps the student on the page', async () => {
		open(HOME);
		open(ACCOUNT);
		tab.guarded = true;
		await leave(HOME);
		expect(here()).toEqual(['/services', HOME, ACCOUNT]);
	});

	it('leaves alone what the router keeps in the entry', () => {
		open(HOME);
		open(ACCOUNT);
		expect(tab.entries[tab.at].state).toMatchObject({ router: ACCOUNT });
	});
});
