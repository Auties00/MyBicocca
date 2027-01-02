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
	scenario('probe keys', async (_t: unknown, c: any) => {
		const d = c.device;
		for (let n = 1; n <= 6; n++) {
			await visit(d, c.site, 'login', { build: 'prod' });
			await runSteps(d, toEsse3);
			await d.fill({ css: 'dialog[open] input[name=username]' }, 'm.rossi99');
			(globalThis as any).plantLoss = true;
			const from = Date.now();
			const said = await d.fill({ css: 'dialog[open] input[name=password]' }, 'prova-ci').then(() => 'filled', (e: Error) => 'FAILED ' + e.message.slice(0, 200));
			(globalThis as any).plantLoss = false;
			note(`loss ${n}: ${said}, ${Date.now() - from} ms`);
		}
	});
});
