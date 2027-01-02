import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { styles } from '#lib/testing/styles.ts';

const css = (component: string) => {
	const source = readFileSync(new URL(`../${component}`, import.meta.url), 'utf8');
	return source
		.slice(source.indexOf('<style>'))
		.replaceAll(/\/\*[^]*?\*\//g, '')
		.replaceAll(/\s+/g, ' ');
};
/** The rules for a page zoomed to 300%, 130 px wide on an iPhone: nothing changes on a wider one. */
const narrow = (component: string) => css(component).split('@media (width < 200px)')[1];

it('the actions of a question are no wider than its dialog', () => {
	const rules = narrow('ui/ConfirmDialog.svelte');
	expect(rules).toMatch(/\.buttons \{ min-inline-size: 0;/);
	// "prenotazione" is 88 px: the dialog, its margins and its padding, less the button's own.
	const [, aside] = /margin-inline: -(\d+)px;/.exec(rules)!;
	const [, own] = /:not\(\.icon-only\)\) \{ padding-inline: (\d+)px;/.exec(rules)!;
	expect(130 - 16 - 24 + 2 * Number(aside) - 2 * Number(own)).toBeGreaterThanOrEqual(88);
	// "appuntamento" is 99 px and fits no button there.
	expect(narrow('ui/Button.svelte')).toMatch(
		/\.text \{[^}]* hyphens: auto; overflow-wrap: anywhere;/
	);
});

/* The course page translated, 300 px wide: "Syllabussyll" broke in two beside "Espandi tutto". */
it('what stands beside a section’s title goes under it before a word of the title breaks', () => {
	const rules = css('ui/SectionHeader.svelte');
	expect(rules).toMatch(/\.section-header \{[^}]* flex-wrap: wrap;/);
	expect(rules).toMatch(
		/ \.titles \{ display: flex; flex-direction: column; flex: 1 1 auto;[^}]* inline-size: min-content;/
	);
	expect(rules).toMatch(/html\[data-large-text\]\) \.titles \{ inline-size: auto; \}/);
});

/* Firefox on Android 10, text twice as large: "appuntamento" had no room beside the icon. */
it('in a narrow page of large text a button puts a label too long for one line under its icon', () => {
	expect(css('ui/Button.svelte')).toMatch(
		/@media \(200px <= width < 360px\) \{ :global\(html\[data-large-text\]\) \.btn:not\(\.icon-only\) \{ flex-wrap: wrap; gap: 4px 6px; padding-inline: 6px; \} \}/
	);
});

/*
 * Firefox on Android 10, text twice as large: enlarged for a password field, the page shows 160 px of
 * its 320, and "password" broke in two on the button that changes it.
 */
it('in a dialog Firefox shows a narrow part of, no word breaks on a button', () => {
	const button = css('ui/Button.svelte');
	const dialog = css('ui/Dialog.svelte');
	const px = (from: string, pattern: RegExp) => Number(pattern.exec(from)![1]);
	const [, rules] = /dialog\[data-narrow\]\) \.btn:not\(\.icon-only\) \{([^}]*)\}/.exec(button)!;
	const aside = px(rules, /--fits: calc\(\(var\(--visible-width\) - (\d+)px\)/);
	const letters = px(rules, /--fits: calc\([^;]* \/ ([\d.]+)\);/);
	const largest = px(rules, /font-size: min\(([\d.]+)rem, var\(--fits\)\);/);
	const padding = px(rules, /padding-inline: (\d+)px;/);
	const margins = px(
		dialog,
		/\[data-narrow\]\) \{ inline-size: min\(var\(--visible-width\) - (\d+)px/
	);
	const own = px(
		dialog,
		/\[data-narrow\]\) :is\(\.head, \.body, \.foot\) \{ padding-inline: (\d+)px;/
	);
	// "appuntamento", the widest word on a button: 99 px at 14.
	const word = 99 / 14;
	for (const seen of [130, 160, 200, 259])
		for (const rem of [16, 32]) {
			const size = Math.min(largest * rem, (seen - aside) / letters);
			expect(word * size).toBeLessThanOrEqual(seen - margins - 2 * own - 2 * padding);
		}
	expect(button).toMatch(
		/dialog\[data-narrow\]\) \.btn\.sm:not\(\.icon-only\) \{ font-size: min\(0\.8125rem, var\(--fits\)\);/
	);
});

/* Firefox on Android 10: "29:46" stood out of its pill, up to the edge of the screen. */
it('the time of a quiz keeps its width in the bar, and the title gives way', () => {
	expect(css('features/quiz/components/Timer.svelte')).toMatch(/\.timer \{[^}]*flex: none;/);
	expect(css('features/quiz/components/AttemptBar.svelte')).toMatch(
		/\.titles \{[^}]*flex: 1 1 auto; min-inline-size: 0;/
	);
});

/*
 * Chrome on an Android tablet, 960 px wide with text of 1.3: a word of 39 letters made a table of 832 px
 * 937 px wide, and its amounts stood past the edge of the screen.
 */
it('a long word breaks in a table before it pushes the amounts off the page', () => {
	const table = css('ui/DataTable.svelte');
	expect(table).toMatch(/ td \{ white-space: nowrap; \}/);
	expect(table).toMatch(
		/\.title\.wrap, \.title:not\(\.wrap\) ~ \.wrap \{ overflow-wrap: anywhere; \}/
	);
});

it('a menu fits the page, and keeps its 220 px where there is room', () => {
	const [, least, beside] =
		/min-inline-size: min\((\d+)px, calc\(var\(--room-wide, 100vw\) - (\d+)px\)\);/.exec(
			css('ui/Popover.svelte')
		)!;
	const width = (page: number) => Math.min(Number(least), page - Number(beside));
	expect([130, 195, 260, 390].map(width)).toEqual([114, 179, 220, 220]);
});

it('what a sheet lists takes its width from the sheet, not from its longest word', () => {
	expect(narrow('shell/AccountMenu.svelte')).toMatch(
		/\.menu \{ grid-template-columns: minmax\(0, 1fr\);/
	);
	const event = narrow('features/calendar/components/EventDetail.svelte');
	expect(event).toMatch(/\.detail, \.rows \{ grid-template-columns: minmax\(0, 1fr\);/);
	expect(event).toMatch(/\.row, \.link \{ flex-wrap: wrap;/);
	expect(event).toMatch(/\.link \.text \{ flex: 1 1 100%;/);
});

it('the cards of the releases are as wide as the page, not as their words', () => {
	expect(css('features/settings/components/about/ReleasesPage.svelte')).toMatch(
		/\.list \{[^}]*grid-template-columns: minmax\(0, 1fr\);/
	);
	expect(css('features/settings/components/about/ReleaseNotes.svelte')).toMatch(
		/\.notes \{[^}]*overflow-wrap: anywhere;/
	);
});

it('the captions of the calendar’s views are 11px on a phone 300 px wide with larger text', () => {
	const [, vw, room, letters] =
		/:global\(html\[data-large-text\]\) \.captioned \.caption \{ font-size: min\(0\.6875rem, max\(11px, ([\d.]+)vw\), calc\(\(100vw - (\d+)px\) \/ ([\d.]+)\)\);/.exec(
			css('ui/SegmentedControl.svelte')
		)!;
	const size = (width: number) =>
		Math.min(
			11 * 1.0667,
			Math.max(11, (width * Number(vw)) / 100),
			(width - Number(room)) / Number(letters)
		);
	expect(size(300)).toBeGreaterThanOrEqual(11);
	// "Settimana", 6.5 times as wide, still stands whole in its third of a page zoomed far in.
	expect(size(200)).toBeLessThan(8);
});

it('the title of the deadlines’ card stays whole in enlarged text, on the smallest phones too', () => {
	const rules = css('features/services/components/DeadlinesCard.svelte');
	expect(rules).toMatch(
		/@media \(width < 600px\) \{ :global\(html\[data-large-text\]\) \.go \{ display: none; \} \}/
	);
	expect(rules).toMatch(/@media \(width < 340px\) \{ \.go \{ display: none; \} \}/);
	expect(rules).toMatch(/\.banner \.head \{ flex-wrap: wrap;/);
	// "Scadenze" is 5.3rem: beside the tile there is that much, or the text goes under it.
	const [, least] = /\.banner \.text \{ flex-basis: ([\d.]+)rem;/.exec(rules)!;
	expect(Number(least)).toBeGreaterThan(5.3);
	const [, gap] = /\.card \{[^}]*gap: (\d+)px; padding: 16px 16px 16px 14px;/.exec(rules)!;
	const [, tile] = /\.tile \{[^}]*inline-size: (\d+)px;/.exec(rules)!;
	for (const [page, rem] of [
		[320, 31],
		[320, 38],
		[390, 47]
	]) {
		const card = page - 32 - 30;
		const beside = card - Number(tile) - Number(gap);
		const room = beside >= Number(least) * rem ? beside : card;
		expect(room).toBeGreaterThanOrEqual(5.3 * rem);
	}
});

/*
 * A page zoomed to 200% is 195 px wide. What may not wrap there (a label, a button, a row of bars) made
 * the page wider than its window.
 */
it.each([
	[
		'ui/Button.svelte',
		320,
		/\.btn:not\(\.icon-only\) \{[^}]*max-inline-size: 100%;[^}]*white-space: normal;/
	],
	['ui/Badge.svelte', 320, /\.badge \{[^}]*max-inline-size: 100%;[^}]*white-space: normal;/],
	['ui/StatusChip.svelte', 320, /\.status \{[^}]*max-inline-size: 100%;[^}]*white-space: normal;/],
	[
		'shell/OfflineBand.svelte',
		187,
		/\.anchor \{ padding-inline: 4px; \} \.band \{ padding-inline: 8px; \}/
	],
	['features/exams/components/CallDetail.svelte', 320, /\.when \{ flex-wrap: wrap; \}/],
	[
		'features/results/components/PendingCard.svelte',
		260,
		/\.card \{ grid-template-columns: minmax\(0, 1fr\);/
	],
	['features/settings/components/Colophon.svelte', 320, /\.part \{ white-space: normal; \}/],
	[
		'features/library/components/LoginPage.svelte',
		320,
		/\.outcome \{[^}]*overflow-wrap: anywhere;/
	],
	['features/quiz/components/ClozeAnswer.svelte', 320, /\.marked\) \{ flex-wrap: wrap;/],
	[
		'features/calendar/components/FollowProgramme.svelte',
		320,
		/\.filters \{ grid-template-columns: minmax\(0, 1fr\); \}/
	]
] as const)('in a zoomed page %s fits its card', (component, width, rule) => {
	const at = css(component).split(`@media (width < ${width}px) {`);
	expect(at.length).toBeGreaterThan(1);
	expect(at.slice(1).some((block) => rule.test(block))).toBe(true);
});

it('a badge in a row is never narrower than its longest word', () => {
	for (const component of ['ui/Badge.svelte', 'ui/StatusChip.svelte']) {
		const narrow = css(component).split('@media (width < 320px) {')[1];
		expect(narrow).toContain('overflow-wrap: break-word;');
		expect(narrow).not.toMatch(/min-inline-size: 0|overflow-wrap: anywhere/);
	}
});

it('how many videos were watched goes under the title of the list where a line does not hold both', () => {
	expect(css('features/course/components/video/Playlist.svelte')).toMatch(
		/ \.head \{ display: flex; flex-wrap: wrap;/
	);
});

it('a page zoomed to 200% gives a figure its own row, and an amount a line under its date', () => {
	const profile = css('features/profile/components/ProfileHome.svelte');
	// "27,13" and its label need more than half of the 163 px there.
	for (const query of [
		'@container board (width < 16rem)',
		'@supports not (container-type: inline-size) { @media (width < 288px)'
	])
		expect(profile).toContain(`${query} { .tiles { grid-template-columns: minmax(0, 1fr); }`);
	expect(css('features/payments/components/InvoiceTicket.svelte')).toMatch(
		/@media \(width < 320px\) \{ \.top, \.bottom \{ flex-wrap: wrap;/
	);
	// "Pane e Prodotti da forno" scrolls into sight in its own strip rather than widen the page.
	expect(
		styles('features/mensa/components/DishCourses.svelte', '.course-filter', 195)['overflow-x']
	).toBe('auto');
});

/*
 * Beside an icon, a stamp or a choice the words of a page 195 px wide stood a letter to a line: they
 * have a row of their own there, and from 320 px the design's places.
 */
it.each([
	['features/payments/components/Receipt.svelte', '.head', { 'flex-wrap': 'wrap' }],
	[
		'features/payments/components/Receipt.svelte',
		'.item',
		{ 'grid-template-columns': 'minmax(0, 1fr)' }
	],
	['features/settings/components/legal/LicencesPage.svelte', '.titles', { 'flex-basis': '8rem' }],
	[
		'features/settings/components/legal/PrivacyPage.svelte',
		'.topic',
		{ 'grid-template-columns': 'minmax(0, 1fr)' }
	],
	['features/exams/components/Ticket.svelte', '.top', { 'flex-wrap': 'wrap' }],
	['features/appointments/components/Pass.svelte', '.top', { 'flex-wrap': 'wrap' }],
	['features/attendance/components/CourseDetail.svelte', '.compact-text', { flex: '1 1 8rem' }],
	['features/quiz/components/ReviewPage.svelte', '.figure', { 'flex-wrap': 'wrap' }],
	['features/quiz/components/ChoiceAnswer.svelte', '.label', { 'grid-area': '2 / 1 / 3 / -1' }],
	['features/assignment/components/FileList.svelte', '.text', { 'grid-area': '2 / 1 / 3 / -1' }],
	['features/assignment/components/DraftFiles.svelte', '.text', { 'grid-area': '2 / 1 / 3 / -1' }],
	[
		'features/course/components/content/FolderFiles.svelte',
		'.text',
		{ 'grid-area': '2 / 1 / 3 / -1' }
	]
])('in a zoomed page the words of %s %s have room', (component, name, rule) => {
	expect(styles(component, name, 195)).toMatchObject(rule);
	expect(styles(component, name, 320)).not.toMatchObject(rule);
});

it.each([
	'features/course/components/ContinueWatching.svelte',
	'features/library/components/HomeCards.svelte'
])('a name longer than a line breaks in the card of %s', (component) => {
	expect(styles(component, '.text', 360)['grid-template-columns']).toBe('minmax(0, 1fr)');
});

/* Words and buttons share one edge on any phone; the tile stands beside them only with more place. */
it('the card to declare an ISEE is one column on phones', () => {
	const card = 'features/payments/components/DeclareCard.svelte';
	for (const width of [195, 320, 390]) {
		expect(styles(card, '.declare', width)['grid-template-columns']).toBe('minmax(0, 1fr)');
		expect(styles(card, '.seal', width).display).toBe('none');
	}
});

/* The cards have no width of their own: centred, they were none wide and not to be seen. */
it('what stands in for the canteen menu is as wide as the menu, and as high as the window', () => {
	expect(css('features/mensa/components/MensaPage.svelte')).toContain(
		'@container page (width < 740px) { .menu-column > .loading { align-content: start; min-block-size: 100vh; } '
	);
});

/* On a day without a menu it came up from below, and a menu that arrived pushed it down. */
it('nothing stands under the canteen menu in one column', () => {
	const page = readFileSync(
		new URL('../features/mensa/components/MensaPage.svelte', import.meta.url),
		'utf8'
	);
	const markup = page.slice(page.indexOf('</script>'));
	expect(markup).toMatch(/\{#if !isNarrow\}\s*<aside class="side-column">/);
	expect(markup.match(/<aside/g)).toHaveLength(1);
});

/* The days came while the cards still stood for their shortest time, and pushed them 190 px down. */
it('the canteen shows its days, its meals and its menu at once', () => {
	const page = readFileSync(
		new URL('../features/mensa/components/MensaPage.svelte', import.meta.url),
		'utf8'
	);
	const markup = page.slice(page.indexOf('</script>'));
	expect(page).toContain('scheduleReady = $derived(!!schedule.data && !scheduleGate.visible)');
	expect(markup).toContain('{#if scheduleReady && dates.length}');
	expect(markup).toContain('{:else if !scheduleReady}');
	expect(markup.match(/schedule\.data/g)).toEqual(['schedule.data']); // the error's own condition
});

/* A list row gives its words a line of their own there (narrowWindow.test.ts). */
it.each(['files/FilesPage', 'language/LanguagePage'])('the rows of %s are list rows', (page) => {
	const source = readFileSync(
		new URL(`../features/settings/components/${page}.svelte`, import.meta.url),
		'utf8'
	);
	expect(source).toContain('<ListRow');
	/* The notes under the rows are a list of their own. */
	expect(source.replace(/\{#snippet note\(\)\}.*?\{\/snippet\}/s, '')).not.toMatch(
		/<li\b[^>]*class=/
	);
});

/* "frequentate" lost a letter there, or ran into the words beside it. */
it('in a zoomed page each figure of an attendance has its own row', () => {
	const columns = (width: number) =>
		styles('features/attendance/components/CourseDetail.svelte', '.stats', width)[
			'grid-template-columns'
		];
	expect(columns(195)).toBe('minmax(0, 1fr)');
	expect(columns(320)).toBe('repeat(2, minmax(0, 1fr))');
});

it.each([
	['features/profile/components/CourseDetail.svelte', '.outcome', '.when'],
	['features/library/components/ZoneStep.svelte', '.zone', '.text'],
	['features/appointments/components/MonthCalendar.svelte', '.switcher', '.title'],
	['features/library/components/MonthPicker.svelte', '.switcher', '.title']
])(
	'in a zoomed page the words in the row of %s %s have a line of their own',
	(page, row, words) => {
		const least = (width: number) => {
			const { flex = '', 'flex-basis': basis = flex.split(' ')[2] } = styles(page, words, width);
			return basis;
		};
		expect(styles(page, row, 195)).toMatchObject({ display: 'flex', 'flex-wrap': 'wrap' });
		// 195 px less the page's edges and the card's leave about 130.
		expect(['100%', '8rem']).toContain(least(195));
		// A word wider than the line breaks instead of leaving the card ("settembre" at 130 px).
		expect(styles(page, words, 130)['min-inline-size']).toBe('0');
		expect(styles(page, row, 320)['flex-wrap']).toBeUndefined();
		expect(least(320)).toBeUndefined();
	}
);

it('two buttons of a decision stand one above the other where a word fits neither', () => {
	const at = (width: number) =>
		styles('features/results/components/DecisionCard.svelte', '.actions', width);
	expect(at(319)['grid-template-columns']).toContain('auto-fit');
	expect(at(320)['grid-template-columns']).not.toContain('auto-fit');
});

/* Beside each other an assignment's buttons had one letter to a line, 206 px high. */
it('the bar at a page’s foot puts its words over its buttons, and those under each other, where they do not fit', () => {
	const bar = (part: string, width = 195) => styles('ui/ActionBar.svelte', part, width);
	expect(bar('.row')).toMatchObject({ display: 'flex', 'flex-wrap': 'wrap' });
	expect(bar('.state')).toMatchObject({ flex: '999 1 6.5rem', 'min-inline-size': '0' });
	expect(bar('.actions')).toMatchObject({
		'flex-wrap': 'wrap',
		flex: '1 0 auto',
		'max-inline-size': '100%'
	});
	expect(bar('.actions > :global(.btn)')).toMatchObject({
		flex: '1 1 auto',
		'max-inline-size': '100%'
	});
});

it('an area of the catalog has its longest word whole on the narrowest phone', () => {
	const tile = (width: number) =>
		styles('features/elearning/components/catalog/AreaTile.svelte', '.tile', width);
	// Two tiles beside each other, 10 px between them and 16 px at the sides of the page.
	expect((320 - 42) / 2 - 2 * parseFloat(tile(320)['padding-inline'])).toBeGreaterThan(115.2);
	expect(tile(340)).toMatchObject({ padding: '44px 14px 14px' });
	expect(tile(340)).not.toHaveProperty('padding-inline');
	expect((340 - 42) / 2 - 2 * 14).toBeGreaterThan(115.2);
	// Enlarged, with 16 px at the sides of the tile and, twice as large, one column of them.
	const large = (part: string) =>
		styles('features/elearning/components/catalog/AreaTile.svelte', part, 320, true);
	expect(large('.name')['font-size']).toBe('0.9375rem');
	expect(css('features/elearning/components/catalog/AreaTile.svelte')).toContain(
		'@supports (inline-size: 1cqi) { :global(html[data-large-text]) .name { font-size: clamp(0.9375rem, (100cqi - 32px) / 7.8, 1.125rem); } }'
	);
	expect(7.8).toBeGreaterThan(115.2 / 15);
	expect(large('.label')['padding-inline-end']).toBe('0');
	expect(320 - 32 - 32).toBeGreaterThan(2 * 115.2);
	expect(css('features/elearning/components/catalog/CatalogView.svelte')).toContain(
		'html[data-large-text]) .tiles { --least: max(7.25rem + 32px, (100% - 42px) / 4 - 1px); grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--least)), 1fr)); }'
	);
	expect(7.25 * 16).toBeGreaterThan(115.2);
	// Broken by its syllables, also to fill a line, only in a tile too narrow for it.
	expect(css('features/elearning/components/catalog/AreaTile.svelte')).toContain(
		'@container area-tile (width < 136px) { .name { hyphens: auto;'
	);
});

it('a fact goes under its icon in a narrow card, where container queries are unknown too', () => {
	const facts = css('ui/Facts.svelte');
	for (const query of [
		'@container (width < 200px)',
		'@supports not (container-type: inline-size) { @media (width < 260px)'
	])
		expect(facts).toContain(
			`${query} { .fact.with-icon { grid-template-columns: minmax(0, 1fr); grid-template-areas: 'icon' 'label' 'value';`
		);
});

it('a long word widens no page: a release keeps its name whole, a building breaks', () => {
	// The smallest width of a flex item is its columns' too, which a zoomed page lets go to nothing.
	expect(css('features/settings/components/about/ReleaseCard.svelte')).toMatch(
		/\.titles \{ display: grid; grid-auto-columns: auto;/
	);
	expect(css('features/library/components/LibraryCard.svelte')).toMatch(
		/\.place > span \{ min-inline-size: 0; overflow-wrap: anywhere;/
	);
	// Its name and its building share a column, at every width: an upright iPad's cards are 310 px.
	expect(styles('features/library/components/LibraryCard.svelte', '.text', 810)).toMatchObject({
		display: 'grid',
		'grid-template-columns': 'minmax(0, 1fr)'
	});
	// "Sistema", "Chiaro" and "Scuro" stand three to a row.
	expect(styles('features/settings/components/ChoiceCard.svelte', '.text', 319)).toMatchObject({
		'grid-auto-columns': 'auto'
	});
});

/* Safari 15.5 at 300%: two cards kept their columns, and "Disattivato" made the page 157 px wide in 125. */
it('the choices of a zoomed page stand under each other, where container queries are unknown too', () => {
	const group = css('features/settings/components/ChoiceGroup.svelte');
	const two = '.cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }';
	const under = '.cards { grid-template-columns: minmax(0, 150px); }';
	expect(group).toContain(
		`@container page (width < 260px) { ${two} } @container page (width < 236px) { ${under} }`
	);
	expect(group).toContain(
		`@media (width < 292px) { ${two} } @media (width < 268px) { ${under} } }`
	);
	const card = css('features/settings/components/ChoiceCard.svelte');
	expect(card).toContain(
		'@media (width < 292px) { :global(html[data-large-text]) .label { font-size: min(0.875rem, 15vw, 18px); } }'
	);
});

/* Three cards to a row of 320 px are 95 px wide: enlarged, "Sistema" ran into the card beside it. */
it('an enlarged name stays on its card, where container queries are unknown too', () => {
	const card = css('features/settings/components/ChoiceCard.svelte');
	const large = ':global(html[data-large-text])';
	const under = `${large} .caption { flex-direction: column; gap: 4px; } ${large} .label { font-size: min(0.875rem,`;
	expect(card).toContain(`@container (width < 9rem) { ${under} 15cqi); }`);
	expect(card).toContain(
		`@supports not (container-type: inline-size) { @media (width < 600px) { ${under} calc(((100vw - 36px) / var(--columns) - 12px) * 0.15)); }`
	);
	// How many share a row comes from the group.
	const group = readFileSync(
		new URL('../features/settings/components/ChoiceGroup.svelte', import.meta.url),
		'utf8'
	);
	expect(group).toContain('style:--columns={columns}');
	// The second line goes where a card, 6 px in on each side, has less than 160 px for it.
	const rules = css('features/settings/components/ChoiceGroup.svelte');
	expect(card).toContain('@container (width < 160px) { .description { display: none; } }');
	const alone = ':global(.card .description) { display: none; }';
	expect(rules).toContain(
		`@supports not (container-type: inline-size) { @media (width < 552px) { .three ${alone} } @media (width < 372px) { .cards ${alone} }`
	);
	const inside = (page: number, columns: number) =>
		(page - 32 + 12 - 8 * (columns - 1)) / columns - 12;
	expect(inside(552, 3)).toBeGreaterThanOrEqual(160);
	expect(inside(372, 2)).toBeGreaterThanOrEqual(160);
});

it('"Programmazione" stands whole in a row between its icon, its grade and its arrow', () => {
	const row = css('ui/ListRow.svelte');
	const narrow = '.inner { --cell-gap: 8px; }';
	expect(row).toContain(`@container (width < 288px) { ${narrow} }`);
	// Where a browser knows no container queries the window decides, scrollbar and all.
	expect(row).toMatch(
		/@supports not \(container-type: inline-size\) \{ @media \(width < 336px\) \{ \.inner \{ --cell-gap: 8px; \} \}/
	);
	// A 320 px window's row beside a scrollbar is 273 px; icon, grade and arrow each bring a gap.
	const name = (gap: number) => 273 - 2 * 16 - 44 - 27 - 18 + 4 - 3 * gap;
	expect(name(12)).toBeLessThan(121);
	expect(name(8)).toBeGreaterThanOrEqual(121);
});

it("a library's picture has no part in its card's height, which its box's shape gives", () => {
	const at = (name: string) => styles('features/library/components/LibraryCard.svelte', name, 1024);
	expect(at('.photo')).toMatchObject({ position: 'relative', 'aspect-ratio': '2 / 1' });
	for (const picture of ['img', '.placeholder'])
		expect(at(picture)).toMatchObject({ position: 'absolute', inset: '0' });
});

it('in a page Firefox enlarged, a dialog has the room of one in a page as narrow', () => {
	const source = readFileSync(new URL('./Dialog.svelte', import.meta.url), 'utf8');
	const rules = css('ui/Dialog.svelte');
	const page =
		/@media \(width < (\d+)px\) \{ \.dialog:not\(:global\(\[data-zoomed\]\)\) \{ inline-size: min\(100% - (\d+)px, var\(--w\)\); \} \.head, \.body, \.foot \{ padding-inline: (\d+)px;/.exec(
			rules
		)!;
	const [, least, margins, padding] = page.map(Number);
	expect(source).toContain(`const NARROW = ${least};`);
	const enlarged = rules.slice(rules.indexOf('.dialog:global([data-narrow]) {'));
	expect(enlarged).toContain(`inline-size: min(var(--visible-width) - ${margins}px, var(--w));`);
	expect(enlarged).toContain(`:is(.head, .body, .foot) { padding-inline: ${padding}px;`);
	// After the rules it replaces, which weigh as much.
	expect(rules.indexOf('.dialog:global([data-narrow]) {')).toBeGreaterThan(
		rules.indexOf('.dialog:global([data-zoomed]) {')
	);
	// "Annulla" at 200% is 102 px of the 208 a Pixel 2 shows then; a button keeps 16 px beside its word.
	expect(208 - margins! - 2 * padding! - 2 * 16).toBeGreaterThanOrEqual(102);
});

/* "Inquadra" at 200% is 118 px of the 211 a small phone shows then: beside its icon it had 107. */
it('in a page Firefox enlarged, a button of a dialog puts its icon over a label too long beside it', () => {
	expect(css('ui/Button.svelte')).toContain(
		':global(dialog[data-narrow]) .btn:not(.icon-only) { flex-wrap: wrap; gap: 4px 6px;'
	);
});

/* Beside the titles and the clock at 1024 px and 200%, "Salvataggio non riuscito" lost its end. */
it('says a failed save in short words in the bar of an enlarged quiz on a small computer', () => {
	const rules = css('features/quiz/components/SaveStatus.svelte');
	const small = rules.slice(rules.indexOf('@media (1024px <= width < 1280px) {'));
	expect(small).toContain(':global(html[data-large-text]) .long { position: absolute;');
	expect(small).toContain(':global(html[data-large-text]) .short { display: inline; }');
	expect(rules.indexOf(small)).toBeGreaterThan(rules.indexOf('@media (width >= 1024px) {'));
});

/*
 * Firefox 162, 320 by 433: three swipes over the services moved nothing, and "CoffeecApp" stayed half
 * under "Continua". A box that says `contain` keeps the finger, also with nothing in it to scroll.
 */
it('where a step of the first start scrolls with the page, its list is no box that keeps the finger', () => {
	const rules = css('features/auth/components/OnboardingFlow.svelte');
	const list =
		'.onboarding:not(.is-split) .editorial-step.is-list .copy-stack { overflow: visible; }';
	const low =
		/@media \(height < 640px\) \{ \.onboarding:not\(\.is-split\) \{ block-size: auto;[^@]*/.exec(
			rules
		)![0];
	expect(low).toContain(list);
	expect(rules).toContain(`:global(html[data-large-text]) ${list}`);
});

/* Firefox 115, 320 by 400: a finger scrolled the code by 19 px, and the close button left the window. */
it('the close button of the appointment’s code stays where it is as the code scrolls', () => {
	expect(css('features/appointments/components/QrViewer.svelte')).toMatch(
		/\.close \{ position: fixed;/
	);
});
