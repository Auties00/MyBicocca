import { parseHTML } from 'linkedom';
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('#lib/ui/Button.svelte', () => ({ default: () => ({}) }));
vi.mock('#lib/ui/pinIfRoom.ts', () => ({ pinIfRoom: () => () => undefined }));

let dom: ReturnType<typeof parseHTML>;

beforeEach(() => {
	dom = parseHTML('<!doctype html><html><head></head><body></body></html>');
	class Observer {
		observe() {}
		disconnect() {}
	}
	/** Tells the size it starts from, as a browser's does. */
	class SizeObserver {
		constructor(private readonly run: (sizes: unknown[]) => void) {}
		observe() {
			this.run([]);
		}
		unobserve() {}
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
	// Node lays nothing out: the row is 65 px high, as on a phone.
	Object.defineProperty(dom.HTMLElement.prototype, 'offsetHeight', {
		configurable: true,
		get: () => 65
	});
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
		ResizeObserver: SizeObserver,
		getComputedStyle: () => ({ bottom: '0px', position: 'sticky' }),
		customElements: { get: () => undefined }
	};
	for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

// The browser scrolls the line being written to the foot of the page, where the row stands over it:
// with the keyboard up every line of a long answer was written behind "Avanti".
it('keeps the page’s foot free under the row, so that an answer is not written behind it', async () => {
	const { default: AttemptDock } = await import('./AttemptDock.svelte');
	const { style } = dom.document.documentElement as unknown as HTMLElement;
	const dock = mount(AttemptDock, {
		target: dom.document.body as unknown as HTMLElement,
		props: {
			position: '9 / 10',
			onnavigator: () => undefined,
			saveState: 'saved',
			retrying: false,
			onretry: () => undefined,
			children: (() => undefined) as never
		}
	});
	flushSync();
	expect(parseFloat(style.scrollPaddingBlockEnd)).toBeGreaterThanOrEqual(65);
	await unmount(dock);
	expect(style.scrollPaddingBlockEnd || '').toBe('');
});
