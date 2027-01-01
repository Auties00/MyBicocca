// Windows: every way the system shows the browser's window besides full screen (iPad Split View,
// Slide Over, Stage Manager and iPadOS 26 windows; Android split screen, freeform and desktop
// windowing), each with pages and the dialog audited; and windows from 300 to 600 pixels high, where
// the dialog's buttons must stay within reach.
import type { WindowMode } from '../../devices/device.ts';
import { area, scenario, skip } from '../context.ts';
import { browserHere } from '../define.ts';
import { fits, named, SizesGot, type Box } from '../boxes.ts';
import { auditInTurn, openPin, PIN } from '../layers.ts';
import { Problems } from '../problems.ts';
import { audit, inspect } from '../check.ts';
import { visit } from '../visit.ts';

const MODES: WindowMode[] = ['split-half', 'split-third', 'slide-over', 'stage-manager', 'freeform', 'desktop-windowing', 'ipados-windows'];
const HEIGHTS = [300, 350, 400, 450, 500, 550, 600];

area((c) => {
	const t = c.target;
	const phone = (t.kind === 'ios' || t.kind === 'android') && t.family === 'phone';
	if (!phone)
		for (const mode of MODES)
			scenario(`window ${mode}`, async (_t, c) => {
				const d = c.device;
				if (!d.windowing.modes.includes(mode)) skip(`${d.info.system} on ${d.info.device} does not offer ${mode} (it offers ${d.windowing.modes.join(', ')})`);
				await d.windowing.set(mode);
				await auditInTurn(d, c.site, ['services', 'calendar?view=week', 'elearning/5101'], ` in ${mode}`);
			}, { needs: { windowing: browserHere('has no window modes') } });

	scenario('windows 300 to 600 pixels high', async (t, c) => {
		const d = c.device;
		const widths = d.info.platform === 'desktop' ? [1280, 820] : [d.window.min.width < 700 ? 700 : d.window.min.width];
		const problems = new Problems();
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
				await problems.of(() => audit(d, `services at ${named(got)}`));
				await openPin(d, c.site);
				for (const target of [PIN.field, PIN.submit, PIN.cancel]) {
					await d.call('center', [target]);
					await problems.of(() => inspect(d, target), (said) => `${named(got)} ${said}`);
				}
			}
		if (smaller.length) t.diagnostic(`Smaller than this browser's windows can be: ${smaller.join(', ')}`);
		if (sizes.note) t.diagnostic(sizes.note);
		problems.judge();
	}, { needs: { window: browserHere('has no window to size') } });
});
