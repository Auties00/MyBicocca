// A lab: a dialog Firefox draws beside its place in a page a field had zoomed: what puts it right.
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { PNG } from 'pngjs';
import { area, scenario, start } from '../../context.ts';
import { layerNamed, openLayer } from '../../layers.ts';
start();
area(() => {
	scenario('lab31', async (_t, c) => {
		const d = c.device;
		const out = process.env.LAB_OUT!;
		mkdirSync(out, { recursive: true });
		const page = async (name: string, ...args: string[]) => (await d.call(name as never, args as never, { again: true })) as unknown as string;
		const TOP = 242, SCALE = 4;
		/** How far lower the screen shows the dialog than the page has it, in the page's px. */
		const beside = async (name: string) => {
			const { dialog, vv, y, seen } = JSON.parse(await page('labZoomed')) as { dialog: string; vv: string; y: number; seen?: string };
			const shot = await d.screenshot('screen');
			const { width: w, height: h, data } = PNG.sync.read(shot);
			const x = Math.round(w * 0.3);
			let from = -1, top = -1;
			for (let at = TOP + 8; at < h - 60 && top < 0; at++) {
				const i = (at * w + x) * 4;
				const white = data[i]! > 245 && data[i + 1]! > 245 && data[i + 2]! > 245;
				if (white && from < 0) from = at;
				if (!white && from >= 0) { if (at - from > 60) top = from; from = -1; }
			}
			const should = TOP + (Number(dialog.split(' ')[1]) - Number(vv.split(' ')[3])) * SCALE;
			const off = Math.round(((top - should) / SCALE) * 10) / 10;
			console.log(`LAB ${name}: drawn ${off} px lower; dialog ${dialog}, visible ${vv}, scrolled ${y}, seen ${seen}`);
			if (Math.abs(off) > 4) writeFileSync(`${out}/${name.replaceAll(/[^a-z0-9]+/gi, '-')}.png`, shot);
			return off;
		};
		const pan = async (by: number) => {
			await d.swipe({ x: 920, y: 1900 }, { x: 920, y: 1900 - by }, 400);
			await delay(900);
		};
		const tries: [string, () => Promise<unknown>][] = [
			['instant', () => page('labNudge', 'instant')],
			['overflow', () => page('labNudge', 'overflow')],
			['scroll', () => page('labNudge', 'scroll')],
			['a small drag beside it', () => pan(90)],
			['a long drag beside it', () => pan(400)]
		];
		for (let round = 1; round <= 10; round++) {
			try {
				await openLayer(d, c.site, layerNamed('coffeecapp-unlink'));
				await delay(1000);
				if (Math.abs(await beside(`${round} opened`)) <= 4) continue;
				await delay(8000);
				await beside(`${round} after 8 s`);
				for (let i = 0; i < tries.length; i++) {
					const [name, run] = tries[(i + round) % tries.length]!;
					await run();
					await delay(700);
					if (Math.abs(await beside(`${round} ${name}`)) <= 4) break;
				}
			} catch (error) {
				console.log(`LAB ${round} failed ${String(error).slice(0, 260)}`);
			}
		}
	});
});
