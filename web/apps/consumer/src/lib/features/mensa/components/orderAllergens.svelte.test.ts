import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
	decodeCompassDishDetail,
	decodeCompassMenuDish,
	type CompassAllergen
} from '@mybicocca/data-api/compass';
import { DataFailure } from '#lib/data/errors.ts';
import { cache } from '#lib/data/query.svelte.ts';
import { SentAlreadyError } from '#lib/data/sendOnce.ts';
import { m } from '#lib/paraglide/messages.js';
import { stubPage } from '#lib/testing/page.ts';

const DAY = '2027-01-11';
const lists = vi.hoisted(() => ({ read: (name: string): unknown => name }));
const getDishDetails = vi.hoisted(() => vi.fn());
const placeOrder = vi.hoisted(() => vi.fn());
const priced = vi.hoisted(() => vi.fn(async () => [{ total: null }, null]));
const secrets = vi.hoisted(() => ({ chosen: {} as object }));

vi.mock('$app/navigation', () => ({
	goto: async () => {},
	afterNavigate: () => {},
	replaceState: () => {}
}));
vi.mock('$app/state', () => ({ page: { state: {}, url: new URL('https://app.test/') } }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('#lib/data/session.svelte.ts', () => ({
	session: { current: { account: { id: 'a' }, api: { compass: { menu: { getDishDetails } } } } }
}));
vi.mock('#lib/data/accountStore.ts', () => ({
	accountStore: { secrets: async () => secrets.chosen, updateSecrets: async () => {} }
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
		updatedAt: 1,
		refresh: async () => {}
	})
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
	withMensaAuth: priced
}));
vi.mock('../order.ts', () => ({
	orders: { unanswered: async () => [] },
	placeOrder,
	settleOrders: async () => []
}));
vi.mock('./SignUpDialog.svelte', () => ({ default: () => ({}) }));
vi.mock('./AccountManageDialog.svelte', () => ({ default: () => ({}) }));
vi.mock('#lib/ui/ConfirmDialog.svelte', () => ({ default: () => ({}) }));
/** An open window's text and buttons stand in the page. */
vi.mock('#lib/ui/Dialog.svelte', async () => ({
	default: (await import('#lib/testing/OpenDialog.svelte')).default
}));
vi.mock('#lib/ui/Overlay.svelte', async () => ({
	default: (await import('#lib/testing/OpenDialog.svelte')).default
}));

/* Ids Compass has no words of ours for: they are named as it sends them. */
const allergen = (id: number, name: string): CompassAllergen => ({
	id,
	name,
	shortName: null,
	required: null,
	image: null,
	type: 'allergene',
	group: null
});
const MILK = allergen(9001, 'Latte');
const NUTS = allergen(9002, 'Noci');
const EGGS = allergen(9003, 'Uova');

const holding = (majorAllergens: CompassAllergen[], traceAllergens: CompassAllergen[] = []) => ({
	majorAllergens,
	traceAllergens
});
const dish = (id: number, name: string, holds = holding([])) => ({
	id,
	name,
	...holds,
	customLetters: [],
	caloricIcon: null,
	image: null
});
/** The menu names the milk alone; the dish's own details, the eggs too, and the nuts in traces. */
const risotto = dish(9, 'Risotto', holding([MILK]));
const detailsOf = (holds = holding([])) => ({
	name: 'Risotto',
	...holds,
	description: null,
	image: null,
	ingredients: [],
	customLetters: []
});
const MORE = holding([EGGS], [MILK, NUTS]);
const ALL = ['contains: Latte, Uova', 'trace: Noci'];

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

let page: Document;
let shown: object | undefined;

async function open(
	dishes = [risotto],
	{ chosen = [MILK, NUTS, EGGS], hide = false, orders = [] as object[] } = {}
) {
	secrets.chosen = {
		mensaAllergenIds: chosen.map(({ id }) => id),
		mensaHideAllergenDishes: hide
	};
	lists.read = (name) =>
		({
			menus: [{ id: 400, name: 'Menù Bicocca' }],
			allergens: [MILK, NUTS, EGGS],
			account: { id: 1 },
			services: [service],
			orders,
			schedule: [
				{ date: DAY, mealTypes: [{ ...meal, dishTypes: [{ id: 3, name: 'Primi', dishes }] }] }
			],
			catalog: dishes
		})[name];
	const { default: MensaPage } = await import('./MensaPage.svelte');
	shown = mount(MensaPage, { target: page.body });
	await settled();
}

beforeEach(async () => {
	vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${DAY}T09:00:00Z`) });
	const dom = stubPage();
	/* A wide window: the open dish and the order stand beside the menu. */
	const matchMedia = (asked: string) => ({
		matches: 1280 >= Number(/min-width: (\d+)px/.exec(asked)?.[1]) !== asked.startsWith('not'),
		addEventListener() {},
		removeEventListener() {}
	});
	const screen = { width: 1280, height: 800, addEventListener() {} };
	Object.assign(dom, { screen, innerWidth: 1280, innerHeight: 800, matchMedia });
	page = dom.document as unknown as Document;
	getDishDetails.mockReset().mockResolvedValue(detailsOf(MORE));
	placeOrder.mockReset();
	priced.mockClear();
	await cache.remove(['public']);
}, 60_000);
afterEach(async () => {
	if (shown) await unmount(shown);
	shown = undefined;
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

async function settled(ms = 0) {
	for (let turn = 0; turn < 5; turn++) {
		await new Promise((resolve) => setTimeout(resolve, turn ? 0 : ms));
		flushSync();
	}
}
const button = (words: string) =>
	[...page.querySelectorAll('button')].find((one) =>
		`${one.getAttribute('aria-label') ?? ''} ${one.textContent}`.includes(words)
	);
async function press(words: string) {
	const found = button(words);
	expect(found, words).toBeDefined();
	found!.click();
	flushSync();
	await settled();
}
/** The warnings under `root`, each with its kind. */
const warnings = (root: string) =>
	[...page.querySelectorAll(`${root} .warning-badge`)].map(
		(one) =>
			`${one.classList.contains('contains') ? 'contains' : 'trace'}: ${one.textContent.replace(/^[^:]*:/, '').trim()}`
	);
const said = (words: string) => page.body.textContent.split(words).length - 1;
const add = () => press(`${m.mensa_add_order()}: Risotto`);

it('the order names an allergen only the dish’s own details name, without the dish being opened', async () => {
	await open();
	expect(warnings('.dish-name')).toEqual(['contains: Latte']);
	await add();
	expect(getDishDetails.mock.calls).toEqual([[9]]);
	expect(warnings('.cart-card')).toEqual(ALL);
	await press(m.mensa_review_order());
	expect(warnings('.order-dialog-body')).toEqual(ALL);
	expect(said(m.mensa_allergens_checking())).toBe(0);
	// The menu too, and the dish's own window, from the same answer.
	expect(warnings('.dish-name')).toEqual(ALL);
	page.querySelector<HTMLButtonElement>('.dish-name')!.click();
	await settled();
	expect(warnings('.dish-detail')).toEqual(ALL);
	expect(getDishDetails).toHaveBeenCalledOnce();
	// Out of the order again, it is still known.
	await press(m.mensa_remove_order());
	expect(warnings('.dish-name')).toEqual(ALL);
});

it('an order never waits for the details: it says they are missing, and its price is asked once', async () => {
	let answer!: (detail: object) => void;
	getDishDetails.mockReturnValue(new Promise((resolve) => (answer = resolve)));
	placeOrder.mockResolvedValue({ state: 'placed', id: null });
	await open();
	await add();
	await settled(200);
	expect(priced).toHaveBeenCalledOnce();
	await press(m.mensa_review_order());
	expect(warnings('.order-dialog-body')).toEqual(['contains: Latte']);
	expect(page.querySelector('.order-dialog-body')!.textContent).toContain(
		m.mensa_allergens_checking()
	);
	expect(button(m.mensa_place_order())!.hasAttribute('disabled')).toBe(false);

	answer(detailsOf(MORE));
	await settled(200);
	expect(warnings('.order-dialog-body')).toEqual(ALL);
	expect(said(m.mensa_allergens_checking())).toBe(0);
	expect(priced).toHaveBeenCalledOnce();
});

it('says that the details couldn’t be loaded, and asks for them again as the order is opened', async () => {
	getDishDetails.mockRejectedValue(new DataFailure({ kind: 'offline' }));
	await open();
	await add();
	expect(warnings('.cart-card')).toEqual(['contains: Latte']);
	expect(page.querySelector('.cart-card')!.textContent).toContain(m.mensa_allergens_menu_only());
	expect(getDishDetails).toHaveBeenCalledOnce();

	getDishDetails.mockResolvedValue(detailsOf(MORE));
	await press(m.mensa_review_order());
	expect(getDishDetails).toHaveBeenCalledTimes(2);
	expect(warnings('.order-dialog-body')).toEqual(ALL);
	expect(said(m.mensa_allergens_menu_only())).toBe(0);
});

it('says nothing of the details to one who chose no allergen', async () => {
	getDishDetails.mockRejectedValue(new DataFailure({ kind: 'offline' }));
	await open([risotto], { chosen: [] });
	await add();
	expect(getDishDetails).not.toHaveBeenCalled();
	expect(said(m.mensa_allergens_menu_only())).toBe(0);
	expect(warnings('.cart-card')).toEqual([]);
});

it('hides a dish whose details name what the menu’s entry doesn’t, unless it is in the order', async () => {
	await open([risotto, dish(10, 'Orzo')], { chosen: [EGGS], hide: true });
	const names = () => [...page.querySelectorAll('.dish-name strong')].map((one) => one.textContent);
	expect(names()).toEqual(['Risotto', 'Orzo']);
	await add();
	expect(names()).toEqual(['Risotto', 'Orzo']);
	expect(warnings('.dish-name')).toEqual(['contains: Uova']);
	expect(warnings('.cart-card')).toEqual(['contains: Uova']);
	await press(m.mensa_remove_order());
	expect(names()).toEqual(['Orzo']);
	await press(m.mensa_catalog_tab());
	expect(names()).toEqual(['Orzo']);
});

const openDish = async () => {
	page.querySelector<HTMLButtonElement>('.dish-name')!.click();
	await settled();
};

it('“no allergens declared” only where the menu and the details were both read', async () => {
	const none = m.mensa_allergens_none();
	getDishDetails.mockResolvedValue(detailsOf());
	await open([dish(9, 'Risotto')], { chosen: [] });
	await openDish();
	expect(said(none)).toBe(1);
});

it.each<[string, object | undefined, ReturnType<typeof dish>, string | undefined]>([
	['the details name one', detailsOf(MORE), dish(9, 'Risotto'), undefined],
	['the menu names one', detailsOf(), risotto, undefined],
	['the details are not there', undefined, dish(9, 'Risotto'), 'menu only']
])('never where %s', async (_, detail, entry, instead) => {
	if (detail) getDishDetails.mockResolvedValue(detail);
	else getDishDetails.mockRejectedValue(new DataFailure({ kind: 'offline' }));
	await open([entry], { chosen: [] });
	await openDish();
	expect(said(m.mensa_allergens_none())).toBe(0);
	expect(said(m.mensa_allergens_menu_only())).toBe(instead ? 1 : 0);
});

it('an order without an answer keeps what its dishes hold, and tells it again', async () => {
	await open();
	await add();
	placeOrder.mockImplementation(async (_scope, _order, what) => {
		throw new SentAlreadyError([{ what, at: 1, until: 2 }], false);
	});
	await press(m.mensa_review_order());
	await settled(200);
	await press(m.mensa_place_order());
	const [[, , kept]] = placeOrder.mock.calls;
	expect(kept.dishes).toEqual(['Risotto']);
	expect(kept.held).toEqual([{ id: 9, ...holding([MILK, EGGS], [NUTS]) }]);
	expect(said(m.mensa_order_unclear_title())).toBe(1);
	expect(warnings('.outcome')).toEqual(ALL);
});

it('one kept by an older version of the app still names its dishes', async () => {
	await open();
	await add();
	const what = { day: DAY, when: '12:30', place: 'U12', dishes: ['Orzo'], known: [] };
	placeOrder.mockRejectedValue(new SentAlreadyError([{ what, at: 1, until: 2 }], false));
	await press(m.mensa_review_order());
	await settled(200);
	await press(m.mensa_place_order());
	expect(page.querySelector('.outcome')!.textContent).toContain('Orzo');
	expect(warnings('.outcome')).toEqual([]);
});

it('an order already placed warns of the same', async () => {
	const placed = {
		id: 70,
		date: DAY,
		dishes: [{ ...risotto, qty: 1 }],
		status: { active: true, deletable: false },
		menu: null,
		mealType: null,
		service: null
	};
	await open([risotto], { orders: [placed] });
	await press(m.mensa_orders());
	expect(warnings('.reservation-card')).toEqual(ALL);
});

it('the arrows go on from a dish whose details name a hidden allergen', async () => {
	getDishDetails.mockImplementation(async (id: number) => detailsOf(id === 10 ? MORE : undefined));
	await open([dish(9, 'Risotto'), dish(10, 'Orzo'), dish(11, 'Farro')], {
		chosen: [EGGS],
		hide: true
	});
	await openDish();
	const place = () => page.querySelector('.detail-nav-count')?.textContent;
	expect(place()).toBe('1 / 3');
	await press(m.mensa_dish_next());
	expect(place()).toBe('2 / 3');
	expect(warnings('.dish-detail')).toEqual(['contains: Uova']);
	await press(m.mensa_dish_next());
	expect(page.querySelector('.dish-detail')!.textContent).toContain('Farro');
	expect(place()).toBe('2 / 2');
});

it('an old copy whose renewal failed still warns, but never says that there is none', async () => {
	getDishDetails.mockImplementation(async (id: number) => detailsOf(id === 10 ? MORE : undefined));
	const dishes = [dish(9, 'Risotto'), dish(10, 'Orzo'), dish(11, 'Farro', holding([MILK]))];
	await open(dishes, { chosen: [EGGS] });
	await openDish();
	expect(said(m.mensa_allergens_none())).toBe(1);
	await press(m.mensa_dish_next());
	await press(m.mensa_dish_next());
	await unmount(shown!);
	page.body.innerHTML = '';

	getDishDetails.mockReset().mockRejectedValue(new DataFailure({ kind: 'offline' }));
	vi.setSystemTime(new Date(`${DAY}T09:00:00Z`).getTime() + 3 * 86_400_000);
	await open(dishes, { chosen: [EGGS] });
	await openDish();
	expect(getDishDetails).toHaveBeenCalled();
	expect(said(m.mensa_allergens_none())).toBe(0);
	expect(said(m.mensa_allergens_menu_only())).toBe(1);
	await press(m.mensa_dish_next());
	expect(warnings('.dish-detail')).toEqual(['contains: Uova']);
	expect(said(m.mensa_allergens_menu_only())).toBe(0);
	await press(m.mensa_dish_next());
	expect(said(m.mensa_allergens_menu_only())).toBe(1);
});

it('the menu warns by the details the device kept, without asking for any', async () => {
	const stored = vi
		.spyOn(cache, 'peekStored')
		.mockImplementation(async (key) => (key.includes(9) ? detailsOf(MORE) : undefined) as never);
	await open([risotto, dish(10, 'Orzo')]);
	expect(warnings('.dish-name')).toEqual(ALL);
	expect(getDishDetails).not.toHaveBeenCalled();
	stored.mockRestore();
});

/** As the canteen's answers come: read by the app's own decoder. */
const sent = { ID: 9001, Name: 'Latte' };
const whole = { ID: 9, Name: 'Risotto', MajorAllergens: [], TraceAllergens: [], Ingredients: [] };
const entryOf = (json: object) =>
	({ ...dish(9, 'Risotto'), ...decodeCompassMenuDish({ ...whole, ...json }) }) as ReturnType<
		typeof dish
	>;
const answerOf = (json: object) => decodeCompassDishDetail({ ...whole, ...json })!;

it.each<[string, unknown]>([
	['is absent', undefined],
	['is null', null],
	['is of another type', 'LATTE'],
	['holds texts', ['LATTE']],
	['holds one without a code', [sent, { Name: 'Uova' }]]
])('a list of allergens that %s is missing, not empty', async (_, list) => {
	for (const damaged of [{ MajorAllergens: list }, { TraceAllergens: list }])
		for (const [entry, answer] of [
			[damaged, {}],
			[{}, damaged]
		]) {
			getDishDetails.mockReset().mockResolvedValue(answerOf(answer));
			await cache.remove(['public']);
			await open([entryOf(entry)], { chosen: [EGGS], hide: true });
			await openDish();
			const detail = page.querySelector('.dish-detail')!.textContent;
			expect(detail).toContain('Risotto');
			expect(detail).toContain(m.mensa_allergens_missing());
			expect(detail).not.toContain(m.mensa_allergens_none());
			await add();
			expect(page.querySelector('.cart-card')!.textContent).toContain(m.mensa_allergens_missing());
			await unmount(shown!);
			shown = undefined;
			page.body.innerHTML = '';
		}
});

it('what the other lists name is told all the same', async () => {
	getDishDetails.mockResolvedValue(answerOf({ MajorAllergens: null, TraceAllergens: [sent] }));
	await open([entryOf({})]);
	await add();
	expect(warnings('.cart-card')).toEqual(['trace: Latte']);
	expect(page.querySelector('.cart-card')!.textContent).toContain(m.mensa_allergens_missing());
});

it('an allergen with a code the app doesn’t know goes by the canteen’s own name', async () => {
	getDishDetails.mockResolvedValue(
		answerOf({ MajorAllergens: [{ ID: 987654, Name: 'Lupino nuovo' }] })
	);
	await open([entryOf({})], { chosen: [] });
	await openDish();
	expect(page.querySelector('.dish-detail')!.innerHTML).toContain('Lupino nuovo');
	expect(said(m.mensa_allergens_none())).toBe(0);
	expect(said(m.mensa_allergens_missing())).toBe(0);
});

it.each<[string, object, boolean]>([
	['names none', { allergensIds: [] }, true],
	['names one', { allergensIds: [9001] }, false],
	['has a damaged list', { allergensIds: 'LATTE' }, false],
	['has a damaged id', { allergensIds: ['LATTE'] }, false],
	['has the number of the note on frozen food, which no list names', { allergensIds: [19] }, false],
	['has no list', {}, false],
	['has null for a list', { allergensIds: null }, false]
])('“no allergens declared” where an ingredient %s: %#', async (_, more, none) => {
	getDishDetails.mockResolvedValue(answerOf({ Ingredients: [{ ID: 1, Name: 'Burro', ...more }] }));
	await open([entryOf({})], { chosen: [] });
	await openDish();
	expect(said(m.mensa_allergens_none())).toBe(none ? 1 : 0);
	expect(said(m.mensa_allergens_missing())).toBe(none ? 0 : 1);
});

it('the lists’ own note on frozen food is no allergen, on an ingredient neither', async () => {
	const frozen = { ID: 19, Name: 'Contiene ingredienti surgelati/congelati' };
	const Ingredients = [{ ID: 1, Name: 'Piselli', allergensIds: [19] }];
	getDishDetails.mockResolvedValue(answerOf({ MajorAllergens: [frozen], Ingredients }));
	await open([entryOf({ MajorAllergens: [frozen] })], { chosen: [] });
	await openDish();
	expect(said(m.mensa_allergens_none())).toBe(1);
	expect(said(m.mensa_allergens_missing())).toBe(0);
});

it.each<[string, unknown]>([
	['is absent', undefined],
	['is null', null],
	['is an object', { ID: 1, Name: 'Burro', allergensIds: [7] }],
	['holds a text', [{ ID: 1, Name: 'Burro', allergensIds: [7] }, 'Sale']],
	['holds nothing in one place', [{ ID: 1, Name: 'Burro', allergensIds: [7] }, null]],
	['holds one without a name', [{ ID: 1, allergensIds: [7] }]]
])('never “no allergens declared” where the list of ingredients %s', async (_, Ingredients) => {
	getDishDetails.mockResolvedValue(answerOf({ Ingredients }));
	await open([entryOf({})], { chosen: [] });
	await openDish();
	expect(page.querySelector('.dish-detail')!.textContent).toContain('Risotto');
	expect(said(m.mensa_allergens_none())).toBe(0);
	expect(said(m.mensa_allergens_missing())).toBe(1);
});

it('a placed order without lists goes by the dish’s own details', async () => {
	const placed = {
		id: 70,
		date: DAY,
		dishes: [{ ...risotto, majorAllergens: null, traceAllergens: null, qty: 1 }],
		status: { active: true, deletable: false },
		menu: null,
		mealType: null,
		service: null
	};
	await open([risotto], { orders: [placed] });
	await press(m.mensa_orders());
	expect(warnings('.reservation-card')).toEqual(['contains: Uova', 'trace: Latte, Noci']);
	expect(said(m.mensa_allergens_missing())).toBe(0);
});
