// A translation stand-in: the page's text rewritten as a browser's translator does (each text node
// wrapped in <font> and made longer), on pages and with the dialog open. The app must not break when
// its text nodes are taken away, must keep working through a navigation, and must still lay out.
import { area, scenario } from '../context.ts';
import { layerNamed, PIN } from '../layers.ts';
import { audit } from '../check.ts';
import { onceFree } from '../press.ts';
import { runSteps } from '../steps.ts';
import { settled, until } from '../wait.ts';
import { shown, visit } from '../visit.ts';

area(() => {
	for (const route of ['services', 'calendar?view=week', 'elearning/5101', 'services/exams'])
		scenario(`translated ${route}`, async (_t, c) => {
			const d = c.device;
			await visit(d, c.site, route);
			const rewritten = await d.call('translate', [{ stretch: 1.4, language: 'de' }]);
			if (!rewritten) throw Error('The stand-in found no text to translate');
			await shown(d, `${route} translated`);
			await audit(d, `${route} translated`);
			// Through the app to another page: Svelte must not trip over the replaced nodes.
			const nav = '[data-shell-tabbar] a[data-shell-destination]:not([aria-current]), nav a[data-shell-destination]:not([aria-current])';
			if (await d.call('exists', [nav])) {
				const destination = await d.call('destination', [nav]);
				// That very link is pressed, scrolled to if need be: of several matches seek would take the
				// first one in reach, which is another destination where the first is out of sight (the rail
				// of android-36-phone-chrome-1 on its side at text 200 %, taller than its window, its
				// Calendario scrolled away: E-learning was pressed and /calendar waited for, CI run
				// 51780356296).
				// Its href is the address last shown there (TabMemory), the path with a query perhaps.
				const link = nav
					.split(', ')
					.flatMap((one) => [`${one}[href="${destination}"]`, `${one}[href^="${destination}?"]`])
					.join(', ');
				const own = await d.call('exists', [link]);
				if (!own) console.warn(`translated ${route}: no nav link leads to ${destination}; the first in reach is pressed`);
				await onceFree(() => d.press({ css: own ? link : nav }));
				await until(async () => new URL(await d.call('url', [], { again: true })).pathname, (p) => p === destination, `the app to reach ${destination}`, 30_000);
				await shown(d, `${destination} after translating`);
			}
		});

	scenario('translated dialog', async (_t, c) => {
		const d = c.device;
		await visit(d, c.site, 'settings/security');
		await d.call('translate', [{ stretch: 1.4, language: 'de' }]);
		await runSteps(d, layerNamed('pin-create').open);
		// Looked at once it is in place, as openPin waits: not while it is still fading in.
		await until(() => d.call('exists', [PIN.field], { again: true }), (e) => e, 'the dialog');
		await settled(d);
		await audit(d, 'the translated dialog');
		// Pressed as a person does, once it holds still.
		await runSteps(d, [{ do: 'press', css: PIN.cancel }]);
		await until(() => d.call('exists', [PIN.dialog], { again: true }), (e) => !e, 'Cancel to close the dialog');
	});
});
