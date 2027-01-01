// A lab: what gives Firefox's bar its folding back after a second start: its settings visited, or Home and back.
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { area, scenario, start } from '../../context.ts';
import { visit } from '../../steps.ts';
start();
area(() => {
	scenario('lab21', async (_t, c) => {
		const d = c.device;
		const adb = (...args: string[]) => execFileSync('adb', ['shell', ...args], { encoding: 'utf8', timeout: 30_000 });
		const folds = async (name: string) => {
			const did: boolean[] = [];
			for (let i = 0; i < 2; i++) {
				await visit(d, c.site, 'services');
				await delay(1000);
				did.push(await d.bars!.fold());
			}
			console.log(`LAB ${name}: folded ${did.join(' ')}`);
		};
		const step = async (name: string, what: () => Promise<unknown>) => {
			try {
				await what();
				await folds(name);
			} catch (error) {
				console.log(`LAB ${name} failed ${String(error).slice(0, 250)}`);
			}
		};
		const blank = c.site.url('demo', '__ci/blank');
		await folds('at first');
		for (let round = 1; round <= 2; round++) {
			await step(`${round} opened again`, () => d.reopen(blank));
			await step(`${round} Home and back`, async () => {
				adb('input', 'keyevent', '3');
				await delay(3000);
				adb('monkey', '-p', 'org.mozilla.firefox', '-c', 'android.intent.category.LAUNCHER', '1');
				await delay(4000);
			});
			await step(`${round} the other place of the bar, in the settings`, () => d.bars!.place!('bottom'));
			await step(`${round} and back to the top`, () => d.bars!.place!('top'));
		}
	});
});
