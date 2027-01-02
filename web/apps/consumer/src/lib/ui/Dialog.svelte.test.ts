import { parseHTML } from 'linkedom';
import { createRawSnippet, flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { phoneTurned } from './turnedPhone.svelte.ts';

vi.mock('./modal.svelte.ts', () => ({ modal: () => () => {} }));
vi.mock('./noticeInSight.ts', () => ({ noticeInSight: () => {} }));
/** What each scrolling part is told by scrollStop, as its content no longer fits or fits again. */
const told = vi.hoisted(() => new Map<Element, (scrolling: boolean) => void>());
vi.mock('./scrollStop.ts', () => ({
	scrollStop: (_label: unknown, onscrolls: (scrolling: boolean) => void) => (area: Element) => {
		told.set(area, onscrolls);
	}
}));
vi.mock('./turnedPhone.svelte.ts', () => {
	let holding = $state(false);
	return {
		phoneTurned: {
			get holding() {
				return holding;
			},
			set holding(now: boolean) {
				holding = now;
			}
		}
	};
});

const turn = (holding: boolean) => {
	(phoneTurned as { holding: boolean }).holding = holding;
	flushSync();
};

/** What the browser shows of a page 320 px wide, fitted to a narrower screen at 0.45. */
const viewport = Object.assign(new EventTarget(), {
	scale: 0.45,
	width: 320,
	height: 575,
	offsetLeft: 0,
	offsetTop: 0,
	pageTop: 0
});
let page: Document;
let active: Element | null;
let shown: object;
let Dialog: (typeof import('./Dialog.svelte'))['default'];

/** A page Svelte can build the dialog in: linkedom, and what of a browser it has not. */
beforeAll(async () => {
	const dom = parseHTML(
		'<!doctype html><html><head><meta name="viewport" content="width=320, initial-scale=0.45"></head><body></body></html>'
	);
	page = dom.document as unknown as Document;
	Object.defineProperty(page, 'activeElement', { get: () => active ?? page.body });
	Object.defineProperty(page.documentElement, 'clientWidth', { value: 320 });
	Object.assign(dom, { visualViewport: viewport, innerHeight: 575, innerWidth: 320, scrollY: 0 });
	/* Svelte takes these two from the prototype, where linkedom has others than its elements use. */
	class PageNode {
		static [Symbol.hasInstance](value: unknown) {
			return value instanceof dom.Node;
		}
		get firstChild(): unknown {
			return (this as unknown as PageNode).firstChild;
		}
		get nextSibling(): unknown {
			return (this as unknown as PageNode).nextSibling;
		}
	}
	class Observer {
		observe() {}
		disconnect() {}
	}
	const globals = {
		window: dom,
		document: page,
		Node: PageNode,
		Element: dom.Element,
		HTMLElement: dom.HTMLElement,
		HTMLMediaElement: class {},
		HTMLTextAreaElement: class {},
		HTMLSelectElement: class {},
		HTMLInputElement: class {},
		Text: dom.Text,
		Comment: dom.Comment,
		MutationObserver: Observer,
		ResizeObserver: Observer,
		getComputedStyle: () => ({ getPropertyValue: () => '' }),
		customElements: { get: () => undefined },
		/* Firefox draws none while the keyboard opens. */
		requestAnimationFrame: () => 1,
		cancelAnimationFrame: () => {}
	};
	for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
	/* Svelte looks for the page as it loads. */
	({ default: Dialog } = await import('./Dialog.svelte'));
});
afterAll(() => vi.unstubAllGlobals());

const show = (props: Partial<ComponentProps<typeof Dialog>> = {}) => {
	shown = mount(Dialog, {
		target: page.body,
		props: { open: true, title: 'Scegli un PIN', ...props }
	});
	flushSync();
};

beforeEach(() => {
	active = null;
	Object.assign(viewport, { scale: 0.45, width: 320, height: 575, offsetLeft: 0, offsetTop: 0 });
	show();
});
afterEach(async () => {
	turn(false);
	await unmount(shown);
});

const dialog = () => page.querySelector('dialog')!;
const sees = (part: Partial<typeof viewport>) => {
	Object.assign(viewport, part);
	viewport.dispatchEvent(new Event('resize'));
};
const room = () => dialog().style.getPropertyValue('--visible-height');

it('takes the size the keyboard leaves before the next frame', () => {
	active = dialog();
	sees({ scale: 0.7, width: 206, height: 378, offsetLeft: 74, offsetTop: 70 });
	expect(dialog().hasAttribute('data-zoomed')).toBe(true);
	expect(room()).toBe('378px');
	sees({ height: 188, offsetTop: 205 });
	expect(room()).toBe('188px');
	expect(dialog().hasAttribute('data-compact')).toBe(true);
});

it('keeps following Firefox’s zoom once a turned phone is upright again', () => {
	active = dialog();
	sees({ scale: 0.7, width: 206, height: 378, offsetLeft: 74, offsetTop: 194 });
	active = null;
	turn(true);
	/* The message that covers the page is said from inside the dialog. */
	active = dialog();
	sees({ scale: 1.1, width: 300, height: 205, offsetLeft: 0, offsetTop: 0 });
	expect(room()).toBe('378px');
	active = null;
	Object.assign(viewport, {
		scale: 0.7001,
		width: 206,
		height: 377,
		offsetLeft: 74,
		offsetTop: 70
	});
	turn(false);
	expect(dialog().hasAttribute('data-zoomed')).toBe(true);
	expect(room()).toBe('377px');
	/* Firefox settles its zoom a moment later; one that comes long after is the person's. */
	sees({ scale: 0.71, height: 372 });
	expect(room()).toBe('372px');
	const later = performance.now() + 1500;
	const clock = vi.spyOn(performance, 'now').mockReturnValue(later);
	sees({ height: 370 });
	expect(room()).toBe('370px');
	sees({ scale: 0.9, width: 160, height: 290 });
	expect(dialog().hasAttribute('data-zoomed')).toBe(false);
	clock.mockRestore();
});

it('measures its title afresh just after a turn, once, and keeps what it made of it later', () => {
	const heading = page.querySelector('.heading')!;
	const title = (height: number) => {
		Object.defineProperty(heading, 'offsetHeight', { value: height, configurable: true });
		sees({});
		return dialog().hasAttribute('data-head-scrolls');
	};
	expect(title(80)).toBe(false);
	turn(true);
	turn(false);
	/* Firefox on iOS 27.2: the title still laid out as before the turn, the size already the new one. */
	expect(title(300)).toBe(true);
	expect(title(80)).toBe(false);
	/* A scrollbar that makes the title higher and lower in turn does not go on for ever. */
	expect(title(300)).toBe(true);
	expect(title(80)).toBe(true);
	/* Nor is it looked at so long after a turn. */
	title(300);
	turn(true);
	turn(false);
	const clock = vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 2500);
	expect(title(80)).toBe(true);
	clock.mockRestore();
});

it('follows the zoom a turned tablet comes with, the focus being elsewhere', () => {
	/* Upright it shows a part of the desktop site, not enlarged; on its side the same part, larger. */
	sees({ scale: 0.45, width: 206, height: 330, offsetLeft: 74 });
	expect(dialog().hasAttribute('data-zoomed')).toBe(false);
	sees({ scale: 0.72, width: 206, height: 88 });
	expect(room()).toBe('88px');
	/* A zoom made with two fingers later is the person's, and so it is after the next turn. */
	const later = performance.now() + 1500;
	const clock = vi.spyOn(performance, 'now').mockReturnValue(later);
	sees({ scale: 0.9, width: 165, height: 70 });
	expect(dialog().hasAttribute('data-zoomed')).toBe(false);
	sees({ scale: 0.7, width: 132, height: 210 });
	expect(dialog().hasAttribute('data-zoomed')).toBe(false);
	clock.mockRestore();
});

it('leaves a zoom made with two fingers alone', () => {
	sees({ scale: 0.9, width: 160, height: 280, offsetLeft: 74, offsetTop: 70 });
	expect(dialog().hasAttribute('data-zoomed')).toBe(false);
	turn(true);
	turn(false);
	expect(dialog().hasAttribute('data-zoomed')).toBe(false);
});

it('keeps the actions under the finger that leaves a field for them', async () => {
	await unmount(shown);
	show({ title: 'Riepilogo ordine', readFirst: true });
	const field = page.createElement('textarea');
	const send = page.createElement('button');
	dialog().append(field, send);
	Object.defineProperty(page.querySelector('.head'), 'offsetHeight', { value: 180 });
	const last = () => dialog().hasAttribute('data-tiny');
	active = field;
	sees({ height: 300 });
	expect(last()).toBe(false);
	/* The press takes the focus, and the keyboard is still there. */
	active = send;
	sees({});
	expect(last()).toBe(false);
	sees({ height: 575 });
	expect(last()).toBe(false);
	/* As low with no field typed in: the actions come after the text, and stay there for a field. */
	sees({ height: 300 });
	expect(last()).toBe(true);
	active = field;
	sees({});
	expect(last()).toBe(true);
	sees({ height: 575 });
	expect(last()).toBe(false);
});

/**
 * The dialog as measured in Firefox 162 on a screen of 300 px, text at 200 %, its keyboard open: 4 px
 * down in what is shown, a field 200 px down in what scrolls, the button at the end of it.
 */
const typing = () => {
	const box = dialog();
	const content = page.createElement('div') as unknown as HTMLElement;
	const field = page.createElement('input') as unknown as HTMLElement;
	content.className = 'content';
	content.append(field);
	box.append(content);
	const at = { top: 200, height: 58 };
	const shown = () => {
		const [top, height] = [viewport.offsetTop + 4, viewport.height - 8];
		return { top, height, bottom: top + height } as DOMRect;
	};
	const own = () => {
		const top = shown().top + at.top - box.scrollTop - content.scrollTop;
		return { top, height: at.height, bottom: top + at.height } as DOMRect;
	};
	box.getBoundingClientRect = content.getBoundingClientRect = shown;
	field.getBoundingClientRect = own;
	box.scrollTop = content.scrollTop = 0;
	active = field;
	sees({ scale: 1, width: 144, height: 131.5, offsetLeft: 82.9, offsetTop: 52.7 });
	expect(box.hasAttribute('data-tiny')).toBe(true);
	const inSight = () => own().top >= shown().top && own().bottom <= shown().bottom;
	expect(inSight()).toBe(true);
	return { box, content, field, at, inSight };
};

it('leaves the actions in sight as Firefox pans the page it enlarged, a field still in use', () => {
	const { box } = typing();
	box.scrollTop = 285;
	sees({ offsetLeft: 62.9 });
	/* The same size, rounded another way. */
	sees({ height: 131.4 });
	expect(box.scrollTop).toBe(285);
});

it.each([
	['the keyboard takes more of the screen', () => sees({ height: 100 })],
	[
		'the room goes in steps too small to count alone',
		() => {
			for (let height = 131; height > 126; height -= 0.5) sees({ height });
		}
	],
	[
		'the text above it grows',
		(at: { top: number }) => {
			at.top += 60;
			sees({});
		}
	],
	[
		'it grows itself',
		(at: { height: number }) => {
			at.height += 30;
			sees({});
		}
	]
])('brings the field back in sight as %s', (_, happens) => {
	const { box, at, inSight } = typing();
	box.scrollTop = 285;
	happens(at);
	expect(inSight()).toBe(true);
});

it('brings the field back in sight in what scrolls in the smallest layout, at the same place there', () => {
	const { box, content, inSight } = typing();
	/* With this much room only the content scrolls. */
	box.scrollTop = 0;
	sees({ height: 140 });
	expect(box.hasAttribute('data-tiny')).toBe(false);
	expect(inSight()).toBe(true);
	expect(content.scrollTop).toBe(130);
	/* With a pixel less, only the whole dialog does. */
	content.scrollTop = 0;
	box.scrollTop = 285;
	sees({ height: 139 });
	expect(box.hasAttribute('data-tiny')).toBe(true);
	expect(inSight()).toBe(true);
});

it('brings the field back in sight as it is focused once more', () => {
	const { box, field, inSight } = typing();
	box.scrollTop = 285;
	const again = page.createEvent('Event');
	again.initEvent('focusin', true, false);
	field.dispatchEvent(again);
	expect(inSight()).toBe(true);
});

it('takes no finger’s drag over what has nothing to scroll, which Firefox would reload the app by', async () => {
	await unmount(shown);
	const line = createRawSnippet(() => ({ render: () => '<p>Da 4 a 8 cifre</p>' }));
	show({ children: line });
	const part = (name: string) => dialog().querySelector(`.${name}`)!;
	const still = () => ['content', 'body'].map((name) => part(name).classList.contains('still'));
	const tell = (name: string, scrolling: boolean) => {
		told.get(part(name))!(scrolling);
		flushSync();
	};
	expect(still()).toEqual([true, true]);
	/* The keyboard comes, and the form no longer fits. */
	tell('body', true);
	expect(still()).toEqual([true, false]);
	tell('body', false);
	/* Or title and form scroll together: a finger on the form scrolls them too. */
	tell('content', true);
	expect(still()).toEqual([false, false]);
	tell('content', false);
	expect(still()).toEqual([true, true]);
});

it('goes on scrolling title and form together after the keyboard in Firefox before 125 only', async () => {
	const after = async (...knows: string[]) => {
		vi.stubGlobal('CSS', { supports: (property: string) => knows.includes(property) });
		await unmount(shown);
		show();
		const before = dialog().hasAttribute('data-head-scrolls');
		sees({ scale: 1, height: 179 });
		expect(dialog().hasAttribute('data-head-scrolls')).toBe(true);
		sees({ height: 575 });
		return [before, dialog().hasAttribute('data-head-scrolls')];
	};
	expect(await after('-moz-appearance')).toEqual([false, true]);
	expect(await after('-moz-appearance', 'content-visibility')).toEqual([false, false]);
	expect(await after('content-visibility')).toEqual([false, false]);
});
