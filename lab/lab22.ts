// A lab: what lies under the app's own bar at the end of every page, a finger having scrolled there: Firefox's bar as after
// the first start, as after a second one, and kept in place by Firefox's own setting.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { pages } from '../../../config/pages.ts';
import { area, scenario, start } from '../../context.ts';
import { layerNamed } from '../../layers.ts';
import { runSteps, visit } from '../../steps.ts';
start();
const PREFS = '/data/data/org.mozilla.firefox/shared_prefs/fenix_preferences.xml';
area(() => {
	scenario('lab22', async (_t, c) => {
		const d = c.device;
		const out = process.env.LAB_OUT!;
		mkdirSync(out, { recursive: true });
		const sh = (script: string) => execFileSync('adb', ['shell'], { input: script + '\n', encoding: 'utf8', timeout: 30_000 });
		const end = async () => (await d.call('labEnd' as never, [] as never, { again: true })) as unknown as string;
		const first = await d.screenshot('screen');
		const [W, H] = [first.readUInt32BE(16), first.readUInt32BE(20)];
		const toEnd = async () => {
			let was = '';
			for (let i = 0; i < 14; i++) {
				await d.swipe({ x: W * 0.96, y: H * 0.72 }, { x: W * 0.96, y: H * 0.3 }, 260);
				await delay(350);
				const now = (JSON.parse(await end()) as { y: number }).y + '';
				if (now === was) break;
				was = now;
			}
			await delay(700);
		};
		const look = async (state: string, name: string, open: () => Promise<unknown>) => {
			try {
				await open();
				await delay(600);
				await toEnd();
				const said = await end();
				console.log(`LAB ${state} | ${name} | ${said}`);
				if (/CONTROL/.test(said)) writeFileSync(`${out}/${state}-${name.replaceAll(/[^a-z0-9]+/gi, '-').slice(0, 50)}.png`, await d.screenshot('screen'));
			} catch (error) {
				console.log(`LAB ${state} | ${name} | failed ${String(error).slice(0, 160)}`);
			}
		};
		const setup = (name: string) => async () => {
			const layer = layerNamed(name);
			await visit(d, c.site, layer.route);
			await runSteps(d, layer.open.slice(0, -1));
		};
		const few = ['services/library/bookings/9001', 'services', 'settings', 'services/fees'];
		const all = async (state: string, routes: readonly string[]) => {
			await look(state, 'setup: services', setup('onboarding-coffeecapp'));
			for (const route of routes) await look(state, route, () => visit(d, c.site, route));
		};
		const blank = c.site.url('demo', '__ci/blank');
		await all('first', few);
		await d.reopen(blank);
		await all('second', few);
		execFileSync('adb', ['shell', 'am', 'force-stop', 'org.mozilla.firefox']);
		sh(`su 0 sh -c "sed 's#</map>#<boolean name=\\"pref_key_dynamic_toolbar\\" value=\\"false\\" /></map>#' ${PREFS} > /data/local/tmp/p.xml; cat /data/local/tmp/p.xml > ${PREFS}"`);
		console.log('LAB kept by the setting: ' + sh(`su 0 grep -o 'pref_key_dynamic_toolbar[^/]*' ${PREFS}`).trim().slice(-120));
		await d.reopen(blank);
		await all('kept', pages);
	});
});
