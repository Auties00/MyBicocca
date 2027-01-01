// A lab: a dialog in a page Firefox left zoomed in: what the page says of its place, what the screen shows, and where taps land.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { area, scenario, start } from '../../context.ts';
import { layerNamed, openLayer } from '../../layers.ts';
start();
area(() => {
	scenario('lab27', async (_t, c) => {
		const d = c.device;
		const out = process.env.LAB_OUT!;
		mkdirSync(out, { recursive: true });
		const page = async (name: string, ...args: string[]) => (await d.call(name as never, args as never, { again: true })) as unknown as string;
		for (let round = 1; round <= 7; round++) {
			try {
				await openLayer(d, c.site, layerNamed('coffeecapp-unlink'));
				await delay(1200);
				console.log(`LAB ${round} opened ${await page('labZoomed')}`);
				writeFileSync(`${out}/lab27-${round}-a.png`, await d.screenshot('screen'));
				// Taps on three places of the dialog that do nothing: the page says where it got them.
				await page('labWatch', 'none');
				const png = await d.screenshot('screen');
				const [W, H] = [png.readUInt32BE(16), png.readUInt32BE(20)];
				for (const [x, y] of [[0.5, 0.56], [0.25, 0.48]] as const) {
					execFileSync('adb', ['shell', 'input', 'tap', String(Math.round(W * x)), String(Math.round(H * y))]);
					await delay(700);
					console.log(`LAB ${round} tap ${Math.round(W * x)},${Math.round(H * y)}: ${await page('labTaps')}`);
				}
				console.log(`LAB ${round} after ${await page('labZoomed')}`);
				await delay(4000);
				console.log(`LAB ${round} 4 s later ${await page('labZoomed')}`);
				writeFileSync(`${out}/lab27-${round}-b.png`, await d.screenshot('screen'));
			} catch (error) {
				console.log(`LAB ${round} failed ${String(error).slice(0, 260)}`);
			}
		}
	});
});
