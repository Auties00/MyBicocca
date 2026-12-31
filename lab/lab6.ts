// A lab: a bar that sticks to the window's foot after the browser's own bar has folded away: where it is laid
// out, where it is drawn, and what a tap meets beside it and on it. First a made page of several heights, then the app.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { PNG } from 'pngjs';
import { flows, layers } from '../../../config/scenarios.ts';
import { area, scenario, start } from '../../context.ts';
import { runSteps } from '../../steps.ts';
start();
type Said = { none?: boolean; y: number; window: number; client: number; page: number; wide: number; top: number; bottom: number; position: string; end: string; marks: string };
area(() => {
	scenario('lab6', async (_t, c) => {
		const d = c.device;
		const out = process.env.LAB_OUT!;
		mkdirSync(out, { recursive: true });
		const page = async (name: string, ...args: unknown[]) => (await d.call(name as never, args as never, { again: true })) as unknown as string;
		const first = await d.screenshot('screen');
		const W = first.readUInt32BE(16), H = first.readUInt32BE(20);
		let top = 0;
		const tap = (y: number, x = 0.4) => execFileSync('adb', ['shell', 'input', 'tap', String(Math.round(W * x)), String(Math.round(y))]);
		const say = async (css: string) => JSON.parse(await page('labBarSay', css)) as Said;
		/** From where to where the bar's colour is drawn, in the page's pixels. */
		const drawn = (png: Buffer, scale: number) => {
			const { width, height, data } = PNG.sync.read(png);
			const rows: number[] = [];
			for (let y = 0; y < height; y++) {
				let n = 0;
				for (let x = 0; x < width; x += 4) { const i = (y * width + x) * 4; if (data[i]! > 225 && data[i + 1]! < 40 && data[i + 2]! > 225) n++; }
				if (n > 12) rows.push(y);
			}
			return rows.length ? [(rows[0]! - top) / scale, (rows.at(-1)! + 1 - top) / scale].map((v) => Math.round(v)) : [];
		};
		const look = async (name: string, css: string) => {
			const s = await say(css);
			if (s.none) return console.log(`LAB ${name} | no bar`);
			const scale = W / s.wide;
			// Where the page starts on the screen now: the browser's bar may be over it.
			await page('labBarTaps');
			tap(H * 0.42, 0.97);
			await delay(700);
			const heard = /pointerdown (-?\d+)/.exec(await page('labBarTaps'));
			if (heard) top = H * 0.42 - Number(heard[1]) * scale;
			const png = await d.screenshot('screen');
			writeFileSync(`${out}/${name.replaceAll(/[^a-z0-9]+/gi, '-')}.png`, png);
			const [from, to] = drawn(png, scale);
			const lines = [`top ${Math.round(top)}, y ${s.y}, window ${s.window}/${s.client}, page ${s.page}, bar ${s.top}-${s.bottom} ${s.position} ${s.end} [${s.marks}], drawn ${from}-${to}`];
			if (from !== undefined) {
				for (const [what, y] of [['over', from - 12], ['on', (from + Math.min(to!, s.window)) / 2], ['foot', Math.min(to!, s.window) - 8]] as const) {
					tap(top + y * scale, what === 'on' ? 0.85 : 0.4);
					await delay(900);
					lines.push(`${what} ${Math.round(y)}: ${await page('labBarTaps')}`);
				}
			}
			console.log(`LAB ${name} | ${lines.join(' | ')}`);
		};
		const up = (from = 0.6, to = 0.35) => d.swipe({ x: W * 0.8, y: H * from }, { x: W * 0.8, y: H * to }, 450);
		const down = () => d.swipe({ x: W * 0.8, y: H * 0.35 }, { x: W * 0.8, y: H * 0.6 }, 450);
		const course = async (name: string, css: string) => {
			await look(`${name} before`, css);
			await up();
			await delay(1500);
			await look(`${name} folded`, css);
			await up();
			await delay(1500);
			await look(`${name} further`, css);
			for (let i = 0; i < 6; i++) await up(0.65, 0.25);
			await delay(1500);
			await look(`${name} at the end`, css);
			await down();
			await delay(1500);
			await look(`${name} back`, css);
		};
		await d.open(c.site.url('demo', '__ci/blank'));
		await page('labBarMake', '2000', '0');
		await delay(500);
		const small = (await say('.made-bar')).client;
		for (const [length, end] of [[small + 1200, 0]] as const) {
			await d.open(c.site.url('demo', '__ci/blank'));
			await page('labBarMake', String(length), String(end));
			await page('labBarWatch', '.made-bar');
			await delay(500);
			await course(`made ${length} end ${end}`, '.made-bar');
		}
		const layer = (name: string) => layers.find((l) => l.name === name)!;
		const flow = (name: string) => flows.find((l) => l.name === name)!;
		const cases = [
			['quiz', layer('quiz-leave').route, layer('quiz-leave').open.slice(0, -1), '.dock'],
			['assignment', flow('assignment').route, flow('assignment').steps.slice(0, 3), '.bar'],
			['setup', layer('onboarding-coffeecapp').route, layer('onboarding-coffeecapp').open.slice(0, -1), '.dock-wrap'],
			['check-in', 'services/library/bookings/9001', [], '.bar'],
			['appointment', flow('appointment').route, [flow('appointment').steps[0], { do: 'press', css: 'main button, main label', text: ':' }], '.bar'],
			['questionnaire', layer('questionnaire-leave').route, layer('questionnaire-leave').open.slice(0, 2), '.bar'],
			['study plan', 'services/study-plan/edit', [], '.bar']
		] as const;
		for (const [name, route, steps, css] of cases) {
			try {
				await d.open(c.site.url('demo', '__ci/blank'));
				await d.open(c.site.url('demo', route));
				await runSteps(d, [...steps] as never);
				await delay(1500);
				await page('labBarWatch', css);
				await delay(500);
				await course(name, css);
				if (name === 'assignment') {
					await up();
					await delay(1500);
					await down().catch(() => {});
					await up();
					await delay(1000);
					await runSteps(d, [{ do: 'press', css: 'main [contenteditable]' }] as never);
					await delay(3000);
					const s = await say(css);
					writeFileSync(`${out}/typing.png`, await d.screenshot('screen'));
					console.log(`LAB typing | ${JSON.stringify(s)}`);
				}
			} catch (error) { console.log(`LAB ${name} | failed: ${String(error).slice(0, 200)}`); }
		}
	});
});
