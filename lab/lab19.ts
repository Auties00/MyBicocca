// A lab: why no finger folds Firefox's bar once it was started a second time: its settings for the bar before and after,
// and the start with and without the extras.
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { FIREFOX_EXTRAS } from '../../../devices/android/browsers.ts';
import { area, scenario, start } from '../../context.ts';
import { visit } from '../../steps.ts';
start();
area(() => {
	scenario('lab19', async (_t, c) => {
		const d = c.device;
		const sh = (command: string) => {
			try {
				return execFileSync('adb', ['shell', command], { encoding: 'utf8', timeout: 20_000 }).trim();
			} catch (error) {
				return 'failed ' + String(error).slice(0, 80);
			}
		};
		const settings = () => sh(`su 0 sh -c 'cat /data/data/org.mozilla.firefox/shared_prefs/fenix_preferences.xml' | grep -iE 'toolbar|scroll|accessib|first|cfr' | tr -d '\\n' | tr -s ' '`).slice(0, 1400);
		const services = () => sh('settings get secure enabled_accessibility_services') + ' / touch ' + sh('settings get secure touch_exploration_enabled') + ' / ' + sh('dumpsys accessibility | grep -iE "touchExploration|isEnabled|UiAutomation|Ui Automation" | head -4 | tr -s " " | tr "\\n" ";"');
		const folds = async (name: string) => {
			const did: boolean[] = [];
			for (let i = 0; i < 2; i++) {
				await visit(d, c.site, 'services');
				await delay(1000);
				did.push(await d.bars!.fold());
			}
			console.log(`LAB ${name}: folded ${did.join(' ')}`);
		};
		const blank = c.site.url('demo', '__ci/blank');
		await folds('at first');
		console.log('LAB settings at first ' + settings());
		console.log('LAB services at first ' + services());
		await d.reopen(blank);
		await folds('opened again');
		console.log('LAB settings after ' + settings());
		console.log('LAB services after ' + services());
		const all = [...FIREFOX_EXTRAS];
		const as = (...extras: string[]) => void FIREFOX_EXTRAS.splice(0, FIREFOX_EXTRAS.length, ...extras);
		for (const [name, extras] of [['no extras', []], ['automationtest alone', all.slice(0, 3)], ['performancetest alone', all.slice(3)], ['both', all], ['no extras once more', []]] as const) {
			as(...extras);
			try {
				await d.reopen(blank);
				await folds(name);
			} catch (error) {
				console.log(`LAB ${name} failed ${String(error).slice(0, 250)}`);
			}
		}
		as(...all);
	});
});
