// A lab: how a browser that is open becomes a free window on this Android.
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { area, scenario, start } from '../../context.ts';
start();
area(() => {
	scenario('lab3', async (_t, c) => {
		const d = c.device;
		await d.open(c.site.url('demo', '__ci/blank'));
		const sh = (...a: string[]) => { try { return execFileSync('adb', ['shell', ...a], { encoding: 'utf8', timeout: 60_000 }); } catch (e) { return `failed: ${String(e).slice(0, 200)}`; } };
		const pkg = 'org.mozilla.firefox';
		const tasks = () => sh('dumpsys', 'activity', 'activities').split('\n').filter((l) => /^\s*\* (Task|TaskRecord)\{|^\s*Task id #|mWindowingMode=|Stack #/.test(l) && /firefox|settings|Task id|Stack #/.test(l)).map((l) => l.trim().slice(0, 190)).slice(0, 6).join(' ;; ');
		const say = async (name: string) => { await delay(2500); console.log(`LAB ${name} | ${tasks()}`); };
		const comp = sh('cmd', 'package', 'resolve-activity', '--brief', pkg).trim().split('\n').pop()!;
		console.log(`LAB component ${comp} | freeform ${sh('settings', 'get', 'global', 'enable_freeform_support').trim()} resizable ${sh('settings', 'get', 'global', 'force_resizable_activities').trim()}`);
		await say('at first');
		console.log('LAB answer | ' + sh('am', 'start', '-W', '--windowingMode', '5', '-n', comp).replace(/\s+/g, ' '));
		await say('as the suite does');
		sh('input', 'keyevent', 'HOME');
		await delay(1500);
		console.log('LAB answer | ' + sh('am', 'start', '-W', '--windowingMode', '5', '-n', comp).replace(/\s+/g, ' '));
		await say('from the home screen');
		sh('am', 'start', '-W', '--windowingMode', '5', '-a', 'android.settings.SETTINGS');
		await say('another app free');
		console.log('LAB answer | ' + sh('am', 'start', '-W', '--windowingMode', '5', '-n', comp).replace(/\s+/g, ' '));
		await say('over another free app');
		sh('am', 'force-stop', pkg);
		console.log('LAB answer | ' + sh('am', 'start', '-W', '--windowingMode', '5', '-n', comp).replace(/\s+/g, ' '));
		await say('begun anew');
	});
});
