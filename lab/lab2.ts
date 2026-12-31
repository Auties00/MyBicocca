// A lab in the app: where a control at a page's end stands, and what a finger there meets, as Firefox's bar goes.
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { layers } from '../../../config/scenarios.ts';
import { area, scenario, start } from '../../context.ts';
import { runSteps } from '../../steps.ts';
start();
area(() => {
	scenario('lab2', async (_t, c) => {
		const d = c.device;
		const out = process.env.LAB_OUT!;
		mkdirSync(out, { recursive: true });
		const say = async (css: string, text: string, over: string) => (await d.call('lab' as never, [css, text, over] as never, { again: true })) as unknown as string;
		const swipe = async (from: number, to: number) => {
			const png = await d.screenshot('screen');
			const x = Math.round(png.readUInt32BE(16) / 2), h = png.readUInt32BE(20);
			await d.swipe({ x, y: Math.round(h * from) }, { x, y: Math.round(h * to) }, 450);
			await delay(1500);
		};
		const told = (name: string, lines: string[]) => console.log(`LAB ${name} | ${lines.join(' | ')}`);
		const booking = layers.find((l) => l.name === 'library-cancel')!;
		const cancel = ['main button', 'Cancella prenotazione', 'nav'] as const;
		const fresh = async () => {
			await d.open(c.site.url('demo', '__ci/blank'));
			await d.open(c.site.url('demo', booking.route));
			await delay(6000);
		};
		await fresh();
		let lines = [`before ${await say(...cancel)}`];
		await d.call('scrollPlace', [9999]);
		await delay(1500);
		lines.push(`script to the end ${await say(...cancel)}`);
		for (let n = 1; n <= 2; n++) { await swipe(0.7, 0.4); lines.push(`up ${n} ${await say(...cancel)}`); }
		await swipe(0.4, 0.7);
		lines.push(`down ${await say(...cancel)}`);
		for (let n = 1; n <= 3; n++) { await swipe(0.7, 0.4); lines.push(`up ${n} ${await say(...cancel)}`); }
		writeFileSync(`${out}/booking-back-and-on.png`, await d.screenshot('screen'));
		told('booking, by a script first', lines);
		await fresh();
		lines = [];
		for (let n = 1; n <= 5; n++) { await swipe(0.7, 0.4); lines.push(`up ${n} ${await say(...cancel)}`); }
		writeFileSync(`${out}/booking-finger.png`, await d.screenshot('screen'));
		told('booking, by a finger', lines);
		const setup = layers.find((l) => l.name === 'onboarding-coffeecapp')!;
		const row = ['main .step-list button', 'CoffeecApp', '.dock-wrap'] as const;
		await d.open(c.site.url('demo', '__ci/blank'));
		await d.open(c.site.url('demo', setup.route));
		await runSteps(d, setup.open.slice(0, -1));
		await delay(1500);
		lines = [`before ${await say(...row)}`];
		for (let n = 1; n <= 3; n++) { await swipe(0.7, 0.4); lines.push(`up ${n} ${await say(...row)}`); }
		await delay(4000);
		lines.push(`4 s later ${await say(...row)}`);
		writeFileSync(`${out}/setup-finger.png`, await d.screenshot('screen'));
		told('setup, by a finger', lines);
	});
});
