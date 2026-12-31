import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { m } from '#lib/paraglide/messages.js';
import { DataFailure } from '#lib/data/errors.ts';
import { stubPage } from '#lib/testing/page.ts';

const DAY = '2027-01-11';
const lists = vi.hoisted(() => ({ read: (name: string): unknown => name, at: (): number => 1 }));
const placeOrder = vi.hoisted(() => vi.fn());
const unanswered = vi.hoisted(() => vi.fn(async (): Promise<unknown[]> => []));

vi.mock('$app/navigation', () => ({
	goto: async () => {},
	afterNavigate: () => {},
	replaceState: () => {}
}));
vi.mock('$app/state', () => ({ page: { state: {}, url: new URL('https://app.test/') } }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('#lib/data/session.svelte.ts', () => ({
	session: { current: { account: { id: 'a' }, api: {} } }
}));
vi.mock('#lib/data/accountStore.ts', () => ({
	accountStore: { secrets: async () => ({ mensaAllergenIds: [1] }), updateSecrets: async () => {} }
}));
vi.mock('#lib/data/query.svelte.ts', async (original) => ({
	...(await original<typeof import('#lib/data/query.svelte.ts')>()),
	invalidate: vi.fn(),
	query: (options: () => string | undefined) => ({
		get data() {
			const name = options();
			return name && lists.read(name);
		},
		status: 'success',
		get updatedAt() {
			return lists.at();
		},
		refresh: async () => {}
	})
}));
/** Settles once no press is under way: at once, unless a test holds one. */
const pressOver = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('#lib/ui/steady.svelte.ts', async (original) => ({
	...(await original<typeof import('#lib/ui/steady.svelte.ts')>()),
	pressOver
}));
vi.mock('../queries.ts', async (original) => ({
	...(await original<typeof import('../queries.ts')>()),
	menuOptions: () => 'menus',
	allergensOptions: () => 'allergens',
	accountOptions: () => 'account',
	serviceOptions: () => 'services',
	reservationOptions: () => 'orders',
	scheduleOptions: () => 'schedule',
	catalogOptions: () => 'catalog'
}));
vi.mock('../link.ts', () => ({
	followLink: () => undefined,
	isLinkEnded: () => false,
	withMensaAuth: async () => [{ total: null }, null]
}));
vi.mock('../order.ts', () => ({
	orders: { unanswered },
	placeOrder,
	settleOrders: async () => []
}));
vi.mock('./CatalogView.svelte', () => ({ default: () => ({}) }));
vi.mock('./SignUpDialog.svelte', () => ({ default: () => ({}) }));
vi.mock('./AccountManageDialog.svelte', () => ({ default: () => ({}) }));
/** What each question does once it is answered with yes, by its title. */
const confirmed = vi.hoisted(() => new Map<string, () => Promise<void>>());
vi.mock('#lib/ui/ConfirmDialog.svelte', () => ({
	default: (_: unknown, props: { title: string; onconfirm: () => Promise<void> }) => {
		confirmed.set(props.title, props.onconfirm);
		return {};
	}
}));
/** An open dialog's text and buttons stand in the page. */
vi.mock('#lib/ui/Dialog.svelte', async () => ({
	default: (await import('#lib/testing/OpenDialog.svelte')).default
}));

const meal = { id: 1, name: 'Pranzo', order: 1 };
const service = {
	id: 7,
	name: 'Mensa U12',
	menu: { id: 400 },
	mealTypes: {
		[DAY]: [{ ...meal, turns: [{ data: [{ id: 5, name: '12:30', bookable: true }] }] }]
	},
	locationDelivery: null
};
const dish = {
	id: 9,
	name: 'Risotto',
	majorAllergens: [],
	traceAllergens: [],
	customLetters: [],
	caloricIcon: null,
	image: null
};
const sent = {
	what: { day: DAY, when: '12:30', place: 'U12', dishes: ['Risotto'], known: [] },
	at: 1,
	until: 2
};

let page: Document;
let shown: object;
let services = $state.raw<object[]>([service]);
let orders = $state.raw<object[]>([]);
let readAt = $state(1);

beforeEach(async () => {
	vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${DAY}T09:00:00Z`) });
	const dom = stubPage();
	const query = { matches: false, addEventListener() {}, removeEventListener() {} };
	const screen = { width: 1280, height: 800, addEventListener() {} };
	Object.assign(dom, { screen, innerWidth: 1280, innerHeight: 800, matchMedia: () => query });
	page = dom.document as unknown as Document;
	services = [service];
	orders = [];
	readAt = 1;
	unanswered.mockResolvedValue([]);
	lists.at = () => readAt;
	lists.read = (name) =>
		({
			menus: [{ id: 400, name: 'Menù Bicocca' }],
			allergens: [],
			account: { id: 1 },
			services,
			orders,
			schedule: [
				{
					date: DAY,
					mealTypes: [{ ...meal, dishTypes: [{ id: 3, name: 'Primi', dishes: [dish] }] }]
				}
			]
		})[name];
	const { default: MensaPage } = await import('./MensaPage.svelte');
	shown = mount(MensaPage, { target: page.body });
	flushSync();
}, 60_000);
afterEach(async () => {
	await unmount(shown);
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

const button = (words: string) =>
	[...page.querySelectorAll('button')].find((one) =>
		`${one.getAttribute('aria-label') ?? ''} ${one.textContent}`.includes(words)
	);
function press(words: string) {
	const found = button(words);
	expect(found, words).toBeDefined();
	found!.click();
	flushSync();
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 400));
const told = () => page.body.textContent.split(m.mensa_order_unclear_title()).length - 1;

it('says why the canteen refused an order in its own words, under the app’s', async () => {
	const reason = 'Il turno delle 12:30 è chiuso.';
	placeOrder.mockRejectedValueOnce(
		new DataFailure({ kind: 'rejected', service: 'compass', status: 400, message: reason })
	);
	press(m.mensa_add_order());
	press(m.mensa_review_order());
	await settled();
	flushSync();
	press(m.mensa_place_order());
	await settled();
	flushSync();
	const { textContent } = page.body;
	expect(textContent).toContain(`«${reason}»`);
	expect(textContent.indexOf(m.mensa_order_failed())).toBeLessThan(textContent.indexOf(reason));
	expect(textContent).toContain(m.mensa_order_failed());
});

it('still says that an order got no answer once the canteen no longer offers what was ordered', async () => {
	placeOrder.mockImplementation(async () => {
		unanswered.mockResolvedValue([sent]);
		return { state: 'unclear' };
	});
	press(m.mensa_add_order());
	press(m.mensa_review_order());
	await settled();
	flushSync();
	press(m.mensa_place_order());
	await settled();
	flushSync();
	expect(told()).toBe(1);
	expect(button(m.mensa_order_send_anyway())).toBeDefined();

	services = [];
	flushSync();
	expect(told()).toBe(1);
	// Nothing could be sent: no button that does nothing.
	expect(button(m.mensa_order_send_anyway())).toBeUndefined();

	press('Chiudi');
	expect(told()).toBe(1);
	expect(placeOrder).toHaveBeenCalledOnce();
});

it('says that an order got no answer only once no press is under way', async () => {
	await settled();
	let lift!: () => void;
	pressOver.mockClear();
	pressOver.mockReturnValueOnce(new Promise<void>((resolve) => (lift = resolve)));
	unanswered.mockResolvedValue([sent]);
	readAt = 2;
	flushSync();
	await settled();
	flushSync();
	expect([pressOver.mock.calls.length, told()]).toEqual([1, 0]);
	lift();
	await settled();
	flushSync();
	expect(told()).toBe(1);
});

/* A row above the menu would go by itself moments later, and move what a finger is on. */
it('says over the page, not in it, that something was saved or cancelled', async () => {
	const { toast } = await import('#lib/ui/toast.svelte.ts');
	press(m.mensa_preferences());
	press(m.mensa_allergens_clear());
	await settled();
	flushSync();
	expect(toast.items.map((item) => item.message)).toEqual([m.mensa_saved()]);

	orders = [{ id: 3, status: { active: true, deletable: true }, dishes: [] }];
	press(m.mensa_orders());
	press(m.mensa_cancel());
	await confirmed.get(m.mensa_cancel_title())!();
	flushSync();
	expect(toast.items.map((item) => item.message)).toEqual([m.mensa_cancelled(), m.mensa_saved()]);
	for (const words of [m.mensa_saved(), m.mensa_cancelled()])
		expect(page.body.textContent).not.toContain(words);
});
