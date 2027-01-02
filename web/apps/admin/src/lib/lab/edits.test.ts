import type { AnyItem, Edit } from '@mybicocca/lab-server/protocol';
import { describe, expect, test } from 'vitest';
import { edited, keyOf, replay, reversed, stepOf, type Step } from './edits.ts';

/** A little building that edits, undoes and redoes like the web Lab. */
function building() {
	const items = new Map<string, AnyItem>();
	const find = (key: string) => items.get(key);
	const apply = (edits: Edit[]): Step[] =>
		edits.flatMap((edit) => {
			const key = keyOf(edit);
			const step = stepOf(items.get(key), edit);
			const next = edited(items.get(key), edit);
			if (next) items.set(key, next);
			else items.delete(key);
			return step ? [step] : [];
		});
	return { items, apply, back: (steps: Step[]) => replay(reversed(steps), find) };
}

const set = (id: string, fields: Record<string, unknown>): Edit => ({
	op: 'set',
	kind: 'checkpoint',
	id,
	fields
});
const fields = (b: ReturnType<typeof building>, id: string) =>
	b.items.get(`checkpoint ${id}`)?.fields;
const cp = { name: 'CP0', floor: '1', x: 1, y: 1 };

describe('undo', () => {
	test('takes back creating, changing and deleting', () => {
		const b = building();
		const made = b.apply([set('a', cp)]);
		const moved = b.apply([set('a', { x: 2, description: 'door' })]);
		const gone = b.apply([{ op: 'delete', kind: 'checkpoint', id: 'a' }]);
		expect(fields(b, 'a')).toBeUndefined();
		b.apply(b.back(gone).edits);
		expect(fields(b, 'a')).toEqual({ ...cp, x: 2, description: 'door' });
		b.apply(b.back(moved).edits);
		expect(fields(b, 'a')).toEqual(cp);
		b.apply(b.back(made).edits);
		expect(fields(b, 'a')).toBeUndefined();
	});

	test('leaves alone what someone else changed since', () => {
		const b = building();
		b.apply([set('a', cp)]);
		const moved = b.apply([set('a', { x: 2, y: 2 })]);
		b.apply([set('a', { x: 9 })]);
		const { edits, kept } = b.back(moved);
		expect(kept).toBe(true);
		b.apply(edits);
		expect(fields(b, 'a')).toEqual({ ...cp, x: 9, y: 1 });
	});

	test('an edit that changes nothing is no step', () => {
		const b = building();
		b.apply([set('a', cp)]);
		expect(b.apply([set('a', { x: 1 }), set('a', { description: null })])).toEqual([]);
	});

	test('several edits of one item in one step are undone in order', () => {
		const b = building();
		const steps = b.apply([set('a', cp), set('a', { x: 5 }), set('a', { x: 6 })]);
		b.apply(b.back(steps).edits);
		expect(fields(b, 'a')).toBeUndefined();
	});
});
