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
	scenario('lab12', async (_t, c) => {
		const d = c.device;
		const out = process.env.LAB_OUT!;
		mkdirSync(out, { recursive: true });
		const page = async (name: string, ...args: unknown[]) => (await d.call(name as never, args as never, { again: true })) as unknown as string;
		const first = await d.screenshot('screen');
		const W = first.readUInt32BE(16), H = first.readUInt32BE(20);
		let top = 0, shot = 0;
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
		const f = flows.find((x) => x.name === 'assignment')!;
		let opened = false;
		for (let round = 1; round <= 3; round++)
			for (const kind of ['typed', 'after', 'nokeys', 'without']) {
					const off = kind === 'without' ? '1' : '';
					const name = kind + '-' + round;
					try {
						await d.open(c.site.url('demo', '__ci/blank'));
						await page('labOff', off);
						await d.open(c.site.url('demo', opened ? f.route + '/submit' : f.route));
						await runSteps(d, (opened ? f.steps.slice(2, 3) : f.steps.slice(0, 3)) as never);
						opened = true;
						await delay(1000);
						if (kind === 'nokeys' || kind === 'without') await page('labCss', '.bar { margin-block-start: 700px !important }');
						await up();
						await delay(1500);
						if (kind === 'typed' || kind === 'after') await runSteps(d, [{ do: 'press', css: 'main [contenteditable]' }] as never);
						await delay(2500);
						await page('labTop', '0');
						await delay(1500);
						const was = await say('.bar');
						if (kind === 'nokeys' || kind === 'without') await page('labCss', '.bar .state { display: none !important }');
						else execFileSync('adb', ['shell', 'input', 'text', 'ciao']);
						await delay(3000);
						if (kind === 'after') { execFileSync('adb', ['shell', 'input', 'keyevent', '4']); await delay(3000); }
						writeFileSync(out + '/' + name + '.png', await d.screenshot('screen'));
						console.log('LAB ' + name + ' | ' + JSON.stringify(was) + ' | ' + JSON.stringify(await say('.bar')));
					} catch (error) { console.log('LAB ' + name + ' failed ' + String(error).slice(0, 150)); }
				}
		void course; void layers; void shot;
	});
});
