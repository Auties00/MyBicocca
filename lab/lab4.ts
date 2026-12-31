// A lab: what a finger meets at a row whose foot a sticky bar covered before Firefox's own bar folded away.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { layers } from '../../../config/scenarios.ts';
import { area, scenario, start } from '../../context.ts';
import { runSteps } from '../../steps.ts';
start();
area(() => {
	scenario('lab4', async (_t, c) => {
		const d = c.device;
		const out = process.env.LAB_OUT!;
		mkdirSync(out, { recursive: true });
		const page = async (name: string, ...args: unknown[]) => (await d.call(name as never, args as never, { again: true })) as unknown as string;
		const row = ['main .step-list button', 'CoffeecApp', '.dock-wrap'];
		const setup = layers.find((l) => l.name === 'onboarding-coffeecapp')!;
		const png = await d.screenshot('screen');
		const W = png.readUInt32BE(16), H = png.readUInt32BE(20);
		const tap = (y: number, x = W / 2) => execFileSync('adb', ['shell', 'input', 'tap', String(Math.round(x)), String(Math.round(y))]);
		for (const variant of ['as it is', 'offset', 'fixed', 'offset kept'])
			for (const where of ['foot of the row', 'middle of the drawn button']) {
				await d.open(c.site.url('demo', '__ci/blank'));
				await d.open(c.site.url('demo', setup.route));
				await runSteps(d, setup.open.slice(0, -1));
				await delay(1500);
				await page('labWatch', variant);
				const lines = [`before ${await page('lab', ...row)}`];
				await d.swipe({ x: W / 2, y: H * 0.7 }, { x: W / 2, y: H * 0.4 }, 450);
				await delay(2000);
				const at = await page('lab', ...row);
				lines.push(`folded ${at}`);
				writeFileSync(`${out}/${variant.replaceAll(' ', '-')}-${where.replaceAll(' ', '-')}.png`, await d.screenshot('screen'));
				const top = Number(process.env.LAB_TOP), scale = W / Number(/wide (\d+)/.exec(at)![1]);
				const foot = Number(/to ([\d.]+), over/.exec(at)![1]), window = Number(/window (\d+)/.exec(at)![1]);
				const y = where.startsWith('foot') ? foot - 8 : window - 40;
				tap(top + y * scale);
				await delay(1500);
				lines.push(`tapped ${Math.round(y)}: ${await page('labTaps')}`);
				console.log(`LAB ${variant}, ${where} | ${lines.join(' | ')}`);
			}
	});
});
