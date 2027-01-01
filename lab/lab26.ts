// A lab: whether a page gets room at its end where nothing is missing there: a long page, one a little longer than the
// window, and the same with a dialog open over it, each drawn up by a finger three times.
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { area, scenario, start } from '../../context.ts';
import { runSteps, visit } from '../../steps.ts';
start();
area(() => {
	scenario('lab26', async (_t, c) => {
		const d = c.device;
		const out = process.env.LAB_OUT!;
		mkdirSync(out, { recursive: true });
		const said = async () => {
			const { y, most, inner, lvh, pad } = JSON.parse((await d.call('labEnd' as never, [] as never, { again: true })) as unknown as string) as Record<string, unknown>;
			return `${y}/${most} in ${inner} of ${lvh} room ${pad}`;
		};
		const first = await d.screenshot('screen');
		const shown = (await d.call('viewport', [], { again: true })) as unknown as { devicePixelRatio: number };
		const scale = d.info.platform === 'ios' ? shown.devicePixelRatio : 1;
		const [W, H] = [first.readUInt32BE(16) / scale, first.readUInt32BE(20) / scale];
		const draw = async (name: string) => {
			const all = [await said()];
			for (let i = 0; i < 4; i++) {
				await d.swipe({ x: W * 0.5, y: H * 0.66 }, { x: W * 0.5, y: H * 0.36 }, 300);
				await delay(1200);
				all.push(await said());
			}
			console.log(`LAB ${name} | ${all.join(' ; ')}`);
			writeFileSync(`${out}/${name.replaceAll(' ', '-')}.png`, await d.screenshot('screen'));
		};
		const step = async (name: string, what: () => Promise<unknown>) => {
			try {
				console.log(`LAB ${name}: ${JSON.stringify(await what())}`);
				await draw(name);
			} catch (error) {
				console.log(`LAB ${name} failed ${String(error).slice(0, 260)}`);
			}
		};
		await step('long', async () => {
			await visit(d, c.site, 'settings');
			for (let i = 0; i < 3; i++) await d.swipe({ x: W * 0.5, y: H * 0.7 }, { x: W * 0.5, y: H * 0.3 }, 250);
			return 'settings';
		});
		const tall = async () => {
			await visit(d, c.site, 'settings');
			return d.call('labTall' as never, ['28'] as never);
		};
		await step('between', tall);
		await step('dialog over it', async () => {
			const made = await tall();
			await runSteps(d, [{ do: 'press', css: 'button[aria-label^=Cerca], button.search', text: '' }, { do: 'see', css: 'dialog.palette[open]' }] as never);
			if (d.keyboard && (await d.keyboard.shown())) await d.keyboard.hide();
			return made;
		});
	});
});
