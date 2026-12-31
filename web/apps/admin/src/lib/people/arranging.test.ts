import type { Person } from '@mybicocca/lab-server/protocol';
import { expect, test } from 'vitest';
import { demoMembers } from './demo.ts';
import { placed, sameOrder, stepped } from './arranging.ts';

const people: Person[] = ['ada', 'grace', 'joan'].map((email) => ({ ...demoMembers()[0], email }));
const names = (list: readonly Person[]) => list.map((p) => p.email).join(' ');
const put = (email: string, before: string | null) => names(placed(people, { email, before }));

test('someone goes before another, or last', () => {
	expect(put('joan', 'ada')).toBe('joan ada grace');
	expect(put('ada', 'joan')).toBe('grace ada joan');
	expect(put('ada', null)).toBe('grace joan ada');
	expect(put('ada', 'someone who left')).toBe('grace joan ada');
	expect(put('someone who left', 'ada')).toBe('ada grace joan');
});

test('the keyboard moves one place at a time and stops at the ends', () => {
	const step = (email: string, by: 1 | -1) => {
		const to = stepped(people, email, by);
		return to && names(placed(people, to));
	};
	expect(step('ada', 1)).toBe('grace ada joan');
	expect(step('grace', 1)).toBe('ada joan grace');
	expect(step('joan', -1)).toBe('ada joan grace');
	expect([step('ada', -1), step('joan', 1), step('someone who left', 1)]).toEqual([
		null,
		null,
		null
	]);
});

test('a move that ends where it began is none', () => {
	expect(sameOrder(people, placed(people, { email: 'ada', before: 'grace' }))).toBe(true);
	expect(sameOrder(people, placed(people, { email: 'ada', before: null }))).toBe(false);
});
