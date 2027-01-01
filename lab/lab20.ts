// A lab: whether Firefox's bar folds after a second start, with the UiAutomator server stopped before it and not.
import { setTimeout as delay } from 'node:timers/promises';
import { area, scenario, start } from '../../context.ts';
import { visit } from '../../steps.ts';
start();
area(() => {
	scenario('lab20', async (_t, c) => {
		const d = c.device;
		const folds = async (name: string) => {
			const did: boolean[] = [];
			for (let i = 0; i < 3; i++) {
				await visit(d, c.site, 'services');
				await delay(1000);
				did.push(await d.bars!.fold());
			}
			console.log(`LAB ${name}: folded ${did.join(' ')}`);
		};
		await folds('at first');
		for (const alone of ['1', '', '1', '', '1']) {
			process.env.LAB_ALONE = alone;
			if (!alone) delete process.env.LAB_ALONE;
			try {
				await d.reopen(c.site.url('demo', '__ci/blank'));
				await folds(alone ? 'server stopped before the start' : 'as it is');
			} catch (error) {
				console.log(`LAB ${alone || 'as it is'} failed ${String(error).slice(0, 250)}`);
			}
		}
	});
});
