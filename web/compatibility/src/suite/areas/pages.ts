// Every page at every configuration: the layout audit at each window size a desktop gives it (a phone
// or tablet in its own screen configuration), and on one desktop of each engine whether it is drawn at
// the narrowest of them, with the browser's folding bars folded first, the sheet
// a phone shows over the map and the month opened too, and, on phones offering WebGL, the map drawn.
// The sign-in page of the production build as well, and the month on a small phone with its longest
// date. The Profile beside the navigation rail is a pane over the calendar at its own address (the app's
// features/profile/pane.svelte.ts), a page elsewhere: either way its address stays, and it shows.
// On a few targets the production build too, signed in: each page shows its data, and no error.
import { DRAWN_NARROW } from '../../config/matrix.ts';
import { ownWords, pages, SIGNED_IN_WITHOUT, signedInPages } from '../../config/pages.ts';
import { area, scenario } from '../context.ts';
import type { Device } from '../../devices/device.ts';
import type { Site } from '../../site/contract.ts';
import { demoTexts, fromTheDemo } from '../../site/demoTexts.ts';
import { boxes, fits, named, resize, type Box } from '../boxes.ts';
import { drawnPicture, viewportLook } from '../drawn.ts';
import { mayShift, SafariShift } from '../safariShift.ts';
import { lessonDay, signedIn, signIn } from '../signedIn.ts';
import { arrived, audit, fatal, sheetUp, shown, until, visit } from '../steps.ts';
import { setTimeout as delay } from 'node:timers/promises';
import { messageOf } from '../../errors.ts';

/**
 * What the Profile's own heading says at each of its addresses (the app's profileView.ts): the page's
 * header, or the pane's title. A course draws its own header, the course's name, as a page; as a pane
 * its title says "Insegnamento".
 */
function profileTitle(route: string): string | undefined {
	const at = route.split('?')[0];
	if (at === 'profile') return 'Profilo';
	if (at === 'profile/simulator') return 'Simulatore della media';
	if (at === 'profile/exams') return 'Libretto';
	return undefined;
}

/**
 * The Profile, as a page or as the pane over the calendar: loaded beside the rail it goes by the
 * calendar and comes back to its own address with the pane open. Its address must stay (or be the one
 * it goes on to at its width: a course beside the list), and the Profile itself show: its body
 * (`.profile`, the app's ProfileBody) in the page or the pane, under the heading its address has.
 */
async function profileShown(d: Device, site: Site, route: string) {
	// As a page or a pane; a course beside the list from 1280 px (config/pages.ts' LANDS).
	await arrived(d, site, route, { wait: true });
	await shown(d, route);
	const title = profileTitle(route);
	const found = async (css: string, text?: string) => (await d.call('seek', [{ css, text }], { again: true })) === 'found';
	// Looked at anew each time: as the window changes, the page may stand a moment longer before it is the pane.
	await until(
		async () => {
			if (await found('dialog[open] .profile')) return (await found('dialog[open] h2.title', title ?? 'Insegnamento')) ? 'shown' : 'the pane without its title';
			if (await found('main .profile')) return (await found('main h1', title)) ? 'shown' : 'the page without its heading';
			return 'neither page nor pane';
		},
		(state) => state === 'shown',
		`the Profile, in its page or its pane, under "${title ?? 'the course'}"`
	);
}

/**
 * Waits until the page shows something below its heading and what stands around it (a course's name, the way
 * back), which are there before any data is: a text of the demo's (a fee, a teacher, a dish), read from the
 * demo's own files, or on a page that shows none (config/pages.ts' ownWords) any text a person sees. A page
 * whose data never came, with its heading and no more, passed every other check: nothing of it lay wrong.
 */
async function filled(d: Device, route: string, own = ownWords(route)) {
	const texts = () => d.call('contentTexts', [!own], { again: true });
	if (own) await until(texts, (all) => all.length > 0, `${route} to show something below its heading`);
	else {
		const known = await demoTexts();
		await until(texts, (all) => fromTheDemo(all, known).length > 0, `${route} to show some of the demo's data below its heading`);
	}
}

/** Small phones with the browser's bars showing: the folded agenda and the floating button share a line. */
const LOW: Box[] = [
	[320, 568],
	[360, 640]
];

area((c) => {
	// "10 novembre": in Italian no date is wider in the heading's letters.
	scenario('the month on a small phone, its longest date', async (_t, c) => {
		const d = c.device;
		const low = d.info.platform === 'desktop' ? LOW.filter((box) => fits(d, box)) : [];
		const problems: string[] = [];
		for (const box of low.length ? low : [undefined]) {
			if (box) await resize(d, box);
			await visit(d, c.site, 'calendar?view=month&date=2026-11-10');
			try {
				await audit(d, `the month at ${named(box)}`);
			} catch (e) {
				if (fatal(e)) throw e;
				problems.push(messageOf(e));
			}
		}
		if (problems.length) throw Error(problems.join(' || '));
	});

	scenario('page login', async (_t, c) => {
		const d = c.device;
		const sizes = boxes(d);
		const problems: string[] = [];
		await visit(d, c.site, 'login', { build: 'prod' });
		for (const box of sizes) {
			if (box) await resize(d, box);
			await audit(d, `login at ${named(box)}`).catch((e: unknown) => problems.push(messageOf(e)));
		}
		if (problems.length) throw Error(problems.join(' || '));
	});

	for (const route of pages)
		scenario(`page ${route}`, async (t, c) => {
			const d = c.device;
			const sizes = boxes(d);
			const profile = route.startsWith('profile');
			if (sizes[0]) await resize(d, sizes[0]);
			await visit(d, c.site, route, { redirect: profile });
			const shift = mayShift(c.target) ? new SafariShift(d, c.site) : undefined;
			const problems: string[] = [];
			for (const box of sizes) {
				if (box) await resize(d, box);
				// The map's sheet slides to its place in the new size. On its way its handle is still under the window: the
				// audit scrolled to it, and the app raised the sheet (at 678 of 400 px, CI run 53061585957).
				if (route.split(/[/?]/)[0] === 'map') {
					const rest = await d.call('still', []);
					if (rest !== true) t.diagnostic(`${route} at ${named(box)}: ${rest}`);
				}
				if (profile) await profileShown(d, c.site, route);
				// Once, in the first window: the narrowest, with no list beside the page that could stand for it.
				if (box === sizes[0]) await filled(d, route).catch((e: unknown) => problems.push(messageOf(e)));
				// One desktop of each engine also looks that the page is drawn at that narrowest size, as the
				// paint area does at the window's own (drawn.ts).
				if (box === sizes[0] && DRAWN_NARROW.includes(c.target.id))
					await drawnPicture(`${route} at ${named(box)}`, () => viewportLook(d, true)).then(
						({ note }) => note && t.diagnostic(note),
						(e: unknown) => problems.push(messageOf(e))
					);
				const where = named(box);
				await audit(d, where, undefined, shift).catch((e: unknown) => problems.push(messageOf(e)));
				if (await d.call('openSheet', [])) {
					await delay(700);
					await audit(d, `${where} with the sheet open`, undefined, shift).catch((e: unknown) => problems.push(messageOf(e)));
					// The map's opens half way first, and only raised does its list scroll, to an end of its own. Then
					// down to its lowest place: closed by its handle it stays half way up, and opens at once to the top.
					if (route.split(/[/?]/)[0] === 'map') {
						await d.call('openSheet', []);
						await sheetUp(d)
							.then(() => audit(d, `${where} with the sheet raised`, undefined, shift))
							.catch((e: unknown) => problems.push(messageOf(e)));
						await d.call('lowerSheet', []);
						await until(() => d.call('exists', ['.sheet.peek']), (low) => low, 'the sheet over the map to be lowered again').catch((e: unknown) =>
							problems.push(messageOf(e))
						);
					} else await d.call('closeSheet', []);
					await delay(400);
				} else if (/^map(\?|$)/.test(route) && (await d.call('exists', ['.sheet button.handle[aria-expanded="true"]'])))
					// A building's or a room's opens half way, which in a low window is the top: looked at above as it stands.
					problems.push(`${where}: the sheet over the map was up before it was opened`);
			}
			// Where the browser offers WebGL the map must have drawn; elsewhere its fallback shows: the
			// emulators draw in software, and every iOS simulator runs with it off (WebGL brings down its
			// GPU stand-in: config/ios.ts IOS_DRAWS_MAP), where the fallback is all there is.
			if (route.split(/[/?]/)[0] === 'map') {
				const map = await d.call('map', [], { again: true });
				if (map.webgl2 && !c.site.noWebGL)
					await until(() => d.call('map', [], { again: true }), (m) => m.drawn, 'the map to draw', 20_000).catch((e: unknown) =>
						problems.push(messageOf(e))
					);
				else if (!map.fallback) problems.push(`No WebGL, and no fallback shown: ${JSON.stringify(map)}`);
			}
			await shown(d, route);
			if (shift) problems.push(...(await shift.judge()));
			if (problems.length) throw Error(problems.join(' || '));
		});

	// The app as students have it: signed in as they do, and asking the university, not the demo in the page.
	// The layout is the demo build's, checked above. One sign-in for all the pages, so a page that fails is
	// named and the others still run.
	if (signedIn(c.target))
		scenario(
			'signed in: every page',
			async (_t, c) => {
				const d = c.device;
				await signIn(d, c.site);
				const problems: string[] = [];
				for (const route of signedInPages)
					try {
						await d.open(c.site.url('prod', route.startsWith('calendar') ? `${route}&date=${lessonDay()}` : route));
						await shown(d, route);
						if (route.startsWith('profile')) await profileShown(d, c.site, route);
						else await arrived(d, c.site, route, { build: 'prod' });
						const without = SIGNED_IN_WITHOUT[route];
						await filled(d, route, ownWords(route) || without !== undefined);
						const states = async () => {
							const { errors, empties } = await d.call('states', [], { again: true });
							return [...errors, ...empties];
						};
						const says = (texts: string[]) => without === undefined || texts.some((text) => text.includes(without));
						// The page shows before its last answer came, which for a moment nothing in it tells: the course
						// without its programme, and without the words for that (CI run 53105291489, Firefox).
						const said = await until(states, says, route, 10_000).catch((error: unknown) => {
							if (fatal(error)) throw error;
							return states();
						});
						if (!says(said)) problems.push(`${route} no longer says "${without}": take it from SIGNED_IN_WITHOUT (config/pages.ts)`);
						// An empty state too: an answer missing from Esse3 (404) is nothing there to the app, not an error.
						const wrong = said.filter((text) => !without || !text.includes(without));
						if (wrong.length) problems.push(`${route} shows an error or nothing there: ${wrong.join(' | ')}`);
					} catch (error) {
						if (fatal(error)) throw error;
						problems.push(`${route}: ${messageOf(error)}`);
					}
				if (problems.length) throw Error(problems.join(' || '));
			},
			{ timeout: 30 * 60_000 }
		);
});
