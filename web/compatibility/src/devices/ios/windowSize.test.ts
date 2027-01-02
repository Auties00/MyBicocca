// An iPad's window sized by its corner (windowSize.ts): the size asked for, the system's limits found by
// asking, and a window that stops anywhere else.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIREFOX_BARS, sizeWindow, type Card, type Corner, type Limits, type Size } from './windowSize.ts';

const SCREEN = { width: 820, height: 1180 };

/**
 * A window as iPadOS 26.5 has it: Safari's bars take more of its height while it is narrow and while it
 * stands at the screen's top, it is kept between `least` and the screen, a drag stops 7 points short
 * along its way and a short one does nothing, and a window as narrow or as wide as it gets goes twice as
 * far, all the way, its middle staying where it is. The corner of any other stops at the screen's edge.
 * `exact`: a window that loses nothing and goes just as far as its corner, as one 820 wide at the
 * screen's start did. `magnet`: how near to the screen's edge the corner is caught by it. `dock`: where
 * the Dock holds it, `apart` points higher when it comes from above. `also`: another such place. `reach`:
 * how near to one of them a foot is held. `further`: the points a window as wide as the screen goes beyond
 * its corner's drag. `middle`: the height such a window keeps its middle at, its top no higher than the
 * screen's (measured: 820 wide, 26 Dec 2026), for one that stands at the top. `byHand`: moved by hand, such a
 * window keeps its top and goes one point a point. `short`: the points one as narrow as it gets stops short of
 * its corner, at the screen's top too, where one as wide as the screen stops short of none (26 Dec 2026). A
 * window moved over the screen's lower edge has no corner to drag. `centred`: a window of any width keeps its middle
 * until it is moved by hand, its top no higher than the screen's (iPadOS 27.2).
 */
function ipad(least: Size, limits: Limits = {}, card: Card = { x: 0, y: 32, width: 615, height: 885 }, { exact = false, magnet = 0, dock = Infinity, also = Infinity, reach = 20, apart = 0, further = 0, middle = 532.5, short = 7, byHand = false, centred = false } = {}) {
	const drags: [number, number][] = [];
	const moves: [number, number][] = [];
	const hold = (foot: number) => [dock, also].find((place) => Math.abs(foot - place) <= reach);
	const corner: Corner = {
		page: async () => ({ width: card.width, height: card.height - (card.width < 568 ? 170 : 88) - (card.y ? 0 : 22) }),
		card: async () => card,
		drag: async (dx, dy) => {
			drags.push([dx, dy]);
			if (card.y + card.height > SCREEN.height + 1) throw Error('no corner on the screen');
			if (Math.hypot(dx, dy) < 10) return card;
			// As high as the screen: the corner of a window that stands left is its left one.
			if (dx && card.height >= SCREEN.height && card.x + card.width / 2 < SCREEN.width / 2) {
				const by = Math.max(-card.x, Math.min(dx, card.width - least.width));
				card = { ...card, x: card.x + by, width: card.width - by };
				return card;
			}
			const at = (side: keyof Size, by: number) => (by < 0 ? card[side] <= least[side] : card[side] >= SCREEN[side]);
			if (!exact && dy && [least.width, SCREEN.width].includes(card.width)) {
				if (card.y) middle = card.y + card.height / 2;
				let foot = card.y + card.height + dy + Math.sign(dy) * (further - (card.width === least.width ? short : 0));
				const held = hold(foot);
				if (held !== undefined) foot = held - (dy > 0 ? apart : 0);
				if (byHand) {
					card = { ...card, height: Math.max(least.height, Math.min(SCREEN.height, foot) - card.y) };
					return card;
				}
				foot = Math.max(middle + least.height / 2, Math.min(SCREEN.height, foot));
				const y = Math.max(0, 2 * middle - foot);
				card = { ...card, y, height: foot - y };
				return card;
			}
			if (centred && !byHand && dy) {
				if (card.y) middle = card.y + card.height / 2;
				let foot = card.y + card.height + dy - Math.sign(dy) * 7;
				foot = Math.max(middle + least.height / 2, Math.min(SCREEN.height, hold(foot) ?? foot));
				const y = Math.max(0, Math.round(2 * middle - foot));
				card = { ...card, y, height: Math.round(foot) - y };
				return card;
			}
			const twice = !exact && !byHand && ([least.width, SCREEN.width].includes(card.width) || at('width', dx));
			const loss = twice || exact || (dx < 0 && card.width >= SCREEN.width) ? 0 : 7 / Math.hypot(dx, dy);
			const place = { width: card.x, height: card.y };
			const most = (side: keyof Size) => (twice ? SCREEN[side] : SCREEN[side] - Math.max(0, place[side]));
			const to = (side: keyof Size, by: number) =>
				Math.round(Math.max(least[side], Math.min(Math.max(card[side], most(side)), card[side] + by * (1 - loss) * (twice ? 2 : 1) + (twice ? Math.sign(by) * further : 0))));
			const near = (side: keyof Size, by: number, to: number) => (by > 0 && Math.max(0, place[side]) + to > SCREEN[side] - magnet ? SCREEN[side] - Math.max(0, place[side]) : to);
			const above = (to: number) => {
				const held = dy ? hold(card.y + to) : undefined;
				return held === undefined ? to : held - card.y - (dy > 0 ? apart : 0);
			};
			const width = near('width', dx, to('width', dx));
			card = { x: twice && dx ? card.x - (width - card.width) / 2 : card.x, y: card.y, width, height: above(near('height', dy, to('height', dy))) };
			return card;
		},
		move: async (dx, dy) => {
			moves.push([dx, dy]);
			byHand = true;
			card = { ...card, x: card.x + dx, y: Math.max(0, card.y + dy) };
			return card;
		},
		wait: async () => {},
		closeSide: async () => {},
		screen: SCREEN,
		pointsPerCss: 1,
		limits
	};
	return { corner, drags, moves, now: () => card };
}

test('a size the system allows is given exactly', async () => {
	const { corner } = ipad({ width: 375, height: 486 });
	for (const asked of [{ width: 600, height: 500 }, { width: 700, height: 900 }, { width: 400, height: 420 }]) assert.deepEqual(await sizeWindow(corner, asked), asked);
});

test('a window that keeps its middle whatever its width is moved by hand once, and then given exactly', async (t) => {
	t.mock.method(console, 'log', () => {});
	// Measured: 701 wide, 486 high at 106, its foot held at 697 (iPadOS 27.2).
	const { corner, drags, moves } = ipad({ width: 340, height: 486 }, {}, { x: 240 - 180, y: 106, width: 701, height: 486 }, { centred: true, also: 697, reach: 13 });
	for (const height of [420, 450, 500, 550, 600]) {
		const before = drags.length;
		assert.deepEqual(await sizeWindow(corner, { width: 701, height }), { width: 701, height });
		assert.ok(drags.length - before <= 12, `${height}: ${drags.length - before} drags`);
	}
	assert.ok(moves.length >= 1);
});

test('narrower than the system goes: asked for, then tested at what it gives, the height as asked', async (t) => {
	const limits: Limits = {};
	const log = t.mock.method(console, 'log', () => {});
	const { corner } = ipad({ width: 375, height: 486 }, limits);
	assert.deepEqual(await sizeWindow(corner, { width: 320, height: 568 }), { width: 375, height: 568 });
	assert.deepEqual(log.mock.calls.map((c) => c.arguments), [['window: asked 320x568, the system gives 375x568: its narrowest window, 375 points']]);
	assert.deepEqual(limits.width, { least: 375 });
});

test('a later system that goes narrower is tested narrower', async () => {
	const { corner } = ipad({ width: 340, height: 400 });
	assert.deepEqual(await sizeWindow(corner, { width: 320, height: 568 }), { width: 340, height: 568 });
});

test('a window that stops wider than the known limit is a fault', async () => {
	const { corner } = ipad({ width: 417, height: 486 });
	await assert.rejects(sizeWindow(corner, { width: 320, height: 568 }), /gave the window a 417x\d+ viewport, not 320x568/);
});

test("larger than the screen: the window fills it, once dragged against its edge, and is not dragged there again", async () => {
	const limits: Limits = {};
	const { corner, drags } = ipad({ width: 375, height: 486 }, limits);
	assert.deepEqual(await sizeWindow(corner, { width: 1280, height: 800 }), { width: 820, height: 800 });
	assert.deepEqual(limits.width, { most: 820 });
	const first = drags.length;
	assert.deepEqual(await sizeWindow(corner, { width: 1440, height: 900 }), { width: 820, height: 900 });
	assert.ok(drags.slice(first).every(([dx]) => dx === 0));
});

test('a window that does not follow its corner is a fault, not a limit', async () => {
	const { corner } = ipad({ width: 375, height: 486 });
	await assert.rejects(sizeWindow({ ...corner, drag: async () => ({ x: 0, y: 32, width: 615, height: 885 }) }, { width: 500, height: 568 }), /not 500x568/);
});

test('the last few points: dragged away first, as a short drag does nothing', async () => {
	const { corner, drags } = ipad({ width: 375, height: 486 });
	assert.deepEqual(await sizeWindow(corner, { width: 615, height: 792 }), { width: 615, height: 792 });
	assert.deepEqual(drags, [[0, 100], [0, -105]]);
});

test("the usual sizes one after the other, each side dragged by itself", async (t) => {
	t.mock.method(console, 'log', () => {});
	const { corner, drags } = ipad({ width: 375, height: 486 });
	const asked = [[320, 568], [568, 320], [360, 640], [640, 360], [375, 667], [667, 375], [430, 932], [932, 430], [768, 1024], [500, 400]] as const;
	const given = [];
	for (const [width, height] of asked) given.push(Object.values(await sizeWindow(corner, { width, height })).join('x'));
	// 398: the lowest window, 486 points, less Safari's bars.
	assert.deepEqual(given, ['375x568', '568x398', '375x640', '640x398', '375x667', '667x398', '430x932', '820x430', '768x1024', '500x400']);
	assert.ok(drags.every(([dx, dy]) => !dx || !dy));
	assert.ok(drags.length <= 50, `${drags.length} drags`);
});

test("a height whose top comes to the screen's: the points lost on the way are given back", async () => {
	const { corner, drags } = ipad({ width: 375, height: 486 }, {}, { x: 200, y: 150, width: 600, height: 740 }, { magnet: 17 });
	assert.deepEqual(await sizeWindow(corner, { width: 375, height: 931 }), { width: 375, height: 931 });
	assert.ok(drags.length <= 5, `${drags.length} drags`);
});

test("a foot let go 14 points above the screen's lower edge, which takes it each time: the whole height, and said so", async (t) => {
	const log = t.mock.method(console, 'log', () => {});
	// As the iPad Air on iPadOS 27.2 answered: 160 points up from the edge took 153, and 806 became 820.
	let card: Card = { x: 0, y: 0, width: 1180, height: 820 };
	let drags = 0;
	const corner: Corner = {
		card: async () => card,
		page: async () => ({ width: card.width, height: card.height - 86 }),
		drag: async (_dx, dy) => {
			drags++;
			const foot = card.height + dy + (dy < 0 ? 7 : 0);
			card = { ...card, height: foot > 800 ? 820 : foot };
			return card;
		},
		move: async () => card,
		wait: async () => {},
		closeSide: async () => {},
		screen: { width: 1180, height: 820 },
		pointsPerCss: 1,
		limits: { width: { most: 1180 } }
	};
	assert.deepEqual(await sizeWindow(corner, { width: 1280, height: 720 }), { width: 1180, height: 734 });
	assert.ok(drags <= 5, `${drags} drags`);
	assert.match(String(log.mock.calls[0]?.arguments[0]), /asked 1280x720, the system gives 1180x734: .*the screen's whole height, 820 points, whose edge catches a corner so near/);
});

test("a window that does not stand at the screen's start: ends clear of the edge, which catches its corner as well", async () => {
	const edge = { magnet: 17 };
	const card = { x: 40, y: 76, width: 780, height: 482 };
	const { corner, moves } = ipad({ width: 375, height: 486 }, {}, card, edge);
	assert.deepEqual(await sizeWindow(corner, { width: 768, height: 912 }), { width: 768, height: 912 });
	assert.ok(moves.length > 0);
	// A place that may hold it at the screen's start: moved on, but not to where the edge would have it.
	const other = ipad({ width: 375, height: 486 }, { places: { width: [740] } }, { ...card, x: 0, width: 820 }, edge);
	assert.deepEqual(await sizeWindow(other.corner, { width: 768, height: 912 }), { width: 768, height: 912 });
	assert.ok(other.now().x + other.now().width <= 800);
});

test("the nearest window there is, asked for again as it stands: not dragged again, once it was changed or another size is asked it is", async (t) => {
	t.mock.method(console, 'log', () => {});
	const limits: Limits = {};
	const fake = ipad({ width: 375, height: 486 }, limits, { x: 0, y: 32, width: 600, height: 1000 }, { exact: true, magnet: 10 });
	const given = { width: 820, height: 912 };
	assert.deepEqual(await sizeWindow(fake.corner, { width: 812, height: 912 }), given);
	const first = fake.drags.length;
	assert.deepEqual(await sizeWindow(fake.corner, { width: 812, height: 912 }), given);
	assert.equal(fake.drags.length, first);
	// A larger window whose page has not followed it, or the same one in another place: dragged as any other.
	for (const other of [{ height: 1060 }, { y: 12 }]) {
		const window = ipad({ width: 375, height: 486 }, limits, { ...fake.now(), ...other }, { exact: true, magnet: 10 });
		const page = await fake.corner.page();
		let asked = 0;
		await sizeWindow({ ...window.corner, page: async () => (asked++ ? window.corner.page() : page) }, { width: 812, height: 912 });
		assert.ok(window.drags.length > 0, JSON.stringify(other));
		limits.nearest = { asked: '812x912', card: fake.now(), page };
	}
	// The same window with a page laid out wider is looked at as any other.
	await assert.rejects(sizeWindow(saying(fake, (size) => ({ ...size, width: 860 })), { width: 812, height: 912 }), /its page says it is 860x/);
	assert.deepEqual(await sizeWindow(fake.corner, { width: 700, height: 900 }), { width: 700, height: 900 });
	assert.deepEqual(await sizeWindow(fake.corner, { width: 812, height: 912 }), given);
	assert.ok(fake.drags.length > first + 2);
});

test("a window whose corner stands at the screen's edge is moved first, and ends on the screen", async () => {
	const { corner, moves, now } = ipad({ width: 375, height: 486 }, {}, { x: 140, y: 160, width: 580, height: 885 });
	assert.deepEqual(await sizeWindow(corner, { width: 812, height: 900 }), { width: 812, height: 900 });
	assert.deepEqual(moves[0], [-140, 0]);
	assert.ok(now().x >= -1 && now().x + now().width <= SCREEN.width + 1, `at ${now().x}`);
});

test("a few points less than the screen's width, where the side goes exactly with the corner", async () => {
	const { corner, drags } = ipad({ width: 375, height: 486 }, {}, { x: 0, y: 32, width: 820, height: 1000 }, { exact: true });
	assert.deepEqual(await sizeWindow(corner, { width: 812, height: 912 }), { width: 812, height: 912 });
	assert.ok(drags.length <= 5, JSON.stringify(drags));
});

test("a few points less than the screen's width, where its edge catches the corner: the whole width, and said so", async (t) => {
	const log = t.mock.method(console, 'log', () => {});
	const { corner, drags } = ipad({ width: 375, height: 486 }, {}, { x: 0, y: 32, width: 600, height: 1000 }, { exact: true, magnet: 10 });
	assert.deepEqual(await sizeWindow(corner, { width: 812, height: 912 }), { width: 820, height: 912 });
	assert.deepEqual(log.mock.calls.map((c) => c.arguments), [["window: asked 812x912, the system gives 820x912: the screen's whole width, 820 points, whose edge catches a corner so near"]]);
	assert.ok(drags.length <= 6, JSON.stringify(drags));
	assert.deepEqual(await sizeWindow(corner, { width: 800, height: 912 }), { width: 800, height: 912 });
});

/** Whether a window's foot is out of the reach of the places that hold it. */
const clearOf = (card: Card, ...places: number[]) => places.every((place) => Math.abs(card.y + card.height - place) >= 29);

test('a corner held above the Dock: the window is moved on and gets its size', async () => {
	const { corner, moves, drags, now } = ipad({ width: 375, height: 486 }, {}, { x: 0, y: 32, width: 390, height: 500 }, { dock: 1057 });
	assert.deepEqual(await sizeWindow(corner, { width: 390, height: 863 }), { width: 390, height: 863 });
	assert.equal(moves.length, 1);
	assert.ok(clearOf(now(), 1057), JSON.stringify(now()));
	assert.ok(drags.length <= 7, JSON.stringify(drags));
});

test("held at one place while another is near: moved to where neither has it", async () => {
	// iPad on 26.5: held at 949, 80 lower the size needs a foot at 1036, and the Dock had it at 1057 each time.
	const { corner, moves, now } = ipad({ width: 375, height: 486 }, {}, { x: 207, y: 127, width: 375, height: 822 }, { dock: 1057, also: 949, reach: 21 });
	assert.deepEqual(await sizeWindow(corner, { width: 375, height: 667 }), { width: 375, height: 667 });
	assert.ok(moves.length <= 2, JSON.stringify(moves));
	assert.ok(clearOf(now(), 949, 1057), JSON.stringify(now()));
});

test("a window 375 wide at the screen's top: its foot stops short of the corner there too", async () => {
	// iPad on 26.5, 412x915 before it: 7 points short each time until the drags ran out, 375x807 at the end.
	const { corner, drags, moves } = ipad({ width: 375, height: 486 }, {}, { x: 0, y: 0, width: 412, height: 1108 }, { dock: 1057, reach: 21, byHand: true });
	assert.deepEqual(await sizeWindow(corner, { width: 375, height: 812 }), { width: 375, height: 812 });
	assert.ok(drags.length + moves.length <= 6, JSON.stringify([drags, moves]));
});

test('a window moved by hand keeps its top: its height is not taken for one that grows both ways', async () => {
	// iPad on 26.5: 375x812 asked at 164, dragged by the 332 of a window that keeps its middle, and 375x713 at the end.
	const { corner, drags, moves } = ipad({ width: 375, height: 486 }, {}, { x: 0, y: 164, width: 820, height: 486 }, { dock: 1057, reach: 21, byHand: true });
	assert.deepEqual(await sizeWindow(corner, { width: 375, height: 812 }), { width: 375, height: 812 });
	assert.ok(drags.length + moves.length <= 9, JSON.stringify([drags, moves]));
});

test('a place that held a window is remembered in the run: the next size there is moved on before it is dragged', async () => {
	const limits: Limits = {};
	const from = { x: 0, y: 32, width: 390, height: 500 };
	await sizeWindow(ipad({ width: 375, height: 486 }, limits, from, { dock: 1057 }).corner, { width: 390, height: 863 });
	assert.deepEqual(limits, { places: { height: [1057] } });
	const next = ipad({ width: 375, height: 486 }, limits, from, { dock: 1057 });
	assert.deepEqual(await sizeWindow(next.corner, { width: 390, height: 863 }), { width: 390, height: 863 });
	assert.equal(next.moves.length, 1);
	assert.ok(next.drags.length <= 2, JSON.stringify(next.drags));
});

test('a window still high is made lower before it is moved on: its corner stays on the screen', async () => {
	// iPad on 26.5: 1108 high, moved to 112 for a size of 982, and no corner left to drag it by.
	const { corner, moves, now } = ipad({ width: 375, height: 486 }, { places: { height: [1028] } }, { x: 223, y: 0, width: 412, height: 1108 }, { dock: 1057, reach: 21, byHand: true });
	assert.deepEqual(await sizeWindow(corner, { width: 375, height: 812 }), { width: 375, height: 812 });
	assert.ok(now().y + now().height <= SCREEN.height, JSON.stringify([moves, now()]));
});

test('a place that holds a window is never its limit: a size not reached there is a fault', async () => {
	const { corner } = ipad({ width: 375, height: 486 }, { places: { height: [917] } }, { x: 0, y: 32, width: 600, height: 885 });
	const stuck = { x: 0, y: 32, width: 600, height: 885 };
	await assert.rejects(sizeWindow({ ...corner, drag: async () => stuck, move: async () => stuck }, { width: 600, height: 700 }), /gave the window a 600x797 viewport, not 600x700/);
});

test('a foot held at a place a little higher from above than from below: moved on as well', async (t) => {
	t.mock.method(console, 'log', () => {});
	const { corner, moves, now } = ipad({ width: 375, height: 486 }, {}, { x: 0, y: 32, width: 820, height: 898 }, { dock: 1028, apart: 2 });
	assert.deepEqual(await sizeWindow(corner, { width: 1440, height: 900 }), { width: 820, height: 900 });
	assert.ok(moves.length && clearOf(now(), 1028), JSON.stringify(now()));
});

test('drags away that the Dock cuts short do not teach how the corner goes', async () => {
	// 1600x1000 after 3840x2160 on the iPad Air 11: 1159 and 1146 in turn, 1148 wanted, until the drags ran out.
	const { corner, drags } = ipad({ width: 375, height: 486 }, { width: { most: 820 } }, { x: 0, y: 60, width: 820, height: 900 }, { dock: 1057, exact: true });
	assert.deepEqual(await sizeWindow(corner, { width: 1600, height: 1000 }), { width: 820, height: 1000 });
	assert.ok(drags.length <= 8, `${drags.length} drags`);
});

test('bars higher in a high window than in the lower one it is first dragged away to', async () => {
	// The page 978 high in a window of 1088, 1000 asked: the way back from 100 lower, read there, ended at 1088 again.
	const { corner, drags } = ipad({ width: 375, height: 486 }, { width: { most: 820 } }, { x: 0, y: 82, width: 820, height: 900 });
	assert.deepEqual(await sizeWindow(corner, { width: 1600, height: 1000 }), { width: 820, height: 1000 });
	assert.ok(drags.length <= 5, `${drags.length} drags`);
});

test('a window whose foot the Dock holds a little below where it should be is not moved back to it', async () => {
	const { corner, moves, drags, now } = ipad({ width: 375, height: 486 }, {}, { x: 0, y: 4, width: 393, height: 1053 }, { dock: 1057 });
	assert.deepEqual(await sizeWindow(corner, { width: 393, height: 869 }), { width: 393, height: 869 });
	assert.equal(moves.length, 1);
	assert.ok(clearOf(now(), 1057), JSON.stringify(now()));
	assert.ok(drags.length <= 8, JSON.stringify(drags));
});

test("a window as high as the screen, whose corner is at the left, is made lower before it is made wider", async (t) => {
	t.mock.method(console, 'log', () => {});
	const { corner, drags } = ipad({ width: 375, height: 486 }, {}, { x: 0, y: 0, width: 744, height: 1180 });
	assert.deepEqual(await sizeWindow(corner, { width: 1133, height: 744 }), { width: 820, height: 744 });
	assert.deepEqual(drags[0], [0, -200]);
});

test('a window that goes a little further than its corner is given its size all the same', async (t) => {
	t.mock.method(console, 'log', () => {});
	const { corner, drags } = ipad({ width: 375, height: 486 }, { width: { most: 820 } }, { x: 0, y: 100, width: 820, height: 857 }, { further: 3 });
	assert.deepEqual(await sizeWindow(corner, { width: 1440, height: 900 }), { width: 820, height: 900 });
	assert.ok(drags.length <= 6, JSON.stringify(drags));
});

test('a window that fills the screen though much less was asked is a fault', async () => {
	const full = { x: 0, y: 32, width: 820, height: 1000 };
	const { corner } = ipad({ width: 375, height: 486 }, {}, full, { exact: true });
	await assert.rejects(sizeWindow({ ...corner, drag: async () => full }, { width: 700, height: 912 }), /gave the window a 820x912 viewport, not 700x912/);
});

test('a window with room beside it stays where it is', async () => {
	const { corner, moves } = ipad({ width: 375, height: 486 }, {}, { x: 100, y: 160, width: 580, height: 700 });
	assert.deepEqual(await sizeWindow(corner, { width: 480, height: 600 }), { width: 480, height: 600 });
	assert.deepEqual(moves, []);
});

/** The page of a fake window made to say another size than its window has. */
function saying(fake: ReturnType<typeof ipad>, page: (size: Size) => Size): Corner {
	return { ...fake.corner, page: async () => page(await fake.corner.page()) };
}

test("a page laid out wider than its window is a fault, not the system's narrowest window", async () => {
	const page = saying(ipad({ width: 375, height: 486 }), (size) => ({ ...size, width: Math.max(520, size.width) }));
	await assert.rejects(sizeWindow(page, { width: 320, height: 568 }), /320x568 asked: the window is 375x\d+ points, but its page says it is 520x/);
	// Nor is it the size asked for where it happens to be as wide as that.
	const same = saying(ipad({ width: 375, height: 486 }, {}, { x: 0, y: 32, width: 400, height: 688 }), (size) => ({ ...size, width: 520 }));
	await assert.rejects(sizeWindow(same, { width: 520, height: 568 }), /but its page says it is 520x568/);
});

test('a page that never hears of its new size is a fault', async () => {
	const page = saying(ipad({ width: 375, height: 486 }), (size) => ({ ...size, width: 615 }));
	await assert.rejects(sizeWindow(page, { width: 320, height: 568 }), /its page says it is 615x/);
	const low = saying(ipad({ width: 375, height: 486 }), (size) => ({ ...size, height: 797 }));
	await assert.rejects(sizeWindow(low, { width: 615, height: 300 }), /its page says it is 615x797/);
});

test('a page narrower or much lower than its window is a fault', async () => {
	const narrow = saying(ipad({ width: 375, height: 486 }), (size) => ({ ...size, width: Math.min(600, size.width) }));
	await assert.rejects(sizeWindow(narrow, { width: 1280, height: 800 }), /the window is 820x\d+ points, but its page says it is 600x/);
	const low = saying(ipad({ width: 375, height: 486 }), (size) => ({ ...size, height: size.height - 200 }));
	await assert.rejects(sizeWindow(low, { width: 615, height: 300 }), /but its page says it is 615x/);
});

test("a narrow window has a phone's bars, above and below: its page is lower by both, and by no more", async () => {
	const narrow = ipad({ width: 375, height: 486 }, {}, { x: 0, y: 32, width: 375, height: 705 });
	assert.deepEqual(await narrow.corner.page(), { width: 375, height: 535 });
	assert.deepEqual(await sizeWindow(narrow.corner, { width: 375, height: 568 }), { width: 375, height: 568 });
	const low = saying(ipad({ width: 375, height: 486 }, {}, { x: 0, y: 32, width: 375, height: 705 }), (size) => ({ ...size, height: size.height - 60 }));
	await assert.rejects(sizeWindow(low, { width: 375, height: 568 }), /the window is 375x\d+ points, but its page says it is 375x/);
	// At the screen's top the status bar is over the window as well.
	const top = ipad({ width: 375, height: 486 }, {}, { x: 0, y: 0, width: 411, height: 1079 });
	assert.deepEqual(await top.corner.page(), { width: 411, height: 887 });
	assert.deepEqual(await sizeWindow(top.corner, { width: 411, height: 915 }), { width: 411, height: 915 });
});

test("Firefox's bars, higher than Safari's in a wide window, are taken for bars", async () => {
	const firefox = () => saying(ipad({ width: 375, height: 486 }), (size) => ({ ...size, height: size.height - 58 }));
	await assert.rejects(sizeWindow(firefox(), { width: 700, height: 600 }), /It does not follow its window/);
	assert.deepEqual(await sizeWindow({ ...firefox(), bars: FIREFOX_BARS }, { width: 700, height: 600 }), { width: 700, height: 600 });
	const higher = saying(ipad({ width: 375, height: 486 }), (size) => ({ ...size, height: size.height - 90 }));
	await assert.rejects(sizeWindow({ ...higher, bars: FIREFOX_BARS }, { width: 700, height: 600 }), /It does not follow its window/);
});

test("the browser's own sidebar beside the page is shut, and the page has its window again", async () => {
	const fake = ipad({ width: 375, height: 486 });
	let side = false;
	let shut = 0;
	const drag = async (dx: number, dy: number) => {
		const before = fake.now().width;
		const card = await fake.corner.drag(dx, dy);
		// As Safari 26.0: open once a window as narrow as a phone's is made wider.
		if (before < 400 && card.width > 400) side = true;
		return card;
	};
	const page = async () => {
		const size = await fake.corner.page();
		return side && size.width > 400 ? { ...size, width: size.width - 10 } : size;
	};
	const closeSide = async () => void ((side = false), shut++);
	const corner: Corner = { ...fake.corner, drag, page, closeSide };
	for (const asked of [{ width: 375, height: 600 }, { width: 600, height: 600 }, { width: 700, height: 600 }]) assert.deepEqual(await sizeWindow(corner, asked), asked);
	assert.equal(shut, 1);
	// One that does not shut is a fault still.
	await sizeWindow(corner, { width: 375, height: 600 });
	await assert.rejects(sizeWindow({ ...corner, closeSide: async () => {} }, { width: 600, height: 600 }), /It does not follow its window/);
});

test('a page that follows its window a little later is waited for', async () => {
	const fake = ipad({ width: 375, height: 486 });
	let shown = await fake.corner.page();
	let waits = 0;
	const late: Corner = { ...fake.corner, page: async () => shown, wait: async () => void (++waits % 3 || (shown = await fake.corner.page())) };
	assert.deepEqual(await sizeWindow(late, { width: 500, height: 600 }), { width: 500, height: 600 });
	assert.ok(waits > 0);
});

test('a window that stands at the known limit already is dragged away before that counts as the limit', async (t) => {
	t.mock.method(console, 'log', () => {});
	const limits: Limits = {};
	const { corner, now } = ipad({ width: 375, height: 486 }, limits, { x: 0, y: 32, width: 375, height: 688 });
	assert.deepEqual(await sizeWindow(corner, { width: 320, height: 568 }), { width: 375, height: 568 });
	assert.deepEqual(limits.width, { least: 375 });
	// The same window with a corner that nothing catches.
	const none: Limits = {};
	const stuck = { ...ipad({ width: 375, height: 486 }, none, now()).corner, drag: async () => now() };
	await assert.rejects(sizeWindow(stuck, { width: 320, height: 568 }), /gave the window a 375x568 viewport, not 320x568/);
	assert.deepEqual(none, {});
});

test("as wide as the screen, made lower and higher again: its top leaves the screen's and comes back to it", async (t) => {
	t.mock.method(console, 'log', () => {});
	const { corner, drags } = ipad({ width: 375, height: 486 }, {}, { x: 0, y: 0, width: 820, height: 1180 }, { middle: 532.5 });
	const given = [];
	for (const [width, height] of [[1600, 1000], [1440, 900], [1280, 800], [1366, 1024], [1920, 1080], [1024, 600], [1600, 990]] as const) given.push(Object.values(await sizeWindow(corner, { width, height })).join('x'));
	assert.deepEqual(given, ['820x1000', '820x900', '820x800', '820x1024', '820x1070', '820x600', '820x990']);
	assert.ok(drags.length <= 28, `${drags.length} drags`);
});
