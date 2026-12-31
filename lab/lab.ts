// A lab: which pages, by how much they are longer than their window, Firefox scrolls by a script and by a finger.
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { area, scenario, start } from '../../context.ts';
start();
area(() => {
	scenario('lab', async (_t, c) => {
		const d = c.device;
		const out = process.env.LAB_OUT!;
		mkdirSync(out, { recursive: true });
		const say = async () => {
			const v = await d.call('viewport', [], { again: true });
			return `${Math.round(v.scrollY * 10) / 10} of a window ${v.innerHeight}, visual ${Math.round(v.visual.height)} at ${Math.round(v.visual.offsetTop)}`;
		};
		for (const [over, box] of [[21, ''], [21, 'auto'], [21, 'contain'], [133, ''], [133, 'contain']] as const) {
			const page = `lab.html?o=${over}&box=${box}`;
			const lines: string[] = [];
			await d.open(c.site.url('demo', '__ci/blank'));
			await d.open(c.site.url('demo', page));
			await delay(1200);
			lines.push(`before ${await say()}`);
			await d.call('scrollPlace', [9999]);
			lines.push(`script at once ${await say()}`);
			await delay(1500);
			lines.push(`script later ${await say()}`);
			writeFileSync(`${out}/${over}-${box || 'none'}-script.png`, await d.screenshot('screen'));
			await d.open(c.site.url('demo', '__ci/blank'));
			await d.open(c.site.url('demo', page));
			await delay(1200);
			const png = await d.screenshot('screen');
			const x = Math.round(png.readUInt32BE(16) / 2), h = png.readUInt32BE(20);
			for (let n = 1; n <= 3; n++) {
				await d.swipe({ x, y: Math.round(h * 0.75) }, { x, y: Math.round(h * 0.48) }, 450);
				await delay(1500);
				lines.push(`swipe ${n} ${await say()}`);
			}
			await d.call('scrollPlace', [9999]);
			await delay(1500);
			lines.push(`folded, then script ${await say()}`);
			writeFileSync(`${out}/${over}-${box || 'none'}-finger.png`, await d.screenshot('screen'));
			console.log(`LAB ${over} ${box || 'none'} | ${lines.join(' | ')}`);
		}
	});
});
