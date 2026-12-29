import { parseHTML } from 'linkedom';
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { toast } from './toast.svelte.ts';

let page: Document;
let host: object;

/** A page Svelte can build the messages in: linkedom, and what of a browser it has not. */
beforeEach(async () => {
	vi.useFakeTimers();
	const dom = parseHTML('<!doctype html><html><head></head><body></body></html>');
	page = dom.document as unknown as Document;
	const query = { matches: false, addEventListener() {}, removeEventListener() {} };
	const screen = { width: 1280, height: 800 };
	Object.assign(dom, { screen, innerWidth: 1280, innerHeight: 800, matchMedia: () => query });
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
		unobserve() {}
		disconnect() {}
	}
	const globals = {
		window: dom,
		document: page,
		Node: PageNode,
		Element: dom.Element,
		HTMLElement: dom.HTMLElement,
		HTMLMediaElement: class {},
		Text: dom.Text,
		Comment: dom.Comment,
		MutationObserver: Observer,
		ResizeObserver: Observer,
		customElements: { get: () => undefined },
		requestAnimationFrame: (run: () => void) => setTimeout(run, 16),
		cancelAnimationFrame: (id: number) => clearTimeout(id),
		getComputedStyle: () => ({ getPropertyValue: () => '' })
	};
	for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
	Object.assign(dom.HTMLElement.prototype, {
		showPopover() {},
		hidePopover() {},
		animate: () => ({ cancel() {} })
	});
	/* linkedom calls a listener with the event's target for `this`, not with what it was added to. */
	const add = page.body.addEventListener.bind(page.body);
	page.body.addEventListener = (type: string, listener: EventListener, options?: unknown) =>
		add(type, listener.bind(page.body), options as AddEventListenerOptions);
	const { default: ToastHost } = await import('./ToastHost.svelte');
	host = mount(ToastHost, { target: page.body });
});
afterEach(async () => {
	for (const { id } of toast.items) toast.dismiss(id);
	await unmount(host);
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

/** The focus comes to a message's button, or leaves it for the page. */
function focus(type: 'focusin' | 'focusout') {
	const close = page.querySelector('.toast button')!;
	const event = new window.Event(type, { bubbles: true });
	close.dispatchEvent(Object.assign(event, { relatedTarget: null }));
	flushSync();
}

const pass = (ms: number) => {
	vi.advanceTimersByTime(ms);
	flushSync();
};

it('keeps a message while the focus is in it, and lets it go after', () => {
	toast.success('Calendario aggiunto');
	flushSync();
	pass(4000);
	focus('focusin');
	pass(60_000);
	expect(toast.items.map((t) => t.message)).toEqual(['Calendario aggiunto']);
	focus('focusout');
	pass(900);
	expect(toast.items).toHaveLength(1);
	pass(200);
	expect(toast.items).toHaveLength(0);
});

it('lets a message go after 5 s where nothing has the focus', () => {
	toast.success('Calendario aggiunto');
	flushSync();
	pass(4900);
	expect(toast.items).toHaveLength(1);
	pass(200);
	expect(toast.items).toHaveLength(0);
});
