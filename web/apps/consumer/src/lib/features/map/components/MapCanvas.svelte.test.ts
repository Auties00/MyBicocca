import { parseHTML } from 'linkedom';
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Building } from '../catalog.ts';

vi.mock('./Pins.svelte', () => ({ default: () => ({}) }));
vi.mock('./BuildingPin.svelte', () => ({
	PIN_HEIGHT: 48,
	CHOSEN_HEIGHT: 64,
	pinHead: (x: number, y: number) => ({ x, y: y - 27, r: 19 })
}));
vi.mock('../palette.ts', () => ({ resolveColors: () => ({}) }));
vi.mock('#lib/ui/theme.svelte.ts', () => ({ theme: { resolved: 'light', palette: 'crimson' } }));
vi.mock('#lib/ui/media.ts', () => ({ reducedMotion: motion }));

/** What a map was told, in order, and where it stands. */
interface FakeMap {
	calls: string[];
	jumps: unknown[];
	/** How far from the middle of its room the camera for all the pins was asked for. */
	offsets: [number, number][];
	stands: { center: { lng: number; lat: number }; zoom: number; padding: object };
	removed: number;
	moving: boolean;
	/** What the pins live in. */
	holds: Element;
	tell(name: string, event?: object): void;
}

const { maps, motion, screen, slow } = vi.hoisted(() => ({
	maps: [] as FakeMap[],
	motion: { current: true },
	screen: { width: 800 },
	slow: { until: undefined as Promise<void> | undefined }
}));

vi.mock('../basemap.ts', () => ({
	createBasemap: async () => {
		await slow.until;
		const heard: [string, (event: object) => void][] = [];
		const holds = document.createElement('div');
		const canvas = { clientWidth: screen.width, clientHeight: 600 };
		const map: FakeMap & Record<string, unknown> = {
			calls: [],
			jumps: [],
			offsets: [],
			stands: { center: { lng: 0, lat: 0 }, zoom: 13, padding: { top: 0 } },
			removed: 0,
			moving: false,
			holds,
			isMoving: () => map.moving,
			tell: (name, event = {}) =>
				heard.filter(([to]) => to === name).forEach(([, run]) => run(event)),
			on: (name: string, run: (event: object) => void) => void heard.push([name, run]),
			once: (name: string, run: (event: object) => void) => void heard.push([name, run]),
			getCanvas: () => canvas,
			getCanvasContainer: () => holds,
			getCenter: () => map.stands.center,
			getZoom: () => map.stands.zoom,
			getPadding: () => map.stands.padding,
			setMaxBounds: () => undefined,
			cameraForBounds: (_: object, { offset }: { offset: [number, number] }) => {
				map.offsets.push(offset);
				return { center: { lng: 9.2, lat: 45.5 }, zoom: 15 };
			},
			jumpTo: (to: FakeMap['stands']) => {
				map.jumps.push(to);
				Object.assign(map.stands, to);
			},
			easeTo: (to: FakeMap['stands']) => (map.jumpTo as (to: object) => void)(to),
			flyTo: () => void map.calls.push('fly'),
			remove: () => void map.removed++
		};
		maps.push(map);
		return { map, recolor: () => undefined };
	}
}));

const building = { code: 'U1', city: 'Milano', longitude: 9.21, latitude: 45.51 } as Building;
const failures: unknown[] = [];
let dom: ReturnType<typeof parseHTML>;
let component: object | undefined;
/** What the map's page says while it runs. */
let told = $state<{
	selected: Building | undefined;
	bottom: number;
	framed: Building[];
	underSheet?: boolean;
}>({
	selected: undefined,
	bottom: 0,
	framed: []
});

beforeEach(async () => {
	dom = parseHTML('<!doctype html><html><head></head><body></body></html>');
	class Observer {
		observe() {}
		disconnect() {}
	}
	/** Svelte reads the getters of these off the prototype, where linkedom has none. */
	class PageNode {
		static [Symbol.hasInstance](value: unknown) {
			return value instanceof (dom.Node as unknown as new () => object);
		}
		get firstChild(): unknown {
			return this.firstChild;
		}
		get nextSibling(): unknown {
			return this.nextSibling;
		}
	}
	const globals = {
		window: dom,
		document: dom.document,
		Node: PageNode,
		Element: dom.Element,
		HTMLElement: dom.HTMLElement,
		HTMLMediaElement: class {},
		Text: dom.Text,
		Comment: dom.Comment,
		MutationObserver: Observer,
		customElements: { get: () => undefined }
	};
	for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
	/* Here, not in the first test: from a slow disk that took it past its time. */
	await import('./MapCanvas.svelte');
	await import('../basemap.ts');
}, 60_000);

afterEach(async () => {
	if (component) await unmount(component);
	component = undefined;
	maps.length = 0;
	failures.length = 0;
	slow.until = undefined;
	motion.current = true;
	screen.width = 800;
	vi.unstubAllGlobals();
});

async function open(selected?: Building) {
	const { default: MapCanvas } = await import('./MapCanvas.svelte');
	told = { selected, bottom: 0, framed: [building] };
	component = mount(MapCanvas, {
		target: dom.document.body as unknown as Element,
		props: {
			buildings: [building],
			get selected() {
				return told.selected;
			},
			hovered: undefined,
			dimmed: [],
			get framed() {
				return told.framed;
			},
			get insets() {
				return { top: 0, right: 0, bottom: told.bottom, left: 0 };
			},
			get underSheet() {
				return told.underSheet;
			},
			onselect: () => undefined,
			onhover: () => undefined,
			onbackground: () => undefined,
			onfail: (failure: unknown) => void failures.push(failure)
		}
	});
	flushSync();
	await settled();
}

/** The map is made through promises, its code loaded on the way. */
async function settled() {
	for (let i = 0; i < 5; i++) await new Promise((done) => setTimeout(done));
	flushSync();
}

async function page(name: 'pagehide' | 'pageshow', persisted: boolean) {
	dom.dispatchEvent(Object.assign(new dom.Event(name), { persisted }));
	flushSync();
	await settled();
}

const shown = () => dom.document.querySelector('.canvas')!.classList.contains('ready');

it('gives up the map of a page kept for Back, and makes it anew where it stood', async () => {
	await open();
	maps[0].tell('load');
	flushSync();
	expect(shown()).toBe(true);
	// Moved and zoomed by the student since it was framed.
	maps[0].tell('movestart', { originalEvent: {} });
	maps[0].stands = { center: { lng: 9.3, lat: 45.6 }, zoom: 16.5, padding: { top: 80 } };

	await page('pagehide', true);
	expect(maps).toHaveLength(1);
	expect(maps[0].removed).toBe(1);
	expect(shown()).toBe(false);

	await page('pageshow', true);
	expect(maps).toHaveLength(2);
	expect(maps[1].removed).toBe(0);
	// Once, to where it stood: nothing frames it again.
	expect(maps[1].jumps).toEqual([
		{ center: { lng: 9.3, lat: 45.6 }, zoom: 16.5, padding: { top: 80 } }
	]);
	maps[1].tell('load');
	flushSync();
	expect(shown()).toBe(true);
});

it('leaves a selected building where the student moved it', async () => {
	await open(building);
	maps[0].stands = { center: { lng: 9.4, lat: 45.7 }, zoom: 12, padding: { top: 0 } };
	await page('pagehide', true);
	await page('pageshow', true);
	expect(maps[1].jumps).toHaveLength(1);
	expect(maps[1].stands.center).toEqual({ lng: 9.4, lat: 45.7 });
});

it('frames the buildings again where less of the map is in view as the page comes back', async () => {
	await open();
	await page('pagehide', true);
	told.bottom = 200;
	await page('pageshow', true);
	expect(maps[1].jumps).toHaveLength(2);
	expect(maps[1].stands.center).toEqual({ lng: 9.2, lat: 45.5 });
});

it('frames the buildings again, at once, in a window of another size than it was left in', async () => {
	motion.current = false;
	await open();
	await page('pagehide', true);
	screen.width = 400;
	await page('pageshow', true);
	expect(maps[1].jumps).toHaveLength(2);
	expect(maps[1].stands.center).toEqual({ lng: 9.2, lat: 45.5 });
	expect(maps[1].calls).toEqual([]);
});

it('moves down for crowded pins, which rise above their points where little of the map is left', async () => {
	await open();
	told.bottom = 500;
	flushSync();
	expect(maps[0].offsets).toEqual([
		[0, 0],
		[0, 0]
	]);
	told.framed = Array.from({ length: 12 }, (_, i) => ({
		...building,
		code: `U${i}`,
		latitude: building.latitude + i * 0.00002
	}));
	flushSync();
	expect(maps[0].offsets.at(-1)?.[0]).toBe(0);
	expect(maps[0].offsets.at(-1)?.[1]).toBeGreaterThan(0);
});

it('leaves the map where the student moved it, in a window of another size too', async () => {
	await open();
	maps[0].tell('movestart', { originalEvent: {} });
	maps[0].stands = { center: { lng: 9.3, lat: 45.6 }, zoom: 16.5, padding: { top: 0 } };
	await page('pagehide', true);
	screen.width = 400;
	await page('pageshow', true);
	expect(maps[1].jumps).toHaveLength(1);
	expect(maps[1].stands.center).toEqual({ lng: 9.3, lat: 45.6 });
});

it('ends on the chosen building where the page was left on the way to it', async () => {
	motion.current = false;
	await open();
	told.selected = building;
	flushSync();
	expect(maps[0].calls).toEqual(['fly']);
	maps[0].moving = true;
	maps[0].stands = { center: { lng: 9.205, lat: 45.505 }, zoom: 14, padding: { top: 0 } };
	await page('pagehide', true);
	await page('pageshow', true);
	expect(maps[1].calls).toEqual([]);
	expect(maps[1].jumps).toHaveLength(2);
	// By the pin's head, as the flight: MapLibre's `jumpTo` knows no offset.
	expect(maps[1].jumps[1]).toMatchObject({
		center: [building.longitude, building.latitude],
		offset: [0, 20],
		duration: 0
	});
	// Once: left again standing, it stays where it is.
	await page('pagehide', true);
	await page('pageshow', true);
	expect(maps[2].jumps).toHaveLength(1);
});

it('ends on all the buildings where the page was left on the way back to them', async () => {
	await open();
	maps[0].moving = true;
	maps[0].stands = { center: { lng: 9.205, lat: 45.505 }, zoom: 14, padding: { top: 0 } };
	await page('pagehide', true);
	await page('pageshow', true);
	expect(maps[1].jumps).toHaveLength(2);
	expect(maps[1].stands.center).toEqual({ lng: 9.2, lat: 45.5 });
});

it('stays where the student was moving it as the page was left', async () => {
	await open(building);
	maps[0].tell('movestart', { originalEvent: {} });
	maps[0].moving = true;
	maps[0].stands = { center: { lng: 9.3, lat: 45.6 }, zoom: 16.5, padding: { top: 0 } };
	await page('pagehide', true);
	await page('pageshow', true);
	expect(maps[1].jumps).toHaveLength(1);
	expect(maps[1].stands.center).toEqual({ lng: 9.3, lat: 45.6 });
});

it('frames what is chosen after the page came back', async () => {
	await open();
	await page('pagehide', true);
	await page('pageshow', true);
	expect(maps[1].jumps).toHaveLength(1);
	told.selected = building;
	flushSync();
	expect(maps[1].jumps).toHaveLength(2);
	expect(maps[1].jumps[1]).toMatchObject({ center: [building.longitude, building.latitude] });
});

it('flies to what is chosen after the page came back, as ever', async () => {
	motion.current = false;
	await open();
	await page('pagehide', true);
	await page('pageshow', true);
	expect(maps[1].calls).toEqual([]);
	told.selected = building;
	flushSync();
	expect(maps[1].calls).toEqual(['fly']);
});

it('frames a building chosen while the page was away', async () => {
	await open();
	await page('pagehide', true);
	told.selected = building;
	flushSync();
	await page('pageshow', true);
	expect(maps[1].jumps).toHaveLength(2);
	expect(maps[1].jumps[1]).toMatchObject({ center: [building.longitude, building.latitude] });
});

it('frames a building chosen as the page is back and its map not made yet', async () => {
	let go = () => {};
	await open();
	await page('pagehide', true);
	slow.until = new Promise((done) => (go = done));
	await page('pageshow', true);
	expect(maps).toHaveLength(1);
	told.selected = building;
	flushSync();
	go();
	await settled();
	expect(maps[1].jumps).toHaveLength(2);
	expect(maps[1].jumps[1]).toMatchObject({ center: [building.longitude, building.latitude] });
});

it('frames the buildings of a list narrowed while the page was away', async () => {
	await open();
	await page('pagehide', true);
	told.framed = [building, { ...building, code: 'U2' }];
	flushSync();
	await page('pageshow', true);
	expect(maps[1].jumps).toHaveLength(2);
	expect(maps[1].stands.center).toEqual({ lng: 9.2, lat: 45.5 });
});

it('leaves the map where it stood when a building was let go while the page was away', async () => {
	await open(building);
	await page('pagehide', true);
	told.selected = undefined;
	flushSync();
	await page('pageshow', true);
	expect(maps[1].jumps).toHaveLength(1);
	// And is none the wiser the next time.
	await page('pagehide', true);
	await page('pageshow', true);
	expect(maps[2].jumps).toHaveLength(1);
});

it('leaves the student’s place with a building selected, the list narrowed since', async () => {
	await open(building);
	told.framed = [building, { ...building, code: 'U2' }];
	flushSync();
	maps[0].tell('movestart', { originalEvent: {} });
	maps[0].stands = { center: { lng: 9.3, lat: 45.6 }, zoom: 16.5, padding: { top: 0 } };
	await page('pagehide', true);
	await page('pageshow', true);
	expect(maps[1].jumps).toHaveLength(1);
	expect(maps[1].stands.center).toEqual({ lng: 9.3, lat: 45.6 });
});

it('keeps its one map where the page only shows, or is not kept', async () => {
	await open();
	await page('pageshow', false);
	await page('pagehide', false);
	expect(maps).toHaveLength(1);
	expect(maps[0].removed).toBe(0);
});

it('leaves one map where the page was kept before the first was made', async () => {
	let go = () => {};
	slow.until = new Promise((done) => (go = done));
	await open();
	expect(maps).toHaveLength(0);
	await page('pagehide', true);
	await page('pageshow', true);
	go();
	await settled();
	expect(maps.filter((map) => map.removed === 0)).toHaveLength(1);
	expect(failures).toEqual([]);
});

it('does the same each time the page is left', async () => {
	await open();
	for (let i = 0; i < 3; i++) {
		await page('pagehide', true);
		await page('pageshow', true);
	}
	expect(maps).toHaveLength(4);
	expect(maps.map((map) => map.removed)).toEqual([1, 1, 1, 0]);
});

it('makes no map after the student went on inside the app', async () => {
	await open();
	await unmount(component!);
	component = undefined;
	expect(maps[0].removed).toBe(1);
	await page('pagehide', true);
	await page('pageshow', true);
	expect(maps).toHaveLength(1);
});

it('takes no press on a pin while the phone’s sheet is raised over the map', async () => {
	await open();
	const pins = () => maps[0].holds.querySelector<HTMLElement>('.pin-layer')!.inert;
	expect(pins()).toBe(false);
	told.underSheet = true;
	flushSync();
	expect(pins()).toBe(true);
	told.underSheet = false;
	flushSync();
	expect(pins()).toBe(false);
});
