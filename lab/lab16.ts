// A lab: the page loaded again from the browser's menu after a finger has folded the browser's bar away.
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { area, scenario, start } from '../../context.ts';
start();
area(() => {
	scenario('lab16', async (_t, c) => {
		const d = c.device;
		const out = process.env.LAB_OUT!;
		mkdirSync(out, { recursive: true });
		for (const route of ['services/coffeecapp', 'services', 'top', 'services/coffeecapp', 'services']) {
			try {
				if (route === 'top') {
					await d.bars!.place!('top');
					console.log('LAB the bar put at the top');
					continue;
				}
				await d.open(c.site.url('demo', route));
				await delay(1500);
				const folded = await d.bars!.fold();
				await d.call('scrollPlace', [0], { again: true });
				await delay(800);
				writeFileSync(`${out}/lab16-${route.replaceAll('/', '-')}.png`, await d.screenshot('screen'));
				const at = Date.now();
				await d.reload();
				console.log(`LAB ${route}: folded ${folded}, loaded again after ${Date.now() - at} ms`);
			} catch (error) {
				console.log(`LAB ${route} failed ${String(error).slice(0, 300)}`);
			}
		}
	});
});
