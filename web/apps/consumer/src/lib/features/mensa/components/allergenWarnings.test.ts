import { readFileSync } from 'node:fs';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import type { CompassAllergen, CompassMenuDish } from '@mybicocca/data-api/compass';
import { styles } from '#lib/testing/styles.ts';
import { dishAllergens } from '../model.ts';
import AllergenWarnings from './AllergenWarnings.svelte';
import CatalogView from './CatalogView.svelte';

const allergen = (id: number, name: string): CompassAllergen => ({
	id,
	name,
	shortName: null,
	required: null,
	image: null,
	type: 'allergene',
	group: null
});
/* Ids Compass has no words of ours for: they are named as it sends them. */
const MILK = allergen(9001, 'Latte');
const NUTS = allergen(9002, 'Noci');
const EGGS = allergen(9003, 'Uova');
const FROZEN = { ...allergen(9004, 'Contiene ingredienti surgelati'), type: 'contenuto' };

const holding = (majorAllergens: CompassAllergen[], traceAllergens: CompassAllergen[]) =>
	({
		id: 1,
		name: 'Crema di zucca',
		customLetters: [],
		majorAllergens,
		traceAllergens
	}) as unknown as CompassMenuDish;

/** The warnings of a page, each with its kind. */
const warnings = (html: string) =>
	[...html.matchAll(/<small class="warning-badge (\w+)[^>]*>([^<]*)</g)].map(
		([, kind, words]) => `${kind}: ${words.replace(/^[^:]*:/, '').trim()}`
	);

const CASES: [string, CompassMenuDish, string[]][] = [
	['contained and in traces', holding([MILK], [NUTS]), ['contains: Latte', 'trace: Noci']],
	['two contained', holding([MILK, EGGS], []), ['contains: Latte, Uova']],
	['two of each', holding([MILK, EGGS], [NUTS, FROZEN]), ['contains: Latte, Uova', 'trace: Noci']],
	['only in traces', holding([], [NUTS, EGGS]), ['trace: Noci, Uova']],
	['none', holding([], []), []],
	['only a note about frozen food', holding([FROZEN], []), []]
];
const mine = [MILK, NUTS, EGGS, FROZEN].map((item) => item.id);

describe('a dish names every allergen of the person it holds', () => {
	it.each(CASES)('%s', (_, dish, expected) => {
		const row = render(AllergenWarnings, { props: { dish, allergenIds: mine } });
		expect(warnings(row.body)).toEqual(expected);
	});

	it('no other than the person’s own', () => {
		const dish = holding([MILK, EGGS], [NUTS]);
		const of = (allergenIds: number[]) =>
			warnings(render(AllergenWarnings, { props: { dish, allergenIds } }).body);
		expect(of([EGGS.id])).toEqual(['contains: Uova']);
		expect(of([])).toEqual([]);
	});

	it.each(CASES)('among all dishes: %s', (_, dish, expected) => {
		const page = render(CatalogView, {
			props: {
				dishes: [dish],
				loading: false,
				error: null,
				retrying: false,
				allergenIds: mine,
				hideMatchingDishes: false,
				favoriteDishIds: [],
				canFavorite: false,
				formatMoney: String,
				formatError: String,
				onretry: () => {},
				onopenDish: () => {},
				ontoggleFavorite: () => {}
			}
		});
		expect(warnings(page.body)).toEqual(expected);
	});

	it('by the menu’s entry and by the dish’s own details, where the two differ', () => {
		const both = (...[entry, detail]: CompassMenuDish[]) =>
			warnings(
				render(AllergenWarnings, {
					props: { dish: dishAllergens(entry, detail), allergenIds: mine }
				}).body
			);
		expect(both(holding([MILK], []), holding([EGGS], [NUTS]))).toEqual([
			'contains: Latte, Uova',
			'trace: Noci'
		]);
		expect(both(holding([MILK], [NUTS]), holding([], []))).toEqual([
			'contains: Latte',
			'trace: Noci'
		]);
		expect(both(holding([], []), holding([MILK], [NUTS]))).toEqual([
			'contains: Latte',
			'trace: Noci'
		]);
		// Contained by one of them, in traces by the other: contained, and said once.
		expect(both(holding([], [MILK]), holding([MILK], []))).toEqual(['contains: Latte']);
		expect(both(holding([MILK], []), holding([MILK], [MILK]))).toEqual(['contains: Latte']);
	});

	/* A column as wide as its longest word would push it under the buttons of a narrow row. */
	it('long words break in the order', () => {
		const name = styles(
			'features/mensa/components/MensaPage.svelte',
			'.cart-row > span',
			320,
			true
		);
		expect(name['grid-template-columns']).toBe('minmax(0, 1fr)');
	});

	it('the picture over the menu names no dish that is hidden', () => {
		const page = readFileSync(new URL('./MensaPage.svelte', import.meta.url), 'utf8');
		const [, featured] = /const featuredDish = \$derived\(([^;]+)\);/.exec(page) ?? [];
		expect(featured).toContain('visibleCourseEntries');
		expect(featured).not.toMatch(/\bcourses\b/);
	});

	/* One rule for all: a place with words of its own would forget one of them again. */
	it('in the menu, the dish’s window and the order as well', () => {
		const page = readFileSync(new URL('./MensaPage.svelte', import.meta.url), 'utf8');
		const order = page.slice(page.indexOf('{#snippet cartRows()}'));
		expect(order.slice(0, order.indexOf('{/snippet}'))).toMatch(/<AllergenWarnings\s+\{dish\}/);
		const menu = page.slice(page.indexOf('class="dish-name"'));
		expect(menu.slice(0, menu.indexOf('</button>'))).toContain('<AllergenWarnings {dish}');
		expect(page).toContain('<AllergenWarnings dish={currentDishAllergens}');
		expect(page).toMatch(
			/currentDishAllergens = \$derived\(\s*dishAllergens\(currentDish, selectedDetail\)/
		);
		for (const file of ['MensaPage', 'CatalogView'])
			expect(readFileSync(new URL(`./${file}.svelte`, import.meta.url), 'utf8')).not.toMatch(
				/mensa_allergen_(contains|traces)/
			);
	});
});
