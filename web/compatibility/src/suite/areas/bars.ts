// The browser's own bars: as the page is swiped up and down they fold and come back, and in each of the
// three states (as it opened, swiped up, swiped down) the app's tab bar is pressable, measured and
// pictured, the picture showing the page drawn (drawn.ts); then a tab leads where it says. And every
// position the browser lets its address or tab bar take on this screen (config/schema.ts's
// barPositions: Chrome and Firefox on phone-sized Android screens; Safari's tab bar on iPhone and
// iPad; Firefox's toolbar on iOS) gets the dialog used in it, the configuration's own position put
// back when the scenario ends. And on one phone the page's end with a bar that stays: Firefox started again.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { whole } from '../../config/parts.ts';
import { startQuiz } from '../../config/scenarios.ts';
import { barPositions } from '../../config/schema.ts';
import type { Device } from '../../devices/device.ts';
import { area, scenario, skip, undo } from '../context.ts';
import { browserHere } from '../define.ts';
import { drawnPicture, screenLook } from '../drawn.ts';
import { layerNamed, useTheDialog } from '../layers.ts';
import { inspect } from '../check.ts';
import { onceFree } from '../press.ts';
import { runSteps } from '../steps.ts';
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

/**
 * Where the ends of pages are looked at after a second start: 420 px wide the words of three of them were out of
 * reach, 320 px wide the setup's last service. Everywhere else the suite has Firefox's bar fold again first
 * (devices/android/browserUi.ts `throughSettings`).
 */
const SECOND_START = ['android-28-phone-firefox-1', 'android-30-phone-firefox-1'];

/** The newest Firefox seen to keep its bar after a second start (CI runs 53167688141, 53172874858, 53177990891 and 53248775488). */
const KEEPS_ITS_BAR = 162;

/** Pages whose last words, or whose last control, such a bar left under the app's own, and how each is come to. */
const ENDS: readonly { route: string; steps?: Parameters<typeof runSteps>[1] }[] = [
	{ route: 'settings/security' },
	{ route: 'settings/privacy' },
	{ route: 'elearning/5101/quiz/6201', steps: startQuiz },
	// The setup's services, without the press that opens the last of them.
	{ route: layerNamed('onboarding-coffeecapp').route, steps: layerNamed('onboarding-coffeecapp').open.slice(0, -1) }
];

/** Draws the page up until four fingers in a row move it no further: the app makes room at the second of them. */
async function toItsEnd(d: Device) {
	let left = await d.call('endAsLeft', []);
	for (let i = 0, still = 0; i < 30 && still < 4; i++) {
		await swipe(d, 'up');
		await settled(d);
		const now = await d.call('endAsLeft', []);
		still = now.scrolled === left.scrolled ? still + 1 : 0;
		left = now;
	}
	return left;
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

	// Closed and opened again, Firefox keeps its bar and lets a page scroll only as far as without it: the last 57 to
	// 122 px were out of reach until the app made room there (consumer's lib/ui/endInReach.ts). Last, for what a
	// browser started again may do to what comes after it.
	if (SECOND_START.includes(whole(c.target)))
		scenario("a page's end after a second start", async (t, c) => {
			const d = c.device;
			await d.reopen(c.site.url('demo', '__ci/blank'));
			const under: string[] = [];
			let moved = false;
			let stayed = false;
			for (const { route, steps } of ENDS) {
				await visit(d, c.site, route);
				if (steps) await runSteps(d, steps);
				const left = await toItsEnd(d);
				// Where nothing scrolls, no finger folds a bar.
				moved ||= left.scrolled > 0;
				stayed ||= left.scrolled > 0 && left.kept > 2;
				t.diagnostic(`${route}: ${left.scrolled} px down, ${left.kept} px kept by the browser's bar`);
				if (left.under) under.push(`${route}: ${left.under.at} is ${left.under.px} px under ${left.under.by}`);
			}
			if (under.length) throw Error(`Out of a finger's reach at the page's end: ${under.join(' | ')}`);
			if (!moved) throw Error('No page moved under the finger: nothing is said of their ends');
			if (stayed) return;
			if (parseInt(d.info.browserVersion) <= KEEPS_ITS_BAR)
				throw Error(
					`Firefox ${KEEPS_ITS_BAR} kept its bar after a second start until now; here ${d.info.browserVersion} folded it: the second start is none any more, or the swipe went elsewhere`
				);
			skip(`${d.info.browser} ${d.info.browserVersion} folds its bar after a second start too`);
		}, { last: () => true });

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
