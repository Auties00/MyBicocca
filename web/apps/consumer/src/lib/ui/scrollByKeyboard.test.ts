import { afterEach, describe, expect, it, vi } from 'vitest';
import { scrollByKeyboard } from './scrollByKeyboard.ts';

/** The observers the attachment makes, run by hand: Node lays nothing out. */
function observers() {
	const resized: (() => void)[] = [];
	const changed: (() => void)[] = [];
	const watched = new Set<Element>();
	vi.stubGlobal(
		'ResizeObserver',
		class {
			constructor(run: () => void) {
				resized.push(run);
			}
			observe(target: Element) {
				watched.add(target);
			}
			disconnect() {
				watched.clear();
			}
		}
	);
	vi.stubGlobal(
		'MutationObserver',
		class {
			constructor(run: () => void) {
				changed.push(run);
			}
			observe() {}
			disconnect() {}
		}
	);
	return {
		watched,
		resize: () => resized.forEach((run) => run()),
		change: () => changed.forEach((run) => run())
	};
}

/** A teacher's text: blocks whose content is `wide` px in a box of `box` px. */
function prose(markup: string) {
	const doc = new DOMParser().parseFromString(`<div id="root">${markup}</div>`, 'text/html');
	const root = doc.getElementById('root') as HTMLElement;
	const size = (block: Element, content: number, box: number) => {
		Object.defineProperty(block, 'scrollWidth', { configurable: true, get: () => content });
		Object.defineProperty(block, 'clientWidth', { configurable: true, get: () => box });
	};
	return { root, size, block: (selector: string) => root.querySelector(selector) as HTMLElement };
}

describe('scrollByKeyboard', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('gives a tab stop to a table or code block cut by its box, and none to one that fits', () => {
		const { resize } = observers();
		const { root, size, block } = prose(
			'<table id="wide"><tr><td>x</td></tr></table><pre id="code">x</pre><table id="fits"><tr><td>y</td></tr></table>'
		);
		size(block('#wide'), 800, 320);
		size(block('#code'), 500, 320);
		size(block('#fits'), 300, 320);
		scrollByKeyboard(root);
		resize();
		expect(block('#wide').getAttribute('tabindex')).toBe('0');
		expect(block('#code').getAttribute('tabindex')).toBe('0');
		expect(block('#fits').hasAttribute('tabindex')).toBe(false);
	});

	it('takes its own stop back once the block fits, never one the text had', () => {
		const { resize } = observers();
		const { root, size, block } = prose(
			'<table id="ours"><tr><td>x</td></tr></table><table id="theirs" tabindex="0"><tr><td>y</td></tr></table>'
		);
		size(block('#ours'), 800, 320);
		size(block('#theirs'), 800, 320);
		scrollByKeyboard(root);
		resize();
		expect(block('#ours').getAttribute('tabindex')).toBe('0');
		// The window grew: both fit.
		size(block('#ours'), 300, 900);
		size(block('#theirs'), 300, 900);
		resize();
		expect(block('#ours').hasAttribute('tabindex')).toBe(false);
		expect(block('#theirs').getAttribute('tabindex')).toBe('0');
	});

	it('gives none to a block with a control inside, or inside a link, and follows the text changing', () => {
		const { resize, change } = observers();
		const { root, size, block } = prose(
			'<table id="linked"><tr><td><a href="/x">x</a></td></tr></table><a href="/y"><pre id="in-link">y</pre></a><pre id="later">z</pre>'
		);
		for (const id of ['#linked', '#in-link', '#later']) size(block(id), 800, 320);
		block('#later').innerHTML = '<button>go</button>';
		scrollByKeyboard(root);
		resize();
		expect(block('#linked').hasAttribute('tabindex')).toBe(false);
		expect(block('#in-link').hasAttribute('tabindex')).toBe(false);
		expect(block('#later').hasAttribute('tabindex')).toBe(false);
		// Its button disabled (a quiz handed in): the block is reached by Tab no more, so it gets the stop.
		(block('#later').querySelector('button') as HTMLButtonElement).setAttribute('disabled', '');
		change();
		expect(block('#later').getAttribute('tabindex')).toBe('0');
	});

	it('notices a table growing wider in a box that keeps its size, its cells being watched', () => {
		const { resize, watched } = observers();
		const { root, size, block } = prose(
			'<table id="t"><tbody><tr><td id="cell">x</td></tr></tbody></table>'
		);
		size(block('#t'), 300, 320);
		scrollByKeyboard(root);
		resize();
		expect(block('#t').hasAttribute('tabindex')).toBe(false);
		expect(watched.has(block('#cell'))).toBe(true);
		// The cell grew (its text, a font): the table did not, its content did.
		size(block('#t'), 700, 320);
		resize();
		expect(block('#t').getAttribute('tabindex')).toBe('0');
	});

	it('gives none to a block inside a summary, which is pressed as a whole', () => {
		const { resize } = observers();
		const { root, size, block } = prose(
			'<details><summary><table id="t"><tr><td>x</td></tr></table></summary></details>'
		);
		size(block('#t'), 800, 320);
		scrollByKeyboard(root);
		resize();
		expect(block('#t').hasAttribute('tabindex')).toBe(false);
	});
});
