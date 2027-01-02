import assert from 'node:assert/strict';
import { test } from 'node:test';
import { targets } from '../../config/matrix.ts';
import { chromiumFlags, firefoxPrefs, type AndroidTarget } from './browsers.ts';
import { geckoCapabilities } from './capabilities.ts';
import { drawing, firefoxOnGpu, named, ROWS, softwarePaint, USUAL } from './drawing.ts';
import { runnerInputs } from './emulator.ts';

const android = targets.filter((t): t is AndroidTarget => t.kind === 'android');

const tablet12 = (t: AndroidTarget) => ['31', '32'].includes(t.api) && t.family === 'tablet' && t.browser === 'firefox';

test("ANGLE draws the pinned Chrome of Android 9, not the image's own, and Firefox on the tablets of Android 12 and 12L, and nothing else", () => {
	for (const t of android) assert.equal(drawing(t), (t.api === '28' && t.browser === 'chrome' && t.chrome !== 'image') || tablet12(t) ? 'swangle_indirect' : USUAL, t.id);
});

test('Firefox draws in software but on the tablets of Android 12 and 12L, whichever way its prefs are sent', () => {
	assert.deepEqual([...new Set(android.filter(tablet12).map((t) => t.id.replace(/-part\d$/, '')))], ['android-31-tablet-firefox-1', 'android-31-tablet-firefox-2', 'android-32-tablet-firefox-1', 'android-32-tablet-firefox-2']);
	for (const t of android) assert.equal(firefoxOnGpu(t), tablet12(t), t.id);
	for (const onGpu of [true, false]) {
		const options = geckoCapabilities({ serial: 'e', package: 'p', major: 122, onGpu })['moz:firefoxOptions'] as { prefs: Record<string, unknown> };
		assert.equal(options.prefs['gfx.webrender.software'], !onGpu);
		assert.equal(firefoxPrefs(false, onGpu)['gfx.webrender.software'], !onGpu);
	}
	assert.equal(firefoxPrefs(false)['gfx.webrender.software'], true);
});

test('the pinned Chrome paints its pages in software on Android 9 and on the tablets of Android 10, 12L and 14, and nowhere else', () => {
	for (const t of android) assert.equal(softwarePaint(t), t.browser === 'chrome' && t.chrome !== 'image' && (t.api === '28' || (['29', '32', '34'].includes(t.api) && t.family === 'tablet')), t.id);
	assert.ok(chromiumFlags('chrome', false, true).includes('--disable-gpu-rasterization'));
	assert.ok(!chromiumFlags('chrome').includes('--disable-gpu-rasterization'));
});

test('every row names a device of the matrix, and no device is named by two', () => {
	for (const row of ROWS) assert.ok(android.some((t) => named(row, t)), row.why);
	for (const t of android) assert.ok(ROWS.filter((row) => named(row, t)).length < 2, t.id);
});

test('the emulator is started as the table says', () => {
	for (const t of android) assert.deepEqual(runnerInputs(t)['emulator-options'].match(/-gpu \S+/g), [`-gpu ${drawing(t)}`], t.id);
});
