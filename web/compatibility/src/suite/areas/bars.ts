// The browser's own bars: as the page is swiped up and down they fold and come back, and in each of the
// three states (as it opened, swiped up, swiped down) the app's tab bar is pressable, measured and
// pictured, the picture showing the page drawn (drawn.ts); then a tab leads where it says. And every
// position the browser lets its address or tab bar take on this screen (config/schema.ts's
// barPositions: Chrome and Firefox on phone-sized Android screens; Safari's tab bar on iPhone and
// iPad; Firefox's toolbar on iOS) gets the dialog used in it, the configuration's own position put
// back when the scenario ends.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { barPositions } from '../../config/schema.ts';
import type { Device } from '../../devices/device.ts';
import { area, scenario, skip, undo } from '../context.ts';
import { browserHere } from '../define.ts';
import { drawnPicture, screenLook } from '../drawn.ts';
import { useTheDialog } from '../layers.ts';
import { inspect } from '../check.ts';
import { onceFree } from '../press.ts';
import { path, settled, until } from '../wait.ts';
import { visit } from '../visit.ts';

/** Swipes the middle of the screen up or down, as a thumb does: from 68% of the height to 30%, or back. */
async function swipe(d: Device, direction: 'up' | 'down') {
	const png = await d.screenshot('screen');
	const x = Math.round(png.readUInt32BE(16) / 2);
	const h = png.readUInt32BE(20);
	const [top, bottom] = [Math.round(h * 0.3), Math.round(h * 0.68)];
	await d.swipe({ x, y: direction === 'up' ? bottom : top }, { x, y: direction === 'up' ? top : bottom }, 380);
}

area((c) => {
	scenario('the bars fold and come back', async (t, c) => {
		const d = c.device;
		const measure = d.bars.measure.bind(d.bars);
		if (d.orientation) await d.orientation.set('portrait');
		await visit(d, c.site, 'services');
		const nav = '[data-shell-tabbar] a[data-shell-destination]:not([aria-current])';
		const tabs = await d.call('exists', [nav]);
		if (!tabs && (await d.call('inspect', [])).layoutWidth < 600) throw Error('The phone tab bar is missing on Services');
		const folder = join(c.results, 'bars');
		await mkdir(folder, { recursive: true });
		const states: string[] = [];
		for (const state of ['initial', 'up', 'down'] as const) {
			if (state !== 'initial') await swipe(d, state);
			await settled(d);
			// Pulling a short page down can make the browser load it again.
			await until(() => d.call('pending', [], { again: true }), (s) => s === true, 'the page', 30_000);
			const shown = await inspect(d, tabs ? nav : undefined);
			const bars = await d.bars.measure();
			states.push(`${state}: page ${Math.round(shown.height)}px high at ${Math.round(shown.top)}, bars ${bars.top}/${bars.bottom}px`);
			const file = join(folder, `${state}.png`);
			const { png, note } = await drawnPicture(`the bars ${state}`, () => screenLook(d, measure), (blank) => writeFile(file, blank), false);
			if (note) t.diagnostic(note);
			await writeFile(file, png);
		}
		t.diagnostic(`Bars: ${states.join('; ')} (pictures in bars/)`);
		if (tabs) {
			const destination = await d.call('destination', [nav]);
			await onceFree(() => d.press({ css: nav }));
			await until(() => path(d), (p) => p === destination, `the tab bar to lead to ${destination}`, 30_000);
		}
	}, { needs: { bars: browserHere('has no bars over the page') } });

	// A position to move to needs one to come back to: matrix screens whose bar moves always name it.
	const start = c.screen?.bars;
	const positions = c.screen && start ? barPositions(c.target, c.screen) : [];
	for (const where of positions)
		scenario(`bars at the ${where}`, async (_t, c) => {
			const d = c.device;
			if (!d.bars?.place) skip(`${d.info.browser} does not let this suite move its bar`);
			// Back where the configuration has it, whatever happens: later areas run with it.
			if (where !== start) undo(async (real) => real.bars!.place!(start!));
			await d.bars.place(where);
			await useTheDialog(d, c.site);
		});
});
