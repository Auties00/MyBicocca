import type { Aimed, Audience } from '@mybicocca/lab-server/protocol';
import { expect, test } from 'vitest';
import { choices, newestFirst } from './versions.ts';

const aimed = (to: Audience, shown: boolean): Aimed => ({
	to,
	condition: null,
	announcement: { id: '1', title: 'a', html: '<p>b</p>', message: 'b', shown },
	picked: false,
	behind: null
});

test('the newest comes first, and a release before its own nightlies', () => {
	const order = [
		'1.10.0',
		'1.9.0',
		'0.0.7-nightly.220',
		'0.0.7-nightly.87',
		'0.0.6',
		'0.0.6-nightly.3',
		'0.0.6-nightly',
		'0.0.5'
	];
	expect([...order].reverse().sort(newestFirst)).toEqual(order);
});

test('versions come from everywhere, each once, without what is no version', () => {
	expect(
		choices(
			['nightly', '0.0.6', '0.0.7-nightly.220'],
			[
				{ app: '0.0.6', installs: 812 },
				{ app: '0.0.5', installs: 1 }
			],
			[aimed('everyone', true), aimed('0.0.6-nightly', true), aimed('0.0.4', false)]
		)
	).toEqual([
		{ value: '0.0.7-nightly.220' },
		{ value: '0.0.6', note: '812 installs this week' },
		{ value: '0.0.6-nightly', note: 'Has its own' },
		{ value: '0.0.5', note: '1 install this week' }
	]);
});
