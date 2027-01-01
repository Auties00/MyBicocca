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
	for (let part = 1; part <= 3; part++)
		scenario(`probe keys ${part}`, async (_t: unknown, c: any) => {
			const d = c.device;
			note('started');
			await visit(d, c.site, 'login', { build: 'prod' });
			const fields = ['dialog[open] input[name=username]', 'dialog[open] input[name=password]'];

			note('visited');
			await runSteps(d, toEsse3);
			note('at the sign-in');
			let taps = 0, none = 0, second = 0;
			for (const end = Date.now() + 9 * 60_000; Date.now() < end; ) {
				const css = fields[taps % 2];
				if (taps % 4 < 4) await d.fill({ css }, taps % 2 ? 'prova-ci' : 'm.rossi99').catch((e: Error) => note(`${part} fill ${taps}: ${e.message.slice(0, 200)}`));
				else {
					const before = await shown();
					await d.press({ css });
					const ms = await comes(6000);
					if (ms === undefined) {
						none++;
						const input = (await adb('shell', 'dumpsys', 'input_method')).split('\n').filter((l) => /mShowRequested|mInputShown|mServedView|mCurFocusedWindow|mShowExplicit/.test(l)).map((l) => l.trim()).join(' | ');
						await d.press({ css });
						const again = await comes(6000);
						if (again !== undefined) second++;
						note(`${part} tap ${taps}: no keyboard (shown before ${before}); a second tap ${again === undefined ? 'neither' : `after ${again} ms`}; ${input.slice(0, 500)}`);
					}
				}
				taps++;
				if (taps % 20 === 0) note(`${taps} taps, ${none} without`);
				await delay(100);
			}
			note(`${part}: ${taps} taps, no keyboard after ${none}, brought by a second tap ${second}`);
		});
});
