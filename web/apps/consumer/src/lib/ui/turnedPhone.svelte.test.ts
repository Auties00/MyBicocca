import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Size = [number, number];
interface Look {
	screen: Size;
	angle: number;
	win: Size;
	/** The page's own width where it is not yet, or no longer, the window's. */
	page?: number;
	/** The screen's own word, where its size does not say it: an iPhone's stays as upright. */
	type?: string;
	/** Safari: the queries the page has already asked answer for the old window yet, only new ones know. */
	late?: boolean;
}

/** The browser as it tells a turn: its events with their times, read on emulators (CI run 51860219095). */
let sent: Map<string, Set<() => void>>;
let queries: { wide: () => boolean; was: boolean; heard: Set<(event: Event) => void> }[];
let root: { attributes: Set<string>; width: string };
let win: Record<string, unknown> & { innerWidth: number; innerHeight: number };
let pageWidth: number;
let queriesLate: boolean;

/** Two frames: the page is let go once it was drawn upright. */
const drawn = () => vi.advanceTimersByTimeAsync(32);

const listen = {
	addEventListener: (type: string, listener: () => void) => {
		if (!sent.has(type)) sent.set(type, new Set());
		sent.get(type)?.add(listener);
	},
	removeEventListener: (type: string, listener: () => void) => sent.get(type)?.delete(listener)
};

function set({ screen, angle, win: [width, height], page = width, late = false, ...look }: Look) {
	pageWidth = page;
	queriesLate = late;
	const type = look.type ?? (screen[0] > screen[1] ? 'landscape-primary' : 'portrait-primary');
	Object.assign(win, { innerWidth: width, innerHeight: height, orientation: angle });
	win.screen = { width: screen[0], height: screen[1], orientation: { type, angle } };
	vi.stubGlobal('innerWidth', width);
	vi.stubGlobal('innerHeight', height);
}

/** `resize` is heard first, then the media queries that changed, as in every frame of a browser. */
function tell(type: string, look: Look) {
	set(look);
	for (const listener of sent.get(type) ?? []) listener();
	if (type === 'resize' && !look.late) tellQueries();
}

function tellQueries() {
	for (const query of queries) {
		if (query.wide() === query.was) continue;
		query.was = query.wide();
		for (const heard of query.heard) heard(new Event('change'));
	}
}

async function start(look: Look) {
	set(look);
	const [{ followPhone, phoneTurned }, { compact }, { flushSync }, { toStore }] = await Promise.all(
		[
			import('./turnedPhone.svelte.ts'),
			import('./media.ts'),
			import('svelte'),
			import('svelte/store')
		]
	);
	const seen: boolean[] = [];
	const messages: boolean[] = [];
	/* Not by effects of this file: they belong to the Svelte loaded before `resetModules` and hear nothing. */
	const stops = [
		toStore(() => compact.current).subscribe((now) => seen.push(now)),
		toStore(() => phoneTurned.covering).subscribe((now) => messages.push(now))
	];
	const stopFollowing = followPhone();
	flushSync();
	const now = () => {
		flushSync();
		return {
			covered: phoneTurned.covering,
			held: phoneTurned.holding,
			compact: compact.current,
			width: root.attributes.has('data-upright-width') ? root.width : ''
		};
	};
	const stop = () => {
		stopFollowing();
		for (const each of stops) each();
	};
	return { now, seen, messages, stop };
}

const FREE = { covered: false, held: false, compact: true, width: '' };
const covered = (width: number) => ({
	covered: true,
	held: true,
	compact: true,
	width: `${width}px`
});

describe('a phone that turns and turns back', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.resetModules();
		sent = new Map();
		queries = [];
		root = { attributes: new Set(), width: '' };
		win = { ...listen, innerWidth: 0, innerHeight: 0 };
		vi.stubGlobal('window', win);
		vi.stubGlobal('document', {
			...listen,
			documentElement: {
				get clientWidth() {
					return pageWidth;
				},
				style: {
					setProperty: (_: string, value: string) => (root.width = value),
					removeProperty: () => (root.width = '')
				},
				setAttribute: (name: string) => root.attributes.add(name),
				removeAttribute: (name: string) => root.attributes.delete(name)
			}
		});
		win.matchMedia = (text: string) => {
			const least = Number(/min-width: (\d+)px/.exec(text)?.[1] ?? Infinity);
			const most = Number(/max-width: (\d+)px/.exec(text)?.[1] ?? Infinity);
			const wide = () =>
				text.includes('orientation')
					? win.innerWidth > win.innerHeight
					: (win.innerWidth >= least && win.innerWidth <= most) !== text.startsWith('not all');
			const query = { wide, was: wide(), heard: new Set<(event: Event) => void>() };
			queries.push(query);
			return {
				get matches() {
					return queriesLate ? query.was : wide();
				},
				addEventListener: (_: string, listener: (event: Event) => void) =>
					query.heard.add(listener),
				removeEventListener: (_: string, listener: (event: Event) => void) =>
					query.heard.delete(listener)
			};
		};
		vi.stubGlobal('matchMedia', win.matchMedia);
		vi.stubGlobal('requestAnimationFrame', (draw: () => void) => setTimeout(draw, 16));
		vi.stubGlobal('cancelAnimationFrame', (frame: number) => clearTimeout(frame));
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	const UP: Look = { screen: [306, 663], angle: 0, win: [320, 534] };
	const SIDE: Look = { screen: [663, 306], angle: 90, win: [602, 226] };

	it('is not held while app.html lays the page a little wider, to undo a zoom', async () => {
		const page = await start(UP);
		// 320 to 326, and a pixel for the screen's rounded width.
		tell('resize', { ...UP, win: [327, 546] });
		expect(page.now()).toEqual(FREE);
		await vi.advanceTimersByTimeAsync(300);
		expect(page.now()).toEqual(FREE);
		tell('resize', UP);
		await vi.advanceTimersByTimeAsync(2000);
		expect(page.now()).toEqual(FREE);
		page.stop();
	});

	it.each([
		['Firefox 162', 560, 485],
		['a slow Firefox', 1400, 3200]
	])('%s: the screen first, the window %i and %i ms after it', async (_, there, back) => {
		const page = await start(UP);
		tell('orientationchange', { ...SIDE, win: UP.win });
		await vi.advanceTimersByTimeAsync(there);
		expect(page.now()).toEqual(FREE);
		tell('resize', SIDE);
		expect(page.now()).toEqual(covered(320));
		await vi.advanceTimersByTimeAsync(5000);
		expect(page.now()).toEqual(covered(320));

		tell('orientationchange', { ...UP, win: SIDE.win });
		expect(page.now()).toEqual(covered(320));
		await vi.advanceTimersByTimeAsync(back);
		/* The message goes after a second at the latest; the page is held until the window has turned. */
		expect(page.now()).toEqual({ ...covered(320), covered: back < 1000 });
		tell('resize', UP);
		await drawn();
		expect(page.now()).toEqual(FREE);
		await vi.advanceTimersByTimeAsync(5000);
		expect(page.now()).toEqual(FREE);
		expect(page.seen).not.toContain(false);
		page.stop();
	});

	it('Safari 17.5: the media queries answer for the lying window 30 ms longer', async () => {
		const up: Look = { screen: [375, 667], angle: 0, win: [375, 538] };
		const side: Look = { ...up, angle: 90, win: [667, 375], type: 'landscape-primary' };
		const page = await start(up);
		tell('orientationchange', { ...side, win: up.win });
		await vi.advanceTimersByTimeAsync(40);
		tell('resize', { ...side, late: true });
		expect(page.now()).toEqual(covered(375));
		await vi.advanceTimersByTimeAsync(30);
		set(side);
		tellQueries();
		expect(page.now()).toEqual(covered(375));

		tell('orientationchange', { ...up, win: side.win });
		await vi.advanceTimersByTimeAsync(35);
		tell('resize', { ...up, late: true });
		expect(page.now()).toEqual({ ...covered(375), covered: false });
		await vi.advanceTimersByTimeAsync(30);
		set(up);
		tellQueries();
		await drawn();
		expect(page.now()).toEqual(FREE);
		expect(page.seen).not.toContain(false);
		page.stop();
	});

	it('Safari 15.5 with the keyboard up: turned, upright again for 300 ms, and turned', async () => {
		const up: Look = { screen: [375, 667], angle: 0, win: [375, 540] };
		const side: Look = { ...up, angle: 90, win: [667, 375] };
		const page = await start(up);
		tell('orientationchange', { ...side, win: up.win });
		await vi.advanceTimersByTimeAsync(235);
		tell('resize', side);
		expect(page.now()).toEqual(covered(375));
		await vi.advanceTimersByTimeAsync(284);
		/* The queries hear nothing of it: they answer for the lying window all the time. */
		const upright: Look = { ...side, win: up.win, late: true };
		set(upright);
		await vi.advanceTimersByTimeAsync(35);
		tell('resize', upright);
		expect(page.now()).toEqual({ ...covered(375), covered: false });
		await vi.advanceTimersByTimeAsync(263);
		expect(page.now()).toEqual({ ...covered(375), covered: false });
		tell('resize', side);
		expect(page.now()).toEqual(covered(375));
		await vi.advanceTimersByTimeAsync(5000);
		expect(page.now()).toEqual(covered(375));

		tell('orientationchange', { ...up, win: side.win });
		tell('resize', up);
		await drawn();
		expect(page.now()).toEqual(FREE);
		expect(page.seen).not.toContain(false);
		page.stop();
	});

	it('lets go of an upright half of a lying screen', async () => {
		const page = await start(UP);
		tell('resize', SIDE);
		expect(page.now()).toEqual(covered(320));
		tell('resize', { ...SIDE, win: [280, 306] });
		expect(page.now().covered).toBe(false);
		await drawn();
		expect(page.now()).toEqual(FREE);
		page.stop();
	});

	it('lets the page go after half a second where the media queries never follow', async () => {
		const page = await start(UP);
		tell('resize', SIDE);
		tell('resize', { ...UP, late: true });
		expect(page.now()).toEqual({ ...covered(320), covered: false });
		await vi.advanceTimersByTimeAsync(499);
		expect(page.now()).toEqual({ ...covered(320), covered: false });
		await vi.advanceTimersByTimeAsync(1);
		expect(page.now()).toEqual({ ...FREE, compact: false });
		/* The queries follow after all: the next turn is held as the first was, as long as they need. */
		tell('resize', UP);
		expect(page.now()).toEqual(FREE);
		tell('resize', SIDE);
		expect(page.now()).toMatchObject({ covered: true, held: true });
		tell('resize', { ...UP, late: true });
		await vi.advanceTimersByTimeAsync(300);
		expect(page.now().held).toBe(true);
		tell('resize', UP);
		await drawn();
		expect(page.now()).toEqual(FREE);
		page.stop();
	});

	it('Firefox 115 with the keyboard up: only the angle and the window say it is turned', async () => {
		const up: Look = { screen: [312, 555], angle: 0, win: [312, 200] };
		const page = await start(up);
		tell('resize', { ...up, angle: 90, win: [450, 236] });
		expect(page.now()).toEqual(covered(312));
		tell('resize', up);
		await drawn();
		expect(page.now()).toEqual(FREE);
		page.stop();
	});

	it('Firefox 115 opened on its side with the keyboard up: as soon as the keyboard is gone', async () => {
		const old: Look = { screen: [312, 555], angle: 90, win: [450, 236] };
		const page = await start(old);
		expect(page.now().covered).toBe(false);
		tell('resize', { screen: [555, 312], angle: 90, win: [555, 260] });
		expect(page.now().covered).toBe(true);
		tell('resize', old);
		expect(page.now().covered).toBe(true);
		page.stop();
	});

	it('asks anew once the screen measures otherwise: folded, or another display size', async () => {
		const page = await start({ screen: [312, 555], angle: 0, win: [312, 480] });
		tell('resize', { screen: [820, 560], angle: 0, win: [820, 480] });
		tell('resize', { screen: [560, 820], angle: 90, win: [560, 300] });
		expect(page.now().covered).toBe(false);
		tell('resize', { screen: [280, 500], angle: 0, win: [280, 420] });
		tell('resize', { screen: [500, 280], angle: 90, win: [500, 200] });
		expect(page.now().covered).toBe(true);
		/* A tablet's size: never, whatever was seen before. */
		tell('resize', { screen: [1000, 600], angle: 90, win: [1000, 500] });
		expect(page.now()).toMatchObject({ covered: false, held: false });
		page.stop();
	});

	it('leaves a screen alone that stands wide by itself, held upright with the keyboard up', async () => {
		const wide: Look = { screen: [820, 560], angle: 0, win: [820, 480] };
		const page = await start(wide);
		tell('resize', { screen: [560, 820], angle: 90, win: [560, 300] });
		expect(page.now()).toMatchObject({ covered: false, held: false });
		page.stop();
	});

	it('holds the page too where the bars change the width as the phone turns back', async () => {
		const page = await start(UP);
		tell('resize', SIDE);
		tell('orientationchange', { ...UP, win: [640, 226] });
		tell('resize', { ...UP, win: [640, 226] });
		expect(page.now()).toEqual(covered(320));
		await vi.advanceTimersByTimeAsync(2500);
		expect(page.now()).toEqual({ ...covered(320), covered: false });
		tell('resize', UP);
		await drawn();
		expect(page.now()).toEqual(FREE);
		expect(page.seen).not.toContain(false);
		page.stop();
	});

	it('takes no width for the upright one while the screen is turned', async () => {
		const page = await start(UP);
		tell('orientationchange', { ...SIDE, win: UP.win, page: 602 });
		tell('resize', SIDE);
		expect(page.now()).toEqual(covered(320));
		page.stop();
	});

	it('Chrome: the window changes at the second event, `resize` comes 3 s later', async () => {
		const up: Look = { screen: [393, 851], angle: 0, win: [392, 699] };
		const side: Look = { screen: [851, 393], angle: 90, win: [755, 312] };
		const page = await start(up);
		tell('orientationchange', { ...side, win: up.win });
		expect(page.now()).toEqual(FREE);
		await vi.advanceTimersByTimeAsync(99);
		set(side);
		await vi.advanceTimersByTimeAsync(11);
		expect(page.now()).toEqual(covered(392));
		await vi.advanceTimersByTimeAsync(3100);
		tell('resize', side);
		expect(page.now()).toEqual(covered(392));

		tell('orientationchange', { ...up, win: side.win });
		expect(page.now()).toEqual(covered(392));
		await vi.advanceTimersByTimeAsync(28);
		tell('resize', up);
		await drawn();
		expect(page.now()).toEqual(FREE);
		expect(page.seen).not.toContain(false);
		page.stop();
	});

	it('keeps the desktop site, whose window stays as wide, and goes by its height', async () => {
		const up: Look = { screen: [324, 628], angle: 0, win: [767, 1199] };
		const side: Look = { screen: [628, 324], angle: 90, win: [767, 346] };
		const page = await start(up);
		tell('orientationchange', { ...side, win: up.win });
		tell('resize', side);
		expect(page.now()).toMatchObject({ covered: true, held: true });
		tell('orientationchange', { ...up, win: side.win });
		await vi.advanceTimersByTimeAsync(366);
		expect(page.now()).toMatchObject({ covered: true, held: true });
		tell('resize', up);
		await drawn();
		expect(page.now()).toMatchObject({ covered: false, held: false });
		page.stop();
	});

	it('lets go at once when a turned foldable is opened', async () => {
		const page = await start(UP);
		tell('resize', SIDE);
		expect(page.now().covered).toBe(true);
		tell('resize', { screen: [842, 701], angle: 0, win: [841, 576] });
		expect(page.now()).toEqual({ ...FREE, compact: false });
		page.stop();
	});

	it('holds the page for a moment where the window comes first', async () => {
		const page = await start(UP);
		tell('resize', { ...UP, win: SIDE.win });
		expect(page.now()).toEqual({ ...covered(320), covered: false });
		tell('orientationchange', SIDE);
		expect(page.now()).toEqual(covered(320));
		page.stop();
	});

	/* As filmed on Android 14: the keyboard goes, the page is 287 high for a moment, the angle an old one. */
	it('Firefox 136: leaves an upright phone alone whose angle is still the one of the turn before', async () => {
		win.mozInnerScreenX = 0;
		const up: Look = { screen: [270, 585], angle: 90, win: [320, 568], type: 'landscape-primary' };
		const page = await start(up);
		expect(page.now()).toEqual(FREE);
		tell('resize', { ...up, win: [320, 287] });
		expect(page.now()).toEqual(FREE);
		await vi.advanceTimersByTimeAsync(360);
		expect(page.now()).toEqual(FREE);
		tell('resize', up);
		await vi.advanceTimersByTimeAsync(5000);
		expect(page.now()).toEqual(FREE);
		/* Turned after all, it is covered. */
		tell('resize', { ...up, screen: [585, 270], win: [694, 260] });
		expect(page.now()).toMatchObject({ covered: true, held: true });
		page.stop();
	});

	/* As recorded in Firefox 136 on Android 14 and in Firefox 122 on Android 12: no event came after these. */
	describe('Firefox that goes on calling a turned phone upright', () => {
		const pixel: Look = { screen: [270, 585], angle: 0, win: [320, 568] };
		const small: Look = { screen: [276, 491], angle: 90, win: [320, 460] };
		beforeEach(() => void (win.mozInnerScreenX = 0));

		it.each<[string, Look]>([
			['136, 0 degrees', { ...pixel, win: [654, 209] }],
			['122 after Back, 90 degrees', { ...small, win: [468, 249] }]
		])('%s: covers a page opened on its side, until it stands upright', async (_, side) => {
			const page = await start(side);
			tell('resize', side);
			expect(page.now()).toMatchObject({ covered: false, held: true, compact: true });
			await vi.advanceTimersByTimeAsync(700);
			expect(page.now()).toMatchObject({ covered: true, held: true, compact: true });
			await vi.advanceTimersByTimeAsync(10_000);
			expect(page.now().covered).toBe(true);
			tell('resize', { ...side, angle: 0, win: [320, 460] });
			await drawn();
			expect(page.now()).toEqual(FREE);
			tell('resize', { ...side, angle: 0, win: [320, 200] });
			await vi.advanceTimersByTimeAsync(5000);
			expect(page.now()).toEqual(FREE);
			expect(page.seen).not.toContain(false);
			page.stop();
		});

		it.each<[string, Look]>([
			['276 px', { ...small, win: [468, 249] }],
			['270 px', { ...pixel, win: [654, 209] }]
		])('covers at the second turn too, the keyboard up in between, on %s', async (_, side) => {
			const page = await start(side);
			await vi.advanceTimersByTimeAsync(700);
			expect(page.now().covered).toBe(true);
			tell('resize', { ...side, angle: 0, win: [320, 200] });
			await drawn();
			expect(page.now()).toEqual(FREE);
			tell('resize', side);
			await vi.advanceTimersByTimeAsync(700);
			expect(page.now()).toMatchObject({ covered: true, held: true });
			page.stop();
		});

		it('lets an unfolded phone go once its window was high, the closed size still told', async () => {
			const closed: Look = { screen: [344, 882], angle: 0, win: [690, 340] };
			const page = await start(closed);
			await vi.advanceTimersByTimeAsync(700);
			expect(page.now().covered).toBe(true);
			tell('resize', { ...closed, win: [690, 760] });
			await vi.advanceTimersByTimeAsync(2000);
			expect(page.now()).toMatchObject({ covered: false, held: false });
			tell('resize', closed);
			await vi.advanceTimersByTimeAsync(10_000);
			expect(page.now()).toMatchObject({ covered: false, held: false });
			page.stop();
		});

		it('136: covers a page that stood upright before, and never shows it wide', async () => {
			const page = await start(pixel);
			tell('resize', { ...pixel, win: [654, 209] });
			expect(page.now()).toEqual({ ...covered(320), covered: false });
			await vi.advanceTimersByTimeAsync(700);
			expect(page.now()).toEqual(covered(320));
			await vi.advanceTimersByTimeAsync(10_000);
			tell('resize', { ...pixel, win: [654, 90] });
			expect(page.now()).toEqual(covered(320));
			tell('resize', pixel);
			await drawn();
			expect(page.now()).toEqual(FREE);
			expect(page.seen).not.toContain(false);
			page.stop();
		});

		it('tells who shows the message, with no event of the browser', async () => {
			const page = await start({ ...pixel, win: [654, 209] });
			await vi.advanceTimersByTimeAsync(700);
			page.now();
			expect(page.messages).toEqual([false, true]);
			page.stop();
		});

		it('waits anew at each turn, whether the one before was covered or not', async () => {
			const side: Look = { ...pixel, win: [654, 209] };
			const page = await start(pixel);
			tell('resize', side);
			await vi.advanceTimersByTimeAsync(400);
			tell('resize', pixel);
			await vi.advanceTimersByTimeAsync(200);
			for (let turn = 0; turn < 2; turn++) {
				tell('resize', side);
				await vi.advanceTimersByTimeAsync(690);
				expect(page.now()).toMatchObject({ covered: false, held: true });
				await vi.advanceTimersByTimeAsync(10);
				expect(page.now().covered).toBe(true);
				tell('resize', pixel);
				await vi.advanceTimersByTimeAsync(2000);
				expect(page.now()).toEqual(FREE);
			}
			page.stop();
		});

		it('115: goes by the angle where that is told, there and back', async () => {
			const up: Look = { screen: [312, 555], angle: 0, win: [312, 480] };
			const page = await start(up);
			tell('resize', { ...up, angle: 90, win: [450, 236] });
			expect(page.now().covered).toBe(true);
			await vi.advanceTimersByTimeAsync(5000);
			expect(page.now().covered).toBe(true);
			tell('orientationchange', { ...up, win: [450, 236] });
			await vi.advanceTimersByTimeAsync(690);
			tell('resize', up);
			expect(page.now()).toMatchObject({ covered: false });
			await drawn();
			expect(page.now()).toMatchObject({ covered: false, held: false });
			page.stop();
		});

		it('covers at once where the screen says it after all', async () => {
			const page = await start({ ...pixel, win: [654, 209] });
			expect(page.now().covered).toBe(false);
			tell('orientationchange', { screen: [585, 270], angle: 90, win: [654, 209] });
			expect(page.now().covered).toBe(true);
			page.stop();
		});

		/* As recorded on Android 14 (CI run 52899434703): its last event came 0.5 s after the video closed. */
		it.each<[string, number, Size[]]>([
			[
				'by Back',
				187,
				[
					[360, 499],
					[360, 555]
				]
			],
			['by its button', 163, [[360, 499]]]
		])(
			'136: covers once a video left full screen %s, the screen upright all along',
			async (_, ms, stands) => {
				/* Too short for the page to be drawn twice, as there. */
				vi.stubGlobal('requestAnimationFrame', (draw: () => void) => setTimeout(draw, 100));
				const up: Look = { screen: [360, 640], angle: 0, win: [360, 499] };
				const page = await start(up);
				tell('resize', { ...up, win: [360, 603] });
				tell('resize', { ...up, win: [603, 360] });
				await vi.advanceTimersByTimeAsync(5000);
				for (const win of stands) {
					tell('resize', { ...up, win });
					await vi.advanceTimersByTimeAsync(ms / stands.length);
				}
				tell('resize', { ...up, win: [603, 360] });
				await vi.advanceTimersByTimeAsync(60);
				tell('resize', { ...up, win: [555, 280] });
				await vi.advanceTimersByTimeAsync(256);
				tell('resize', { ...up, win: [555, 280] });
				await vi.advanceTimersByTimeAsync(700);
				expect(page.now()).toEqual(covered(360));
				await vi.advanceTimersByTimeAsync(60_000);
				expect(page.now()).toEqual(covered(360));

				tell('resize', up);
				expect(page.now().covered).toBe(false);
				await vi.advanceTimersByTimeAsync(200);
				expect(page.now()).toEqual(FREE);
				page.stop();
			}
		);

		it.each([200, 690, 3200])(
			'lets the page go as soon as the window follows the screen back, after %i ms',
			async (later) => {
				const page = await start(pixel);
				tell('resize', { screen: [585, 270], angle: 90, win: [654, 209] });
				await vi.advanceTimersByTimeAsync(5000);
				tell('orientationchange', { ...pixel, win: [654, 209] });
				await vi.advanceTimersByTimeAsync(later);
				expect(page.now()).toEqual(covered(320));
				tell('resize', pixel);
				expect(page.now().covered).toBe(false);
				await drawn();
				expect(page.now()).toEqual(FREE);
				await vi.advanceTimersByTimeAsync(5000);
				expect(page.now()).toEqual(FREE);
				expect(page.seen).not.toContain(false);
				page.stop();
			}
		);

		it.each<[string, Look, Look]>([
			['the keyboard', { ...pixel, win: [320, 287] }, { ...pixel, win: [320, 100] }],
			['a split screen', { ...pixel, win: [320, 260] }, { ...pixel, win: [320, 120] }],
			[
				'the keyboard on the desktop site',
				{ screen: [412, 1000], angle: 0, win: [980, 1700] },
				{ screen: [412, 1000], angle: 0, win: [980, 400] }
			],
			[
				'the keyboard on an open foldable whose closed size is still told',
				{ screen: [360, 800], angle: 0, win: [736, 520] },
				{ screen: [360, 800], angle: 0, win: [736, 240] }
			],
			[
				'a tablet on its side',
				{ screen: [800, 1280], angle: 0, win: [800, 1100] },
				{ screen: [800, 1280], angle: 0, win: [1280, 600] }
			]
		])('is never taken for one: %s', async (_, first, then) => {
			const page = await start(first);
			tell('resize', then);
			await vi.advanceTimersByTimeAsync(10_000);
			expect(page.now()).toMatchObject({ covered: false, held: false });
			page.stop();
		});

		it('waits as long as unfolding takes: the window first, the screen a moment later', async () => {
			const page = await start({ screen: [360, 800], angle: 0, win: [360, 640] });
			tell('resize', { screen: [360, 800], angle: 0, win: [736, 240] });
			await vi.advanceTimersByTimeAsync(690);
			expect(page.now().covered).toBe(false);
			tell('resize', { screen: [736, 700], angle: 0, win: [736, 240] });
			await vi.advanceTimersByTimeAsync(10_000);
			expect(page.now()).toMatchObject({ covered: false, held: false });
			page.stop();
		});
	});

	it('hears an event the browser sends in the middle of a computation as it does any other', async () => {
		const page = await start(UP);
		const { midComputation } = await import('#lib/testing/midComputation.svelte.ts');
		midComputation(() => tell('orientationchange', SIDE));
		expect(page.now()).toEqual(covered(320));
		page.stop();
	});

	it('leaves an upright phone alone: keyboard, split screen', async () => {
		const page = await start(UP);
		tell('resize', { ...UP, win: [320, 180] });
		expect(page.now()).toEqual(FREE);
		tell('resize', { ...UP, win: [320, 260] });
		expect(page.now()).toEqual(FREE);
		page.stop();
	});
});
