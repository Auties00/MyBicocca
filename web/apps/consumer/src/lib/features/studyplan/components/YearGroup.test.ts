import { render } from 'svelte/server';
import { expect, it } from 'vitest';
import type { LibrettoRow } from '#lib/features/profile/transcript.ts';
import { rowParts } from '#lib/testing/rows.ts';
import YearGroup from './YearGroup.svelte';

const names = ['Fisica', 'Basi di Dati', 'Stage'];
const states = { Fisica: 'passed', 'Basi di Dati': 'attended', Stage: 'planned' } as const;

const rows = rowParts(
	render(YearGroup, {
		props: {
			group: {
				year: 2,
				credits: 24,
				earned: 8,
				courses: names.map((name, id) => ({ id, name, code: `E${id}`, credits: 8, year: 2 }))
			},
			known: true,
			recordOf: (code: string | null) => {
				const id = Number(code?.slice(1));
				const state = states[names[id] as keyof typeof states];
				const grade = state === 'passed' ? { kind: 'numeric', value: 28, cumLaude: false } : null;
				return { id, state, grade } as unknown as LibrettoRow;
			}
		}
	}).body
);

it('a word about an activity stands under its name, a grade at the end of the row', () => {
	expect(rows.map(({ description }) => description)).toEqual(['E0', 'E1 Frequentato', 'E2']);
	expect(rows.map(({ end }) => end.includes('28'))).toEqual([true, false, false]);
	expect(rows.map(({ end }) => end === '')).toEqual([false, true, true]);
});

it('every arrow is the row’s own, so that they stand on one line', () => {
	expect(rows.map(({ arrows }) => arrows)).toEqual([
		{ own: 1, drawn: 0 },
		{ own: 1, drawn: 0 },
		{ own: 1, drawn: 0 }
	]);
});

it('beside its course the plan marks the row, and no row has an arrow', () => {
	const group = {
		year: 1,
		credits: 16,
		earned: 0,
		courses: names
			.slice(0, 2)
			.map((name, id) => ({ id, name, code: `E${id}`, credits: 8, year: 1 }))
	};
	const recordOf = (code: string | null) =>
		({ id: Number(code?.slice(1)), state: 'planned', grade: null }) as unknown as LibrettoRow;
	const { body } = render(YearGroup, {
		props: { group, known: true, recordOf, selected: 1, beside: true }
	});
	expect(rowParts(body).map(({ arrows }) => arrows.own)).toEqual([0, 0]);
	expect([...body.matchAll(/<a [^>]*>/g)].map(([a]) => a.includes('aria-current="page"'))).toEqual([
		false,
		true
	]);
});
