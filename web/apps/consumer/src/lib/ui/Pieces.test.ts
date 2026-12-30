import { readFileSync } from 'node:fs';
import { render } from 'svelte/server';
import { expect, it } from 'vitest';
import { rowParts } from '#lib/testing/rows.ts';
import ListRow from './ListRow.svelte';
import Pieces from './Pieces.svelte';

const html = (parts: string | string[]) => render(Pieces, { props: { parts } }).body;
const row = (props: Record<string, unknown>) =>
	render(ListRow, { props: { title: 'Scritto · parziale', description: '9:00 · U6', ...props } })
		.body;

it('takes a text apart at its dots, and writes one without a dot as it is', () => {
	expect(html('2 PDF · 1 video').match(/class="piece[ "]/g)).toHaveLength(2);
	expect(html('2 PDF · 1 video')).toBe(html(['2 PDF', '1 video']));
	expect(html('2 PDF')).not.toContain('class="piece');
});

it('a row breaks between the facts of its title and description, not where they are cut to one line', () => {
	expect(row({}).match(/class="piece[ "]/g)).toHaveLength(4);
	expect(rowParts(row({}))[0]).toMatchObject({ title: 'Scritto parziale', description: '9:00 U6' });
	expect(row({ dense: true })).not.toContain('class="piece');
});

it('leaves a text in a language of its own to whoever wrote it', () => {
	expect(row({ titleLang: 'it', descriptionLang: 'it' })).not.toContain('class="piece');
});

it('stands as one box in its line, so that Safari cuts none of it by a limit of lines', () => {
	const css = readFileSync(new URL('./Pieces.svelte', import.meta.url), 'utf8');
	const rule = /\.pieces \{([\s\S]*?)\n\t\}/.exec(css)?.[1];
	expect(rule).toContain('display: inline-block;');
	expect(rule).toContain('inline-size: 100%;');
});

it('lets an address break before its @', () => {
	const text = (body: string) => body.replace(/<!--.*?-->/g, '');
	expect(text(html('Account'))).not.toContain('<wbr');
	expect(text(html('m.rossi@campus.unimib.it'))).toMatch(/m\.rossi<wbr\/?>@campus\.unimib\.it/);
	expect(text(html(['Collegato', 'm.rossi@campus.unimib.it']))).toMatch(/m\.rossi<wbr\/?>@campus/);
});
