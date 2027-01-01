// A lab: a page's end under a finger, in a browser whose bar folds and in Firefox once it was opened again: what lies under
// the app's bar, and how much empty room stands below the last thing.
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { area, scenario, start } from '../../context.ts';
import { layerNamed } from '../../layers.ts';
import { runSteps, visit } from '../../steps.ts';
start();
area(() => {
	scenario('lab25', async (_t, c) => {
		const d = c.device;
		const out = process.env.LAB_OUT!;
		mkdirSync(out, { recursive: true });
		const end = async () => (await d.call('labEnd' as never, [] as never, { again: true })) as unknown as string;
		const first = await d.screenshot('screen');
		const [W, H] = [first.readUInt32BE(16), first.readUInt32BE(20)];
		const up = async (ms: number) => {
			await d.swipe({ x: W * 0.96, y: H * 0.68 }, { x: W * 0.96, y: H * 0.35 }, ms);
			await delay(700);
		};
		const look = async (state: string) => {
			for (const route of ['services/library/bookings/9001', 'settings/security', 'settings/privacy', 'services', 'setup']) {
				try {
					const layer = layerNamed('onboarding-coffeecapp');
					await visit(d, c.site, route === 'setup' ? layer.route : route);
					if (route === 'setup') await runSteps(d, layer.open.slice(0, -1));
					const said: string[] = [];
					for (let i = 1; i <= 9; i++) {
						await up(i % 2 ? 260 : 450);
						const { y, most, inner, under, pad } = JSON.parse(await end()) as Record<string, unknown>;
						said.push(`${y}/${most} in ${inner}${pad ? ' room ' + pad : ''}${(under as string[]).length ? ' UNDER ' + (under as string[])[0] : ''}`);
					}
					console.log(`LAB ${state} | ${route} | ${said.slice(-5).join(' ; ')}`);
					writeFileSync(`${out}/${state}-${route.replaceAll('/', '-')}.png`, await d.screenshot('screen'));
				} catch (error) {
					console.log(`LAB ${state} | ${route} failed ${String(error).slice(0, 250)}`);
				}
			}
		};
		await look('first');
		if (c.target.browser === 'firefox') {
			await d.reopen(c.site.url('demo', '__ci/blank'));
			await look('second');
		}
	});
});
