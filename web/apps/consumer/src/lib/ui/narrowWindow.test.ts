import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** The declarations of a component's rules for exactly this selector, a later one over an earlier. */
function declared(component: string, selector: string, query = ''): Record<string, string> {
	const source = readFileSync(new URL(`../${component}`, import.meta.url), 'utf8').replaceAll(
		'\r\n',
		'\n'
	);
	const css = source
		.slice(source.indexOf('<style>') + '<style>'.length)
		.replaceAll(/\/\*[^]*?\*\//g, '');
	const found: Record<string, string> = {};
	let around = '';
	for (const [, head, body] of css.matchAll(/([^{}]*)(?:\{([^{}]*)(?=[}])\}|\{|\})/g)) {
		const name = head.trim();
		if (body === undefined) around = name.startsWith('@') ? name : '';
		else if (around === query && name === selector)
			for (const [, property, value] of body.matchAll(/([\w-]+):\s*([^;]+);/g))
				found[property] = value.trim();
	}
	return found;
}

/*
 * An upright phone's page zoomed to 200% is 195 px wide (iOS 15.5): beside the date and the line, a
 * deadline's card had two letters a line, and ended in an ellipsis.
 */
describe('in a window of 195 px', () => {
	const narrow = '@media (width < 310px)';
	const row = 'features/services/components/DeadlineRow.svelte';
	const skeleton = 'features/services/components/DeadlinesSkeleton.svelte';

	it('the date of a deadline stands above its card, which has the whole width', () => {
		expect(declared(row, '.row', narrow).display).toBe('block');
		expect(declared(row, '.continued .date,\n\t\t.rail,\n\t\t.chevron', narrow).display).toBe(
			'none'
		);
		// The preview's rules are as specific: the narrow ones have to name it.
		expect(declared(row, '.date,\n\t\t.dense .date', narrow).display).toBe('flex');
		expect(declared(row, '.card,\n\t\t.dense .card', narrow)['padding-inline']).toBe('14px');
	});

	it('in enlarged text the card goes under the date before a long word would break', () => {
		expect(declared(row, '.row')['flex-wrap']).toBe('wrap');
		const least = /^calc\((\d+)px \* var\(--text-scale, 1\) \+ (\d+)px\)$/.exec(
			declared(row, '.row')['--need']
		)!;
		// The card's least width, and the rail that goes with it: either both change or neither.
		expect(declared(row, '.card').flex).toBe(
			'1 1 min(100%, max(var(--need) - 0.2px, (var(--need) - var(--beside) - 0.2px) * 9999))'
		);
		expect(declared(row, '.row')['--rail']).toContain(
			'(var(--beside) - var(--need) + 0.2px) * 9999'
		);
		expect(declared(row, '.rail')['inline-size']).toBe('var(--rail)');
		for (const name of ['--need', '--beside', '--rail', '--gap'])
			expect(declared(skeleton, '.row')[name]).toBe(declared(row, '.row')[name]);
		/** Whether a page leaves the card too little beside the date and the line. */
		const under = (page: number, scale: number) => {
			const list = page - 2 * 16;
			const beside = list - (list < 360 ? 40 + 18 + 2 * 8 : 52 + 24 + 2 * 10);
			return beside < Number(least[1]) * scale + Number(least[2]);
		};
		// "Programmazione" is 128 px wide in the title's 17 px.
		expect(Number(least[1])).toBeGreaterThanOrEqual(128);
		expect([under(310, 1), under(390, 1), under(390, 1.35)]).toEqual([false, false, false]);
		expect([under(320, 1.35), under(390, 2), under(430, 2)]).toEqual([true, true, true]);
	});

	it('nothing said of a date elsewhere outweighs what a narrow window says of it', () => {
		const source = readFileSync(
			new URL('../features/services/components/DeadlineRow.svelte', import.meta.url),
			'utf8'
		).replaceAll('\r\n', '\n');
		const css = source.slice(source.indexOf('<style>')).replaceAll(/\/\*[^]*?\*\//g, '');
		const at = css.indexOf(narrow);
		const dates = (part: string) =>
			[...part.matchAll(/([^{}]*)\{/g)]
				.flatMap(([, head]) => head.split(',').map((one) => one.trim()))
				.filter((one) => one.endsWith('.date'));
		const weight = (selector: string) => selector.match(/[.[:]/g)!.length;
		const inside = Math.max(...dates(css.slice(at)).map(weight));
		expect(dates(css.slice(0, at)).filter((one) => weight(one) > inside)).toEqual([]);
		// Of the same weight, the later one counts.
		expect(dates(css.slice(0, at))).toContain('.dense .date');
		expect(declared(row, '.date,\n\t\t.dense .date', narrow).padding).toBe('0 4px 6px');
	});

	it('the rail shows the whole halo of its node, and nothing once it has no width', () => {
		// In percent of the rail: a length would leave a strip of it above the card.
		const sides = /^inset\(-\d+px -(\d+)%\)$/.exec(declared(row, '.rail')['clip-path'])!;
		expect((Number(sides[1]) / 100) * 18).toBeGreaterThanOrEqual(4);
	});

	it('nothing the card says is cut', () => {
		expect(declared(row, '.title,\n\t\t.detail', narrow).display).toBe('block');
		expect(declared(row, '.kicker-lead', narrow)).toMatchObject({
			'flex-wrap': 'wrap',
			'white-space': 'normal'
		});
		expect(declared(row, '.when', narrow)['flex-shrink']).toBe('1');
		expect(declared(row, '.career', narrow)['white-space']).toBe('normal');
	});

	it('what stands in for the list while it loads is laid out as the list', () => {
		expect(declared(skeleton, '.row', narrow)).toEqual(declared(row, '.row', narrow));
		expect(declared(skeleton, '.card').flex).toBe(declared(row, '.card').flex);
		expect(declared(skeleton, '.rail', narrow).display).toBe('none');
		for (const [selector, property] of [
			['.date,\n\t\t.dense .date', 'padding'],
			['.card,\n\t\t.dense .card', 'padding-inline']
		])
			expect(declared(skeleton, selector, narrow)[property]).toBe(
				declared(row, selector, narrow)[property]
			);
	});

	it.each([row, skeleton])('its rules come after those they replace: %s', (component) => {
		const source = readFileSync(new URL(`../${component}`, import.meta.url), 'utf8');
		const rest = source.slice(source.indexOf(narrow));
		expect(rest).toContain('.dense .card');
		expect(source.lastIndexOf('@container')).toBeLessThan(source.indexOf(narrow));
		expect(source.lastIndexOf(':global(html[data-large-text])')).toBeLessThan(
			source.indexOf(narrow)
		);
	});
});

it('a filter is as wide as what it holds, in a row that has no room for all of them', () => {
	expect(declared('ui/FilterChip.svelte', '.chip').flex).toBe('none');
});

/*
 * An upright phone's page zoomed to 300% is 130 px wide (iPhone 17, iOS 26.5): Services and Security
 * were wider than that, and the page moved sideways under the finger.
 */
describe('in a window of 130 px', () => {
	it('the wordmark gives up its name for want of room, and never its mark', () => {
		const brand = declared('shell/TopBar.svelte', '.brand');
		expect(brand).toMatchObject({
			'inline-size': 'max-content',
			'min-inline-size': '0',
			'max-inline-size': 'calc(100% + 12px + 12px)'
		});
		const wordmark = declared('shell/TopBar.svelte', '.brand :global(.wordmark)');
		expect(wordmark).toMatchObject({
			'flex-wrap': 'wrap',
			overflow: 'hidden',
			'min-inline-size': 'var(--mark)'
		});
		// One line is shown, at any text size, and the name that wraps begins under it.
		const line = /([\d.]+)em\)$/.exec(wordmark['block-size'])?.[1];
		expect(Number(line)).toBeGreaterThanOrEqual(1);
		expect(parseFloat(wordmark['row-gap'])).toBeGreaterThanOrEqual(Number(line));
		// Alone, the mark takes the line's height, so its middle stays the bar's.
		const mark = declared('shell/TopBar.svelte', '.brand :global(.wordmark .mark)');
		expect(mark['margin-block']).toBe(`max(0px, calc((${line}em - var(--mark)) / 2))`);
	});

	it('the deadlines stand under their icon, and a word too long for the card breaks', () => {
		const card = 'features/services/components/DeadlinesCard.svelte';
		expect(declared(card, '.card')['flex-wrap']).toBe('wrap');
		const most = Number(/^1 1 min\(6rem, (\d+)px\)$/.exec(declared(card, '.text').flex)?.[1]);
		// What the card of a phone 340 px wide leaves beside the icon and the arrow: one line there.
		expect(most).toBeLessThanOrEqual(340 - 2 * 16 - 30 - (44 + 14) - (36 + 14));
		expect(declared(card, '.title')['min-inline-size']).toBe('0');
	});

	it.each([
		['.row', "'main main main' 'meta meta meta' 'leading trailing chevron'"],
		['.has-leading', "'leading trailing chevron' 'main main main' 'meta meta meta'"]
	])('the text of a row takes the whole of it, beside nothing: %s', (which, areas) => {
		const narrow = '@container (width < 200px)';
		// As specific as the rules it replaces, for a value under the title and for enlarged text.
		const selector = [
			`${which} > .inner`,
			`${which} > .inner:not(.meta-end)`,
			`:global(html[data-large-text]) ${which} > .inner`
		].join(',\n\t\t');
		expect(declared('ui/ListRow.svelte', selector, narrow)).toMatchObject({
			'grid-template-columns': 'minmax(0, 1fr) auto auto',
			'grid-template-areas': areas
		});
	});

	it('the rules of a narrow row come last, those with an icon after those without', () => {
		const source = readFileSync(new URL('./ListRow.svelte', import.meta.url), 'utf8');
		const [replaced, any, icon] = [
			"areas: 'leading main",
			"areas: 'main",
			"areas: 'leading trailing"
		];
		expect(source.indexOf(any)).toBeGreaterThan(source.lastIndexOf(replaced));
		expect(source.indexOf(icon)).toBeGreaterThan(source.lastIndexOf(any));
		expect(source).toContain("'has-leading': !!(icon || leading || (control && controlStart))");
	});

	it('the choices of a setting stand two to a row, then under each other', () => {
		const group = 'features/settings/components/ChoiceGroup.svelte';
		const columns = (query?: string) => declared(group, '.cards', query)['grid-template-columns'];
		// "Disattivato" beside its knob takes 117 px of a card, which stands 6 px out on each side.
		expect(2 * 117 + 8 - 12).toBeLessThanOrEqual(236);
		expect(columns('@container page (width < 236px)')).toBe('minmax(0, 150px)');
		expect(columns('@container page (width < 260px)')).toBe('repeat(2, minmax(0, 1fr))');
		// From 320 px less the page's margins, as designed.
		expect(columns()).toContain('var(--columns)');
		const source = readFileSync(new URL(`../${group}`, import.meta.url), 'utf8');
		expect(source.indexOf('width < 236px')).toBeGreaterThan(source.indexOf('width < 260px'));
	});

	it('the name of an account and its address take the whole card, and none of it is cut', () => {
		const menu = 'shell/AccountMenu.svelte';
		const narrow = '@media (width < 260px)';
		const both = (part = '') => ['.active', '.other'].map((card) => card + part).join(',\n\t\t');
		expect(declared(menu, both(), narrow)['flex-wrap']).toBe('wrap');
		expect(declared(menu, both(' .names'), narrow)).toMatchObject({ flex: '1 0 100%', order: '1' });
		expect(declared(menu, '.name,\n\t\t.email', narrow)).toMatchObject({
			'overflow-wrap': 'anywhere',
			'white-space': 'normal'
		});
		// Last, over the rules it replaces.
		const source = readFileSync(new URL(`../${menu}`, import.meta.url), 'utf8');
		expect(source.indexOf(narrow)).toBeGreaterThan(source.lastIndexOf('flex: 1;'));
		expect(source.indexOf(narrow)).toBeGreaterThan(source.lastIndexOf('nowrap'));
	});
});
