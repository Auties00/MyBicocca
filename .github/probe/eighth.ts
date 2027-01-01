// Probe, not part of the suite: Android's notification over the browser's bar, the text Chrome leaves out
// after the map, and how often a screenshot shows the marks late.
import { execFile } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
const SUITE = new URL('../../web/compatibility/src/', import.meta.url).href;
const { area, scenario } = await import(SUITE + 'suite/context.ts');
const { visit } = await import(SUITE + 'suite/steps.ts');
const { drawnPicture, viewportLook } = await import(SUITE + 'suite/drawn.ts');
const DIR = process.env.PROBE_DIR ?? '.';
mkdirSync(DIR, { recursive: true });
const note = (line: string) => {
	appendFileSync(`${DIR}/result.txt`, `${line}\n`);
	console.log(`PROBE ${line}`);
};
const run = promisify(execFile);
const adb = async (...args: string[]) => (await run('adb', ['-s', process.env.ANDROID_SERIAL ?? 'emulator-5554', ...args], { timeout: 60_000, maxBuffer: 1 << 28 }).catch((e: any) => ({ stdout: String(e.message).slice(0, 300) }))).stdout;
area(() => {
	note(`== ${process.env.TARGET_ID}`);
	scenario('probe notice', async (_t: unknown, c: any) => {
		note(`heads-up: ${(await adb('shell', 'settings', 'get', 'global', 'heads_up_notifications_enabled')).trim()}`);
		const all = await adb('shell', 'dumpsys', 'notification', '--noredact');
		writeFileSync(`${DIR}/notification.txt`, all);
		note(`Chrome's own: ${[...all.matchAll(/NotificationRecord\([^)]*pkg=com\.android\.chrome[^\n]*/g)].map((m) => m[0].slice(0, 200)).join(' | ') || 'none'}`);
		note(`titles: ${[...all.matchAll(/android\.title=([^\n]*)/g)].map((m) => m[1]).join(' | ')}`);
		const log = await adb('logcat', '-b', 'events', '-d');
		note(`events: ${log.split('\n').filter((l) => /notification_(enqueue|alert|visibility)/.test(l) && /chrome/.test(l)).slice(0, 12).map((l) => l.slice(0, 220)).join('\n  ')}`);
		note(`dropped down since the start: ${log.split('\n').filter((l) => /heads_up/i.test(l)).slice(0, 8).map((l) => l.slice(0, 160)).join(' | ') || 'never said'}`);
		if (!process.env.NEVER) return;
		for (const [name, value] of [['off', '0'], ['on, as before', '1']]) {
			await adb('shell', 'settings', 'put', 'global', 'heads_up_notifications_enabled', value);
			await adb('shell', 'am', 'force-stop', 'com.android.chrome');
			await delay(1500);
			await adb('shell', 'monkey', '-p', 'com.android.chrome', '1');
			for (let n = 0; n < 8; n++) {
				await delay(1000);
				const windows = await adb('shell', 'dumpsys', 'statusbar');
				const xml = (await adb('exec-out', 'uiautomator', 'dump', '/dev/tty')) as string;
				if (/notification_stack_scroller/.test(xml) || n === 7) {
					note(`heads-up ${name}: a notification dropped down over the browser ${/notification_stack_scroller/.test(xml) ? `after ${n + 1} looks` : 'never, in 8 looks'}`);
					writeFileSync(`${DIR}/notice-${value}.png`, await c.device.screenshot('screen'));
					writeFileSync(`${DIR}/notice-${value}.xml`, xml + '\n' + windows.slice(0, 4000));
					break;
				}
			}
		}
		await adb('shell', 'settings', 'put', 'global', 'heads_up_notifications_enabled', '0');
	});
	for (let part = 1; part <= 9; part++)
		scenario(`probe text ${part}`, async (_t: unknown, c: any) => {
			const d = c.device;
			const look = async (what: string) => {
				const said = await drawnPicture(what, () => viewportLook(d, false)).then(() => 'drawn', (e: Error) => e.message.slice(0, 160));
				note(`${part} ${what}: ${said}`);
				return said === 'drawn';
			};
			const end = Date.now() + 6 * 60_000;
			for (let n = 1; Date.now() < end; n++) {
				await adb('logcat', '-c');
				const egl = async () => ((await adb('logcat', '-d')).match(/eglDestroyContext failed|eglMakeCurrentImpl.*error|context lost|GL_OUT_OF/g) ?? []).length;
				for (const route of ['elearning/5101/video/510131', 'map', 'map/U01', 'map/U-BG/U-BERGAMO-0.AU.10']) {
					await visit(d, c.site, route);
					await look(`${n} ${route}`);
				}
				await visit(d, c.site, 'services/deadlines');
				const drawn = await look(`${n} services/deadlines`);
				note(`${part} ${n} EGL errors: ${await egl()} ${drawn ? 'with text' : 'NO TEXT'}`);
				if (drawn) continue;
				const id = `${DIR}/${part}-${n}`;
				writeFileSync(`${id}.png`, await d.screenshot('screen'));
				writeFileSync(`${id}-logcat.txt`, await adb('logcat', '-d', '-v', 'time'));
				writeFileSync(`${id}-gpu.txt`, (await adb('shell', 'dumpsys', 'meminfo')) + '\n====\n' + (await adb('shell', 'dumpsys', 'gfxinfo', 'com.android.chrome')));
				await visit(d, c.site, 'services/exams');
				await look(`${n} another page`);
				const gpu = async () => (await adb('shell', 'pidof', 'com.android.chrome:privileged_process0')).trim();
				const pid = await gpu();
				await d.open('chrome://gpucrash').catch((e: Error) => note(`${part} ${n} chrome://gpucrash: ${e.message.slice(0, 160)}`));
				await delay(3000);
				note(`${part} ${n} Chrome's GPU process ${pid}, now ${await gpu()}`);
				await visit(d, c.site, 'services/deadlines');
				await delay(4000);
				await look(`${n} the same page after that`);
				await visit(d, c.site, 'services/fees');
				await look(`${n} the next page after that`);
			}
		});
	scenario('probe marks', async (_t: unknown, c: any) => {
		const d = c.device;
		const end = Date.now() + 12 * 60_000;
		for (let n = 1; Date.now() < end; n++) {
			await visit(d, c.site, 'services/results/1001031');
			const from = Date.now();
			await d.press({ css: 'main button', text: 'Accetta' });
			const first = Date.now();
			await d.press({ css: 'dialog[open] .buttons button:last-child' }).then(
				() => note(`${n}: ${first - from} and ${Date.now() - first} ms`),
				(e: Error) => note(`${n}: ${first - from} ms and FAILED: ${e.message.slice(0, 300)}`)
			);
		}
	});
});
