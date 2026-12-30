import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseHTML } from 'linkedom';
import postcss, { type AtRule, type Rule } from 'postcss';
import { compile } from 'svelte/compiler';
import { describe, expect, it } from 'vitest';

/**
 * Whether a media or container query such as `(600px <= width < 1024px) and (height >= 420px)` holds.
 * Those that ask for something else, such as a mouse, don't.
 */
function holds(query: string, size: { width: number; height: number }): boolean {
	if (!/width|height/.test(query)) return false;
	return query.split(' and ').every((part) => {
		if (part === 'screen') return true;
		const range = /^\((?:(\d+)px (<=?) )?(width|height) ([<>]=?) (\d+)px\)$/.exec(part.trim());
		if (!range) throw new Error(`This test does not know the query ${part}`);
		const [, least, from, side, sign, limit] = range;
		const value = size[side as 'width' | 'height'];
		const end = Number(limit);
		const inside = {
			'<': value < end,
			'<=': value <= end,
			'>': value > end,
			'>=': value >= end
		}[sign];
		const begun = !from || (from === '<' ? Number(least) < value : Number(least) <= value);
		return Boolean(inside) && begun;
	});
}

/** What a component's rules say of an element without the focus, the later one winning; none that name :has(). */
function look(component: string, element: Element | null, width: number, height = 800) {
	const file = fileURLToPath(new URL(component, import.meta.url));
	const { css } = compile(readFileSync(file, 'utf8'), { filename: component, generate: 'client' });
	const said: Record<string, string> = {};
	postcss.parse(css?.code ?? '').walkRules((rule: Rule) => {
		for (let up = rule.parent; up && up.type !== 'root'; up = up.parent) {
			const around = up as AtRule;
			if (around.name === 'supports') return;
			if (/^(media|container)$/.test(around.name) && !holds(around.params, { width, height }))
				return;
		}
		const selector = rule.selector.replace(/:where\(\.svelte-\w+\)|\.svelte-\w+/g, '');
		if (/:has\(|:focus|::/.test(selector) || !element?.matches(selector)) return;
		rule.walkDecls(({ prop, value }) => {
			said[prop] = value;
		});
	});
	return said;
}

const page = (html: string) => parseHTML(`<html><body>${html}</body></html>`).document;

describe('Facts', () => {
	const last = (count: number, width: number) => {
		const classes = [
			'facts',
			count === 2 || count === 4 ? 'pairs' : '',
			count === 3 ? 'three' : ''
		];
		const facts = page(
			`<dl class="${classes.join(' ')}">${'<div class="fact"></div>'.repeat(count)}</dl>`
		);
		const columns = look('./Facts.svelte', facts.querySelector('.facts'), width);
		const span = look('./Facts.svelte', facts.querySelector('.fact:last-child'), width);
		return [columns['grid-template-columns'], span['grid-column'] ?? 'auto'];
	};
	const [one, two, three] = ['1fr', 'repeat(2, minmax(0, 1fr))', 'repeat(3, minmax(0, 1fr))'];

	it('fills its last row at every width', () => {
		expect([3, 4, 5].map((count) => last(count, 400))).toEqual([
			[one, 'auto'],
			[one, 'auto'],
			[one, 'auto']
		]);
		expect([2, 3, 4, 5].map((count) => last(count, 500))).toEqual([
			[two, 'auto'],
			[two, '1 / -1'],
			[two, 'auto'],
			[two, '1 / -1']
		]);
		expect([2, 4, 5, 6, 7].map((count) => last(count, 800))).toEqual([
			[two, 'auto'],
			[two, 'auto'],
			[three, 'span 2'],
			[three, 'auto'],
			[three, '1 / -1']
		]);
	});

	it('puts three alone in one row from 660 px', () => {
		expect([last(3, 659), last(3, 660), last(3, 800)]).toEqual([
			[two, '1 / -1'],
			[three, 'auto'],
			[three, 'auto']
		]);
	});
});

describe("a window's buttons on a phone", () => {
	const foot = (buttons: number) =>
		page(
			`<div class="foot">${'<button class="btn"></button>'.repeat(buttons)}</div>`
		).querySelector('.btn');

	it.each(['./Dialog.svelte', './Overlay.svelte'])('two share the row equally in %s', (part) => {
		const half = 'calc(50% - 4px)';
		expect(look(part, foot(2), 390).flex).toContain(half);
		expect(look(part, foot(1), 390).flex ?? '').not.toContain(half);
		expect(look(part, foot(3), 390).flex ?? '').not.toContain(half);
	});

	it('a question has its action above the way out', () => {
		const buttons = page('<div class="buttons"></div>').querySelector('.buttons');
		const flow = (width: number, height?: number) =>
			look('./ConfirmDialog.svelte', buttons, width, height)['flex-flow'];
		expect(flow(390)).toBe('column-reverse nowrap');
		expect(flow(390, 400)).not.toBe('column-reverse nowrap');
		expect(flow(800)).not.toBe('column-reverse nowrap');
	});
});

describe('PageHeader', () => {
	const row = (classes: string, width: number) => {
		const actions = page(
			`<div class="row ${classes}"><div class="actions"></div></div>`
		).querySelector('.actions');
		return look('./PageHeader.svelte', actions, width)['grid-row'];
	};

	it("stands icon buttons on the title's line from 600 px, also without :has()", () => {
		expect([599, 600, 1023, 1024].map((width) => row('icons', width))).toEqual([
			undefined,
			'1',
			'1',
			'1'
		]);
		expect([600, 1023, 1024].map((width) => row('icons eyebrowed', width))).toEqual([
			'2',
			'2',
			'2'
		]);
	});

	it('leaves other buttons as they are below 1024 px', () => {
		expect([row('eyebrowed', 1023), row('eyebrowed', 1024)]).toEqual([undefined, '2']);
	});
});
