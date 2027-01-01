// A lab: whether a finger folds Firefox's bar before and after the browser is closed and opened again.
import { setTimeout as delay } from 'node:timers/promises';
import { area, scenario, start } from '../../context.ts';
import { visit } from '../../steps.ts';
start();
area(() => {
	scenario('lab18', async (_t, c) => {
		const d = c.device;
		const folds = async (name: string) => {
			const did: boolean[] = [];
			for (let i = 0; i < 4; i++) {
				await visit(d, c.site, 'services');
				await delay(1000);
				did.push(await d.bars!.fold());
			}
			console.log(`LAB ${name}: folded ${did.join(' ')}`);
		};
		await folds('at first');
		for (let i = 1; i <= 6; i++) {
			await d.reopen(c.site.url('demo', '__ci/blank'));
			await folds(`opened again ${i}`);
		}
	});
});
