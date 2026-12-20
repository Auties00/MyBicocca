// The app installed: a desktop app window (Chrome and Edge) or a Home Screen web app (iOS 26 and
// later). It must open standalone, without the browser's bars, and its dialog must lay out there.
import { area, scenario, skip } from '../context.ts';
import { layerNamed, PIN } from '../layers.ts';
import { audit, runSteps, shown, until } from '../steps.ts';

area(() => {
	scenario('installed app', async (t, c) => {
		const d = c.device;
		if (!d.install) skip(`${d.info.browser} on ${d.info.system} cannot open the app as an installed app here`);
		const app = await d.install(c.site.url('demo', 'settings/security'));
		// Evidence of a failure is taken from the app's window.
		c.active = app;
		await shown(app, 'the installed app');
		const look = await app.call('appearance', [], { again: true });
		if (!look.standalone) throw Error('The installed app is not standalone (display-mode)');
		await runSteps(app, layerNamed('pin-create').open);
		await until(() => app.call('exists', [PIN.submit], { again: true }), (e) => e, 'the dialog');
		await audit(app, 'the dialog in the installed app');
		t.diagnostic(`Installed: ${app.info.screen}`);
		await app.close();
	});
});
