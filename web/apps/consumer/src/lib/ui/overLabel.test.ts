import { describe, expect, it } from 'vitest';

const sources = import.meta.glob<string>('/src/**/*.svelte', {
	query: '?raw',
	import: 'default',
	eager: true
});

/** The browser's own boxes, in sight beside their words. */
const DRAWN_BY_THE_BROWSER = ['/src/lib/features/mensa/components/MensaPage.svelte'];

/** Every radio and check box of a component, as its tag is written. */
function choices(source: string): string[] {
	return [...source.matchAll(/<input\b(?:=>|[^>])*>/g)]
		.map(([tag]) => tag)
		.filter((tag) => /\btype=(?:"(?:radio|checkbox)"|\{[^}]*'radio'[^}]*\})/.test(tag));
}

/** The labels that hold such a control, each with the class it is laid out by. */
function holders(source: string): (string | undefined)[] {
	return [...source.matchAll(/<label\b((?:=>|[^>])*)>([\s\S]*?)<\/label>/g)]
		.filter(([, , held]) =>
			/over-label|<(?:Checkbox|Switch|CalendarCheck)\b|@render control\(/.test(held!)
		)
		.map(([, tag]) => /class=(?:"|\{\[\s*')([\w-]+)/.exec(tag!)?.[1]);
}

/** What a component's styles say of a class by itself. */
function rule(source: string, name: string | undefined): string {
	return [...source.matchAll(/^\t\.([\w-]+) \{([^}]*)\}/gm)]
		.filter(([, selector]) => selector === name)
		.map(([, , body]) => body)
		.join('');
}

describe('a choice its label draws', () => {
	const drawn = Object.entries(sources).filter(
		([path, source]) => !DRAWN_BY_THE_BROWSER.includes(path) && choices(source).length > 0
	);

	it('is found in the app', () => {
		expect(drawn.length).toBeGreaterThanOrEqual(14);
	});

	// Firefox drops a press on the label once the pointer has moved 3 px.
	it.each(drawn)('%s lays its control over the label', (_path, source) => {
		for (const tag of choices(source)) expect(tag).toMatch(/class="[^"]*\bover-label\b/);
	});

	// Else the control covers whatever is placed further out, at worst the whole page.
	it('stays in its label', () => {
		const labels = Object.entries(sources).flatMap(([path, source]) =>
			holders(source).map((name) => ({ path, name, rule: rule(source, name) }))
		);
		// A row's control comes from the page that shows the row.
		const row = sources['/src/lib/ui/ListRow.svelte']!;
		labels.push({ path: 'ListRow', name: 'inner', rule: rule(row, 'inner') });
		expect(labels.length).toBeGreaterThanOrEqual(18);
		for (const { path, name, rule } of labels) {
			expect(rule, `${path} .${name}`).toContain('position: relative;');
			expect(rule, `${path} .${name}`).toContain('isolation: isolate;');
		}
	});
});
