import { parseHTML } from 'linkedom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installEmptyRowsOnPaper, nearlyEmpty } from './emptyRowsOnPaper.ts';

/** A computed style as far as it is asked for here: what the element's `data-css` says, or the first value. */
function styleOf(element: Element): CSSStyleDeclaration {
	const style = { display: 'block', position: 'static' };
	for (const word of (element.getAttribute('data-css') ?? '').split(' ')) {
		if (/flex$|^grid$|^none$|^contents$/.test(word)) style.display = word;
		if (/^absolute$|^fixed$/.test(word)) style.position = word;
	}
	return style as unknown as CSSStyleDeclaration;
}

const page = (body: string) =>
	parseHTML(`<html><body>${body}</body></html>`).document as unknown as Document;
const found = (body: string) => nearlyEmpty(page(body).body, styleOf).map((box) => box.id);

afterEach(() => vi.unstubAllGlobals());

describe('the boxes whose gap shows nowhere', () => {
	it('are the empty ones, whatever kind of nothing they hold', () => {
		expect(
			found(`
				<div id="bare" data-css="flex"></div>
				<span id="inline" data-css="inline-flex"></span>
				<div id="blank" data-css="flex"> <!----> </div>
				<div id="hidden" data-css="flex"><b data-css="none">a</b><b data-css="none">b</b></div>
				<div id="out" data-css="flex"><b data-css="absolute">a</b><b data-css="fixed">b</b></div>
				<div id="inside" data-css="flex"><div data-css="contents"> </div></div>
			`)
		).toEqual(['bare', 'inline', 'blank', 'hidden', 'out', 'inside']);
	});

	it('are those of one item too: what hides it may be a rule for paper', () => {
		expect(found('<div id="one" data-css="flex"><b>a</b></div>')).toEqual(['one']);
	});

	it('are not those of two items, whose gap may show on paper, nor other boxes', () => {
		expect(
			found(`
				<div id="two" data-css="flex"><b>a</b><b>b</b></div>
				<div id="text" data-css="flex">a<b>b</b></div>
				<div id="inside" data-css="flex"><div data-css="contents"><b>a</b><b>b</b></div></div>
				<div id="grid" data-css="grid"></div>
			`)
		).toEqual([]);
	});
});

/** A page in a browser that prints such rows without end, or not: what it does as it is printed. */
function open(broken = true) {
	const document = page(`
		<div id="empty" data-css="flex"></div>
		<div id="own" data-css="flex" style="color:red;row-gap:3px"></div>
		<div id="grid" data-css="grid"></div>`);
	const window = new EventTarget();
	const observer = { change: () => {}, watching: false };
	vi.stubGlobal('window', window);
	vi.stubGlobal('document', document);
	vi.stubGlobal('getComputedStyle', styleOf);
	vi.stubGlobal(
		'MutationObserver',
		class {
			constructor(told: () => void) {
				observer.change = () => observer.watching && told();
			}
			observe() {
				observer.watching = true;
			}
			disconnect() {
				observer.watching = false;
			}
		}
	);
	installEmptyRowsOnPaper(broken);
	return {
		document,
		observer,
		get: (id: string) => document.getElementById(id)!,
		gap: (id: string) => document.getElementById(id)!.style.getPropertyValue('row-gap'),
		tell: (name: string) => window.dispatchEvent(new Event(name))
	};
}

describe('printing', () => {
	it('takes the gap away, and leaves the page afterwards as it was', () => {
		const { document, gap, tell } = open();
		const before = document.body.innerHTML;
		tell('beforeprint');
		expect(gap('empty')).toBe('0');
		expect(gap('own')).toBe('0');
		expect(gap('grid')).toBeFalsy();
		tell('afterprint');
		expect(gap('own')).toBe('3px');
		expect(document.body.innerHTML).toBe(before);
	});

	it('follows a page that changes under the open print window', () => {
		const { document, get, gap, observer, tell } = open();
		tell('beforeprint');
		get('grid').innerHTML = '<div id="late" data-css="flex"></div>';
		get('empty').innerHTML = '<b>a</b><b>b</b>';
		observer.change();
		expect(gap('late')).toBe('0');
		expect(gap('empty')).toBeFalsy();
		tell('afterprint');
		expect(document.body.innerHTML).not.toMatch(/row-gap: ?0/);
		get('late').setAttribute('class', 'again');
		observer.change();
		expect(gap('late')).toBeFalsy();
	});

	it('changes nothing in a browser that prints them right', () => {
		const { gap, tell } = open(false);
		tell('beforeprint');
		expect(gap('empty')).toBeFalsy();
	});
});
