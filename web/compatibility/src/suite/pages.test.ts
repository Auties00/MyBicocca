// Every page at every configuration: the layout audit at each window size a desktop gives it (a phone
// or tablet in its own screen configuration), with the browser's folding bars folded first, the sheet
// a phone shows over the map and the month opened too, and, on phones offering WebGL, the map drawn.
// The sign-in page of the production build as well. The Profile beside the navigation rail is a pane
// over the calendar at its own address (the app's features/profile/pane.svelte.ts), a page elsewhere:
// either way its address stays, and it shows.
import { pages } from '../config/pages.ts';
import { area, scenario } from './context.ts';
import type { Device } from '../devices/device.ts';
import type { Site } from '../site/contract.ts';
import { audit, boxes, named, path, resize, shown, until, visit } from './steps.ts';
import { setTimeout as delay } from 'node:timers/promises';

/**
 * The Profile, as a page or as the pane over the calendar: loaded beside the rail it goes by the
 * calendar and comes back to its own address with the pane open, so the address and the Profile's own
 * content (a heading, or the pane) are what is checked.
 */
async function profileShown(d: Device, site: Site, route: string) {
	const wanted = new URL(site.url('demo', route)).pathname;
	await until(() => path(d), (p) => p === wanted, `the Profile at ${wanted}, as a page or a pane`);
	await until(
		async () => (await d.call('exists', ['dialog[open]'], { again: true })) || (await d.call('exists', ['main h1'], { again: true })),
		(ok) => ok,
		'the Profile to show'
	);
	await shown(d, route);
}

area(() => {
	scenario('page login', async (_t, c) => {
		const d = c.device;
		const sizes = boxes(d);
		const problems: string[] = [];
		await visit(d, c.site, 'login', { build: 'prod' });
		for (const box of sizes) {
			if (box) await resize(d, box);
			await audit(d, `login at ${named(box)}`).catch((e: Error) => problems.push(e.message));
		}
		if (problems.length) throw Error(problems.join(' || '));
	});

	for (const route of pages)
		scenario(`page ${route}`, async (_t, c) => {
			const d = c.device;
			const sizes = boxes(d);
			const profile = route.startsWith('profile');
			if (sizes[0]) await resize(d, sizes[0]);
			await visit(d, c.site, route, { redirect: profile });
			const problems: string[] = [];
			for (const box of sizes) {
				if (box) await resize(d, box);
				if (profile) await profileShown(d, c.site, route);
				const where = named(box);
				await audit(d, where).catch((e: Error) => problems.push(e.message));
				if (await d.call('openSheet', [])) {
					await delay(700);
					await audit(d, `${where} with the sheet open`).catch((e: Error) => problems.push(e.message));
					await d.call('closeSheet', []);
					await delay(400);
				}
			}
			// Where the browser offers WebGL the map must have drawn; elsewhere its fallback shows (the
			// emulators draw in software, and the iPad Pro simulator has WebGL off).
			if (route.split(/[/?]/)[0] === 'map' && !c.site.noWebGL) {
				const map = await d.call('map', [], { again: true });
				if (map.webgl2)
					await until(() => d.call('map', [], { again: true }), (m) => m.drawn, 'the map to draw', 20_000).catch((e: Error) =>
						problems.push(e.message)
					);
				else if (!map.fallback) problems.push(`No WebGL, and no fallback shown: ${JSON.stringify(map)}`);
			}
			await shown(d, route);
			if (problems.length) throw Error(problems.join(' || '));
		});
});
