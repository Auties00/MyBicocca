// Windows: every way the system shows the browser's window besides full screen (iPad Split View,
// Slide Over, Stage Manager and iPadOS 26 windows; Android split screen, freeform and desktop
// windowing), each with pages and the dialog audited; and windows from 300 to 600 pixels high, where
// the dialog's buttons must stay within reach.
import type { WindowMode } from '../../devices/device.ts';
import { area, scenario, skip } from '../context.ts';
import { fits, named, SizesGot, type Box } from '../boxes.ts';
import { openPin, PIN } from '../layers.ts';
import { audit, inspect, visit } from '../steps.ts';
import { messageOf } from '../../errors.ts';

const MODES: WindowMode[] = ['split-half', 'split-third', 'slide-over', 'stage-manager', 'freeform', 'desktop-windowing', 'ipados-windows'];
const HEIGHTS = [300, 350, 400, 450, 500, 550, 600];

area((c) => {
	const t = c.target;
	const phone = (t.kind === 'ios' || t.kind === 'android') && t.family === 'phone';
	if (!phone)
		for (const mode of MODES)
			for (let round = 1; round <= (mode === 'freeform' ? 5 : 1); round++) scenario(`window ${mode}${round > 1 ? ` ${round}` : ''}`, async (_t, c) => {
				const d = c.device;
				if (!d.windowing) skip(`${d.info.browser} on ${d.info.system} has no window modes`);
				if (!d.windowing.modes.includes(mode)) skip(`${d.info.system} on ${d.info.device} does not offer ${mode} (it offers ${d.windowing.modes.join(', ')})`);
				await d.windowing.set(mode);
				const problems: string[] = [];
				for (const route of ['services', 'calendar?view=week', 'elearning/5101']) {
					await visit(d, c.site, route);
					await audit(d, `${route} in ${mode}`).catch((e: unknown) => problems.push(messageOf(e)));
				}
				await openPin(d, c.site);
				await audit(d, `the dialog in ${mode}`).catch((e: unknown) => problems.push(messageOf(e)));
				if (problems.length) throw Error(problems.join(' || '));
			});

	scenario('windows 300 to 600 pixels high', async (t, c) => {
		const d = c.device;
		if (!d.window) skip(`${d.info.browser} on ${d.info.system} has no window to size`);
		const widths = d.info.platform === 'desktop' ? [1280, 820] : [d.window.min.width < 700 ? 700 : d.window.min.width];
		const problems: string[] = [];
		const smaller: string[] = [];
		const sizes = new SizesGot();
		for (const width of widths)
			for (const height of HEIGHTS) {
				const box: Box = [width, height];
				if (!fits(d, box)) {
					smaller.push(box.join('x'));
					continue;
				}
				const got = await sizes.next(d, box);
				if (!got) continue;
				await visit(d, c.site, 'services');
				await audit(d, `services at ${named(got)}`).catch((e: unknown) => problems.push(messageOf(e)));
				await openPin(d, c.site);
				for (const target of [PIN.field, PIN.submit, PIN.cancel]) {
					await d.call('center', [target]);
					await inspect(d, target).catch((e: unknown) => problems.push(`${named(got)} ${messageOf(e)}`));
				}
			}
		if (smaller.length) t.diagnostic(`Smaller than this browser's windows can be: ${smaller.join(', ')}`);
		if (sizes.note) t.diagnostic(sizes.note);
		if (problems.length) throw Error(problems.join(' || '));
	});
});
