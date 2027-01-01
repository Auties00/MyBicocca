// A lab: whether Firefox's bar folds where it was started by its icon and the address came after, or by a link alone; and
// what lies under the app's bar at a page's end then.
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { area, scenario, start } from '../../context.ts';
import { layerNamed } from '../../layers.ts';
import { runSteps, visit } from '../../steps.ts';
start();
area(() => {
	scenario('lab23', async (_t, c) => {
		const d = c.device;
		const out = process.env.LAB_OUT!;
		mkdirSync(out, { recursive: true });
		const end = async () => (await d.call('labEnd' as never, [] as never, { again: true })) as unknown as string;
		const first = await d.screenshot('screen');
		const [W, H] = [first.readUInt32BE(16), first.readUInt32BE(20)];
		const look = async (state: string) => {
			const did: boolean[] = [];
			for (let i = 0; i < 2; i++) {
				await visit(d, c.site, 'services');
				await delay(1000);
				did.push(await d.bars!.fold());
			}
			console.log(`LAB ${state}: folded ${did.join(' ')}`);
			for (const route of ['services/library/bookings/9001', 'setup']) {
				const layer = layerNamed('onboarding-coffeecapp');
				await visit(d, c.site, route === 'setup' ? layer.route : route);
				if (route === 'setup') await runSteps(d, layer.open.slice(0, -1));
				for (let i = 0; i < 6; i++) {
					await d.swipe({ x: W * 0.96, y: H * 0.68 }, { x: W * 0.96, y: H * 0.35 }, 260);
					await delay(500);
				}
				await delay(600);
				console.log(`LAB ${state} | ${route} | ${await end()}`);
				writeFileSync(`${out}/${state}-${route.replaceAll('/', '-')}.png`, await d.screenshot('screen'));
			}
		};
		for (const icon of ['1', '', '1']) {
			if (icon) process.env.LAB_ICON = icon;
			else delete process.env.LAB_ICON;
			try {
				await d.reopen(c.site.url('demo', '__ci/blank'));
				await look(icon ? 'icon first' : 'link alone');
			} catch (error) {
				console.log(`LAB ${icon ? 'icon first' : 'link alone'} failed ${String(error).slice(0, 300)}`);
			}
		}
	});
});
