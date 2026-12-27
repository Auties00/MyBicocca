import type { Present } from '@mybicocca/lab-server/protocol';
import { expect, it } from 'vitest';
import { namedTogether, openedBy } from './others.ts';

const at = (id: string, item: string | null): Present => ({
	kind: 'person',
	id,
	name: id,
	at: { floor: '1', x: 1, y: 2, item }
});

it('finds who else has an item open, but not me', () => {
	const people: Present[] = [
		at('ada', 'beacon b1'),
		at('me', 'beacon b1'),
		at('grace', 'beacon b1'),
		at('joan', null),
		{ kind: 'device', id: 'phone', name: 'Phone A', at: null }
	];
	const open = openedBy({ link: 'live', people }, 'me');
	expect([...open.keys()]).toEqual(['beacon b1']);
	expect(open.get('beacon b1')!.map((p) => p.id)).toEqual(['ada', 'grace']);
	expect(openedBy({ link: 'offline', people }, 'me').size).toBe(0);
});

it('names one or two people and counts the rest', () => {
	const say = (...names: string[]) => Object.values(namedTogether(names)).join(' ');
	expect(say('Ada')).toBe('Ada has');
	expect(say('Ada', 'Grace')).toBe('Ada and Grace have');
	expect(say('Ada', 'Grace', 'Joan')).toBe('Ada and 2 others have');
});
