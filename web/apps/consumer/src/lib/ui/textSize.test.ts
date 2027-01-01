/*
 * The text size app.html takes from the system, run as written there: what an iPhone's sizes make of
 * the root, what a page fitted to a narrow screen gets back, and that nothing is set elsewhere.
 */
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const HEAD_SCRIPT = [
	...readFileSync(new URL('../../app.html', import.meta.url), 'utf8').matchAll(
		/<script>([\s\S]*?)<\/script>/g
	)
].find(([, script]) => script.includes('-apple-system-body'))![1];

const CHROME_ANDROID =
	'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const IPHONE =
	'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const MAC =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15';
const FIREFOX_ANDROID = 'Mozilla/5.0 (Android 14; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0';
const FIREFOX_DESKTOP =
	'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0';

/** The width of the measured letters, in em. */
const LETTERS = 8.33;

type Listener = (event: { persisted: boolean; target?: object; touches?: object[] }) => void;

interface Browser {
	userAgent: string;
	/** The size of `-apple-system-body`, in an engine compiled for iOS. */
	body?: number;
	/** Whether the engine reads the shorthand at all. */
	shorthand?: boolean;
	screen?: [number, number];
	/** The width of the browser's own window, where it says one. */
	outer?: number;
	/** The screen's pixels in one of the page's, the system's text size in it in Firefox. */
	ratio?: number;
	/** The size the root starts from. */
	initial?: number;
	/** How much larger the browser draws the text than its computed size says. */
	drawn?: number;
	/** How much more Firefox on Android enlarges long texts it is not told to leave, on a page fitted to the screen. */
	inflates?: number;
	/** Whether the body is there: not while the head's script first runs. */
	parsed?: boolean;
	/** How far the page is scrolled. */
	scrolled?: number;
	/** Whether the browser keeps the place read itself (scroll anchoring). */
	anchors?: boolean;
	/** How far from the middle of the window there are words, in px. */
	wordsAt?: number;
	/** Whether the words are shown at the default size only. */
	onlyAtDefault?: boolean;
}

/** One page load of the head's script, with what it left on the root. */
function open(browser: Browser) {
	const state = {
		initial: 16,
		shorthand: true,
		drawn: 1,
		scrolled: 0,
		wordsAt: 0,
		activeElement: null as object | null,
		...browser
	};
	const size = { width: state.screen?.[0] ?? 390, height: state.screen?.[1] ?? 844 };
	const properties = new Map<string, string>();
	const attributes = new Set<string>();
	const heard = new Map<string, Listener[]>();
	const sent: string[] = [];
	/** The marks on the root at each layout of the body the script asks for. */
	const layouts: string[][] = [];
	const listen = (type: string, run: Listener) =>
		void heard.set(type, [...(heard.get(type) ?? []), run]);
	/** What the script watches for a change of size: each element, its size at the last look, the script. */
	const watched: { width: () => number; last: number; run: () => void }[] = [];
	/** What the script put off: to the next frame, and by a time. */
	const frames: (() => void)[] = [];
	const timers: { run: () => void; due: number }[] = [];
	let clock = 0;
	const root = {
		style: {
			fontSize: '',
			setProperty: (name: string, value: string) => void properties.set(name, value),
			removeProperty: (name: string) => void properties.delete(name)
		},
		appendChild: () => {},
		removeChild: () => {},
		toggleAttribute: (name: string, on: boolean) =>
			void (on ? attributes.add(name) : attributes.delete(name)),
		dataset: {}
	};
	const rootSize = () => {
		const own = root.style.fontSize;
		if (own.endsWith('px')) return parseFloat(own);
		return (state.initial * (parseFloat(own) || 100)) / 100;
	};
	/** By the last of the two names Firefox reads, in the text measured. */
	let inflated = 1;
	const element = (name: string) => {
		let font = '';
		const style = {
			length: 0,
			get cssText() {
				return '';
			},
			// As iOS does: a system font set before, written out and read again, is that size no more.
			set cssText(text: string) {
				font = '';
				const told = [...text.matchAll(/-(?:webkit|moz)-text-size-adjust:([^;]+)/g)].at(-1);
				if (/all:initial/.test(text)) inflated = told?.[1] === 'none' ? 1 : (state.inflates ?? 1);
			},
			set font(value: string) {
				font = value;
				if (value === '-apple-system-body' && state.shorthand) style.length = 1;
			}
		};
		return {
			style,
			kind: name,
			/** 1em of it, in the font it was given. */
			em: () => (font === '-apple-system-body' ? (state.body ?? 16) : rootSize()),
			setAttribute: () => {},
			appendChild: () => {},
			getBoundingClientRect: () => ({ width: rootSize() * state.drawn * inflated * LETTERS }),
			getContext: () => ({ measureText: () => ({ width: 16 * LETTERS }) })
		};
	};
	/**
	 * The paragraph read in the middle of the window: 100 lines down the page, 10 high, and 50 px
	 * further down once the containers follow the size.
	 */
	const paragraph = {
		position: 'static',
		getBoundingClientRect: () =>
			state.onlyAtDefault && rootSize() !== 16
				? { top: 0, height: 0 }
				: {
						top: 100 * rootSize() + (layouts.length && 50) - state.scrolled,
						height: 10 * rootSize()
					}
	};
	/** The section around it: its top stays where it is in the page, what is under the line grows more. */
	const section = {
		position: 'static',
		getBoundingClientRect: () => ({ top: -state.scrolled, height: 40 * rootSize() ** 1.5 })
	};
	/** An entry of an index beside it, which is pinned to the window. */
	const entry = {
		position: 'static',
		parentElement: { position: 'sticky' },
		getBoundingClientRect: () => ({ top: size.height / 2 - 10, height: 20 })
	};
	const boxless = { position: 'static', getBoundingClientRect: () => ({ top: 0, height: 0 }) };
	const viewport = { content: 'width=device-width, initial-scale=1' };
	/** What is visible of the page, and how far it is enlarged. */
	const visible = {
		scale: 1,
		addEventListener: (type: string, run: Listener) => listen(`visible ${type}`, run)
	};
	let intervals = 0;
	const ended = new Set<number>();
	const window: Record<string, unknown> = {
		addEventListener: listen,
		dispatchEvent: (event: { type: string }) => void sent.push(event.type),
		CSS: {
			supports: (name: string) =>
				name === 'overflow-anchor' ? !!state.anchors : name.includes('callout') && 'body' in browser
		},
		get outerWidth() {
			return state.outer;
		},
		get devicePixelRatio() {
			return state.ratio;
		},
		innerWidth: size.width,
		innerHeight: size.height,
		get scrollY() {
			return state.scrolled;
		},
		scrollBy: (_: number, by: number) => void (state.scrolled += by),
		Event: class {
			constructor(readonly type: string) {}
		},
		ResizeObserver: class {
			constructor(readonly run: () => void) {}
			observe({ em }: { em: () => number }) {
				watched.push({ width: em, last: em(), run: this.run });
			}
		},
		document: {
			documentElement: root,
			get body() {
				return (
					state.parsed && {
						getBoundingClientRect: () => void layouts.push([...attributes]),
						appendChild: () => {}
					}
				);
			},
			createTextNode: () => ({}),
			// In the middle nothing but the section, on the right the index, on the left the words, at one
			// height only: elsewhere what has no box of its own (display: contents).
			elementFromPoint: (x: number, y: number) => {
				if (x === size.width / 2) return section;
				if (x > size.width / 2) return entry;
				return y === size.height / 2 + state.wordsAt ? paragraph : boxless;
			},
			head: { appendChild: () => {}, removeChild: () => {} },
			hidden: false,
			get activeElement() {
				return state.activeElement;
			},
			addEventListener: listen,
			createElement: element,
			querySelector: () => viewport,
			// No style sheet of the page's own.
			querySelectorAll: () => []
		},
		getComputedStyle: (node: object) => {
			const onIos = 'body' in browser && 'kind' in node;
			const { position } = node as { position?: string };
			return { fontSize: `${onIos ? state.body : rootSize()}px`, position };
		},
		localStorage: { getItem: () => null },
		navigator: { userAgent: browser.userAgent, maxTouchPoints: 5 },
		screen: size,
		visualViewport: visible,
		Date: { now: () => clock },
		requestAnimationFrame: (run: () => void) => frames.push(run),
		setTimeout: (run: () => void, after = 0) => timers.push({ run, due: clock + after }),
		setInterval: (run: () => void, after: number) => {
			const id = ++intervals;
			const again = () => {
				if (ended.has(id)) return;
				timers.push({ run: again, due: clock + after });
				run();
			};
			timers.push({ run: again, due: clock + after });
			return id;
		},
		clearInterval: (id: number) => void ended.add(id)
	};
	window.window = window;
	runInContext(HEAD_SCRIPT, createContext(window));
	return {
		state,
		size,
		sent,
		layouts,
		viewport,
		visible,
		/** Where the paragraph's third line is in the window. */
		get readAt() {
			const { top, height } = paragraph.getBoundingClientRect();
			return Math.round(top + height * 0.3);
		},
		send: (type: string, event: { target?: object; touches?: object[] } = {}) =>
			heard.get(type)?.forEach((run) => run({ persisted: false, ...event })),
		/** The browser lays the page out again: whoever watches an element that changed size hears it. */
		layOut: () => {
			for (const item of watched) {
				if (item.width() === item.last) continue;
				item.last = item.width();
				item.run();
			}
		},
		frame: () => frames.splice(0).forEach((run) => run()),
		/** So many ms go by; how many looks were due in them. */
		wait(ms = 400) {
			clock += ms;
			const due = timers.filter((timer) => timer.due <= clock);
			for (const timer of due) timers.splice(timers.indexOf(timer), 1);
			due.forEach(({ run }) => run());
			return due.length;
		},
		get root() {
			return root.style.fontSize;
		},
		get scale() {
			return properties.get('--text-scale');
		},
		get marks() {
			return [...attributes];
		}
	};
}

const untouched = { root: '', scale: undefined, marks: [], sent: [] };

describe("the iPhone's text size", () => {
	it('changes nothing at the size an iPhone ships with', () => {
		expect(open({ userAgent: IPHONE, body: 17 })).toMatchObject(untouched);
	});

	it.each([
		[14, '14px'],
		[15, '14px'],
		[16, '15px'],
		[19, '18px'],
		[21, '20px'],
		[23, '22px'],
		[28, '26px'],
		[33, '31px'],
		[40, '32px'],
		[47, '32px'],
		[53, '32px']
	])('gives the root its share of a body text of %d points', (body, root) => {
		const page = open({ userAgent: IPHONE, body });
		expect(page.root).toBe(root);
		expect(page.scale).toBe(String(parseFloat(root) / 16));
		expect(page.marks).toEqual([body < 17 ? 'data-small-text' : 'data-large-text']);
	});

	it('follows an iPad that presents itself as a Mac', () => {
		expect(open({ userAgent: MAC, body: 23, screen: [820, 1180] }).root).toBe('22px');
	});

	it("leaves a Mac alone: in Safari, and with an iPad app's 13 point body", () => {
		expect(open({ userAgent: MAC })).toMatchObject(untouched);
		expect(open({ userAgent: MAC, body: 13 })).toMatchObject(untouched);
	});

	it('changes nothing where the engine does not read the system font', () => {
		expect(open({ userAgent: IPHONE, body: 23, shorthand: false })).toMatchObject(untouched);
	});

	it.each(['visibilitychange', 'pageshow', 'focus'])(
		'follows a change found on %s, and back to the default',
		(event) => {
			const page = open({ userAgent: IPHONE, body: 17 });
			page.state.body = 33;
			page.send(event);
			expect(page).toMatchObject({ root: '31px', marks: ['data-large-text'] });
			page.send(event);
			expect(page.sent).toEqual(['mybicocca:textsize']);
			page.state.body = 17;
			page.send(event);
			expect(page).toMatchObject({ ...untouched, sent: expect.anything() });
		}
	);
});

describe('a size changed with the page open and in front', () => {
	const loaded = (browser: Browser) => {
		const page = open(browser);
		page.state.parsed = true;
		page.send('DOMContentLoaded');
		return page;
	};

	it("is heard on an iPhone, whose setting changes only the system's own font", () => {
		const page = loaded({ userAgent: IPHONE, body: 17 });
		page.state.body = 33;
		page.layOut();
		// Not while the browser still tells the sizes: those it had left would come late.
		expect(page.root).toBe('');
		page.frame();
		expect(page).toMatchObject({ root: '31px', marks: ['data-large-text'] });
		page.state.body = 17;
		page.layOut();
		page.frame();
		expect(page).toMatchObject({ ...untouched, sent: expect.anything() });
	});

	it('is heard where the browser changes the size it starts from', () => {
		const page = loaded({ userAgent: FIREFOX_DESKTOP });
		page.state.initial = 24;
		page.layOut();
		page.frame();
		expect(page).toMatchObject({ root: '', scale: '1.5', marks: ['data-large-text'] });
	});
});

describe('a size changed over an open page, of which iOS tells it nothing', () => {
	it.each(['pointerup', 'pointercancel'])('is found a moment after a touch, on %s', (touch) => {
		const page = open({ userAgent: IPHONE, body: 17 });
		page.wait();
		page.state.body = 23;
		page.send(touch);
		page.send(touch);
		// The tap lands on the page as it was.
		expect(page.root).toBe('');
		expect(page.wait()).toBe(1);
		expect(page.root).toBe('22px');
		page.state.body = 33;
		page.send(touch);
		page.wait();
		expect(page.root).toBe('31px');
	});

	it.each(['visibilitychange', 'pageshow', 'focus'])(
		'is found a moment after coming back, where the old size is read at first, on %s',
		(event) => {
			const page = open({ userAgent: IPHONE, body: 23 });
			page.send(event);
			page.state.body = 14;
			page.wait();
			expect(page.root).toBe('14px');
		}
	);

	it('looks a moment after a touch, once the tap has landed, not at once', () => {
		const page = open({ userAgent: IPHONE, body: 17 });
		page.state.body = 23;
		page.send('pointerup');
		expect(page.wait(399)).toBe(0);
		expect(page.root).toBe('');
		expect(page.wait(1)).toBe(1);
		expect(page.root).toBe('22px');
	});

	it('costs a touch nothing elsewhere', () => {
		const page = open({ userAgent: CHROME_ANDROID });
		page.wait();
		page.send('pointerup');
		page.send('focus');
		expect(page.wait()).toBe(0);
	});
});

describe('the containers of an open page', () => {
	it('are none for one layout when the text changes size, and only then', () => {
		const page = open({ userAgent: IPHONE, body: 23 });
		page.state.parsed = true;
		page.send('focus');
		expect(page.layouts).toEqual([]);
		page.state.body = 33;
		page.send('focus');
		page.frame();
		page.frame();
		expect(page.layouts).toEqual([['data-large-text', 'data-text-resized']]);
		expect(page.marks).toEqual(['data-large-text']);
	});

	it('stay for the first frame at the new size, in which the browser keeps the place read', () => {
		const page = open({ userAgent: IPHONE, body: 17 });
		page.state.parsed = true;
		page.state.body = 33;
		page.send('focus');
		page.frame();
		expect(page.root).toBe('31px');
		expect(page.layouts).toEqual([]);
		expect(page.sent).toEqual(['mybicocca:textsize']);
		page.frame();
		expect(page.layouts).toHaveLength(1);
		// What was measured in the containers as they were is measured again.
		expect(page.sent).toEqual(['mybicocca:textsize', 'mybicocca:textsize']);
	});
});

describe('the place read in an open page', () => {
	/** The page scrolled until the paragraph's third line is in the middle of the window. */
	const reading = (browser: Partial<Browser> = {}) => {
		const page = open({ userAgent: IPHONE, body: 17, ...browser });
		page.state.parsed = true;
		page.state.scrolled = 103 * 16 - page.size.height / 2;
		expect(page.readAt).toBe(422);
		return page;
	};

	it('stays in the middle of the window at once, and once the containers have followed', () => {
		const page = reading();
		page.state.body = 40;
		page.send('focus');
		expect(page.root).toBe('32px');
		expect(page.readAt).toBe(422);
		page.frame();
		page.frame();
		expect(page.layouts).toHaveLength(1);
		expect(page.readAt).toBe(422);
	});

	it.each([-24, 24])('is that of words %i px from the middle, where none are in it', (wordsAt) => {
		const page = reading({ wordsAt });
		page.state.body = 40;
		page.send('focus');
		expect(page.readAt).toBe(422);
	});

	it('is left as it is where what was read is not shown at the new size', () => {
		const page = reading({ onlyAtDefault: true });
		const { scrolled } = page.state;
		page.state.body = 40;
		page.send('focus');
		page.frame();
		page.frame();
		expect(page.state.scrolled).toBe(scrolled);
	});

	it('is left to a browser that keeps it itself', () => {
		const page = reading({ anchors: true });
		const { scrolled } = page.state;
		page.state.body = 40;
		page.send('focus');
		page.frame();
		page.frame();
		expect(page.state.scrolled).toBe(scrolled);
	});

	it('leaves a page at its top there', () => {
		const page = open({ userAgent: IPHONE, body: 17 });
		page.state.parsed = true;
		page.state.body = 40;
		page.send('focus');
		page.frame();
		page.frame();
		expect(page.state.scrolled).toBe(0);
	});
});

describe('a page fitted to a screen under 320 pixels', () => {
	it('is fitted to a free window on it, which Firefox tells by outerWidth alone', () => {
		// As measured: Firefox 144 on a closed Pixel Fold, the text at 200 %, the window 140 wide.
		const page = open({ userAgent: FIREFOX_ANDROID, screen: [216, 418], outer: 206 });
		expect(page.viewport.content).toContain('width=320, initial-scale=0.675');
		page.state.outer = 134;
		page.send('resize');
		expect(page.viewport.content).toContain('width=320, initial-scale=0.418');
		expect(page.root).toBe('200%');
		page.state.outer = 206;
		page.send('resize');
		expect(page.viewport.content).toContain('width=320, initial-scale=0.675');
	});

	it('is fitted to the whole screen where outerWidth is less only by what Firefox rounds', () => {
		// 1440 px: Firefox 122 with the text at 400 % gives 120 wide, 12 to each, and 107 for the window. The
		// second is reckoned by its source, at 445 dpi.
		for (const [width, ratio, outer, scale] of [
			[120, 12, 107, '0.375'],
			[144, 10, 129, '0.45']
		] as const) {
			const page = open({ userAgent: FIREFOX_ANDROID, screen: [width, 400], ratio, outer });
			expect(page.viewport.content).toContain(`width=320, initial-scale=${scale},`);
			page.state.outer = Math.round(width * 0.62);
			page.send('resize');
			expect(page.viewport.content).not.toContain(`initial-scale=${scale},`);
		}
	});

	it('is left as it is in a free window on a wider screen', () => {
		const page = open({ userAgent: FIREFOX_ANDROID, screen: [411, 800], outer: 260 });
		expect(page.viewport.content).toBe('width=device-width, initial-scale=1');
	});

	it('gives the text back what the fit takes from it', () => {
		const page = open({ userAgent: FIREFOX_ANDROID, screen: [180, 400] });
		expect(page.viewport.content).toContain('width=320, initial-scale=0.562');
		expect(parseFloat(page.root)).toBeCloseTo((320 / 180) * 100);
		expect(page.marks).toEqual(['data-large-text']);
	});

	it('leaves the text of a screen a little under 320 as the page of 320 has it', () => {
		for (const [width, back] of [
			[312, ''],
			[305, ''],
			[300, `${(320 / 300) * 100}%`]
		] as const) {
			const page = open({ userAgent: FIREFOX_ANDROID, screen: [width, 480] });
			expect(page.viewport.content).toContain('width=320, ');
			expect(page.root).toBe(back);
			expect(page.marks).toEqual(back ? ['data-large-text'] : []);
		}
	});

	it('does the same on its side, and stops once unfolded', () => {
		const page = open({ userAgent: FIREFOX_ANDROID, screen: [180, 400] });
		const upright = page.root;
		[page.size.width, page.size.height] = [400, 180];
		page.send('resize');
		expect(page.root).toBe(upright);
		[page.size.width, page.size.height] = [360, 400];
		page.send('resize');
		expect(page).toMatchObject({ ...untouched, sent: expect.anything() });
	});

	it('is the same page upright and turned, though Firefox tells the screen one turn late', () => {
		const UP = [270, 585] as const;
		const SIDE = [585, 270] as const;
		// Upright, turned, and so on: what Firefox 136 said each time.
		const told = [SIDE, UP, UP, SIDE, UP];
		const page = open({ userAgent: FIREFOX_ANDROID, screen: [...told[0]] });
		for (const screen of told) {
			[page.size.width, page.size.height] = screen;
			page.send('resize');
			expect(page.viewport.content).toBe('width=320, initial-scale=0.843, viewport-fit=cover');
		}
	});

	it.each([
		[320, 640],
		[342, 741],
		[360, 780],
		[390, 844],
		[820, 1180]
	])('leaves the page of a screen of %i by %i as it is, turned and told late', (short, long) => {
		const page = open({ userAgent: FIREFOX_ANDROID, screen: [long, short] });
		for (const [width, height] of [
			[long, short],
			[short, long],
			[short, long],
			[long, short]
		]) {
			[page.size.width, page.size.height] = [width, height];
			page.send('resize');
			expect(page.viewport.content).toBe('width=device-width, initial-scale=1');
			expect(page).toMatchObject({ root: '', marks: [] });
		}
	});

	it('comes to at most twice the size, with what the browser already scales', () => {
		expect(open({ userAgent: FIREFOX_ANDROID, screen: [120, 300] }).root).toBe('200%');
		const scaled = open({ userAgent: FIREFOX_ANDROID, screen: [160, 400], initial: 24 });
		expect((parseFloat(scaled.root) / 100) * 24).toBeCloseTo(32);
		expect(open({ userAgent: FIREFOX_ANDROID, screen: [280, 600], initial: 32 })).toMatchObject({
			root: '',
			scale: '2',
			marks: ['data-large-text']
		});
	});

	it('changes nothing from 320 pixels up, nor in a desktop window zoomed to so few', () => {
		expect(open({ userAgent: FIREFOX_ANDROID, screen: [320, 640] })).toMatchObject(untouched);
		expect(open({ userAgent: FIREFOX_DESKTOP, screen: [274, 154] })).toMatchObject(untouched);
	});
});

describe('a page Firefox enlarged for a field, on a screen under 320 pixels', () => {
	const TAG = 'width=320, initial-scale=0.843, viewport-fit=cover';
	/** Wider too: Firefox takes the scales allowed into account only where the width changes. */
	const HELD =
		'width=326, initial-scale=0.827, viewport-fit=cover, minimum-scale=0.827, maximum-scale=0.827';
	const field = { matches: () => true };
	const button = { matches: () => false };
	/** The page as a field in it is left, enlarged, with the first look over. */
	function left() {
		const page = open({ userAgent: FIREFOX_ANDROID, screen: [270, 585] });
		page.wait(1000);
		page.visible.scale = 1.3;
		page.send('focusout', { target: field });
		return page;
	}
	/** What the browser does with a tag that allows one scale. */
	function obey(page: ReturnType<typeof open>) {
		if (page.viewport.content === HELD) page.visible.scale = 0.843;
	}

	it('goes back to its fitted size once the field is left, and is free to zoom again', () => {
		const page = left();
		page.wait(400);
		expect(page.viewport.content).toBe(HELD);
		obey(page);
		page.wait(300);
		expect(page.viewport.content).toBe(TAG);
		page.wait(400);
		expect(page.viewport.content).toBe(TAG);
	});

	it('goes back again where the keyboard went only later and left it enlarged', () => {
		const page = left();
		page.wait(400);
		obey(page);
		page.wait(300);
		page.wait(400);
		page.wait(2500);
		page.visible.scale = 1.3;
		page.send('visible resize');
		page.wait(400);
		expect(page.viewport.content).toBe(HELD);
		obey(page);
		page.wait(300);
		expect(page.viewport.content).toBe(TAG);
	});

	it('looks once more after a moment in which the browser did not follow, but not for ever', () => {
		const page = left();
		let held = 0;
		for (let look = 0; look < 40; look++) {
			const before = page.viewport.content;
			page.wait(100);
			if (page.viewport.content === HELD && before === TAG) held++;
		}
		expect(held).toBe(3);
		expect(page.viewport.content).toBe(TAG);
	});

	it.each([
		[
			'two fingers since',
			(page: ReturnType<typeof open>) => page.send('touchstart', { touches: [{}, {}] })
		],
		['ten seconds since', (page: ReturnType<typeof open>) => page.wait(10_001)],
		['no field left', (page: ReturnType<typeof open>) => page.send('focusout', { target: button })]
	])('keeps a zoom the user chose: %s', (name, then) => {
		const page =
			name === 'no field left' ? open({ userAgent: FIREFOX_ANDROID, screen: [270, 585] }) : left();
		page.visible.scale = 0.843;
		page.wait(400);
		then(page);
		page.visible.scale = 1.3;
		page.send('visible resize');
		page.wait(400);
		expect(page.viewport.content).toBe(TAG);
	});

	it('goes back where the field was taken out of the page while in use, unheard', () => {
		const page = open({ userAgent: FIREFOX_ANDROID, screen: [270, 585] });
		page.state.activeElement = field;
		page.send('focusin', { target: field });
		page.visible.scale = 1.3;
		// However long it was typed in.
		for (let half = 0; half < 40; half++) page.wait(500);
		expect(page.viewport.content).toBe(TAG);
		page.state.activeElement = button;
		page.wait(500);
		page.wait(400);
		expect(page.viewport.content).toBe(HELD);
		obey(page);
		page.wait(300);
		page.wait(500);
		expect(page.viewport.content).toBe(TAG);
		// Seen once: a zoom made later is the user's.
		page.wait(10_000);
		page.visible.scale = 1.3;
		for (let look = 0; look < 6; look++) {
			page.wait(400);
			expect(page.viewport.content).toBe(TAG);
		}
	});

	it('watches no field from 320 pixels up', () => {
		const page = open({ userAgent: FIREFOX_ANDROID, screen: [360, 780] });
		page.wait(1000);
		page.send('focusin', { target: field });
		expect(page.wait(5000)).toBe(0);
	});

	it('stays enlarged while the next field is typed in, and one finger changes nothing', () => {
		const page = left();
		page.state.activeElement = field;
		page.wait(400);
		page.send('visible resize');
		page.wait(400);
		expect(page.viewport.content).toBe(TAG);
		page.state.activeElement = button;
		page.send('touchstart', { touches: [{}] });
		page.send('visible resize');
		page.wait(400);
		expect(page.viewport.content).toBe(HELD);
	});

	it("is left alone from 320 pixels up, where the zoom is the user's own", () => {
		const page = open({ userAgent: FIREFOX_ANDROID, screen: [360, 780] });
		page.wait(1000);
		page.visible.scale = 1.3;
		page.send('focusout', { target: field });
		page.wait(400);
		expect(page.viewport.content).toBe('width=device-width, initial-scale=1');
	});

	it('stays unfolded where the screen grew in that moment', () => {
		const page = left();
		page.wait(400);
		[page.size.width, page.size.height] = [600, 800];
		page.send('resize');
		expect(page.viewport.content).toBe(HELD);
		page.wait(300);
		page.wait(300);
		expect(page.viewport.content).toBe('width=device-width, initial-scale=1');
	});
});

describe('a page held at its own size as the screen unfolds', () => {
	it('is freed after its moment, whatever the browser tells meanwhile', () => {
		const page = open({ userAgent: FIREFOX_ANDROID, screen: [270, 585] });
		page.wait(1000);
		[page.size.width, page.size.height] = [600, 800];
		page.send('resize');
		expect(page.viewport.content).toContain('maximum-scale=1');
		page.wait(200);
		page.send('resize');
		// Not held anew: one moment, counted from the first.
		expect(page.wait(100)).toBe(1);
		expect(page.viewport.content).toBe('width=device-width, initial-scale=1');
		expect(page.wait(300)).toBe(0);
	});
});

describe('text the browser enlarges itself', () => {
	it('is not enlarged again: only the layout is told', () => {
		for (const userAgent of [CHROME_ANDROID, FIREFOX_DESKTOP])
			expect(open({ userAgent, initial: 32 })).toMatchObject({
				root: '',
				scale: '2',
				marks: ['data-large-text']
			});
	});

	it('is found where its computed size stays the same', () => {
		expect(open({ userAgent: CHROME_ANDROID, drawn: 1.3 })).toMatchObject({
			root: '',
			scale: '1.3',
			marks: ['data-large-text']
		});
	});

	/* Android 10, 276 px wide: 1.641 was measured where the page's own text was drawn at 1.159. */
	it('is not found where Firefox enlarges only what the page does not have', () => {
		const phone = { userAgent: FIREFOX_ANDROID, screen: [276, 492] as [number, number] };
		const right = open(phone);
		expect(right.scale).toBe('1.159');
		expect(open({ ...phone, inflates: 1.416 })).toMatchObject({ scale: right.scale });
	});

	it("is not found in the letters' rounding, nor in smaller text, left as it is", () => {
		expect(open({ userAgent: CHROME_ANDROID, drawn: 1.03 })).toMatchObject(untouched);
		expect(open({ userAgent: CHROME_ANDROID, initial: 13.6 })).toMatchObject(untouched);
	});

	it.each(['visibilitychange', 'pageshow', 'focus', 'resize'])(
		'is followed when it changes, on %s',
		(event) => {
			const page = open({ userAgent: CHROME_ANDROID });
			page.state.initial = 24;
			page.send(event);
			expect(page).toMatchObject({ root: '', scale: '1.5', marks: ['data-large-text'] });
			page.send(event);
			expect(page.sent).toEqual(['mybicocca:textsize']);
			page.state.initial = 16;
			page.send(event);
			expect(page).toMatchObject({ ...untouched, sent: expect.anything() });
		}
	);
});
