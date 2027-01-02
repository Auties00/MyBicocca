import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compile } from 'svelte/compiler';
import { describe, expect, it } from 'vitest';

const sourceOf = (component: string) =>
	readFileSync(fileURLToPath(new URL(`../${component}`, import.meta.url)), 'utf8');

/**
 * The rules of a component that Chrome before 105 and Firefox before 121 keep: those browsers know no
 * :has() and drop every rule that names it. Svelte's own scoping classes are left out.
 */
function keptRules(component: string): { selector: string; body: string }[] {
	const source = sourceOf(component);
	const css =
		compile(source, { filename: component, generate: 'client', dev: false }).css?.code ?? '';
	return [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
		.map(([, selector, body]) => ({
			selector: selector
				.replace(/:where\(\.svelte-\w+\)|\.svelte-\w+/g, '')
				.replace(/\s+/g, ' ')
				.trim(),
			body
		}))
		.filter(({ selector }) => !selector.includes(':has('));
}

/** What the last rule for exactly this selector says of the property. */
const says = (component: string, selector: string, property: string) =>
	keptRules(component)
		.filter((rule) => rule.selector.split(', ').includes(selector))
		.flatMap(({ body }) => [...body.matchAll(new RegExp(`(?:^|[;\\s])${property}:([^;]+)`, 'g'))])
		.at(-1)?.[1]
		.trim();

it('the side navigation is as high as the window, whatever Chrome and Firefox say 100dvh is', () => {
	const height = (selector: string) => says('shell/NavSidebar.svelte', selector, 'block-size');
	// Never higher in any; in Firefox on Android not lower either.
	expect(height('.side')).toBe('min(100dvh, var(--fixed-height, 100dvh))');
	expect(height('html[data-firefox-android] .side')).toBe('var(--fixed-height, 100dvh)');
});

it('a course’s side column ends in the window with a tablet browser’s bar out too', () => {
	const start = says(
		'features/course/components/overview/Overview.svelte',
		'.wide .side',
		'inset-block-start'
	);
	expect(start).toContain('var(--fixed-height, 100vh) - var(--side-h, 0px) - 16px');
});

it('a row of filters takes no finger drawn up or down: it goes to the page, or to the map’s sheet', () => {
	const rows = [
		['features/map/components/Directory.svelte', '.chips'],
		['features/elearning/components/catalog/CatalogView.svelte', '.areas'],
		['features/services/components/DeadlinesPage.svelte', '.filters'],
		['features/calendar/components/CalendarChips.svelte', '.chips'],
		['features/mensa/components/DishCourses.svelte', '.course-filter']
	] as const;
	for (const [component, row] of rows) expect(says(component, row, 'overflow-y')).toBe('hidden');
	// The chips' own touch-action lets the browser pan, which would take the finger from the sheet.
	const inSheet = '.sheet:not(.whole):not(.still) [data-level-head] .chips';
	expect(says('features/map/components/MapSheet.svelte', inSheet, 'touch-action')).toBe('pan-x');
});

describe('in a browser without :has()', () => {
	it('shows a message above the tab bar, not over it', () => {
		const bar = 'html[data-tab-bar]:not([data-bars-unpinned])';
		expect(says('shell/AppShell.svelte', bar, '--toast-offset')).toContain('--tabbar-h');
	});

	it('keeps what floats on a page below the offline notice', () => {
		const offline = '.offline:not(.own-offline-notice)';
		expect(says('shell/AppShell.svelte', offline, '--shell-band')).toContain('--band-h');
	});

	it('starts the page, and what sticks in it, below the offline notice', () => {
		const shell = 'shell/AppShell.svelte';
		expect(says(shell, '.shell', '--shell-inset-top')).toBe(
			'max(var(--bars-top), var(--shell-band))'
		);
		const page = ':not(.own-offline-notice):not(.immersive):not(.fill-viewport)';
		expect(says(shell, `.band-room${page}`, '--shell-content-top')).toContain('--band-room');
		expect(says(shell, `.band-room.tabs${page}`, '--shell-content-top')).toContain('--band-room');
	});

	it('leaves the offline notice out where the page has its own', () => {
		const anchor = '.shell.own-offline-notice .anchor';
		expect(says('shell/OfflineBand.svelte', anchor, 'display')).toBe('none');
	});

	it('stands a list beside its detail below the top bar', () => {
		const list = 'html[data-top-bar-over] .list';
		expect(says('ui/ListDetail.svelte', list, '--list-inset-top')).toBe('var(--shell-inset-top)');
	});

	it('puts a narrow row’s value under its title', () => {
		const row = '.inner.has-meta:not(.meta-end)';
		expect(says('ui/ListRow.svelte', row, 'grid-template-areas')).toContain('leading meta');
	});

	it('fills the link of a row with actions under the pointer and while it is pressed', () => {
		const link = '.has-actions:not(.selected) > .interactive';
		expect(says('ui/ListRow.svelte', `${link}:hover`, 'background')).toBe('var(--state-hover)');
		expect(says('ui/ListRow.svelte', `${link}:active`, 'background')).toBe('var(--state-press)');
	});

	it('shows the button that removes a recent search beside the one chosen with the keyboard', () => {
		const remove = '.removable .active + .remove';
		expect(says('shell/CommandPalette.svelte', remove, 'opacity')).toBe('0.7');
	});

	it('gives the calendar the window’s height, and the shell all of it in a lower window', () => {
		const calendar = 'features/calendar/components/CalendarView.svelte';
		expect(says(calendar, '.calendar', 'block-size')).toBe('calc(100dvh - var(--fill-top, 0px))');
		expect(says(calendar, '.calendar', 'flex')).toBe('none');
		expect(says(calendar, '.compact', 'min-block-size')).toBe('var(--calendar-least)');
		// Neither the page nor the shell's column is lower than it: the side rail sticks to its end.
		expect(says('ui/Page.svelte', '.fill', 'flex')).toBe('none');
		expect(says('shell/AppShell.svelte', '.column', 'block-size')).toBeUndefined();
		expect(says('shell/AppShell.svelte', '.shell.fill .main', 'padding-block-end')).toBe('0');
	});

	it('lets the phone’s calendar fit under the top bar in a small phone’s window', () => {
		const calendar = 'features/calendar/components/CalendarView.svelte';
		const tokens = new URL('../../../../../packages/styles/src/tokens.css', import.meta.url);
		const bar = /--topbar-h: (\d+)px/.exec(readFileSync(fileURLToPath(tokens), 'utf8'))?.[1];
		const least = says(calendar, '.compact', '--calendar-least');
		expect(least).toMatch(/^\d+px$/);
		// A screen of 360 by 640, Firefox 115 on Android 12 with its toolbar and the system's three buttons.
		const fits = Number(bar) + parseInt(least!);
		expect(fits).toBeLessThanOrEqual(400);
		// In a lower one the page scrolls too, and a finger on the hours takes it on.
		const hours = 'features/calendar/components/Timeline.svelte';
		const large = 'html[data-large-text] .narrow .scroller';
		expect(says(hours, large, 'overscroll-behavior-y')).toBe('auto');
		const timeline = sourceOf(hours);
		expect(timeline.replaceAll(/\s+/g, ' ')).toContain(
			`@media (height < ${fits}px) { .narrow .scroller { overscroll-behavior-y: auto; } }`
		);
	});

	it('leaves the hours’ place to the calendar as the days’ head grows', () => {
		const timeline = 'features/calendar/components/Timeline.svelte';
		expect(says(timeline, '.scroller', 'overflow-anchor')).toBe('none');
	});

	it('keeps the calendar shown before signing in within its frame', () => {
		const preview = 'features/auth/components/preview/PreviewAppShell.svelte';
		const page = '.fill .main [data-page-fill]';
		expect(says(preview, page, 'flex')).toBe('1');
		expect(says(preview, page, 'min-block-size')).toBe('0');
	});

	it('takes a header’s empty group of buttons and, on phones, an empty header out of the page', () => {
		const header = 'ui/PageHeader.svelte';
		expect(says(header, '.actions.none', 'display')).toBe('none');
		expect(says(header, '.bare', 'position')).toBe('absolute');
		expect(says(header, '.row.icons', 'flex-wrap')).toBe('nowrap');
	});

	it('keeps a sheet without actions of its own clear of the home indicator', () => {
		const end = says('ui/Overlay.svelte', '.footless .body', 'padding-block-end');
		expect(end).toContain('--sheet-safe-bottom');
	});

	it('gives the browser nothing to scroll round the map’s raised sheet, which would then stand too high', () => {
		const map = 'features/map/components/MapView.svelte';
		expect(says(map, '.view.raised', 'overflow')).toBe('clip');
		// Lowered, it is what a search in the page and a screen reader scroll (sheetScroll.ts).
		expect(says(map, '.view', 'overflow')).toBe('hidden');
	});

	it('runs the map under the bars of a phone', () => {
		const map = ".fill-viewport .main [data-page-fill='viewport']";
		expect(says('shell/AppShell.svelte', map, 'block-size')).toBe('100dvh');
		const bar = '.shell.fill-viewport .compact:not(.unpinned)';
		expect(says('shell/TopBar.svelte', bar, 'margin-block-end')).toContain('--topbar-h');
	});
});

/*
 * Safari 15.5 draws by a :has() rule again when what it asks for comes later, but not by one that asks
 * for something not to be there: the library's buttons stayed away, as if their group were still empty
 * (iPad and iPhone, measured 26 Dec 2026). The component says it with a class instead.
 */
it('asks no style with :has() for what is not there', () => {
	const root = fileURLToPath(new URL('../../../../../', import.meta.url));
	const files = globSync(['apps/consumer/src/**/*.{svelte,css}', 'packages/styles/src/**/*.css'], {
		cwd: root
	});
	expect(files.length).toBeGreaterThan(100);
	const asking = files.filter((file) => {
		const css = readFileSync(`${root}${file}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
		return /:not\(\s*[^(){}]*:has\(/.test(css);
	});
	expect(asking).toEqual([]);
});
