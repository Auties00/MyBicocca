import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepScrollPlaces } from './scrollPlaces.ts';

/** Something that scrolls: as far as its content is higher than what it shows, as in a browser. */
class Area {
	isConnected = true;
	scrollLeft = 0;
	overflowY = 'auto';
	#top = 0;
	constructor(
		public height: number,
		readonly content: number
	) {}
	get scrollTop() {
		return this.overflowY === 'visible' ? 0 : this.#top;
	}
	set scrollTop(top: number) {
		if (this.overflowY === 'visible') return;
		const now = Math.max(0, Math.min(top, this.content - this.height));
		if (now === this.#top) return;
		this.#top = now;
		/* The browser tells of it with the next frame. */
		setTimeout(() => tell('scroll', this), 16);
	}
	scrollTo({ top }: { top: number }) {
		this.scrollTop = top;
	}
	/**
	 * The keyboard is up or gone: in a low dialog this scrolls with the whole of it, says 0 meanwhile, and is
	 * back where it was after, all without a scroll event (measured in Firefox 162 and Chrome 120).
	 */
	low(whole: boolean) {
		this.overflowY = whole ? 'visible' : 'auto';
		tell('resize');
	}
	show(height: number) {
		this.height = height;
		this.scrollTop = Math.min(this.#top, this.content - height);
	}
	contains(other: unknown) {
		return other === field && field.area === this;
	}
	getBoundingClientRect() {
		return { top: 0, bottom: this.height };
	}
}

/** A field `at` px down in its area's content, 44 px high. */
class Field {
	isContentEditable = true;
	constructor(
		readonly area: Area,
		readonly at: number
	) {}
	getBoundingClientRect() {
		const top = this.at - this.area.scrollTop;
		return { top, bottom: top + 44 };
	}
}

let field: Field;
let heard: Map<string, Set<(event: unknown) => void>>;
const tell = (type: string, target?: unknown) => {
	for (const listener of heard.get(type) ?? []) listener({ target });
};
const pass = (ms: number) => vi.advanceTimersByTime(ms);

describe('where the page stood, after the phone was turned', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		heard = new Map();
		const listen = {
			addEventListener: (type: string, listener: () => void) => {
				if (!heard.has(type)) heard.set(type, new Set());
				heard.get(type)?.add(listener);
			},
			removeEventListener: (type: string, listener: () => void) => heard.get(type)?.delete(listener)
		};
		vi.stubGlobal('window', listen);
		vi.stubGlobal('getComputedStyle', (area: Area) => area);
		vi.stubGlobal('Element', Area);
		vi.stubGlobal('HTMLElement', Field);
		vi.stubGlobal('location', { href: '/' });
		vi.stubGlobal('document', {
			...listen,
			activeElement: null,
			documentElement: { clientWidth: 402 },
			scrollingElement: null
		});
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	/* A dialog 251 px high over the keyboard with a field at its foot, 400 without the keyboard. */
	const KEYBOARD = 251;
	const WHOLE = 400;
	const dialog = () => {
		const area = new Area(KEYBOARD, 290);
		field = new Field(area, 240);
		vi.stubGlobal('document', { ...document, activeElement: field });
		return area;
	};
	const reveal = (area: Area) => {
		const { bottom } = field.getBoundingClientRect();
		if (bottom > area.height) area.scrollTop += bottom - area.height + 4;
	};
	const inSight = (area: Area) => field.getBoundingClientRect().bottom <= area.height;

	it.each([40, 200, 400, 600, 700, 731, 760, 860, 890, 950])(
		'leaves the field in sight where the keyboard comes back %i ms after the page',
		(late) => {
			const area = dialog();
			let holding = false;
			const places = keepScrollPlaces(() => holding);
			reveal(area);
			pass(500);
			expect(inSight(area)).toBe(true);
			for (let turn = 0; turn < 3; turn++) {
				/* The keyboard goes as the screen turns, the window follows 0.2 s later. */
				area.show(WHOLE);
				pass(225);
				holding = true;
				pass(1500);
				holding = false;
				places.restore();
				pass(late);
				area.show(KEYBOARD);
				reveal(area);
				pass(2000);
				expect(inSight(area)).toBe(true);
			}
			places.stop();
		}
	);

	it('knows where the browser itself put a part back as the keyboard went', () => {
		const content = new Area(380, 700);
		let holding = false;
		const places = keepScrollPlaces(() => holding);
		/* It scrolls to its field, and the keyboard is up before that counts. */
		content.scrollTop = 220;
		pass(60);
		content.low(true);
		pass(500);
		content.low(false);
		pass(500);
		holding = true;
		tell('resize');
		content.show(700);
		pass(1500);
		content.show(380);
		holding = false;
		places.restore();
		pass(2000);
		expect(content.scrollTop).toBe(220);
		places.stop();
	});

	it.each([-600, -100, 1550, 2300])(
		'leaves a part where it was, turned with the keyboard up (it goes at %i ms)',
		(gone) => {
			const content = new Area(380, 700);
			let holding = false;
			const places = keepScrollPlaces(() => holding);
			content.scrollTop = 220;
			pass(500);
			for (let turn = 0; turn < 2; turn++) {
				content.low(true);
				setTimeout(() => content.low(false), 700 + gone);
				pass(700);
				holding = true;
				pass(1500);
				holding = false;
				places.restore();
				pass(2500);
				expect(content.scrollTop).toBe(220);
			}
			places.stop();
		}
	);

	/* As told by the page in the views iOS 27.2 opens inside other apps: 300 became 238 and 171. */
	it.each([
		[238, 170, 60],
		[238, 320, 60],
		[171, 420, 60],
		[171, 505, 60],
		[171, 505, 250],
		[171, 1900, 700]
	])(
		"puts the page back where it was, not at the turn's own scroll (%i px, %i ms early, in steps %i ms apart)",
		(to, early, step) => {
			const page = new Area(682, 2460);
			const documentElement = { clientWidth: 402 };
			vi.stubGlobal('document', { ...document, documentElement, scrollingElement: page });
			vi.stubGlobal('window', { ...window, innerHeight: 682, scrollY: 0 });
			let holding = false;
			const places = keepScrollPlaces(() => holding);
			page.scrollTop = 300;
			pass(800);
			for (let turn = 0; turn < 3; turn++) {
				documentElement.clientWidth = 874;
				page.scrollTop = 288;
				pass(step);
				page.scrollTop = to;
				pass(early - step);
				holding = true;
				places.hold();
				pass(2000);
				documentElement.clientWidth = 402;
				holding = false;
				places.restore();
				pass(2000);
				expect(page.scrollTop).toBe(300);
			}
			places.stop();
		}
	);

	it.each([
		['one with no input behind it, a screen reader or a scrollbar', 402, 200, false],
		['the same, and a pause', 402, 5000, false],
		['one long after the page grew wider, a split screen let go', 600, 2100, true]
	])('keeps the place before the turn: %s (%i px wide, %i ms)', (_what, wide, ago, other) => {
		const page = new Area(682, 2460);
		const documentElement = { clientWidth: 402 };
		vi.stubGlobal('document', { ...document, documentElement, scrollingElement: page });
		vi.stubGlobal('window', { ...window, innerHeight: 682, scrollY: 0 });
		let holding = false;
		const places = keepScrollPlaces(() => holding);
		page.scrollTop = 300;
		pass(800);
		documentElement.clientWidth = wide;
		if (other) tell('resize');
		page.scrollTop = 1200;
		pass(ago + 20);
		holding = true;
		places.hold();
		pass(1500);
		page.show(100);
		holding = false;
		places.restore();
		pass(2000);
		expect(page.scrollTop).toBe(1200);
		places.stop();
	});

	/* The page as it stands, and the turn as those views do it: laid out wide, scrolled, and then told. */
	const standing = (at: number) => {
		const page = new Area(682, 2460);
		const documentElement = { clientWidth: 402 };
		vi.stubGlobal('document', { ...document, documentElement, scrollingElement: page });
		vi.stubGlobal('window', { ...window, innerHeight: 682, scrollY: 0 });
		let holding = false;
		const places = keepScrollPlaces(() => holding);
		page.scrollTop = at;
		pass(800);
		const back = () => {
			documentElement.clientWidth = 402;
			holding = false;
			places.restore();
		};
		const turn = (to: number, early = 400) => {
			documentElement.clientWidth = 874;
			page.scrollTop = to;
			pass(early);
			holding = true;
			places.hold();
			pass(2000);
			back();
		};
		return { page, places, turn };
	};

	it.each([
		['a finger resting on the screen', 'touchstart'],
		['a finger that trembles as the hand turns the phone', 'touchmove'],
		['a key pressed in a field', 'keydown']
	])("does not take the turn's scroll for the person's: %s", (_what, input) => {
		const { page, places, turn } = standing(300);
		tell(input);
		pass(50);
		turn(238);
		pass(2000);
		expect(page.scrollTop).toBe(300);
		places.stop();
	});

	it.each([0, 20, 100, 200])(
		"keeps the last place before the turn under the turn's own scroll (%i ms before)",
		(ago) => {
			const { page, places, turn } = standing(300);
			for (let y = 400; y <= 900; y += 100) {
				page.scrollTop = y;
				pass(17);
			}
			pass(ago);
			turn(771);
			pass(2000);
			expect(page.scrollTop).toBe(900);
			places.stop();
		}
	);

	it('keeps the top of a page never scrolled, which the turn scrolls', () => {
		const { page, places, turn } = standing(0);
		turn(40);
		pass(2000);
		expect(page.scrollTop).toBe(0);
		places.stop();
	});

	it('keeps where the person went between two turns, and is not lost by a turn while it puts back', () => {
		const { page, places, turn } = standing(300);
		turn(238);
		pass(300);
		turn(220, 300);
		pass(1100);
		expect(page.scrollTop).toBe(300);
		page.scrollTop = 1400;
		pass(200);
		turn(1271);
		pass(2000);
		expect(page.scrollTop).toBe(1400);
		places.stop();
	});

	it('knows the last place of a scroll the visible part changed right after, turned at once', () => {
		const list = new Area(500, 3000);
		let holding = false;
		const places = keepScrollPlaces(() => holding);
		list.scrollTop = 1000;
		pass(500);
		list.scrollTop = 2400;
		pass(100);
		tell('resize');
		pass(100);
		holding = true;
		places.hold();
		list.show(2900);
		pass(1500);
		list.show(500);
		holding = false;
		places.restore();
		pass(2000);
		expect(list.scrollTop).toBe(2400);
		places.stop();
	});

	it('puts a list back where it was, cut down once more as the page came back', () => {
		const list = new Area(500, 3000);
		let holding = false;
		const places = keepScrollPlaces(() => holding);
		list.scrollTop = 2400;
		pass(500);
		holding = true;
		list.show(2900);
		pass(1500);
		expect(list.scrollTop).toBe(100);
		holding = false;
		places.restore();
		pass(200);
		list.show(500);
		pass(2000);
		expect(list.scrollTop).toBe(2400);
		places.stop();
	});

	it.each([0, 120, 300])('puts a list back that was scrolled on from its field at %i px', (at) => {
		const list = new Area(500, 3000);
		field = new Field(list, at);
		vi.stubGlobal('document', { ...document, activeElement: field });
		let holding = false;
		const places = keepScrollPlaces(() => holding);
		list.scrollTop = 1200;
		pass(500);
		for (let turn = 0; turn < 2; turn++) {
			holding = true;
			list.show(2900);
			pass(1500);
			list.show(500);
			holding = false;
			places.restore();
			pass(2000);
			expect(list.scrollTop).toBe(1200);
		}
		places.stop();
	});

	it('leaves a field of the page itself above the keyboard', () => {
		const page = new Area(700, 2000);
		field = new Field(page, 600);
		const viewport = { ...window, height: 700, offsetTop: 0, pageTop: 0, scale: 1, width: 390 };
		vi.stubGlobal('document', { ...document, activeElement: field, scrollingElement: page });
		vi.stubGlobal('window', {
			...window,
			innerHeight: 700,
			scrollY: 0,
			visualViewport: viewport
		});
		let holding = false;
		const places = keepScrollPlaces(() => holding);
		page.scrollTop = 20;
		pass(500);
		holding = true;
		pass(1500);
		holding = false;
		places.restore();
		pass(780);
		/* As iOS does: the keyboard comes, and the page scrolls to the field. */
		viewport.height = 350;
		page.scrollTop = 320;
		pass(2000);
		expect(page.scrollTop).toBe(320);
		places.stop();
	});

	it('knows a field in sight where Safari has moved the page for the keyboard', () => {
		const page = new Area(700, 2000);
		field = new Field(page, 600);
		const viewport = { ...window, height: 700, offsetTop: 0, pageTop: 0, scale: 1, width: 390 };
		const view = { ...window, innerHeight: 700, scrollY: 0, visualViewport: viewport };
		vi.stubGlobal('document', { ...document, activeElement: field, scrollingElement: page });
		vi.stubGlobal('window', view);
		let holding = false;
		const places = keepScrollPlaces(() => holding);
		page.scrollTop = 20;
		pass(500);
		holding = true;
		pass(1500);
		holding = false;
		places.restore();
		pass(780);
		/* The rects count from the top of the visible part, and `offsetTop` says 135 (visibleTop.ts). */
		Object.assign(viewport, { height: 350, offsetTop: 135, pageTop: 500 });
		view.scrollY = 500;
		page.scrollTop = 500;
		pass(2000);
		expect(page.scrollTop).toBe(500);
		places.stop();
	});

	it.each([50, 300, 600, 880])('still knows the place, turned again after %i ms', (soon) => {
		const list = new Area(500, 3000);
		let holding = false;
		const places = keepScrollPlaces(() => holding);
		list.scrollTop = 2400;
		pass(500);
		for (let turn = 0; turn < 4; turn++) {
			holding = true;
			list.show(2900);
			pass(1500);
			holding = false;
			places.restore();
			list.show(2700);
			pass(soon);
		}
		list.show(500);
		pass(2500);
		expect(list.scrollTop).toBe(2400);
		places.stop();
	});

	describe('scrolled back by Safari long after the turn', () => {
		/* A page at 189 of 500, which the turn put at 428, back in its place for a second. */
		const turned = () => {
			const page = new Area(640, 1400);
			let holding = false;
			const places = keepScrollPlaces(() => holding);
			page.scrollTop = 189;
			pass(500);
			holding = true;
			page.scrollTop = 428;
			pass(1500);
			holding = false;
			places.restore();
			pass(1072);
			expect(page.scrollTop).toBe(189);
			return { page, places };
		};

		it('puts the page back in its place', () => {
			const { page, places } = turned();
			page.scrollTop = 428;
			pass(100);
			expect(page.scrollTop).toBe(189);
			places.stop();
		});

		it.each([
			['the person has touched the page', () => tell('touchstart'), 428],
			['it went elsewhere', () => {}, 700],
			['it comes later than a turn takes', () => pass(1500), 428]
		])('leaves it where %s', (_why, before, to) => {
			const { page, places } = turned();
			before();
			page.scrollTop = to;
			pass(2000);
			expect(page.scrollTop).toBe(to);
			places.stop();
		});

		it('leaves who goes there twice', () => {
			const { page, places } = turned();
			page.scrollTop = 428;
			pass(100);
			page.scrollTop = 428;
			pass(100);
			expect(page.scrollTop).toBe(428);
			places.stop();
		});
	});

	it('keeps where the person goes while the places are put back', () => {
		const list = new Area(500, 3000);
		let holding = false;
		const places = keepScrollPlaces(() => holding);
		list.scrollTop = 1200;
		pass(500);
		const turn = () => {
			holding = true;
			list.show(2900);
			pass(1500);
			list.show(500);
			holding = false;
			places.restore();
		};
		turn();
		pass(100);
		expect(list.scrollTop).toBe(1200);
		tell('touchstart');
		list.scrollTop = 300;
		pass(2000);
		expect(list.scrollTop).toBe(300);
		turn();
		pass(2000);
		expect(list.scrollTop).toBe(300);
		places.stop();
	});

	it('keeps the place of another page that stands where the turn had put this one', () => {
		const page = new Area(640, 1400);
		vi.stubGlobal('document', { ...document, scrollingElement: page });
		let holding = false;
		const places = keepScrollPlaces(() => holding);
		const turn = (astray: number) => {
			holding = true;
			places.hold();
			page.scrollTop = astray;
			pass(1500);
			holding = false;
			places.restore();
		};
		page.scrollTop = 189;
		pass(500);
		turn(428);
		pass(1072);
		expect(page.scrollTop).toBe(189);
		/* Android's Back, or iOS's swipe from the edge: the page hears of no finger. */
		vi.stubGlobal('location', { href: '/other' });
		page.scrollTop = 428;
		pass(4000);
		expect(page.scrollTop).toBe(428);
		turn(300);
		pass(1500);
		expect(page.scrollTop).toBe(428);
		places.stop();
	});
});
