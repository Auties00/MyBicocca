// A lab: the setup's "Continua" seen in one place and pressed in another, after Firefox's bar has moved.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { PNG } from 'pngjs';
import { area, scenario, start } from '../../context.ts';
import { layerNamed, openLayer } from '../../layers.ts';
import { apply } from '../../settings.ts';
import { runSteps, visit } from '../../steps.ts';
import { flows } from '../../../config/scenarios.ts';
start();
area(() => {
	scenario('lab33', async (_t, c) => {
		const d = c.device;
		const out = process.env.LAB_OUT!;
		mkdirSync(out, { recursive: true });
		const page = async (name: string, ...args: string[]) => (await d.call(name as never, args as never, { again: true })) as unknown as string;
		/** Where the screen shows the dark red button at the page's foot. */
		const seen = async (name: string) => {
			const shot = await d.screenshot('screen');
			writeFileSync(`${out}/${name}.png`, shot);
			const { width: w, height: h, data } = PNG.sync.read(shot);
			let end = -1, top = -1;
			for (let y = h - 1; y > 60 && top < 0; y--) {
				const i = (y * w + 86) * 4;
				const red = data[i]! > 100 && data[i + 1]! < 45 && data[i + 2]! < 100;
				if (red && end < 0) end = y;
				if (!red && end >= 0) { if (end - y > 60) top = y + 1; else end = -1; }
			}
			return { top, end };
		};
		const finger = (x: number, y: number) => execFileSync('adb', ['shell', 'input', 'swipe', String(x), String(y), String(x), String(y), '260']);
		const swipe = (from: number, to: number) => execFileSync('adb', ['shell', 'input', 'swipe', '960', String(from), '960', String(to), '450']);
		const slow = async (name: string) => {
			const at = await seen(name);
			console.log(`LAB ${name}: drawn ${at.top}-${at.end}, page ${await page('labDock')}`);
			if (at.top < 0) return;
			await page('labWatch', 'none');
			finger(120, Math.round((at.top + at.end) / 2));
			await delay(900);
			console.log(`LAB ${name}: slow finger at ${Math.round((at.top + at.end) / 2)}: ${await page('labTaps').catch((e) => String(e).slice(0, 80))}; then ${await page('labDock').catch(() => 'gone')}`);
		};
		await apply(d, { reducedMotion: true });
		for (let round = 1; round <= 4; round++) {
			for (const layer of ['onboarding-coffeecapp', 'onboarding-pin']) {
				try {
					await openLayer(d, c.site, layerNamed(layer));
					console.log(`LAB ${round} ${layer} opened`);
				} catch (error) {
					console.log(`LAB ${round} ${layer} FAILED ${String(error).slice(0, 330)}`);
					await slow(`${round}-${layer}-1`);
					await slow(`${round}-${layer}-2`);
					swipe(700, 500); await delay(900);
					await slow(`${round}-${layer}-after-drag`);
				}
			}
			for (const name of ['sign-in-same-tab', 'sign-in-same-tab-abandoned']) {
				const flow = flows.find((f) => f.name === name)!;
				try {
					c.site.noWindows = flow.noWindows ?? false;
					c.site.faults = flow.faults;
					await visit(d, c.site, flow.route, { build: flow.prod ? 'prod' : 'demo', redirect: flow.redirect });
					await runSteps(d, flow.steps);
					console.log(`LAB ${round} ${name} ended well`);
				} catch (error) {
					console.log(`LAB ${round} ${name} FAILED ${String(error).slice(0, 330)}`);
					await slow(`${round}-${name}-1`);
					await slow(`${round}-${name}-2`);
					swipe(700, 500); await delay(900);
					await slow(`${round}-${name}-after-drag`);
				}
			}
		}
	}, { timeout: 45 * 60_000 });
});
