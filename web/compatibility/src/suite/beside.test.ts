import assert from 'node:assert/strict';
import { test } from 'node:test';
import { misplaced, type Edges } from './beside.ts';

const at = (panel: Edges, anchor: Edges, width: number, height: number) => misplaced(panel, anchor, { left: 0, top: 0, width, height });

test('a panel next to its anchor is in its place, one in part outside the window or away from it is not', () => {
	assert.equal(at([458, 200, 838, 560], [300, 200, 450, 260], 1100, 700), undefined);
	assert.equal(at([300, 268, 680, 628], [300, 200, 450, 260], 1100, 700), undefined);
	assert.match(at([1078, 200, 1458, 560], [300, 200, 450, 260], 1100, 700)!, /^is not whole in the window/);
	assert.match(at([700, 200, 1080, 560], [300, 200, 450, 260], 1100, 700)!, /^is not beside its anchor, where it has room/);
});

// The day view's lesson in the low windows of CI run 52878852159: Android tablets 31, 34 and 35, and an iPad.
test('a panel no side of its anchor has room for lies over its end', () => {
	for (const [panel, anchor, width, height] of [
		[[892, 240, 1272, 624], [340, 356, 1238, 474], 1280, 632],
		[[892, 133, 1272, 640], [340, 391, 1238, 509], 1280, 680],
		[[721, 207, 1101, 564], [343, 318, 1064, 435], 1109, 572],
		[[721, 231, 1101, 588], [340, 330, 1067, 448], 1109, 596]
	] as [Edges, Edges, number, number][])
		assert.equal(at(panel, anchor, width, height), undefined);
	// With room under the card it belongs there.
	assert.match(at([892, 240, 1272, 624], [340, 356, 1238, 474], 1280, 900)!, /where it has room/);
	// Over the card's name, or clear of the card.
	assert.match(at([348, 240, 728, 624], [340, 356, 1238, 474], 1280, 632)!, /is not over its end/);
	// Over its middle; at the window's edge but over what is in view of a card that begins outside it.
	assert.match(at([500, 240, 880, 624], [340, 356, 1238, 474], 1280, 632)!, /is not over its end/);
	assert.match(at([20, 240, 400, 624], [-200, 356, 1100, 474], 1280, 632)!, /is not over its end/);
	assert.match(at([92, 240, 472, 624], [-200, 356, 470, 474], 480, 632)!, /is not over its end/);
	assert.match(at([892, 0, 1272, 300], [340, 356, 1238, 474], 1280, 632)!, /where it has room|is not over its end/);
});
