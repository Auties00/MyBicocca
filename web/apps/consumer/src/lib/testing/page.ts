import { parseHTML } from 'linkedom';
import { vi } from 'vitest';

/** A page Svelte can mount a component in: linkedom, and what of a browser it has not. */
export function stubPage() {
	const dom = parseHTML('<!doctype html><html><head></head><body></body></html>');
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
	class Observer {
		observe() {}
		unobserve() {}
		disconnect() {}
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
		ResizeObserver: Observer,
		getComputedStyle: () => ({ getPropertyValue: () => '' }),
		customElements: { get: () => undefined },
		requestAnimationFrame: () => 1,
		cancelAnimationFrame: () => {}
	};
	Object.assign(dom.HTMLElement.prototype, { scrollIntoView() {} });
	for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
	/* linkedom calls a listener with the event's target for `this`, not with what it was added to. */
	const { body } = dom.document as unknown as Document;
	const add = body.addEventListener.bind(body);
	body.addEventListener = (type: string, listener: EventListener, options?: unknown) =>
		add(type, listener.bind(body), options as AddEventListenerOptions);
	return dom;
}
