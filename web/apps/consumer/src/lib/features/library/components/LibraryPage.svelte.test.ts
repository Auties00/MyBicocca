import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { stubPage } from '#lib/testing/page.ts';

vi.mock('$app/navigation', () => ({ goto: async () => {} }));
vi.mock('$app/state', () => ({ page: { state: {}, url: new URL('https://app.test/') } }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('#lib/data/session.svelte.ts', () => ({ session: { current: {} } }));
/** What the listing and the library's own page have answered so far. */
const answers = vi.hoisted(() => ({ read: (name: string): object => ({ name }) }));
vi.mock('#lib/data/query.svelte.ts', async (original) => ({
	...(await original<typeof import('#lib/data/query.svelte.ts')>()),
	query: (options: () => string) => ({
		get data() {
			return (answers.read(options()) as { data?: unknown }).data;
		},
		get error() {
			return (answers.read(options()) as { error?: unknown }).error;
		},
		refresh: async () => {}
	})
}));
vi.mock('../queries.ts', async (original) => ({
	...(await original<typeof import('../queries.ts')>()),
	librariesQuery: () => 'libraries',
	liveDataQuery: () => 'live',
	siteQuery: () => 'site',
	weekTimetableQuery: () => 'week'
}));
vi.mock('../model.ts', async (original) => ({
	...(await original<typeof import('../model.ts')>()),
	bookableLibraries: (cards: unknown) => cards
}));
for (const part of ['Facilities', 'LibraryInfo', 'CrowdingWeek'])
	vi.doMock(`./${part}.svelte`, () => ({ default: () => ({}) }));

const PICTURE = 'https://pictures.test/library.jpeg';
const card = (picture: string | null) => ({
	data: [{ id: 'a', name: 'Biblioteca', place: null, picture }]
});
const site = (...pictures: string[]) => ({
	data: { primaryName: 'Biblioteca', secondaryName: '', pictures }
});

let dom: ReturnType<typeof stubPage>;
let page: Document;
let shown: object | undefined;
let given = $state.raw<Record<string, object>>({});
const photo = () => page.querySelector('.photo');

async function opened(at: Record<string, object>) {
	given = at;
	const { default: LibraryPage } = await import('./LibraryPage.svelte');
	shown = mount(LibraryPage, { target: page.body, props: { siteId: 'a' } });
	flushSync();
}
function answer(more: Record<string, object>) {
	given = { ...given, ...more };
	flushSync();
}

beforeEach(() => {
	dom = stubPage();
	const query = { matches: false, addEventListener() {}, removeEventListener() {} };
	const screen = { width: 1280, height: 800, addEventListener() {} };
	Object.assign(dom, { screen, innerWidth: 1280, innerHeight: 800, matchMedia: () => query });
	page = dom.document as unknown as Document;
	answers.read = (name) => given[name] ?? {};
});
afterEach(async () => {
	if (shown) await unmount(shown);
	shown = undefined;
	vi.unstubAllGlobals();
});

it('keeps the room of a picture that does not load', async () => {
	await opened({ libraries: card(PICTURE) });
	expect(photo()!.localName).toBe('img');
	photo()!.dispatchEvent(new dom.Event('error') as unknown as Event);
	flushSync();
	expect(photo()!.localName).toBe('div');
	expect(photo()!.getAttribute('aria-hidden')).toBe('true');
	// Another address is another try.
	answer({ site: site(`${PICTURE}?2`) });
	expect(photo()!.localName).toBe('img');
});

it.each([
	['the listing', { libraries: card(null) }],
	['the library’s page', { site: site() }],
	['a page that fails', { site: { error: { kind: 'network' } } }]
])('keeps the room it had while it waited, when %s brings no picture', async (_, come) => {
	await opened({});
	expect(photo()!.localName).toBe('div');
	answer(come);
	expect(photo()?.localName).toBe('div');
});

it('makes no room where it is known from the start that there is no picture', async () => {
	await opened({ libraries: card(null) });
	expect(photo()).toBeNull();
	answer({ site: site() });
	expect(photo()).toBeNull();
});
