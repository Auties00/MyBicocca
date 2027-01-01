// Probe, not part of the suite: does the keyboard come each time a finger goes from one field to the other?
import { writeSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
const SUITE = new URL('../../web/compatibility/src/', import.meta.url).href;
writeSync(1, 'PROBE loading\n');
const { area, scenario } = await import(SUITE + 'suite/context.ts');
writeSync(1, 'PROBE context\n');
const { visit, runSteps } = await import(SUITE + 'suite/steps.ts');
const toEsse3 = [{"do":"press","css":"main button","text":"Inizia"},{"do":"see","css":"main h1","text":"Scegli la lingua"},{"do":"press","css":"main button","text":"Continua"},{"do":"see","css":"main h1","text":"Scegli il tuo stile"},{"do":"press","css":"main button","text":"Continua"},{"do":"see","css":"main h1","text":"Scegli la luminosità"},{"do":"press","css":"main button","text":"Continua"},{"do":"see","css":"main h1","text":"Collega Esse3"},{"do":"press","css":"main button","text":"Accedi a Esse3"}];
const note = (line: string) => void writeSync(1, `PROBE ${new Date().toISOString().slice(11, 19)} ${line}\n`);
note('loaded');
const run = promisify(execFile);
const adb = async (...args: string[]) => (await run('adb', ['-s', process.env.ANDROID_SERIAL ?? 'emulator-5554', ...args], { timeout: 60_000, maxBuffer: 1 << 28 })).stdout;
const shown = async () => /mInputShown=true/.test(await adb('shell', 'dumpsys', 'input_method'));
const comes = async (ms: number) => {
	const start = Date.now();
	while (Date.now() - start < ms) {
		if (await shown()) return Date.now() - start;
		await delay(150);
	}
	return undefined;
};
area(() => {
	const count: Record<string, { taps: number; none: number; second: number; down: number }> = {};
	for (let part = 1; part <= 6; part++)
		scenario(`probe keys ${part}`, async (_t: unknown, c: any) => {
			const d = c.device;
			const fields = ['dialog[open] input[name=username]', 'dialog[open] input[name=password]'];
			for (const page of part % 2 ? ['plain', 'app'] : ['app', 'plain']) {
				const cell = (count[page] ??= { taps: 0, none: 0, second: 0, down: 0 });
				if (page === 'plain') {
					await d.open(c.site.url('demo', '__ci/plain'));
					await d.call('tapProbe', ['dialog']);
				} else {
					await visit(d, c.site, 'login', { build: 'prod' });
					await runSteps(d, toEsse3);
				}
				await d.press({ css: fields[0] });
				await comes(8000);
				let n = 1;
				for (const end = Date.now() + 5 * 60_000; Date.now() < end; n++) {
					const before = await shown();
					if (!before) {
						cell.down++;
						await d.press({ css: fields[(n + 1) % 2] });
						await comes(8000);
					}
					cell.taps++;
					await d.press({ css: fields[n % 2] });
					// Firefox may take it down and bring it again: what stays counts.
					await delay(1500);
					const ms = await comes(6000);
					if (ms === undefined) {
						cell.none++;
						await d.press({ css: fields[n % 2] });
						const again = await comes(6000);
						if (again !== undefined) cell.second++;
						note(`${page} tap ${n} to ${n % 2 ? 'password' : 'username'}: no keyboard; a second tap ${again === undefined ? 'neither' : `after ${again} ms`}`);
					}
				}
				note(JSON.stringify(count));
			}
		}, { timeout: 15 * 60_000 });
});
