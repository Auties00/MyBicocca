// The bar positions the suite moves to (config/schema.ts's barPositions) agree with the rules the
// matrix is held to (CheckedTarget): every configured position is offered, and a position is offered
// exactly where the schema accepts it (Android's compact bar aside: the schema does not mention it, and
// no Android browser has one).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { targets } from '../../config/matrix.ts';
import { barPositions, CheckedTarget, type Screen, type Target } from '../../config/schema.ts';

const screensOf = (t: Target): Screen[] => (t.kind === 'android' ? t.screens : t.kind === 'ios' ? [t.screen] : []);

test("every configured bar position is one barPositions offers, and the schema refuses the others", () => {
	for (const t of targets)
		for (const screen of screensOf(t)) {
			const offered = barPositions(t, screen);
			if (screen.bars) assert.ok(offered.includes(screen.bars), `${t.id}: ${screen.bars} not in ${offered.join(', ')}`);
			for (const where of ['top', 'bottom', 'compact'] as const) {
				const moved = t.kind === 'android' ? { ...t, screens: t.screens.map((s) => (s === screen ? { ...s, bars: where } : s)) } : { ...t, screen: { ...screen, bars: where } };
				const valid = CheckedTarget.safeParse(moved).success;
				// The schema leaves Android's compact bar alone; no Android browser has one.
				const expected = t.kind === 'android' && where === 'compact' ? false : valid;
				assert.equal(offered.includes(where), expected, `${t.id} at the ${where}: the schema says ${valid ? 'yes' : 'no'}`);
			}
		}
});
