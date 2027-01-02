// The app installed: a desktop app window (Chrome and Edge) or a Home Screen web app (iOS 26 and
// later). It must open standalone, without the browser's bars (on the screen, not by the page's word
// alone), and its dialog must lay out there.
import { area, scenario } from '../context.ts';
import { browserHere } from '../define.ts';
import { layerNamed, PIN } from '../layers.ts';
import { audit } from '../check.ts';
import { runSteps } from '../steps.ts';
import { shown, unlikeAnApp } from '../visit.ts';
import { until } from '../wait.ts';

area(() => {
	scenario('installed app', async (t, c) => {
		const d = c.device;
		const tab = await d.surroundings?.();
		const app = await d.install(c.site.url('demo', 'settings/security'));
		// Evidence of a failure is taken from the app's window.
		c.active = app;
		await shown(app, 'the installed app');
		const look = await app.call('appearance', [], { again: true });
		const wrong = unlikeAnApp(look, await app.surroundings?.(), tab);
		if (wrong.length) throw Error(`The installed app did not open as one: ${wrong.join('; ')}`);
		await runSteps(app, layerNamed('pin-create').open);
		await until(() => app.call('exists', [PIN.submit], { again: true }), (e) => e, 'the dialog');
		await audit(app, 'the dialog in the installed app');
		t.diagnostic(`Installed: ${app.info.screen}`);
		await app.close();
	}, { needs: { install: browserHere('cannot open the app as an installed app here') } });
});
