// A lab: a field's box after the keyboard has gone, as the screen shows it, with no mark of the suite drawn on it.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { flows } from '../../../config/scenarios.ts';
import { area, scenario, start } from '../../context.ts';
import { runSteps } from '../../steps.ts';
start();
area(() => {
	scenario('lab15', async (_t, c) => {
		const d = c.device;
		const out = process.env.LAB_OUT!;
		mkdirSync(out, { recursive: true });
		const page = async (name: string, ...args: unknown[]) => (await d.call(name as never, args as never, { again: true })) as unknown as string;
		const adb = (...args: string[]) => execFileSync('adb', ['shell', ...args], { encoding: 'utf8' });
		const first = await d.screenshot('screen');
		const W = first.readUInt32BE(16), TOP = 136;
		const keys = () => /mInputShown=true/.test(adb('dumpsys', 'input_method'));
		const say = (css: string) => page('lab', css, '', 'none');
		const tap = async (css: string) => {
			const said = await say(css);
			const at = /wide (\d+), control (-?[\d.]+) to (-?[\d.]+)/.exec(said);
			if (!at) throw Error('no field: ' + said);
			const y = TOP + ((Number(at[2]) + Number(at[3])) / 2) * (W / Number(at[1]));
			adb('input', 'tap', String(Math.round(W / 2)), String(Math.round(y)));
		};
		const press = (css: string, text?: string) => ({ do: 'press', css, ...(text === undefined ? {} : { text }) });
		const dispenser = flows.find((f) => f.name === 'coffeecapp-dispenser-scanner')!;
		const pinSet = flows.find((f) => f.name === 'app-lock-pin')!;
		const typed = async (name: string, css: string, text: string, drag = false) => {
			const n = Number(name.split('-').at(-1));
			for (let i = 0; i < 8 && !keys(); i++) await delay(120);
			if (!keys()) {
				await tap(css);
				for (let i = 0; i < 30 && !keys(); i++) await delay(120);
			}
			if (!keys()) throw Error('no keyboard');
			// Every other round something is typed, and the keyboard goes 0.1 to 0.9 s later.
			if (n % 2 === 0) adb('input', 'text', text);
			await delay(100 + ((n * 200) % 1000));
			if (drag) await d.swipe({ x: W * 0.8, y: 440 }, { x: W * 0.8, y: 250 }, 300);
			else adb('input', 'keyevent', '4');
			for (let i = 0; i < 8 && keys(); i++) await delay(250);
			await delay(1500);
			writeFileSync(`${out}/${name}-b.png`, await d.screenshot('screen'));
			await delay(3500);
			writeFileSync(`${out}/${name}-c.png`, await d.screenshot('screen'));
			console.log(`LAB ${name} | keyboard ${keys() ? 'still up' : 'gone'} | gone: ${await say(css)}`);
		};
		const scenes: [string, number, string, (name: string) => Promise<void>][] = [
			['control', 12, 'settings/security', async (name) => {
				await runSteps(d, [press('[name=app-lock]:not(:checked)')] as never);
				await page('labCss', '.dialog .body, .dialog .content { will-change: auto !important }');
				await typed(name, 'dialog[open] input', '24');
			}],
			['palette', 12, 'services', async (name) => {
				await runSteps(d, [press('button[aria-label^=Cerca], button.search', '')] as never);
				await typed(name, 'dialog.palette input', 'basi');
			}],
			['palette-drag', 4, 'services', async (name) => {
				await runSteps(d, [press('button[aria-label^=Cerca], button.search', '')] as never);
				await typed(name, 'dialog.palette input', 'basi', true);
			}],
			['code', 10, dispenser.route, async (name) => {
				const linked = (await say('main input[type=tel]')).endsWith('no control');
				await runSteps(d, dispenser.steps.slice(linked ? 3 : 0, dispenser.steps.findIndex((s) => 'text' in s && s.text === 'Scrivi il codice') + 1) as never);
				await typed(name, 'dialog[open] input', 'DEMO');
			}],
			['lock', 12, 'settings/security', async (name) => {
				await typed(name, 'dialog.gate input', '24');
			}]
		];
		for (const [scene, rounds, route, run] of scenes) {
			if (scene === 'lock') {
				await d.open(c.site.url('demo', '__ci/blank'));
				await d.open(c.site.url('demo', pinSet.route));
				await runSteps(d, pinSet.steps as never);
			}
			for (let round = 1; round <= rounds; round++) {
				const name = `${scene}-${round}`;
				try {
					await d.open(c.site.url('demo', '__ci/blank'));
					if (scene === 'lock') await page('labLock');
					await d.open(c.site.url('demo', route));
					await delay(1200);
					await run(name);
				} catch (error) {
					console.log(`LAB ${name} failed ${String(error).slice(0, 300)}`);
					writeFileSync(`${out}/${name}-x.png`, await d.screenshot('screen'));
					if (keys()) adb('input', 'keyevent', '4');
				}
			}
		}
	});
});
