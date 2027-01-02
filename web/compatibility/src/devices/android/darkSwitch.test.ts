import assert from 'node:assert/strict';
import { test } from 'node:test';
import { darkSwitch } from './browserUi.ts';
import { parseHierarchy } from './ui.ts';

const PKG = 'com.android.settings';
/** Android 10's display settings with the theme's row, its switch `on` or off; without the row while they are built anew. */
const settings = (on?: boolean) =>
	parseHierarchy(
		`<hierarchy><node class="android.widget.FrameLayout" package="${PKG}" bounds="[0,0][1080,2280]">` +
			(on === undefined
				? ''
				: `<node class="android.widget.LinearLayout" package="${PKG}" clickable="true" bounds="[0,1185][1080,1455]">` +
					`<node class="android.widget.TextView" package="${PKG}" text="Tema scuro" resource-id="android:id/title" bounds="[58,1243][661,1397]"/>` +
					`<node class="android.widget.Switch" package="${PKG}" text="${on ? 'ON' : 'OFF'}" resource-id="android:id/switch_widget" checkable="true" checked="${on}" bounds="[854,1252][1022,1387]"/></node>`) +
			'</node></hierarchy>'
	);

/** The settings as each look finds them, the last from then on, on a clock of its own. */
function shown(...states: (boolean | undefined)[]) {
	let clock = 0;
	let looks = 0;
	const ui = { pkg: PKG, tree: async () => settings(states[Math.min(looks++, states.length - 1)]), sleep: async (ms: number) => void (clock += ms) };
	return { read: (dark: boolean) => darkSwitch(ui, dark, () => clock), looks: () => looks };
}

test('settings built anew for the new theme list no switch for a moment: it is looked at until it says what was asked', async () => {
	const anew = shown(undefined, undefined, true);
	assert.deepEqual([await anew.read(true), anew.looks()], [true, 3]);
	const late = shown(true, undefined, false);
	assert.deepEqual([await late.read(false), late.looks()], [false, 3]);
});

test('a switch that stays as it was, or never shows, is told as that', async () => {
	assert.equal(await shown(false).read(true), false);
	assert.equal(await shown(undefined).read(true), null);
});
