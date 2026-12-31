import { expect, test } from 'vitest';
import {
	ALL_RIGHTS,
	AREAS,
	DEVICE_RIGHTS,
	NO_RIGHTS,
	VIEWER_RIGHTS,
	between,
	complete,
	covers,
	may,
	parseRights,
	readRights,
	together,
	withLevel,
	type Rights
} from '../src/rights.ts';

const rights = (some: Partial<Rights>): Rights => ({ ...NO_RIGHTS, ...some });

test('a level includes the ones before it', () => {
	const edits = rights({ map: 'edit' });
	expect([may(edits, 'map', 'view'), may(edits, 'map', 'edit')]).toEqual([true, true]);
	expect([may(VIEWER_RIGHTS, 'map', 'edit'), may(NO_RIGHTS, 'map', 'view')]).toEqual([
		false,
		false
	]);
});

test('together they are the highest of each, and cover what they came from', () => {
	const [a, b] = [rights({ map: 'edit' }), rights({ map: 'view', people: 'view' })];
	expect(together([a, b])).toEqual(rights({ map: 'edit', people: 'view' }));
	expect(together([])).toEqual(NO_RIGHTS);
	expect([covers(together([a, b]), b), covers(a, b), covers(ALL_RIGHTS, b)]).toEqual([
		true,
		false,
		true
	]);
	expect(between(a, b)).toEqual(rights({ map: 'edit', people: 'view' }));
	expect(between(a, a)).toEqual(NO_RIGHTS);
});

test('what an area needs comes with it', () => {
	expect(complete(rights({ recordings: 'view' }))).toEqual(VIEWER_RIGHTS);
	expect(complete(rights({ phones: 'edit' }))).toEqual({ ...DEVICE_RIGHTS, phones: 'edit' });
	expect(withLevel(NO_RIGHTS, 'phones', 'view')).toEqual(rights({ phones: 'view', map: 'view' }));
});

test('taking away what others need takes them down as far as needed', () => {
	expect(withLevel(ALL_RIGHTS, 'map', 'view')).toEqual({
		...ALL_RIGHTS,
		map: 'view',
		phones: 'view'
	});
	expect(withLevel(ALL_RIGHTS, 'recordings', 'none')).toEqual({
		...ALL_RIGHTS,
		recordings: 'none',
		phones: 'view'
	});
	expect(withLevel(ALL_RIGHTS, 'map', 'none')).toEqual({
		...ALL_RIGHTS,
		map: 'none',
		recordings: 'none',
		phones: 'none'
	});
	for (const area of AREAS)
		for (const level of ['none', 'view'] as const) {
			const lower = withLevel(ALL_RIGHTS, area, level);
			expect([area, level, complete(lower)]).toEqual([area, level, lower]);
		}
});

test('only a level for every area is read, but stored rights may be from before one', () => {
	expect(parseRights({ ...VIEWER_RIGHTS, later: 'edit' })).toEqual(VIEWER_RIGHTS);
	expect(parseRights({ map: 'view' })).toBeUndefined();
	expect(parseRights({ ...NO_RIGHTS, pulls: 'edit' })).toBeUndefined();
	expect(parseRights(null)).toBeUndefined();
	expect(readRights('{"map":"edit","gone":"edit"}')).toEqual(rights({ map: 'edit' }));
});
