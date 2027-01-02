import { readFileSync } from 'node:fs';
import { render } from 'svelte/server';
import { expect, it } from 'vitest';
import type { DeadlinesQuery } from '../deadlines.svelte.ts';
import type { Deadline } from '../deadlines.ts';
import DeadlinesCard from './DeadlinesCard.svelte';

const due = (days: number) =>
	({
		source: 'exam',
		id: `${days}`,
		date: new Date(2026, 9, 27 + days),
		days,
		urgent: days <= 7,
		title: null,
		time: null,
		room: null
	}) as unknown as Deadline;

const lines = (deadlines: Partial<DeadlinesQuery>) => {
	const { body } = render(DeadlinesCard, {
		props: { deadlines: { missing: [], stale: false, ...deadlines } as DeadlinesQuery }
	});
	const text = (html: string) =>
		html
			.replace(/<!--[^]*?-->/g, '')
			.replace(/<[^>]*>/g, '')
			.replace(/&nbsp;/g, ' ')
			.replace(/\s+/g, ' ')
			.trim();
	const [, said = '', room] = body.split(/<span class="line(?!s)/);
	return {
		said: text(`<span class="line${said}`),
		room: room && text(`<span class="line${room.split(/<span class="go/)[0]}`),
		hidden: room && /^[^>]*\broom\b[^>]*aria-hidden="true"/.test(room)
	};
};

it('the place of the summary is kept while the deadlines load, for as many words as will come', () => {
	const loading = lines({ status: 'pending', data: undefined, complete: false });
	expect(loading.said).toBe('Caricamento…');
	expect(loading.hidden).toBe(true);
	const came = lines({ status: 'success', complete: true, data: [due(1), due(2), due(5)] });
	expect(came.room).toBeUndefined();
	const words = (text: string) => text.replace(/\d+/g, '0').replace(/ l’| il /g, ' ');
	expect(words(loading.room!).split(' ').slice(0, 6)).toEqual(
		words(came.said).split(' ').slice(0, 6)
	);
	const rules = readFileSync(new URL('DeadlinesCard.svelte', import.meta.url), 'utf8').replace(
		/\s+/g,
		' '
	);
	expect(rules).toMatch(/\.lines > \.line \{ grid-area: 1 \/ 1;/);
	expect(rules).toMatch(/\.room \{ visibility: hidden;/);
});
