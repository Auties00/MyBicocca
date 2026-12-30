import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { stubPage } from '#lib/testing/page.ts';

const leave = vi.hoisted(() => vi.fn());
const show = vi.hoisted(() => vi.fn(() => leave));
const blank = vi.hoisted(() => () => ({ default: () => ({}) }));
const inner = vi.hoisted(() => () => ({
	default: (anchor: unknown, props: { children?: (anchor: unknown) => void }) => {
		props.children?.(anchor);
		return {};
	}
}));
let address = $state.raw(new URL('https://app.test/services/coffeecapp'));
vi.mock('$app/navigation', () => ({
	goto: async () => {},
	afterNavigate: () => {},
	replaceState: () => {}
}));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('$app/state', () => ({
	page: {
		state: {},
		get url() {
			return address;
		}
	}
}));
vi.mock('#lib/data/session.svelte.ts', () => ({ session: { current: { account: { id: 'a' } } } }));
vi.mock('#lib/data/query.svelte.ts', () => {
	const info = { wallet: { subWallets: [{ id: 'w' }] }, ccards: [{ id: 'card', pan: '1234' }] };
	return { query: () => ({ data: { uid: 'u1', info, tagUid: null }, refresh: async () => {} }) };
});
vi.mock('../queries.ts', () => ({ accountOptions: () => ({}) }));
vi.mock('../session.ts', () => ({
	followLink: () => undefined,
	isLinkEnded: () => false,
	invalidateAccount: () => undefined
}));
vi.mock('../api.ts', () => ({ paymentSystems: async () => [] }));
vi.mock('../topUp.svelte.ts', () => ({
	topUpOf: () => ({ out: true, cardId: 'card', pending: null, failure: '', unclear: false, show })
}));
vi.mock('#lib/shell/nav.ts', () => ({ shellHref: (path: string) => path }));
vi.mock('#lib/ui/letterKey.svelte.ts', () => ({ letterKey: () => undefined }));
vi.mock('#lib/ui/media.ts', () => ({ expanded: { current: false }, compact: { current: true } }));
vi.mock('#lib/ui/Page.svelte', inner);
vi.mock('#lib/ui/PullToRefresh.svelte', inner);
vi.mock('#lib/ui/PageHeader.svelte', blank);
vi.mock('#lib/ui/ListGroup.svelte', blank);
vi.mock('#lib/ui/SegmentedControl.svelte', blank);
vi.mock('#lib/ui/Skeleton.svelte', blank);
vi.mock('./AccountPanel.svelte', blank);
vi.mock('./CardsPanel.svelte', blank);
vi.mock('./DispenserDialog.svelte', blank);
vi.mock('./SignInPanel.svelte', blank);
vi.mock('./TagPanel.svelte', blank);
vi.mock('./WalletPanel.svelte', blank);

let shown: object;
let page: Document;
let columns: string;

beforeEach(async () => {
	const dom = stubPage();
	const query = { matches: false, addEventListener() {}, removeEventListener() {} };
	const screen = { width: 400, height: 800, addEventListener() {} };
	Object.assign(dom, { screen, innerWidth: 400, innerHeight: 800, matchMedia: () => query });
	page = dom.document as unknown as Document;
	columns = '400px';
	vi.stubGlobal('getComputedStyle', () => ({
		fontSize: '16px',
		get gridTemplateColumns() {
			return columns;
		},
		getPropertyValue: () => ''
	}));
	address = new URL('https://app.test/services/coffeecapp');
	show.mockClear();
	leave.mockClear();
}, 60_000);
afterEach(async () => {
	await unmount(shown);
	vi.unstubAllGlobals();
});

async function open() {
	const { default: CoffeecAppPage } = await import('./CoffeecAppPage.svelte');
	shown = mount(CoffeecAppPage, { target: page.body });
	flushSync();
	await new Promise((resolve) => setTimeout(resolve, 20));
	flushSync();
	expect(page.querySelector('.pay-cards')).not.toBeNull();
	expect(show).toHaveBeenCalledOnce();
	expect(leave).not.toHaveBeenCalled();
}
const go = (search: string) => {
	address = new URL('https://app.test/services/coffeecapp' + search);
	flushSync();
};

it("counts the top-up as out of sight on a part's own page, so that its end is told in a toast", async () => {
	await open();
	go('?view=cards');
	expect(page.querySelector('.pay-cards')!.closest('[hidden]')).not.toBeNull();
	expect(leave).toHaveBeenCalledOnce();
	go('');
	expect(show).toHaveBeenCalledTimes(2);
}, 60_000);

it('but not where the parts stand beside it', async () => {
	columns = '600px 300px';
	await open();
	go('?view=cards');
	expect(leave).not.toHaveBeenCalled();
}, 60_000);
