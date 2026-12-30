import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { roomAtEnd } from './roomAtEnd.ts';

// Node lays nothing out: the bar's height is the test's, and it runs the observers by hand.
const looks: (() => void)[] = [];
class Observer {
	constructor(run: () => void) {
		looks.push(run);
	}
	observe() {}
	disconnect() {}
}
/** Tells the size it starts from too, as a browser's does. */
class SizeObserver extends Observer {
	constructor(private readonly run: () => void) {
		super(run);
	}
	override observe() {
		this.run();
	}
}

function bar(height: number) {
	const attributes = new Set<string>();
	const element = { offsetHeight: height, hasAttribute: (name: string) => attributes.has(name) };
	const stop = roomAtEnd()(element as unknown as HTMLElement) as () => void;
	return { element, attributes, stop, change: () => looks.forEach((look) => look()) };
}

describe('roomAtEnd', () => {
	const style = { scrollPaddingBlockEnd: '' };
	const barStyle = { bottom: '0px', position: 'sticky' };

	beforeEach(() => {
		style.scrollPaddingBlockEnd = '';
		Object.assign(barStyle, { bottom: '0px', position: 'sticky' });
		vi.stubGlobal('document', { documentElement: { style } });
		vi.stubGlobal('window', new EventTarget());
		vi.stubGlobal('ResizeObserver', SizeObserver);
		vi.stubGlobal('MutationObserver', Observer);
		vi.stubGlobal('getComputedStyle', () => barStyle);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		looks.length = 0;
	});

	it('keeps the height of the bar free, follows it, and gives it back', () => {
		const { element, stop, change } = bar(57);
		expect(style.scrollPaddingBlockEnd).toBe('65px');
		element.offsetHeight = 97;
		change();
		expect(style.scrollPaddingBlockEnd).toBe('105px');
		stop();
		expect(style.scrollPaddingBlockEnd).toBe('');
	});

	it('keeps none for a bar that stands at the page’s end, or is not drawn', () => {
		const { element, attributes, change } = bar(57);
		attributes.add('data-unpinned');
		barStyle.position = 'relative';
		change();
		expect(style.scrollPaddingBlockEnd).toBe('');
		attributes.clear();
		barStyle.position = 'sticky';
		change();
		expect(style.scrollPaddingBlockEnd).toBe('65px');
		element.offsetHeight = 0;
		change();
		expect(style.scrollPaddingBlockEnd).toBe('');
	});

	it('keeps what stays in sight of a bar let go of, whose style leaves its notice at the edge', () => {
		const { attributes, change } = bar(117);
		attributes.add('data-unpinned');
		barStyle.bottom = '-55px';
		change();
		expect(style.scrollPaddingBlockEnd).toBe('70px');
	});
});
