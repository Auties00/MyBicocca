/* The search index under a press: nothing it reads by itself moves the palette's rows. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SessionScope } from '#lib/data/session.svelte.ts';

/** The page's window: there before the modules are, which watch it from then on. */
const view = vi.hoisted(() => {
	const matchMedia = () => Object.assign(new EventTarget(), { matches: false });
	const window = Object.assign(new EventTarget(), { matchMedia });
	/** What Svelte looks for as the icons load: nothing is drawn here. */
	class Node {
		get firstChild() {
			return null;
		}
		get nextSibling() {
			return null;
		}
	}
	const document = new EventTarget();
	Object.assign(globalThis, { window, document, Node, Element: class {}, Text: class {} });
	return window;
});
const load = vi.hoisted(() => ({ courses: vi.fn(), quiet: async () => [] as never[] }));
const persisted = { staleMs: 0, persist: true } as const;
vi.mock('#lib/features/elearning/queries.ts', () => ({
	enrolledCoursesQuery: () => ({ key: ['acct', 'a', 'courses'], load: load.courses }),
	courseDeadlinesQuery: () => ({ key: ['acct', 'a', 'deadlines'], load: load.quiet })
}));
vi.mock('#lib/features/map/queries.ts', () => ({
	roomsCatalogQuery: () => ({ key: ['rooms'], load: load.quiet })
}));
vi.mock('#lib/features/services/sources.ts', async (original) => ({
	...(await original<typeof import('#lib/features/services/sources.ts')>()),
	invoicesQuery: () => ({ key: ['acct', 'a', 'invoices'], load: load.quiet, policy: persisted })
}));

const { cache } = await import('#lib/data/query.svelte.ts');
const { SearchIndex } = await import('./index.svelte.ts');

const scope = { account: { id: 'a', careers: [] } } as unknown as SessionScope;
const after = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const tell = (type: string) => view.dispatchEvent(new Event(type));
let index: InstanceType<typeof SearchIndex>;

beforeEach(() => {
	vi.useFakeTimers();
	index = new SearchIndex();
});
afterEach(async () => {
	index.close();
	tell('click');
	await after(0);
	await cache.remove([]);
	vi.restoreAllMocks();
	vi.useRealTimers();
});

it('takes what a query brings, or that it failed, only once the press has had its click', async () => {
	let fail!: (error: Error) => void;
	load.courses.mockReturnValue(new Promise((_, reject) => (fail = reject)));
	index.open(scope);
	await after(10);
	expect(index.loading).toBe(true);
	tell('pointerdown');
	fail(new TypeError('refused'));
	await after(100);
	expect([index.loading, index.notice]).toEqual([true, undefined]);
	tell('click');
	await after(0);
	expect(index.loading).toBe(false);
	expect(index.notice).toBeDefined();
});

it('takes what is kept only once the press has had its click', async () => {
	load.courses.mockResolvedValue([]);
	let kept!: (value: unknown) => void;
	vi.spyOn(cache, 'peekStored').mockReturnValue(
		new Promise((resolve) => (kept = resolve)) as never
	);
	index.open(scope);
	await after(10);
	tell('pointerdown');
	kept([]);
	await after(100);
	expect(index.loading).toBe(true);
	tell('click');
	await after(0);
	expect(index.loading).toBe(false);
});
