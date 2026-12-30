import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import postcss, { type AtRule, type Container, type Declaration, type Rule } from 'postcss';
import { describe, expect, it, vi } from 'vitest';
import { iconGrowth } from './iconGrowth.ts';
import { legacyStyles } from './legacyStyles.ts';
import { KNOWN_PROPERTIES, MEASURED_FOR } from './oldestBrowsers.ts';
import { smallText } from './smallText.ts';

// Reading every component can take 5 s from a slow disk.
vi.setConfig({ testTimeout: 60_000 });

const web = fileURLToPath(new URL('../../../', import.meta.url));

/** The units every one of the oldest browsers knows. */
const KNOWN_UNITS = new Set(
	'px em rem ex ch vw vh vmin vmax pt pc cm mm in q fr deg grad rad turn s ms hz khz dpi dpcm dppx x'.split(
		' '
	)
);

/**
 * The newer units legacyStyles.ts has values for, those with more browsers behind them last: a value
 * for browsers without `lh` is there for every browser without `dvh` too, not the other way round.
 */
const NEWER_UNITS = [
	/^[dls]v(h|w|i|b|min|max)$/, // Chrome 91
	/^cq(w|h|i|b|min|max)$/, // and Safari 15.5
	/^lh$/ // and Firefox 115
];
const rank = (unit: string) => NEWER_UNITS.findIndex((family) => family.test(unit));

/** The build writes these a second time, with the prefix the oldest browsers know. */
const PREFIXED =
	/^(backdrop-filter|box-decoration-break|hyphens|mask(-\w+)?|text-size-adjust|user-select)$/;

/** What the page does without: nothing is lost, hidden or moved where a browser drops one of these. */
const DONE_WITHOUT: [names: RegExp, instead: string][] = [
	[/^accent-color$/, "a native control in the browser's own colour"],
	[
		/^(animation-(range|timeline)|scroll-timeline|timeline-scope)$/,
		'what follows a scroll stands still'
	],
	[/^container(-name|-type)?$/, 'legacyStyles.ts answers for what asks the container'],
	[/^(content-visibility|contain-intrinsic-size)$/, 'everything is drawn at once'],
	[/^corner-shape$/, 'plain round corners'],
	[/^field-sizing$/, 'the field keeps its first height and scrolls inside'],
	[/^forced-color-adjust$/, 'no forced colours there'],
	[/^hyphenate-limit-chars$/, "the browser's own limits"],
	[/^interpolate-size$/, 'opens at once'],
	[/^overflow-anchor$/, 'never moves a page by itself'],
	[/^overscroll-behavior(-\w+)?$/, 'the page behind may follow a scroll'],
	[
		/^position-(anchor|area|try-fallbacks|try-order)$/,
		'placed by script (ui/Popover.svelte, calendar/eventPlacement.ts)'
	],
	[/^resize$/, 'no handle to pull on iPhones'],
	[/^scrollbar-(color|gutter|width)$/, "the browser's own scroll bar"],
	[/^text-box$/, 'the room above and below the letters stays'],
	[/^text-wrap(-\w+)?$/, 'lines as long as they come'],
	[/^view-transition-name$/, 'pages change at once']
];

/** What none of the oldest browsers meets: a block under `@supports` with one of these is not read there. */
const MET_BY_NONE = /\((corner-shape|text-box|position-area|animation-timeline|field-sizing):/;

const unitsOf = (value: string) => [
	...new Set(
		[
			...value
				.replaceAll(/url\([^)]*\)|"[^"]*"|'[^']*'|#[\da-f]+\b/gi, '')
				.matchAll(/(?<![\w#-])[-+]?(?:\d*\.)?\d+([a-z]+)\b/gi)
		].map((found) => found[1].toLowerCase())
	)
];
const isNot = (node: { type: string }) =>
	node.type === 'atrule' &&
	(node as AtRule).name === 'supports' &&
	(node as AtRule).params.startsWith('not ');

/** The at-rules around a rule, but for the `@supports not` a value for older browsers stands in. */
function around(node: Container | undefined): string {
	const found: string[] = [];
	for (let at = node?.parent; at && at.type !== 'root'; at = at.parent)
		if (at.type === 'atrule' && !isNot(at))
			found.push(`${(at as AtRule).name} ${(at as AtRule).params}`);
	return found.join(' | ');
}

/** The declarations of a built style sheet that one of the oldest browsers drops with nothing in their place. */
function dropped(css: string): string[] {
	const root = postcss([smallText(), iconGrowth(), legacyStyles()]).process(css, {
		from: undefined
	}).root;

	/** What stands under `@supports not (…)`: in the rule itself, or in a rule for the same elements. */
	const instead: { condition: string; prop: string; within: Container; rule: Container }[] = [];
	root.walkAtRules('supports', (at) => {
		if (!isNot(at)) return;
		at.walkDecls(({ prop, parent }) => {
			const within = at.parent as Container;
			instead.push({ condition: at.params, prop, within, rule: parent as Container });
		});
	});
	const sameElements = (rule: Container | undefined, other: Container) =>
		rule?.type === 'rule' &&
		other.type === 'rule' &&
		around(rule) === around(other) &&
		(rule as Rule).selectors.every((one) => (other as Rule).selectors.includes(one));
	const answers = ({ parent }: Declaration) =>
		instead.filter(({ within, rule }) => within === parent || sameElements(parent, rule));

	const found: string[] = [];
	root.walkDecls((declaration) => {
		const { prop, value } = declaration;
		let place: Container | undefined = declaration.parent as Container;
		for (; place && place.type !== 'root'; place = place.parent as Container) {
			if (place.type !== 'atrule') continue;
			const { name, params } = place as AtRule;
			// Descriptors, and what none of these browsers reads.
			if (name === 'font-face' || name === 'property') return;
			if (name === 'supports' && !isNot(place) && MET_BY_NONE.test(params) && !/ or /.test(params))
				return;
		}
		const line = `${prop}: ${value.replaceAll(/\s+/g, ' ')}`;
		const unknown = unitsOf(value).filter((unit) => !KNOWN_UNITS.has(unit));
		if (unknown.length > 0) {
			const ranks = answers(declaration)
				.filter((other) => other.prop === prop)
				.flatMap(({ condition }) => unitsOf(condition).map(rank));
			if (unknown.some((unit) => rank(unit) < 0 || !ranks.some((r) => r >= rank(unit))))
				found.push(line);
		}
		// Chrome 91 knows the property, but not `auto` in it.
		if (prop === 'contain-intrinsic-size' && /\bauto\b/.test(value)) found.push(line);
		// Only the prefixed one is known, and it is written by hand.
		if (prop === 'line-clamp') {
			const prefixed = declaration.parent?.some(
				(node) => node.type === 'decl' && node.prop === '-webkit-line-clamp'
			);
			if (!prefixed) found.push(line);
			return;
		}
		if (/^-/.test(prop) || KNOWN_PROPERTIES.has(prop) || PREFIXED.test(prop)) return;
		if (DONE_WITHOUT.some(([names]) => names.test(prop))) return;
		const turned = /^(translate|rotate|scale)$/.test(prop);
		const answered = answers(declaration).some(
			(other) => other.condition.includes(prop) || (turned && other.prop === 'transform')
		);
		if (!answered) found.push(line);
	});
	return found;
}

describe('the oldest browsers', () => {
	it('are the ones the known properties were measured for', () => {
		const { targets } = JSON.parse(
			readFileSync(`${web}apps/consumer/browser-support.json`, 'utf8')
		) as { targets: string[] };
		expect(targets).toEqual(MEASURED_FOR);
	});

	it('are found out where they drop a unit or a property', () => {
		for (const [css, lost] of [
			// A line height the rule does not give, a unit nobody has a value for, a new property.
			['.a { min-height: 1lh }', 'min-height: 1lh'],
			['.a { height: calc(var(--n) * 2rlh) }', 'height: calc(var(--n) * 2rlh)'],
			['.a { width: 4ic; color: red }', 'width: 4ic'],
			['.a { reading-flow: grid-rows }', 'reading-flow: grid-rows'],
			['@media (min-width: 1px) { .a { interactivity: inert } }', 'interactivity: inert'],
			// An earlier value in the rule is lost with a var(), and the minifier may take it for a repeat.
			['.a { height: 1em; height: calc(var(--n) * 1lh) }', 'height: calc(var(--n) * 1lh)'],
			// A value for other browsers, for another property, or for another place.
			['.a { height: 1lh; @supports not (height: 1dvh) { height: 1em } }', 'height: 1lh'],
			['.a { height: 1lh; @supports not (height: 1lh) { width: 1em } }', 'height: 1lh'],
			['.a { height: 1lh } @supports not (height: 1lh) { .b { height: 1em } }', 'height: 1lh'],
			[
				'@media print { .a { height: 1lh } } @supports not (height: 1lh) { .a { height: 1em } }',
				'height: 1lh'
			],
			// A block that some or all of them read.
			['@supports (-webkit-touch-callout: none) { .a { height: 1lh } }', 'height: 1lh'],
			['@supports (-moz-appearance: none) { .a { height: 1lh } }', 'height: 1lh'],
			['@supports (text-box: normal) or (display: grid) { .a { height: 1lh } }', 'height: 1lh'],
			// Known by name alone.
			['.a { contain-intrinsic-size: auto 60px }', 'contain-intrinsic-size: auto 60px'],
			['.a { line-clamp: 2 }', 'line-clamp: 2']
		])
			expect(dropped(css), css).toEqual([lost]);
	});

	it('are not where the build or the style sheet gives them a value', () => {
		for (const css of [
			'.a { font: var(--type-body); min-height: calc(var(--n) * 1lh + 20px) }',
			'.a { height: 1lh } @supports not (height: 1lh) { .a { height: 1.38em } }',
			'.a { height: 50dvh; width: min(10cqi, 5dvh); translate: 0 1px; scale: 2 }',
			'.a { contain-intrinsic-block-size: auto 60px }',
			'.a { -webkit-line-clamp: 2; line-clamp: 2 }',
			'@supports (position-area: top) { .a { height: 1lh; reading-flow: normal } }',
			".a { user-select: none; text-wrap: balance; content: '1lh'; background: url(1lh.png) #12ab34 }",
			"@font-face { font-family: 'x'; size-adjust: 90% }"
		])
			expect(dropped(css), css).toEqual([]);
	});

	it('get a value for every style of the web apps', () => {
		const sheets = globSync(['apps/*/src/**/*.{svelte,css}', 'packages/*/src/**/*.css'], {
			cwd: web
		});
		expect(sheets.length).toBeGreaterThan(200);
		const found = sheets.flatMap((path) => {
			const text = readFileSync(web + path, 'utf8');
			const css = path.endsWith('.css') ? text : /^<style[^>]*>([^]*)^<\/style>/m.exec(text)?.[1];
			return dropped(css ?? '').map((line) => `${path} ${line}`);
		});
		expect(found).toEqual([]);
	});

	it('are not asked for a newer unit by a script or on an element, which the build does not read', () => {
		const files = globSync('apps/*/src/**/*.{svelte,ts}', { cwd: web }).filter(
			(path) => !/\.test\.ts$|[\\/]paraglide[\\/]/.test(path)
		);
		const found = files.flatMap((path) => {
			const text = readFileSync(web + path, 'utf8')
				.replace(/^<style[^>]*>[^]*^<\/style>/m, '')
				.replaceAll(/<!--[^]*?-->|\/\*[^]*?\*\/|(?<!:)\/\/.*|CSS\.supports\([^)]*\)/g, '');
			return [...text.matchAll(/[\d}](r?lh|cq(w|h|i|b|min|max)|[dls]v(h|w|i|b|min|max))\b.*/g)].map(
				([line]) => `${path} ${line}`
			);
		});
		expect(files.length).toBeGreaterThan(200);
		expect(found).toEqual([]);
	});
});
