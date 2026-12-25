import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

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
