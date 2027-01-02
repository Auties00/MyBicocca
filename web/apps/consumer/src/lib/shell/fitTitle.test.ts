import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BAR, fitTitle, oneLineSize, titleSize } from './fitTitle.ts';

/** Text at twice the size on a 390 px phone, where the smallest is just under 20 px. */
const twice = { full: 34, least: 19.9 };

describe("the bar's title in enlarged text", () => {
	it('is measured in fractions of a pixel, with one to spare', () => {
		expect(oneLineSize(34, 200.4, 200.4)).toBe(Infinity);
		// Half a pixel over its room, which whole pixels do not show.
		expect(oneLineSize(34, 200.4, 199.9)).toBeLessThan(34);
		expect(oneLineSize(34, 200.4, 199.9) * (200.4 / 34)).toBeCloseTo(198.9);
	});

	it('keeps the size asked for where it fits on one line', () => {
		expect(titleSize(twice, Infinity, () => false)).toBe(34);
	});

	it('shrinks on one line only as far as it needs', () => {
		expect(titleSize(twice, 27.8, () => true)).toBe(27);
	});

	it('never outgrows the bar', () => {
		expect(titleSize({ full: 51, least: 20 }, Infinity, () => false)).toBe(40);
	});

	it('takes two lines, at the largest size that holds on them', () => {
		const narrow = { full: 34, least: 17 };
		expect(titleSize(narrow, 12, () => true)).toBe(20);
		expect(titleSize(narrow, 12, (size) => size <= 18)).toBe(18);
	});

	it('stops at the smallest size, however long the title', () => {
		expect(titleSize(twice, 9, () => false)).toBe(19.9);
	});
});

/** The title's padding, and what else the bar holds beside it, in px. */
const PADDING = 8;
const BESIDE = 100;
/** The bar's own padding, all that stands beside a title on a line of its own. */
const EDGES = 20;

/** What `fitTitle` sets, with none of it set. */
const unset = {
	fontSize: '',
	whiteSpace: '',
	overflowWrap: '',
	wordBreak: '',
	display: '',
	webkitLineClamp: ''
};

/**
 * A bar `width` px wide with a title of `words`, each as wide as its number of em, laid out by hand
 * (Node lays nothing out): lines broken between words, and inside one too long for its line unless
 * told not to by both properties, the older one being Safari 15's and Chrome 91's; two of them shown, unless told to show all, in a box laid out anew: WebKit does not
 * lay out again the lines it has cut.
 */
function bar(width: number, words: number[], enlarged = true) {
	const page = { width, enlarged };
	/** The narrowest: there the smallest size is 17 px. */
	vi.stubGlobal('innerWidth', 320);
	const heard = new EventTarget();
	const fonts = new EventTarget();
	/** What is watched for its size, and who hears of it. */
	const watched = new Map<unknown, () => void>();
	/** What waits for the next frame. */
	const frames = new Map<number, () => void>();
	let asked = 0;
	const style = { ...unset };
	const dataset: { lines?: string } = {};
	const marks: { titleBelow?: string } = {};
	/** Who hears of a style sheet added to the page. */
	const sheets: (() => void)[] = [];
	/** What the title set on the page itself. */
	const onPage = new Map<string, string>();
	/** At twice the size a rem is 32 px, at the design's 16; the styles' own title is 17 px. */
	const size = () => {
		if (style.fontSize) return parseFloat(style.fontSize) * (page.enlarged ? 32 : 16);
		return Math.min(page.enlarged ? 20 : 17, Math.max(17, 0.051 * innerWidth));
	};
	/** At the design's size the bar's own style keeps the title on its line, unless it takes two. */
	const oneLine = () => style.whiteSpace === 'nowrap' || (!page.enlarged && !dataset.lines);
	const room = () => page.width - (marks.titleBelow === undefined ? BESIDE : EDGES) - PADDING;
	const breaks = () => !oneLine() && !(style.overflowWrap && style.wordBreak);
	const lines = () => {
		const widths = [0];
		for (const word of words) {
			const longer = widths[0] + (widths[0] && 0.25) + word;
			if (oneLine() || !widths[0] || longer * size() <= room()) widths[0] = longer;
			else widths.unshift(word);
			while (breaks() && widths[0] * size() > room() + 0.01)
				widths.splice(0, 1, widths[0] - room() / size(), room() / size());
		}
		return widths.map((line) => line * size());
	};
	const inner = () => Math.min(room(), Math.max(...lines()));
	const header = {
		dataset: marks,
		get clientWidth() {
			return page.width;
		}
	};
	const title = {
		style,
		dataset,
		closest: () => header,
		getBoundingClientRect: () => ({ width: inner() + PADDING }),
		get clientWidth() {
			return Math.round(inner() + PADDING);
		},
		get scrollWidth() {
			return Math.round(Math.max(inner(), ...lines()) + PADDING);
		},
		get clientHeight() {
			const whole = style.webkitLineClamp === 'none' && style.display === 'block';
			const shown = whole ? Infinity : oneLine() ? 1 : 2;
			return Math.round(Math.min(shown, lines().length) * size() * 1.15);
		},
		get scrollHeight() {
			return Math.round(lines().length * size() * 1.15);
		}
	};
	vi.stubGlobal('document', {
		documentElement: {
			hasAttribute: () => page.enlarged,
			style: {
				setProperty: (name: string, value: string) => void onPage.set(name, value),
				removeProperty: (name: string) => void onPage.delete(name)
			}
		},
		fonts,
		head: {},
		createRange: () => ({
			selectNodeContents: () => {},
			getBoundingClientRect: () => ({ width: Math.max(...lines()) })
		})
	});
	vi.stubGlobal('getComputedStyle', () => ({
		fontSize: `${size()}px`,
		paddingInlineStart: '4px',
		paddingInlineEnd: '4px'
	}));
	vi.stubGlobal('addEventListener', heard.addEventListener.bind(heard));
	vi.stubGlobal('removeEventListener', heard.removeEventListener.bind(heard));
	vi.stubGlobal(
		'ResizeObserver',
		class {
			constructor(readonly run: () => void) {}
			observe(element: unknown) {
				watched.set(element, this.run);
			}
			disconnect() {}
		}
	);
	vi.stubGlobal(
		'MutationObserver',
		class {
			constructor(readonly run: () => void) {}
			observe() {
				sheets.push(this.run);
			}
			disconnect() {
				sheets.splice(sheets.indexOf(this.run), 1);
			}
		}
	);
	vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
		frames.set(++asked, run);
		return asked;
	});
	vi.stubGlobal('cancelAnimationFrame', (id: number) => void frames.delete(id));
	const detach = fitTitle(title as unknown as HTMLElement);
	return {
		/** The size and the lines the title is drawn with. */
		get drawn() {
			return { size: Math.round(size() * 10) / 10, lines: lines().length };
		},
		style,
		dataset,
		/** A style sheet comes that makes every word `times` as wide (a user's text spacing). */
		addSheet(times: number) {
			words = words.map((word) => word * times);
			sheets.forEach((heard) => heard());
		},
		/** Whether letters are lost, and the bar's height where it is not the design's. */
		get cut() {
			return title.scrollHeight > title.clientHeight + 1;
		},
		/** Whether it has a line of its own, under the bar's buttons. */
		get below() {
			return marks.titleBelow !== undefined;
		},
		get barHeight() {
			return onPage.get('--topbar-h');
		},
		/** The next title, beside it in the page for a moment. */
		attachAgain: () => fitTitle(Object.create(title) as HTMLElement),
		/** The title's own font arrives, with letters of another width. */
		loadFont(loaded: number[]) {
			words = loaded;
			fonts.dispatchEvent(new Event('loadingdone'));
		},
		leave: () => void detach?.(),
		enlarge(on: boolean) {
			page.enlarged = on;
			heard.dispatchEvent(new Event('mybicocca:textsize'));
		},
		/** The bar is told its new width; the frame after it comes separately. */
		tellWidth(to: number) {
			page.width = to;
			watched.get(header)?.();
		},
		frame() {
			const due = [...frames.values()];
			frames.clear();
			due.forEach((run) => run());
			return due.length;
		},
		resize(to: number) {
			this.tellWidth(to);
			this.frame();
		},
		/** Another width of the window, in a page that keeps its own. */
		resizeWindow(to: number) {
			vi.stubGlobal('innerWidth', to);
			heard.dispatchEvent(new Event('resize'));
			return this.frame();
		}
	};
}

describe("the title on the page's bar", () => {
	afterEach(() => void vi.unstubAllGlobals());

	it('is sized when the text is enlarged with the page open, and let go when it no longer is', () => {
		const title = bar(390, [5], false);
		expect(title.style).toEqual(unset);
		title.enlarge(true);
		expect(title.drawn).toEqual({ size: 34, lines: 1 });
		// Held to its line: a break in the word would cut both.
		expect(title.style.whiteSpace).toBe('nowrap');
		title.enlarge(false);
		expect(title.style).toEqual(unset);
	});

	it("follows the bar's width, as when the phone is turned", () => {
		const title = bar(844, [10]);
		expect(title.drawn).toEqual({ size: 34, lines: 1 });
		title.resize(390);
		expect(title.drawn).toEqual({ size: 28, lines: 1 });
		title.resize(844);
		expect(title.drawn).toEqual({ size: 34, lines: 1 });
	});

	it('is sized as before once a phone was turned and turned back, in a page of the same width', () => {
		const title = bar(278, [2, 11]);
		expect(title.drawn).toEqual({ size: 17, lines: 3 });
		title.resizeWindow(640);
		expect(title.drawn.size).toBe(20);
		title.resizeWindow(320);
		expect(title.drawn).toEqual({ size: 17, lines: 3 });
		expect(title.resizeWindow(320)).toBe(0);
		title.leave();
		expect(title.resizeWindow(640)).toBe(0);
	});

	it('is still sized for a new style sheet when the window changes only its height meanwhile', () => {
		const title = bar(278, [2, 5]);
		title.addSheet(1.8);
		expect(title.resizeWindow(320)).toBe(1);
	});

	it('takes two lines at a size that needs no third, which would be cut', () => {
		// At 19 and 20 px no two of the words share a line.
		const title = bar(278, [4.5, 4.5, 4.5]);
		expect(title.drawn).toEqual({ size: 18, lines: 2 });
		expect(title.style.whiteSpace).toBe('');
	});

	it('takes two lines at a size that keeps its longest word whole', () => {
		// At 19 and 20 px the word is wider than the room, and its end would share the second line.
		const title = bar(278, [9.25, 1]);
		expect(title.drawn).toEqual({ size: 18, lines: 2 });
		expect(title.style.overflowWrap).toBe('');
	});

	it('breaks a word only at the smallest size, too long for its line even there', () => {
		const title = bar(278, [2, 11]);
		expect(title.drawn).toEqual({ size: 17, lines: 3 });
		expect(title.style.overflowWrap).toBe('');
	});

	it('takes more lines, in a taller bar, only where two would cut it at the smallest size', () => {
		const title = bar(278, [8, 8, 8]);
		expect(title.drawn).toEqual({ size: 17, lines: 3 });
		expect(title.cut).toBe(false);
		// Three lines of 17 px at 1.15, and the room around them.
		expect(title.barHeight).toBe('67px');
		title.resize(478);
		expect(title.cut).toBe(false);
		expect(title.drawn.lines).toBeLessThan(3);
		expect(title.style).toMatchObject({ display: '', webkitLineClamp: '' });
		expect(title.barHeight).toBeUndefined();
	});

	it('gives the bar its height back once the title fits it again, and on leaving', () => {
		const title = bar(278, [8, 8, 8]);
		expect(title.barHeight).toBe('67px');
		title.resize(844);
		expect(title.barHeight).toBeUndefined();
		title.resize(278);
		expect(title.barHeight).toBe('67px');
		title.leave();
		expect(title.barHeight).toBeUndefined();
	});

	it('never resizes the bar while the bar is being told its size', () => {
		const title = bar(478, [8, 8, 8]);
		title.tellWidth(278);
		expect(title.barHeight).toBeUndefined();
		title.frame();
		expect(title.barHeight).toBe('67px');
		title.tellWidth(478);
		title.leave();
		expect(title.frame()).toBe(0);
	});

	it('leaves the height to the next title, where that one comes before this goes', () => {
		const title = bar(278, [8, 8, 8]);
		const leaveNext = title.attachAgain();
		title.leave();
		expect(title.barHeight).toBe('67px');
		leaveNext?.();
		expect(title.barHeight).toBeUndefined();
	});

	it('is sized again once its font has loaded', () => {
		const title = bar(390, [8]);
		expect(title.drawn).toEqual({ size: 34, lines: 1 });
		title.loadFont([10]);
		expect(title.drawn).toEqual({ size: 28, lines: 1 });
	});

	it('is left alone once it has gone from the page', () => {
		const title = bar(390, [5], false);
		title.leave();
		title.enlarge(true);
		title.loadFont([5]);
		expect(title.style).toEqual(unset);
	});
});

describe("the bar's title at the design's size", () => {
	afterEach(() => void vi.unstubAllGlobals());

	it('is left as it is where it fits its line', () => {
		const title = bar(390, [5, 5], false);
		expect(title.style).toEqual(unset);
		expect(title.dataset.lines).toBeUndefined();
		expect(title.drawn).toEqual({ size: 17, lines: 1 });
	});

	it('takes two lines at the same size where it does not, in the bar of the usual height', () => {
		// 14.25 em at 17 px: 242 px, in 212 px of room on a 320 px phone.
		const title = bar(320, [7, 7], false);
		expect(title.dataset.lines).toBe('2');
		expect(title.drawn).toEqual({ size: 17, lines: 2 });
		expect(title.cut).toBe(false);
		expect(title.barHeight).toBeUndefined();
	});

	it('takes two lines where it is half a pixel too wide, which whole pixels would not show', () => {
		// 212 px of room on a 320 px phone: 12.5 em at 17 px is 212.5 px.
		const title = bar(320, [6.125, 6.125], false);
		expect(title.dataset.lines).toBe('2');
		expect(title.drawn.lines).toBe(2);
		expect(title.cut).toBe(false);
	});

	it('stays on two lines when it is measured again: two lines leave the words as wide', () => {
		const title = bar(320, [7, 7], false);
		title.resize(320);
		title.loadFont([7, 7]);
		expect(title.drawn).toEqual({ size: 17, lines: 2 });
		expect(title.dataset.lines).toBe('2');
	});

	it('takes more lines, in a taller bar, only where two would cut it', () => {
		const title = bar(278, [8, 8, 8], false);
		expect(title.drawn).toEqual({ size: 17, lines: 3 });
		expect(title.cut).toBe(false);
		expect(title.barHeight).toBe('67px');
	});

	it('goes back to one line where the room grows, as when the phone is turned', () => {
		const title = bar(320, [7, 7], false);
		title.resize(844);
		expect(title.dataset.lines).toBeUndefined();
		expect(title.drawn).toEqual({ size: 17, lines: 1 });
	});

	it("is measured again when a style sheet lengthens its words (a user's text spacing)", () => {
		const title = bar(390, [6, 6], false);
		expect(title.drawn.lines).toBe(1);
		title.addSheet(1.5);
		expect(title.drawn.lines).toBe(1);
		title.frame();
		expect(title.dataset.lines).toBe('2');
		expect(title.drawn).toEqual({ size: 17, lines: 2 });
		expect(title.cut).toBe(false);
	});
});

/* A phone's page zoomed to 200% is 195 px wide, and left "Scadenze" two letters a line. */
describe('the title with no room for a word beside the buttons', () => {
	afterEach(() => void vi.unstubAllGlobals());

	it('has a line of its own under them, whole, in a bar taller by it', () => {
		const title = bar(130, [4.3], false);
		expect(title.below).toBe(true);
		expect(title.drawn).toEqual({ size: 17, lines: 1 });
		// The buttons' row, a line of 17 px at 1.15 and the room around it.
		expect(title.barHeight).toBe('84px');
	});

	it('knows the height of the row of buttons', () => {
		const tokens = new URL('../../../../../packages/styles/src/tokens.css', import.meta.url);
		expect(readFileSync(tokens, 'utf8').match(/--topbar-h: [^;]+/g)).toEqual([
			`--topbar-h: ${BAR}px`
		]);
	});

	it('keeps the buttons where they are: nothing else takes of the height it adds', () => {
		const source = readFileSync(new URL('./TopBar.svelte', import.meta.url), 'utf8');
		const [rules] = /\.topbar:global\(\[data-title-below\]\) \{[^}]*\}/.exec(source)!;
		expect(rules).toMatch(/padding-block-end: 8px;/);
		// The bar has a gap, between its columns as designed.
		expect(rules).toMatch(/row-gap: 0;/);
		// And Back stays at its edge: it is no longer in a column as wide as itself.
		expect(rules).toMatch(/justify-items: start;/);
	});

	it('takes the lines it needs there too, and loses no letter', () => {
		const title = bar(130, [5, 5, 5, 5], false);
		expect(title.below).toBe(true);
		expect(title.cut).toBe(false);
		expect(title.drawn).toEqual({ size: 17, lines: 4 });
		expect(title.barHeight).toBe('142px');
	});

	it('stays beside them where its words are as short as the room', () => {
		const title = bar(130, [1.2, 1.2], false);
		expect(title.below).toBe(false);
		expect(title.drawn.lines).toBe(2);
		expect(title.barHeight).toBeUndefined();
	});

	it('stays beside them where there is room for some letters, a long word broken', () => {
		// 68 px, four em of 17 px, are enough; a pixel less is not.
		expect(bar(176, [4.3], false).below).toBe(false);
		expect(bar(175, [4.3], false).below).toBe(true);
	});

	it('is asked anew at each width, and answers the same however often it is asked', () => {
		const title = bar(130, [4.3], false);
		title.loadFont([4.3]);
		expect(title.below).toBe(true);
		expect(title.barHeight).toBe('84px');
		title.resize(390);
		expect(title.below).toBe(false);
		expect(title.barHeight).toBeUndefined();
		title.resize(130);
		expect(title.below).toBe(true);
	});

	it('in enlarged text is as large as its line allows', () => {
		const title = bar(130, [4.3]);
		expect(title.below).toBe(true);
		expect(title.drawn).toEqual({ size: 23, lines: 1 });
		expect(title.barHeight).toBe('90px');
	});

	it('leaves the bar as designed, and to the next title where that one comes first', () => {
		const title = bar(130, [4.3], false);
		const leaveNext = title.attachAgain();
		title.leave();
		expect(title.below).toBe(true);
		expect(title.barHeight).toBe('84px');
		leaveNext?.();
		expect(title.below).toBe(false);
		expect(title.barHeight).toBeUndefined();
	});
});
