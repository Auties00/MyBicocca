import assert from 'node:assert/strict';
import test from 'node:test';
import { targets } from '../config/matrix.ts';
import type { Screen, Target } from '../config/schema.ts';
import { staysUpright } from './upright.ts';

const screensOf = (t: Target): (Screen | undefined)[] => ('screens' in t ? t.screens : 'screen' in t ? [t.screen] : [undefined]);

test('a phone, a closed foldable and an iPhone stay upright; a tablet, an unfolded foldable, an iPad and a desktop turn', () => {
	const one = (kind: string, family: string, posture?: string) =>
		staysUpright({ kind, family } as Target, { posture } as Screen);
	assert.equal(one('android', 'phone'), true);
	assert.equal(one('android', 'foldable', 'closed'), true);
	assert.equal(one('android', 'foldable', 'half'), false);
	assert.equal(one('android', 'foldable', 'open'), false);
	assert.equal(one('android', 'tablet'), false);
	assert.equal(one('ios', 'phone'), true);
	assert.equal(one('ios', 'tablet'), false);
	assert.equal(staysUpright({ kind: 'desktop' } as Target), false);
});

test('no screen the suite keeps upright is configured turned, the in-app views included', () => {
	const turned = targets.flatMap((t) => screensOf(t).filter((s) => s?.turned && staysUpright(t, s)).map(() => t.id));
	assert.deepEqual(turned, []);
	const views = targets.filter((t) => t.kind === 'android' && (t.browser === 'webview' || t.browser === 'customtabs'));
	assert.ok(views.length > 0, 'the in-app views are in the matrix');
	for (const t of views) for (const s of screensOf(t)) assert.ok(staysUpright(t, s) && !s?.turned, `${t.id} is upright`);
});
