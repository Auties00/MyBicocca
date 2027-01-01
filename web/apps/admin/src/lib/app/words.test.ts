import { expect, test } from 'vitest';
import { fineShare, shareColor } from './words.ts';

test('only a share without a single crash is 100%, and green', () => {
	const told = [100, 99.999, 99.21, 99, 95, 94.99].map((n) => [fineShare(n), shareColor(n)]);
	const [good, fair, bad] = ['var(--success)', 'var(--figure-fair)', 'var(--figure-bad)'];
	expect(told).toEqual([
		['100%', good],
		['99.99%', fair],
		['99.21%', fair],
		['99.0%', fair],
		['95.0%', fair],
		['94.99%', bad]
	]);
});
