import { parseHTML } from 'linkedom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	DomMirrorController,
	elementOfTarget,
	fillAnew,
	probeSandboxBlocksParentListeners
} from './domMirrorClient.ts';

/** A document that knows who listens to it. */
class FrameDocument extends EventTarget {
	readonly URL = 'about:srcdoc';
	readonly listeners: string[] = [];
	readonly documentElement: Element;
	readonly head: Element;
	readonly body: Element;
	readonly page: Document;
	constructor(html: string) {
		super();
		this.page = parseHTML(`<html><head></head><body>${html}</body></html>`).document;
		this.documentElement = this.page.documentElement;
		this.head = this.page.head;
		this.body = this.page.body;
	}
	override addEventListener(...args: Parameters<EventTarget['addEventListener']>) {
		this.listeners.push(args[0]);
		super.addEventListener(...args);
	}
	override removeEventListener(...args: Parameters<EventTarget['removeEventListener']>) {
		const at = this.listeners.indexOf(args[0]);
		if (at >= 0) this.listeners.splice(at, 1);
		super.removeEventListener(...args);
	}
}

/**
 * The sign-in's page with the mirror in it. Its frame gets a window and a document of its own each
 * time it comes into the page, and at each new page, as in a browser; `entries` counts the pages
 * Firefox 115 would keep in the tab's history: set on a frame that has loaded empty, into a second
 * document (`loadsEmpty`). The other browsers load no empty frame.
 */
function mirror({ loadsEmpty = true, unseen = false } = {}) {
	const { document, window } = parseHTML(
		'<html><body><main><div id="host"></div></main></body></html>'
	);
	const container = document.querySelector('#host') as unknown as HTMLElement;
	const seen = { documents: [] as FrameDocument[], entries: 0, moves: 0, painted: 0 };
	const create = document.createElement.bind(document);
	vi.stubGlobal('window', window);
	document.createElement = ((tag: string) => {
		const el = create(tag) as unknown as HTMLIFrameElement;
		if (tag !== 'iframe') return el;
		let shown: FrameDocument | null = null;
		let loadedEmpty = false;
		const open = (html: string) => seen.documents.push((shown = new FrameDocument(html)));
		Object.defineProperties(el, {
			contentDocument: { get: () => (el.isConnected && !hidden ? shown : null) },
			contentWindow: {
				get: () => (el.isConnected && shown ? { scrollTo() {}, document: shown } : null)
			},
			srcdoc: {
				get: () => el.getAttribute('srcdoc') ?? '',
				set(html: string) {
					if (el.isConnected && loadedEmpty) seen.entries++;
					loadedEmpty = false;
					el.setAttribute('srcdoc', html);
					if (el.isConnected) load();
				}
			}
		});
		const load = () => {
			open(/<body[^>]*>([\s\S]*)<\/body>/.exec(el.getAttribute('srcdoc') ?? '')?.[1] ?? '');
			el.dispatchEvent(new window.Event('load') as unknown as Event);
		};
		/* Into the page: another window and document, with the page it was given meanwhile. */
		emptied = () => {
			open('');
			loadedEmpty = true;
		};
		inserted.set(el, () => {
			seen.moves++;
			loadedEmpty = false;
			if (el.hasAttribute('srcdoc')) load();
			else open('');
		});
		return el;
	}) as typeof document.createElement;
	let hidden = unseen;
	const inserted = new Map<unknown, () => void>();
	let emptied = () => {};
	/* Where the DOM's own insertion lives: every way into the page goes through it. */
	let proto = Object.getPrototypeOf(container) as {
		insertBefore: (...nodes: unknown[]) => unknown;
	};
	while (!Object.hasOwn(proto, 'insertBefore'))
		proto = Object.getPrototypeOf(proto) as typeof proto;
	const { insertBefore } = proto;
	proto.insertBefore = function (this: unknown, node, next) {
		const done = insertBefore.call(this, node, next);
		const el = node as Element;
		if (el.isConnected)
			for (const [frame, run] of inserted) if (frame === el || el.contains?.(frame as Node)) run();
		return done;
	};
	restore = () => void (proto.insertBefore = insertBefore);
	const controller = new DomMirrorController({
		container,
		onCommand: () => {},
		onFirstPaint: () => seen.painted++
	});
	/* No document shown for the frame as it came in: nothing to compare the next with. */
	hidden = false;
	/* The empty frame's own load, some time after it came in. */
	if (loadsEmpty) emptied();
	const frames = () => [...container.querySelectorAll('iframe')] as unknown as HTMLIFrameElement[];
	const page = (doc: number, html: string) =>
		controller.applyPhantomStreamMessage(doc, 'ext:dom-snapshot', {
			html,
			nodeIds: ['1'],
			streamSessionId: 's' + doc,
			snapshotId: doc
		});
	return { controller, frames, page, seen, container };
}
let restore = () => {};
afterEach(() => {
	restore();
	vi.unstubAllGlobals();
});

describe('the first page of the mirrored sign-in', () => {
	const attributes = (frame: HTMLIFrameElement) =>
		[...frame.attributes]
			.filter(({ name }) => !['srcdoc', 'style'].includes(name))
			.map(({ name, value }) => [name, value]);

	it('is the frame’s first one, and takes no entry in the history; the next replace it', () => {
		const { frames, page, seen } = mirror();
		const [frame] = frames();
		page(1, '<p>Accedi</p>');
		page(2, '<p>Credenziali errate</p>');
		page(3, '<p>SPID</p>');
		expect(seen.entries).toBe(0);
		/* In at the start and once more, no page after the first moves it. */
		expect(seen.moves).toBe(2);
		expect(frames()).toEqual([frame]);
		expect(seen.documents.at(-1)!.body.textContent).toBe('SPID');
	});

	it('leaves the frame where it is in a browser that never loaded it empty', () => {
		const { frames, page, seen } = mirror({ loadsEmpty: false });
		const [frame] = frames();
		page(1, '<p>Accedi</p>');
		page(2, '<p>SPID</p>');
		expect([seen.moves, seen.entries]).toEqual([1, 0]);
		expect(frames()).toEqual([frame]);
		expect(seen.documents.at(-1)!.body.textContent).toBe('SPID');
	});

	it('leaves the frame where it is where its first document could not be seen', () => {
		const { page, seen } = mirror({ unseen: true });
		page(1, '<p>Accedi</p>');
		expect(seen.moves).toBe(1);
		expect(seen.documents.at(-1)!.body.textContent).toBe('Accedi');
	});

	it('leaves nothing listening to the document the frame had before', () => {
		const { page, seen } = mirror();
		const before = [...seen.documents];
		page(1, '<p>Accedi</p>');
		expect(before.length).toBeGreaterThan(0);
		for (const old of before) expect(old.listeners).toEqual([]);
		expect(seen.documents.at(-1)!.listeners).toContain('click');
		expect(seen.painted).toBe(1);
	});

	it('keeps the frame’s sandbox and the page’s content rules as they were', () => {
		const { frames, page } = mirror();
		const before = attributes(frames()[0]);
		expect(frames()[0].getAttribute('sandbox')).toBe('allow-same-origin');
		page(1, '<p>Accedi</p>');
		expect(attributes(frames()[0])).toEqual(before);
		const first = frames()[0].getAttribute('srcdoc')!;
		page(2, '<p>Accedi</p>');
		expect(first).toBe(frames()[0].getAttribute('srcdoc'));
		expect(first).toMatch(
			/<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'/
		);
	});

	it('is not waited for, nor shown, once the sign-in is closed', () => {
		const { controller, frames, page, seen } = mirror();
		controller.destroy();
		page(1, '<p>Accedi</p>');
		expect(frames()).toEqual([]);
		expect(seen.moves).toBe(1);
	});

	it('puts the frame back, once, whatever filling it does', () => {
		const { frames } = mirror();
		const [frame] = frames();
		const next = frame.nextSibling;
		expect(() =>
			fillAnew(frame, () => {
				throw new Error('no page');
			})
		).toThrow('no page');
		expect(frames()).toEqual([frame]);
		expect(frame.nextSibling).toBe(next);
		/* Closed meanwhile, it stays out. */
		frame.remove();
		let filled = 0;
		fillAnew(frame, () => filled++);
		expect([filled, frames().length]).toEqual([1, 0]);
	});
});

describe('the fields of the mirrored sign-in', () => {
	const said = (field: Element) =>
		['autocapitalize', 'autocorrect', 'spellcheck'].map((name) => field.getAttribute(name));

	it('tell a phone’s keyboard to leave what is typed, unless the page says otherwise', () => {
		const { page, seen } = mirror();
		page(
			1,
			'<form><input name="j_username" type="text"><input name="code" autocapitalize="characters">' +
				'<input type="checkbox"><button>Accedi</button></form>'
		);
		const [name, code, box] = seen.documents.at(-1)!.page.querySelectorAll('input');
		expect(said(name)).toEqual(['none', 'off', 'false']);
		expect(said(code)).toEqual(['characters', 'off', 'false']);
		expect(said(box)).toEqual([null, null, null]);
		expect(said(seen.documents.at(-1)!.page.querySelector('button')!)).toEqual([null, null, null]);
	});
});

describe('probeSandboxBlocksParentListeners', () => {
	it('returns false when parent-attached listeners fire (Chromium/Firefox behavior)', () => {
		const target = new EventTarget();
		const fakeIframe = {
			contentDocument: target
		} as unknown as HTMLIFrameElement;

		expect(probeSandboxBlocksParentListeners(fakeIframe)).toBe(false);
	});

	it('returns true when sandbox silently suppresses listeners (WebKit/Safari behavior)', () => {
		const fakeDoc = {
			addEventListener() {},
			dispatchEvent() {
				return true;
			},
			removeEventListener() {}
		};
		const fakeIframe = {
			contentDocument: fakeDoc
		} as unknown as HTMLIFrameElement;

		expect(probeSandboxBlocksParentListeners(fakeIframe)).toBe(true);
	});

	it('returns false when contentDocument is null or throws', () => {
		expect(
			probeSandboxBlocksParentListeners({ contentDocument: null } as unknown as HTMLIFrameElement)
		).toBe(false);

		const throwingIframe = {
			get contentDocument() {
				throw new Error('blocked');
			}
		} as unknown as HTMLIFrameElement;
		expect(probeSandboxBlocksParentListeners(throwingIframe)).toBe(false);
	});
});

describe('elementOfTarget', () => {
	it('returns element nodes directly and resolves text nodes to their parentElement', () => {
		const el = { nodeType: 1 } as unknown as Element;
		const textNode = { nodeType: 3, parentElement: el } as unknown as EventTarget;
		const detachedText = { nodeType: 3, parentElement: null } as unknown as EventTarget;

		expect(elementOfTarget(el)).toBe(el);
		expect(elementOfTarget(textNode)).toBe(el);
		expect(elementOfTarget(detachedText)).toBeNull();
		expect(elementOfTarget(null)).toBeNull();
	});
});
