// A lab: with Android's animations off, Firefox's bar folded away by a finger and another page opened: whether what is
// fixed takes the press under the finger. Each round on the next scenario's way (the blank page) and within one.
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { area, scenario, start } from '../../context.ts';
import { apply } from '../../settings.ts';
import { runSteps, visit } from '../../steps.ts';
start();
area(() => {
	scenario('lab17', async (_t, c) => {
		const d = c.device;
		const out = process.env.LAB_OUT!;
		mkdirSync(out, { recursive: true });
		await apply(d, { reducedMotion: true });
		for (let round = 1; round <= 6; round++) {
			const between = round % 2 === 1;
			try {
				await visit(d, c.site, 'services');
				const folded = await d.bars!.fold();
				if (between) await d.open(c.site.url('demo', '__ci/blank'));
				await d.open(c.site.url('demo', 'services/coffeecapp'));
				await delay(2500);
				writeFileSync(`${out}/lab17-${round}.png`, await d.screenshot('screen'));
				const at = Date.now();
				await runSteps(d, [{ do: 'press', css: 'button[aria-label^=Cerca], button.search', text: '' }, { do: 'see', css: 'dialog.palette[open]' }] as never);
				console.log(`LAB ${round} ${between ? 'between' : 'within'}: folded ${folded}, the press reached the search after ${Date.now() - at} ms; notes: ${(d.actionNotes?.() ?? []).join(' | ').slice(0, 400)}`);
			} catch (error) {
				console.log(`LAB ${round} ${between ? 'between' : 'within'} failed ${String(error).slice(0, 420)}`);
			}
		}
	});
});
