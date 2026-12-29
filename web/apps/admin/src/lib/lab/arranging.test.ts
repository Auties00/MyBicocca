import type { Person, Role } from '@mybicocca/lab-server/protocol';
import { expect, it } from 'vitest';
import { placed, sameOrder, stepped, type Place } from './arranging.ts';

const person = (email: string, role: Role): Person => ({
	email,
	role,
	name: null,
	picture: null,
	logins: [email],
	always: false,
	seenAtMs: 0
});
const people = [
	person('ada', 'editor'),
	person('grace', 'editor'),
	person('joan', 'viewer'),
	person('mary', 'viewer')
];
const show = (list: Person[]) => {
	const names = (role: Role) => list.filter((p) => p.role === role).map((p) => p.email);
	return [names('editor').join(' '), names('viewer').join(' ')];
};
const put = (email: string, role: Role, before: string | null) =>
	show(placed(people, { email, role, before }));

it('moves someone within their group or to the other one', () => {
	expect(put('grace', 'editor', 'ada')).toEqual(['grace ada', 'joan mary']);
	expect(put('ada', 'viewer', 'mary')).toEqual(['grace', 'joan ada mary']);
	expect(put('mary', 'editor', null)).toEqual(['ada grace mary', 'joan']);
});

it('copes with a list that changed meanwhile', () => {
	expect(put('ada', 'editor', 'someone who left')).toEqual(['grace ada', 'joan mary']);
	expect(put('someone who left', 'viewer', 'joan')).toEqual(['ada grace', 'joan mary']);
});

it('steps through one list after the other', () => {
	const walk = (email: string, step: 1 | -1) => {
		const place = stepped(people, email, step);
		return place && show(placed(people, place as Place));
	};
	expect(walk('ada', 1)).toEqual(['grace ada', 'joan mary']);
	expect(walk('grace', 1)).toEqual(['ada', 'grace joan mary']);
	expect(walk('joan', -1)).toEqual(['ada grace joan', 'mary']);
	expect(walk('mary', -1)).toEqual(['ada grace', 'mary joan']);
	expect(walk('ada', -1)).toBeNull();
	expect(walk('mary', 1)).toBeNull();
	expect(walk('nobody', 1)).toBeNull();
});

it('knows when nothing moved', () => {
	expect(sameOrder(people, placed(people, { email: 'ada', role: 'editor', before: 'grace' }))).toBe(
		true
	);
	expect(sameOrder(people, placed(people, { email: 'ada', role: 'editor', before: null }))).toBe(
		false
	);
});
