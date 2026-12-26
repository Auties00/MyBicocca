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

it('a menu fits the page, and keeps its 220 px where there is room', () => {
	const [, least, beside] = /min-inline-size: min\((\d+)px, calc\(100vw - (\d+)px\)\);/.exec(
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
	[
		'features/mensa/components/CatalogView.svelte',
		320,
		/\.course-filter button \{[^}]*max-inline-size: 100%;/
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
	// "Pane e Prodotti da forno" takes two lines rather than more than the page.
	expect(css('features/mensa/components/MensaPage.svelte')).toMatch(
		/\.course-filter button \{[^}]* max-inline-size: 100%;/
	);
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
	[
		'features/payments/components/DeclareCard.svelte',
		'.declare',
		{ 'grid-template-columns': 'minmax(0, 1fr)' }
	],
	['features/settings/components/files/FilesPage.svelte', '.kind', { 'flex-wrap': 'wrap' }],
	['features/settings/components/files/FilesPage.svelte', '.text', { 'flex-basis': '8rem' }],
	['features/settings/components/language/LanguagePage.svelte', '.text', { 'flex-basis': '100%' }],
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
	['features/course/components/ContinueWatching.svelte', '.actions', { 'flex-wrap': 'wrap' }]
])('in a zoomed page the words of %s %s have room', (component, name, rule) => {
	expect(styles(component, name, 195)).toMatchObject(rule);
	expect(styles(component, name, 320)).not.toMatchObject(rule);
});

it('two buttons of a decision stand one above the other where a word fits neither', () => {
	const at = (width: number) =>
		styles('features/results/components/DecisionCard.svelte', '.actions', width);
	expect(at(319)['grid-template-columns']).toContain('auto-fit');
	expect(at(320)['grid-template-columns']).not.toContain('auto-fit');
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
	// "Sistema", "Chiaro" and "Scuro" stand three to a row.
	expect(styles('features/settings/components/ChoiceCard.svelte', '.text', 319)).toMatchObject({
		'grid-auto-columns': 'auto'
	});
});
