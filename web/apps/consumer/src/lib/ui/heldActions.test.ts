import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { followHeld } from './heldActions.ts';

let document: Document;

beforeEach(() => {
	const window = parseHTML('<main></main>');
	document = window.document;
	vi.stubGlobal('MutationObserver', window.MutationObserver);
});
afterEach(() => vi.unstubAllGlobals());

/** A group as Svelte leaves it before a page's `{#if}` holds: with a text node only. */
function group() {
	const node = document.createElement('div');
	node.append(document.createTextNode(''));
	document.querySelector('main')!.append(node);
	const told: string[] = [];
	const stop = followHeld(node, (held) => told.push(held));
	return { node, told, stop };
}

function child(markup: string): Element {
	const holder = document.createElement('div');
	holder.innerHTML = markup;
	return holder.firstElementChild!;
}

const settled = () => new Promise((done) => setTimeout(done));

it('tells of buttons that come after the group, and of their going', async () => {
	const { node, told, stop } = group();
	expect(told).toEqual(['nothing']);
	node.append(child('<a class="btn icon-only" href="/">Account</a>'));
	await settled();
	expect(told.at(-1)).toBe('icons');
	node.replaceChildren();
	await settled();
	expect(told.at(-1)).toBe('nothing');
	stop();
	node.append(child('<button>Accedi</button>'));
	await settled();
	expect(told.at(-1)).toBe('nothing');
});

it('tells icon buttons alone, their menus aside, from a group with a text button', async () => {
	const { node, told, stop } = group();
	node.append(child('<button class="icon-only"></button>'), child('<div popover></div>'));
	await settled();
	expect(told.at(-1)).toBe('icons');
	node.append(child('<button>Accedi</button>'));
	await settled();
	expect(told.at(-1)).toBe('more');
	node.replaceChildren(child('<div popover></div>'));
	await settled();
	expect(told.at(-1)).toBe('more');
	stop();
});
