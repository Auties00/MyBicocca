import { readFileSync } from 'node:fs';
import { render } from 'svelte/server';
import { expect, it } from 'vitest';
import type { IsoDate } from '#lib/format/days.ts';
import MonthCalendar from '#lib/features/appointments/components/MonthCalendar.svelte';
import { styles } from '#lib/testing/styles.ts';

/*
 * An upright phone's page zoomed to 200% is 195 px wide, to 300% 130 px (360 to 430 px phones: 120 to 143).
 */
const tokens = readFileSync(
	new URL('../../../../../packages/styles/src/tokens.css', import.meta.url),
	'utf8'
);
/** A size of the design as a window this wide has it. */
function token(name: string, width: number) {
	const value = (css: string) => Number(new RegExp(`${name}: (\\d+)px;`).exec(css)?.[1]);
	const zoomed = /@media \(width < (\d+)px\) \{\s*:root \{([^}]*)\}/.exec(tokens)!;
	return width < Number(zoomed[1]) ? value(zoomed[2]) : value(tokens);
}

it('a card of a page at 300% has room for "prenotazione", and one at 200% its usual margins', () => {
	const room = (width: number) => width - 2 * token('--gutter', width) - 2 * token('--sp-5', width);
	expect(room(130)).toBeGreaterThanOrEqual(88);
	expect(room(195)).toBe(195 - 2 * 16 - 2 * 20);
});

/** Out of sight and still read out. */
const UNSEEN = {
	position: 'absolute',
	'inline-size': '1px',
	'block-size': '1px',
	overflow: 'hidden',
	'clip-path': 'inset(50%)',
	'white-space': 'nowrap'
};

/** A size of letters in pixels, in a window this wide whose text is `root` pixels high. */
function pixels(size: string, width: number, root: number) {
	const value = (one: string) =>
		Number.parseFloat(one) * (/rem$/.test(one) ? root : /vw$/.test(one) ? width / 100 : 1);
	const least = /^min\((.*)\)$/.exec(size)?.[1];
	return Math.min(
		...(least
			? least.split(/, (?![^(]*\))/).filter((one) => !one.startsWith('clamp'))
			: [size]
		).map(value)
	);
}

/* What is one piece (an amount, a grade, a name), and how wide it is per pixel of its letters. */
it.each([
	['quiz/components/ReviewPage.svelte', '.value', 1.9],
	['payments/components/RefundDetail.svelte', '.value', 3.75],
	['payments/components/InvoiceTicket.svelte', '.amount', 3.75],
	['payments/components/Receipt.svelte', '.stamp', 7.6],
	['results/components/ResultHero.svelte', '.numeral', 1.2],
	['profile/components/SimulatorPanel.svelte', '.figure', 2.46],
	['settings/components/about/AboutPage.svelte', '.wordmark', 4.9]
])('at 300%% %s %s is no wider than its card, enlarged text or not', (component, name, wide) => {
	const size = (width: number, large = false) =>
		styles(`features/${component}`, name, width, large)['font-size'];
	expect(pixels(size(130), 130, 16) * wide).toBeLessThanOrEqual(130 - 2 * 8 - 2 * 12);
	expect(pixels(size(130, true), 130, 32) * wide).toBeLessThanOrEqual(130 - 2 * 8 - 2 * 12);
	expect(size(195)).not.toBe(size(130));
});

it.each([
	['quiz/components/QuestionCard.svelte', '.question', { 'overflow-wrap': 'anywhere' }],
	['quiz/components/QuestionCard.svelte', '.number', { 'min-inline-size': '0' }],
	[
		'payments/components/RefundDetail.svelte',
		'.step-label',
		{ 'min-inline-size': '0', 'overflow-wrap': 'anywhere' }
	],
	['results/components/DecisionCard.svelte', '.countdown', { 'white-space': 'normal' }],
	['elearning/components/CourseCard.svelte', '.due', { 'white-space': 'normal' }],
	['appointments/components/TimeSlots.svelte', '.title', { 'overflow-wrap': 'anywhere' }]
])('at 300%% the words of %s %s stay in their card', (component, name, rule) => {
	expect(styles(`features/${component}`, name, 130)).toMatchObject(rule);
	expect(styles(`features/${component}`, name, 195)).not.toMatchObject(rule);
});

it.each([
	'library/components/SeatStep.svelte',
	'results/components/DetailSkeleton.svelte',
	'results/components/ResultHero.svelte',
	'results/components/ResultsOverview.svelte'
])('the columns of %s are never wider than what they stand in', (component) => {
	const source = readFileSync(new URL(`../features/${component}`, import.meta.url), 'utf8');
	const columns = [...source.matchAll(/repeat\(auto-fi(?:t|ll), minmax\(([^;]*), 1fr\)\)/g)];
	expect(columns.length).toBeGreaterThan(0);
	for (const [, least] of columns) expect(least).toMatch(/^min\(100%, \d+(px|em)\)$/);
});

it.each(['appointments/components/MonthCalendar.svelte', 'library/components/MonthPicker.svelte'])(
	'at 300%% two digits fit the day of %s',
	(component) => {
		const size = styles(`features/${component}`, '.day', 130)['font-size'];
		// A digit is 0.62 of its size wide; seven days share the card.
		const day = (130 - 2 * 8 - 2 * 12) / 7;
		const large = styles(`features/${component}`, '.day', 130, true)['font-size'];
		expect(pixels(size, 130, 16) * 0.62 * 2).toBeLessThanOrEqual(day);
		expect(pixels(large, 130, 32) * 0.62 * 2).toBeLessThanOrEqual(day);
		expect(styles(`features/${component}`, '.day', 195)).not.toHaveProperty('font-size');
	}
);

it('a button at 300% has its label under its icon where they do not fit side by side', () => {
	const at = (width: number) => styles('ui/Button.svelte', '.btn:not(.icon-only)', width);
	expect(at(130)['flex-wrap']).toBe('wrap');
	expect(at(195)).not.toHaveProperty('flex-wrap');
});

it('the two fields of the average stand one under the other on a zoomed page', () => {
	const columns = (width: number) =>
		styles('features/profile/components/SimulatorPanel.svelte', '.inputs.weighted', width)[
			'grid-template-columns'
		];
	expect(columns(195)).toBe('minmax(0, 1fr)');
	expect(columns(240)).toBe('repeat(2, minmax(0, 1fr))');
});

it('"e lode" goes under its 30 on a zoomed page instead of losing its end', () => {
	const at = (width: number) =>
		styles('features/results/components/ResultHero.svelte', '.grade', width);
	expect(at(195)['flex-wrap']).toBe('wrap');
	expect(at(280)).not.toHaveProperty('flex-wrap');
});

it('on a zoomed page the state of a hand-in stands under its icon, which stays round', () => {
	const at = (name: string, width: number) =>
		styles('features/assignment/components/StatusPanel.svelte', name, width);
	expect(at('.headline', 195)['flex-wrap']).toBe('wrap');
	expect(at('.headline', 195)['overflow-wrap']).toBe('anywhere');
	expect(at('.glyph', 195).flex).toBe('none');
});

it('the steps of a booking share the row of a zoomed page: four marks need not fit 44 px each', () => {
	const at = (width: number) =>
		styles('features/library/components/Stepper.svelte', '.step.current', width);
	expect(at(195).flex).toBe('1 1 0');
	const name = '.step.current .text';
	expect(styles('features/library/components/Stepper.svelte', name, 195)).toMatchObject(UNSEEN);
	expect(styles('features/library/components/Stepper.svelte', name, 280)).not.toMatchObject(UNSEEN);
	expect(at(280)).not.toHaveProperty('flex', '1 1 0');
});

it('choices stand one under the other on a zoomed page, and the mark is on the chosen one', () => {
	const at = (name: string, width: number) => styles('ui/SegmentedControl.svelte', name, width);
	expect(at('.segmented:not(.captioned)', 195)).toMatchObject({
		'grid-template-columns': 'minmax(0, 1fr)',
		'grid-auto-flow': 'row',
		// The mark counts on rows of one height, and no touch area reaches into the next row.
		'grid-auto-rows': '1fr'
	});
	expect(at('.segment input', 200)).toMatchObject({ 'inset-block': 'var(--out)' });
	expect(at('.segmented:not(.captioned) .segment input', 195)['--out']).toBe('0px');
	expect(at('.segmented:not(.captioned) .thumb', 195)).toMatchObject({
		'inset-block': 'var(--pad) auto',
		'inline-size': 'calc(100% - 2 * var(--pad))',
		'block-size': 'calc((100% - 2 * var(--pad)) / var(--count))',
		transform: 'translateY(calc(var(--index) * 100%))'
	});
	expect(at('.segmented:not(.captioned)', 200)).toEqual({});
	// A row each: four names are as large as two, with enlarged text too.
	const size = (width: number) =>
		styles('ui/SegmentedControl.svelte', '.segmented:not(.captioned) .segment', width, true)[
			'font-size'
		];
	expect(size(195)).toBe('min(0.875rem, 6vw)');
	expect(size(200)).toBeUndefined();
});

it('the days over the appointments are single letters on a zoomed page, read out in full', () => {
	const { body } = render(MonthCalendar, {
		props: {
			month: '2026-10',
			available: [],
			selected: undefined,
			today: '2026-10-27' as IsoDate,
			canGoBack: false,
			canGoForward: true,
			error: undefined,
			onretry() {},
			onmonth() {},
			onselect() {}
		} as never
	});
	const spans = (name: string) =>
		[...body.matchAll(new RegExp(`<span class="${name}[^"]*"([^>]*)>([^<]*)</span>`, 'g'))].map(
			([, attributes, text]) => ({ hidden: attributes.includes('aria-hidden="true"'), text })
		);
	expect(spans('letter').map(({ text }) => text)).toEqual(['L', 'M', 'M', 'G', 'V', 'S', 'D']);
	expect(spans('letter').every(({ hidden }) => hidden)).toBe(true);
	expect(spans('spoken')[0]).toEqual({ hidden: false, text: 'lunedì' });
	const shown = (name: string, width: number) =>
		styles('features/appointments/components/MonthCalendar.svelte', name, width).display;
	expect([shown('.short', 279), shown('.letter', 279), shown('.spoken', 279)]).toEqual([
		'none',
		'inline',
		'block'
	]);
	expect(
		styles('features/appointments/components/MonthCalendar.svelte', '.spoken', 279)
	).toMatchObject(UNSEEN);
	expect([shown('.short', 280), shown('.letter', 280), shown('.spoken', 280)]).toEqual([
		undefined,
		'none',
		'none'
	]);
});

/* A page zoomed to 200 or 400 % is 400 or 200 px high: the first start scrolls there, and its picture gives way. */
it('the first start scrolls in a low window, and has one width beside its picture', () => {
	const source = readFileSync(
		new URL('../features/auth/components/OnboardingFlow.svelte', import.meta.url),
		'utf8'
	).replace(/\s+/g, ' ');
	expect(source).toContain(
		'@media (height < 640px) { .onboarding:not(.is-split) { block-size: auto; overflow: visible; }'
	);
	expect(source).toContain(
		'@container preview (height < 170px) { .onboarding:not(.is-split) .showcase-canvas { display: none; }'
	);
	expect(source.match(/grid-template-columns: clamp\(/g)).toHaveLength(1);
});
