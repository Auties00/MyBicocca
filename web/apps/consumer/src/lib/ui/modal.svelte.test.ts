import { flushSync } from 'svelte';
import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { curtain } from './curtain.svelte.ts';
import { modal } from './modal.svelte.ts';

const release = vi.hoisted(() => vi.fn());
const ownPress = vi.hoisted(() => vi.fn<(element: Element) => () => void>(() => release));
vi.mock('./ownPress.ts', () => ({ ownPress }));

vi.mock('$app/state', () => ({
	navigating: { to: null },
	page: { url: new URL('https://app.test/login') }
}));

/** A sheet with a field and a button that opens it, in a browser that leaves the focus where it was as it closes. */
let sheet: HTMLDialogElement;
let focused: Element;
let page: Document;
let frames: (() => void)[];
const takesFocus = (element: Element) => (focused = element);
const get = (id: string) => page.getElementById(id) as unknown as HTMLElement;

beforeEach(() => {
	const window = parseHTML(
		'<html><body><button id="open">Accedi</button><dialog id="sheet"><input id="pin" data-autofocus></dialog><dialog id="next" open><input id="code"></dialog></body></html>'
	);
	page = window.document as unknown as Document;
	frames = [];
	vi.stubGlobal(
		'window',
		Object.assign(window, {
			location: { href: 'https://app.test/login' },
			scrollX: 0,
			scrollY: 0,
			innerHeight: 600,
			scrollTo: () => {}
		})
	);
	vi.stubGlobal('document', page);
	vi.stubGlobal('Element', window.Element);
	vi.stubGlobal('HTMLElement', window.HTMLElement);
	vi.stubGlobal('CSS', { supports: () => true });
	vi.stubGlobal('getComputedStyle', () => ({ transform: 'none', bottom: '0px' }));
	vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
	Object.assign(window.HTMLElement.prototype, {
		getBoundingClientRect: () => ({ top: 0, bottom: 600, height: 600 }),
		getClientRects: () => [{}],
		focus(this: Element) {
			takesFocus(this);
		},
		blur(this: Element) {
			if (focused === this) takesFocus(page.body);
		}
	});
	focused = get('open');
	Object.defineProperty(page, 'activeElement', { configurable: true, get: () => focused });
	sheet = get('sheet') as HTMLDialogElement;
	sheet.showModal = () => sheet.setAttribute('open', '');
	sheet.close = () => {
		sheet.removeAttribute('open');
		sheet.dispatchEvent(new window.Event('close'));
	};
	Object.defineProperty(sheet, 'open', { get: () => sheet.hasAttribute('open') });
});
afterEach(() => vi.unstubAllGlobals());

function opened() {
	let open = $state(true);
	const gone = $effect.root(() => {
		$effect(
			() =>
				modal({ open: () => open, dismissible: () => true, close: () => (open = false) })(sheet) ??
				undefined
		);
	});
	flushSync();
	expect(focused).toBe(get('pin'));
	return {
		gone,
		close() {
			open = false;
			flushSync();
		}
	};
}

it('a sheet that closes takes the focus out of its field, and gives it back to what opened it', () => {
	const { close, gone } = opened();
	close();
	expect(focused).toBe(page.body);
	frames.forEach((run) => run());
	expect(focused).toBe(get('open'));
	gone();
});

it('so does one that goes with its page', () => {
	opened().gone();
	expect(focused).toBe(page.body);
});

it('a field of the sheet that opened in its place keeps the focus', () => {
	const { close, gone } = opened();
	focused = get('code');
	close();
	frames.forEach((run) => run());
	expect(focused).toBe(get('code'));
	gone();
});

it('a sheet takes the focus itself, not for a field marked in a closed window inside it', () => {
	get('pin').removeAttribute('data-autofocus');
	const inner = page.createElement('dialog');
	inner.innerHTML = '<input id="inner" data-autofocus>';
	sheet.append(inner);
	const gone = $effect.root(() => {
		$effect(
			() =>
				modal({ open: () => true, dismissible: () => true, close: () => {} })(sheet) ?? undefined
		);
	});
	flushSync();
	expect(focused).toBe(sheet);
	gone();
});

it('takes no press begun before it showed, which behind the lock is as the PIN is right', () => {
	vi.clearAllMocks();
	curtain.down = true;
	let open = $state(true);
	const gone = $effect.root(() => {
		$effect(
			() =>
				modal({ open: () => open, dismissible: () => true, close: () => (open = false) })(sheet) ??
				undefined
		);
	});
	flushSync();
	expect([sheet.open, ownPress.mock.calls.length]).toEqual([false, 0]);
	curtain.down = false;
	flushSync();
	expect(sheet.open).toBe(true);
	expect(ownPress).toHaveBeenCalledExactlyOnceWith(sheet);
	expect(release).not.toHaveBeenCalled();
	open = false;
	flushSync();
	expect(release).toHaveBeenCalledOnce();
	gone();
});
