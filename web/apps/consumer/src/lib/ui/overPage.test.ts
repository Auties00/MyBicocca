import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The attachment's own news, told by hand: marks as they change. */
const marked = new Set<() => void>();
const resizes = new Set<() => void>();

/** Whether a size container holds what is fixed inside it, as Chrome 120, Firefox 115 and Safari 17.5 do. */
let holds = true;
/** What the stylesheet says of the page's elements, by class. */
let positions: Record<string, string> = {};
const CONTAINERS = ['page', 'inner'];

let document: Document;

beforeEach(() => {
	vi.resetModules();
	marked.clear();
	resizes.clear();
	holds = true;
	positions = { bar: 'fixed', sheet: 'fixed', button: 'fixed' };
	document = parseHTML(
		`<!doctype html><html><body><main><div class="page"><p>text</p><div class="inner"><div class="step"><div class="bar"><button>on</button></div><i class="spacer"></i></div></div><a class="button">book</a></div><dialog></dialog></main></body></html>`
	).document as unknown as Document;
	const Element = document.body.constructor;
	Object.defineProperty(Object.getPrototypeOf(Element.prototype), 'getBoundingClientRect', {
		configurable: true,
		// The probe: fixed at 0, in a container at 100.
		value: () => ({ left: holds ? 100 : 0 })
	});
	// linkedom compares how deep two nodes are, not which comes first.
	const inOrder = (node: Node): Node[] => [node, ...[...node.childNodes].flatMap(inOrder)];
	let node: object = document.createComment('');
	while (!Object.hasOwn(node, 'compareDocumentPosition'))
		node = Object.getPrototypeOf(node) as object;
	Object.defineProperty(node, 'compareDocumentPosition', {
		configurable: true,
		value(this: Node, other: Node) {
			const nodes = inOrder(document);
			return nodes.indexOf(this) < nodes.indexOf(other) ? 4 : 2;
		}
	});
	vi.stubGlobal('document', document);
	vi.stubGlobal('HTMLElement', document.defaultView?.HTMLElement);
	vi.stubGlobal('window', {
		addEventListener: (_: string, run: () => void) => resizes.add(run),
		removeEventListener: (_: string, run: () => void) => resizes.delete(run)
	});
	vi.stubGlobal('getComputedStyle', (element: Element) => ({
		position: positions[element.className] ?? 'static',
		getPropertyValue: () => (CONTAINERS.includes(element.className) ? 'inline-size' : 'normal')
	}));
	vi.stubGlobal(
		'MutationObserver',
		class {
			constructor(readonly run: () => void) {}
			observe() {
				marked.add(this.run);
			}
			disconnect() {
				marked.delete(this.run);
			}
		}
	);
});
afterEach(() => vi.unstubAllGlobals());

const find = (css: string) => {
	const element = document.querySelector<HTMLElement>(css);
	if (!element) throw new Error(`No ${css}`);
	return element;
};
const attach = async (css: string) => {
	const { overPage } = await import('./overPage.ts');
	return overPage(find(css));
};
/** The classes of what `main` holds, in order. */
const inMain = () =>
	[...find('main').children].map((element) => element.className || element.tagName.toLowerCase());

describe('what floats over a page that is a size container', () => {
	it('stands right after the page where the container would hold it', async () => {
		await attach('.bar');
		expect(inMain()).toEqual(['page', 'bar', 'dialog']);
	});

	it('stays where it is in other browsers', async () => {
		holds = false;
		const before = document.body.innerHTML;
		await attach('.bar');
		expect(document.body.innerHTML).toBe(before);
	});

	it.each([[['.bar', '.button']], [['.button', '.bar']]])(
		'several stand in the page’s order, whichever came first: %s',
		async (parts) => {
			for (const css of parts) await attach(css);
			expect(inMain()).toEqual(['page', 'bar', 'button', 'dialog']);
		}
	);

	it.each([
		['a mark that unpins it', marked],
		['a window that got wider', resizes]
	])('is back in its place while the page’s flow has it, and out again: %s', async (_, news) => {
		await attach('.bar');
		positions.bar = 'relative';
		news.forEach((run) => run());
		expect(find('.bar').parentElement?.className).toBe('step');
		expect(find('.bar').nextElementSibling?.className).toBe('spacer');
		positions.bar = 'fixed';
		news.forEach((run) => run());
		expect(inMain()).toEqual(['page', 'bar', 'dialog']);
	});

	it('leaves nothing behind when its component goes', async () => {
		const detach = await attach('.bar');
		// What Svelte does first: the component's own element, from where it was.
		find('.step').remove();
		detach?.();
		expect(inMain()).toEqual(['page', 'dialog']);
		expect(marked.size + resizes.size).toBe(0);
	});

	it('outside any container it stays where it is', async () => {
		find('main').append(find('.button'));
		await attach('.button');
		expect(inMain()).toEqual(['page', 'dialog', 'button']);
	});
});

/* Every part of the app that is fixed and stands inside a page: overPage.ts says why. */
it.each([
	['lib/ui/Fab.svelte', 3],
	['lib/features/questionnaires/components/CompileBar.svelte', 1],
	['lib/features/studyplan/components/WizardBar.svelte', 1],
	['lib/features/calendar/components/AgendaSheet.svelte', 2],
	['lib/features/calendar/components/EventPopover.svelte', 1]
])('%s is put over the page', async (component, times) => {
	const { readFileSync } = await import('node:fs');
	const source = readFileSync(new URL(`../../${component}`, import.meta.url), 'utf8');
	expect(source.match(/\{@attach [^}]*\boverPage\}/g)).toHaveLength(times);
});
