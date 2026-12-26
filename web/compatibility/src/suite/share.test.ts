// The width sweep's shards: every page is swept exactly once per browser, and what is swept besides
// (a dialog open, a page signed in to) once too; and the ranges a sweep reports are joined as people read them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { targets } from '../config/matrix.ts';
import { pages } from '../config/pages.ts';
import type { TargetOf } from '../config/schema.ts';
import { BESIDES, ranges, share } from './widths.ts';

test('every page is swept exactly once per browser', () => {
	const sweeps = targets.filter((t): t is TargetOf<'sweep'> => t.kind === 'sweep');
	const browsers = [...new Set(sweeps.map((t) => t.browser))];
	assert.deepEqual(browsers.sort(), ['chrome', 'firefox', 'safari']);
	for (const browser of browsers) {
		const parts = sweeps.filter((t) => t.browser === browser);
		const swept = parts.flatMap((t) => share(t.shard, t.count).map((job) => job.route));
		assert.deepEqual(swept.sort(), [...pages, ...BESIDES.map((job) => job.route)].sort(), browser);
		const all = parts.flatMap((t) => share(t.shard, t.count));
		for (const job of BESIDES) assert.equal(all.filter((one) => one === job).length, 1, `${job.route} in ${browser}`);
	}
});

test('a sweep reports ranges of widths, joined across the widths only some checks look at', () => {
	assert.deepEqual(
		ranges([
			[320, 'overflows by 3px'],
			[321, 'overflows by 2px'],
			[324, 'overflows by 1px'],
			[400, 'a word split']
		]),
		['320-324: overflows by 3px', '400: a word split']
	);
});
