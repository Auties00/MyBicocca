import type { AnyItem, Present } from '@mybicocca/lab-server/protocol';
import { expect, it } from 'vitest';
import { namedTogether, openedBy, whereabouts } from './others.ts';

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

it('says where someone is on the map', () => {
	const items: Record<string, AnyItem> = {
		'beacon b1': {
			kind: 'beacon',
			id: 'b1',
			rev: 1,
			fields: { label: 'B1', floor: '2', x: 1, y: 2 }
		} as AnyItem,
		'floor 1': { kind: 'floor', id: '1', rev: 1, fields: { level: 1, bounds: [0, 0, 1, 1] } }
	};
	const say = (item: string | null) =>
		whereabouts({ find: (key) => items[key] }, { floor: '1', x: 1, y: 2, item });
	expect(say(null)).toBe('On floor 1');
	expect(say('floor 1')).toBe('On floor 1');
	expect(say('beacon b1')).toBe('Has B1 open, on floor 2');
	expect(say('beacon gone')).toBe('On floor 1');
	expect(whereabouts({ find: () => undefined }, null)).toBe('Not on the map');
});
