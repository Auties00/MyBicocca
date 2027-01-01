// A lab: whether the width a page is laid out at on an opened foldable comes from its viewport line.
import { area, scenario, start } from '../../context.ts';
start();
area(() => {
	scenario('lab29', async (_t, c) => {
		const d = c.device;
		for (const route of ['__ci/plain', 'services'])
			for (const content of ['as it is', 'none', 'width=device-width, initial-scale=1', 'width=460, initial-scale=1, maximum-scale=1']) {
				await d.open(c.site.url('demo', route));
				console.log(`LAB ${route}: ${(await d.call('labMeta' as never, [content] as never, { again: true })) as unknown as string}`);
			}
	});
});
