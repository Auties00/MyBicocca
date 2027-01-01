// Turning the device: the dialog comes back exactly as it was after turning twice (its parts to the
// hundredth of a pixel, and the picture), a tablet turned on several pages keeps its layout, turning
// while typing keeps the field in sight, and swiping behind a dialog (bars folding or coming back)
// never takes its buttons away. Desktops turn by swapping the window's sides.
// A phone stays upright (owner's decision, 25 Dec 2026; suite/upright.ts): turned, the app covers the
// page with a message asking to turn it back, and turned back the page is as it was. On phones the
// scenarios that turned it give way to "a turned phone asks to be turned back" and those after it.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import type { Device } from '../../devices/device.ts';
import type { Target } from '../../config/schema.ts';
import type { Viewport } from '../../page/contract.ts';
import { asWide, movedAside, movedBehind, pictured, restored, type Part } from '../pixels.ts';
import { barsAstray, withTheWindow } from '../otherBar.ts';
import { area, scenario, skip, undo } from '../context.ts';
import { fits, PHONE, resize, type Box } from '../boxes.ts';
import { cannotOpen, layerNamed, onLesson, openPin, PIN } from '../layers.ts';
import { audit, fatal, inspect, keyboardUp, onceFree, runSteps, settled, sheetUp, shown, until, untilSaying, visit } from '../steps.ts';
import { calendarFlows } from '../../config/scenarios.ts';
import { messageShows, noMessage, staysUpright, turn as turnUpright, TURNED_BY } from '../upright.ts';
import { messageOf } from '../../errors.ts';
import { keyboardGone } from '../keyboardGone.ts';
import { afreshIfStuck, heightComesBack, keysAreHeard } from '../keyboardStuck.ts';

/** Turns the device, or swaps a window's sides; returns how to turn it back. */
async function turn(d: Device, to: 'portrait' | 'landscape', phone: Box = PHONE) {
	if (d.orientation) await d.orientation.set(to);
	else {
		if (!d.window?.emulated || !fits(d, phone)) skip(`${d.info.browser} on ${d.info.system} can neither turn nor be as narrow as a phone`);
		await resize(d, to === 'portrait' ? phone : [phone[1], phone[0]]);
	}
	await settled(d);
}

/**
 * A still picture of the dialog: once its parts hold still, and once the picture is as wide as the part
 * of the page the screen shows, in the screen's pixels (a window or screen can lag behind what the page
 * already knows of a turn). That width is the visual viewport's, at its scale: `innerWidth` is rounded
 * to whole CSS pixels (392 for the 392.7 of a 1080-pixel screen at 2.75), and on a screen narrower than
 * 320 CSS pixels the app lays a 320-pixel page out at a smaller scale (app.html), so `innerWidth` times
 * the pixel ratio missed the picture by 2 to 4 pixels, or by the page's scale, on 35 phones of CI run
 * 51320866412. A desktop's scroll bar beside the page is in the picture too (`pictured`).
 *
 * Two pictures in a row must be alike: Firefox on Android 10 had drawn only the upper left of the screen
 * after its zoom on the field, before any turn (CI run 51976516744). Five looks at most: a page that stays
 * so is compared as it is.
 */
async function still(d: Device): Promise<[Buffer, string, Viewport, Part]> {
	let last: string | undefined;
	await until(
		async () => {
			const now = await d.call('dialogPlaces', []);
			const same = now === last;
			last = now;
			if (!same) await delay(300);
			return same;
		},
		(same) => same,
		'a still dialog',
		30_000
	);
	const viewport = await d.call('viewport', []);
	const { devicePixelRatio } = viewport;
	const shown = pictured(viewport, d.info.platform === 'desktop');
	const wide = Math.round(shown * devicePixelRatio);
	const look = () =>
		until(
			() => d.screenshot('viewport'),
			(png) => asWide(png, shown, devicePixelRatio).fits,
			`a picture as wide as the page (${wide} pixels)`,
			20_000,
			300
		);
	let picture = await look();
	for (let looks = 1; looks < 5; looks++) {
		await delay(300);
		const next = await look();
		const same = restored(picture, next).same;
		picture = next;
		if (same) break;
	}
	if ((await d.call('dialogPlaces', [])) !== last) return still(d);
	const { rect } = await d.call('inspect', [PIN.dialog]);
	return [picture, last!, viewport, dialogIn(picture, rect ?? [0, 0, 0, 0], viewport)];
}

/**
 * The whole screen and the dialog in it, the page found by its marks: on an iPhone with iOS 27 the page starts
 * 8 pt below the status bar's end, where a picture of the viewport takes it to start, and the dialog compared
 * by that lay 24 px off: a strip of the page above it counted as the dialog's (CI run 52878852159, 0.25%).
 */
async function onScreen(d: Device): Promise<[Buffer, Part] | undefined> {
	const { rect } = await d.call('inspect', [PIN.dialog]);
	const { visual } = await d.call('viewport', []);
	const seen = await d.pagePlace?.();
	return rect && seen?.place && [seen.png, partAt(rect, visual, seen.place.scale, seen.place)];
}

/** The open dialog in a picture of what the screen shows, by its edges in the page. */
function dialogIn(picture: Buffer, rect: number[], { visual, devicePixelRatio }: Viewport): Part {
	return partAt(rect, visual, asWide(picture, visual.width * visual.scale, devicePixelRatio).scale * visual.scale);
}

/** What has these edges in the page, in a picture where the page starts at `start`. */
function partAt([left, top, right, bottom]: number[], visual: Viewport['visual'], scale: number, start = { left: 0, top: 0 }): Part {
	const at = (n: number) => Math.round(n * scale);
	return {
		left: Math.round(start.left + (left - visual.offsetLeft) * scale),
		top: Math.round(start.top + (top - visual.offsetTop) * scale),
		width: at(right - left),
		height: at(bottom - top),
		corner: at(ROUND)
	};
}

/** How round a dialog's corners are at most, in CSS pixels. */
const ROUND = 32;

/**
 * Android's one-time hint over a page shown full screen, answered as a person does where it stands (its
 * "Ok"): while it stands, Back goes to it, not to the page. Said in the report; nothing where none came,
 * as on every later full screen of the same install.
 */
async function answerFullScreenHint(t: { diagnostic(message: string): void }, d: Device, when: string): Promise<void> {
	const hint = await d.fullScreenHint?.();
	if (hint) t.diagnostic(`${when}: Android's full-screen hint answered as a person does: ${hint}`);
	else if (d.info.platform === 'android') t.diagnostic(`${when}: no full-screen hint of Android's: it is confirmed ahead in the emulator's setup`);
}

/**
 * Presses a control of the player's, whose controls step aside after 3 s of playing: at once `pointer-events:
 * none` while still fading, so a press at a control meets the picture (`.surface`) instead (Chrome 159, turned,
 * CI run 51880505847, "meets div.surface"). They can go between the search for the control and the press, so
 * the press is made, and where it fails for just that, with the picture under the control now, one real tap on
 * the picture's upper middle, where no control stands, brings the controls back fresh, as a person does, and the
 * press is made again: two rounds at most, each said in the report with how long it took. Only the picture is
 * tapped away: anything else over the control fails the press as it is. Never a click from the page.
 */
async function pressShowing(t: { diagnostic(message: string): void }, d: Device, css: string): Promise<void> {
	const stepped = (error: unknown) => /meets div\.surface|pointer-events none/.test(messageOf(error));
	for (let round = 0; ; round++) {
		const started = Date.now();
		if ((await d.call('pressMeets', [css], { again: true })) === 'picture') {
			const view = await d.call('viewport', []);
			const bars = (await d.bars?.measure().catch(() => undefined)) ?? { top: 0, bottom: 0 };
			const at = { x: Math.round((view.innerWidth / 2) * view.devicePixelRatio), y: Math.round(bars.top + view.innerHeight * 0.25 * view.devicePixelRatio) };
			await d.swipe(at, at, 60);
			await until(() => d.call('pressMeets', [css], { again: true }), (meets) => meets === 'control', `${css} to take a press after a tap on the picture`, 5000);
			t.diagnostic(`${css}: the player's controls had stepped aside; one tap on the picture brought them back`);
		}
		try {
			await onceFree(() => d.press({ css }));
			if (round > 0) t.diagnostic(`${css}: pressed in round ${round + 1}, ${Date.now() - started} ms after it began`);
			return;
		} catch (error) {
			if (round >= 1 || !stepped(error) || (await d.call('pressMeets', [css], { again: true })) !== 'picture') throw error;
			t.diagnostic(`${css}: the controls stepped aside during the press (${Date.now() - started} ms after it began): once more`);
		}
	}
}

const FULL_SCREEN = 'button[aria-label="Schermo intero"]';
const NO_FULL_SCREEN = `The suite's own app has no full screen for its pages ("the player's full-screen button")`;
/** Whether the target is the suite's own app, which has no full screen for its pages. */
const hasNoFullScreen = (target: Target) => target.kind === 'android' && target.browser === 'webview';

area(() => {
	// On a phone, turned, the message covers the dialog (suite/upright.ts); turned back, the dialog must be as
	// it was all the same, though the message changed the page's width and what it showed meanwhile.
	scenario('dialog after turning twice', async (t, c) => {
		const d = c.device;
		const upright = staysUpright(c.target, c.screen);
		await turn(d, 'portrait');
		await openPin(d, c.site);
		await d.call('blur', []);
		if (d.keyboard) await keyboardGone(d.keyboard);
		await delay(500);
		const [before, placed, seenBefore, box] = await still(d);
		// Safari on an iPhone with iOS 26.5 may draw the page behind the dialog a screen pixel aside (below).
		const safari265 = upright && c.target.kind === 'ios' && /^26\.5(\.|$)/.test(c.target.version);
		// Safari on an iPhone with iOS 27 may change the look of its bar, and the window's height with it (below).
		const safari27 = upright && c.target.kind === 'ios' && /^27\./.test(c.target.version);
		const stood = safari265 || safari27 ? await d.call('standing', []) : undefined;
		const screenBefore = safari27 ? await onScreen(d) : undefined;
		await turn(d, 'landscape');
		if (upright) await messageShows(d, 'turned with the PIN dialog open');
		else await inspect(d, PIN.submit);
		await turn(d, 'portrait');
		await delay(500);
		const [after, moved, seenAfter, boxAfter] = await still(d);
		const screenAfter = safari27 ? await onScreen(d) : undefined;
		// Where Firefox enlarged the page, both are places within the part it shows (page/state.ts).
		const enlarged = (JSON.parse(placed) as unknown[])[2] === true;
		if (enlarged) t.diagnostic('Firefox enlarged the page: the dialog was compared within the part of it the screen shows');
		// Accepted as Safari's own, on iPhones with iOS 27 only: its bar came back in its other look, the window is a few
		// pixels higher or lower for it, and the whole dialog stands in its middle as before (suite/otherBar.ts). The
		// app's bars must be where they belong in it; of the pictures the dialog alone is compared.
		const bar = safari27 ? withTheWindow(placed, moved, seenBefore, seenAfter) : undefined;
		if (bar !== undefined) {
			const astray = barsAstray(stood!.over, (await d.call('standing', [])).over, seenAfter.innerHeight - seenBefore.innerHeight);
			if (astray) throw Error(`Safari drew its bar the other way after the turns, and ${astray}`);
			t.diagnostic(
				`known limit: Safari on iOS 27 drew its bar the other way after the phone was turned and turned back: the window went from ${seenBefore.innerHeight} to ${seenAfter.innerHeight} CSS px and the dialog, in its middle, ${Math.abs(bar).toFixed(2)} px ${bar < 0 ? 'up' : 'down'}; the app's bars stand where they belong in it, of the pictures the dialog alone was compared`
			);
		} else if (moved !== placed) throw Error(`The dialog moved${enlarged ? ' within the part of the page Firefox shows' : ''}: ${placed} became ${moved}; the page's window ${JSON.stringify(seenBefore)} became ${JSON.stringify(seenAfter)}`);
		// pixelmatch (suite/pixels.ts) leaves anti-aliased pixels out (text is never drawn twice exactly
		// alike) and allows NOTICEABLE, 0.2% of the pixels: a caret or a loading bar, never a moved part
		// of the dialog, whose places are compared to the hundredth of a pixel above. iOS 15 draws the
		// edges of the dialog's parts again a pixel aside after a turn (CI run 51497325102: 0.48%, the
		// parts in place): there an edge counts only where neither picture has its colour within a pixel.
		const ios15 = c.target.kind === 'ios' && /^15\./.test(c.target.version);
		// Firefox may show another part of a page it enlarged after the turns. The dialog follows it, the
		// page behind stands elsewhere on the screen: the dialog alone is compared then, and its edges, drawn
		// again at another fraction of a pixel, as on iOS 15 (0.35% of it, 0.001% so: CI run 51961277280).
		const [was, is] = [seenBefore, seenAfter].map(({ visual, devicePixelRatio }) =>
			[visual.offsetLeft, visual.offsetTop].map((n) => n * asWide(before, visual.width * visual.scale, devicePixelRatio).scale * visual.scale)
		);
		const apart = Math.max(...was.map((n, i) => Math.abs(n - is[i])));
		// Less than a pixel of the screen: the page behind stands where it stood, and counts.
		const elsewhere = enlarged && apart >= 1;
		const other = elsewhere || bar !== undefined;
		const at = (part: number[]) => part.map(Math.round).join(',');
		if (elsewhere) t.diagnostic(`Firefox shows another part of the page than before the turns (from ${at(was)} to ${at(is)}, in pixels of the screen): the dialog alone was compared`);
		// Safari's other bar: on the whole screen, where the page's place in the picture is known.
		const onTheScreen = bar !== undefined && screenBefore && screenAfter;
		const [[picture, part], [pictureAfter, partAfter]] = onTheScreen ? [screenBefore, screenAfter] : ([[before, box], [after, boxAfter]] as const);
		const within = other ? part : undefined;
		// The fraction of a pixel the app isn't told of (page/state.ts) can be one of the screen's or two.
		const shift = other ? { x: partAfter.left - part.left, y: partAfter.top - part.top } : undefined;
		const same = restored(picture, pictureAfter, { redrawn: ios15 || (enlarged && apart > 0) || bar !== undefined, within, shift, anyHeight: bar !== undefined });
		if (!same.same) {
			// Accepted as Safari's drawing, on iOS 15 and for this comparison only (iPhone SE, 15.5, 26 Dec 2026):
			// in some turns it draws the dialog up to one CSS pixel aside, while every place, scroll and window
			// the page can read is what it was. A picture that differs in anything but that one move still fails.
			const aside = ios15 && isDeepStrictEqual(seenBefore, seenAfter) ? movedAside(before, after, Math.round(seenAfter.devicePixelRatio)) : undefined;
			if (aside) {
				t.diagnostic(
					`known limit: Safari on iOS 15 drew the dialog ${Math.abs(aside.dx + aside.dy) / seenAfter.devicePixelRatio} CSS px ${aside.dy < 0 ? 'higher' : aside.dy > 0 ? 'lower' : aside.dx < 0 ? 'further left' : 'further right'} after the turns; all the page reads of its place is unchanged (${(same.share * 100).toFixed(2)}% of the picture)`
				);
				return;
			}
			// Accepted as Safari's drawing, on iOS 26.5 and for this comparison only (iPhone, 26 Dec 2026, every
			// time in 13 rounds): after the turns it draws the page behind the dialog one screen pixel higher,
			// 0.21% of the picture, while the place of every element at rest, every scroll and the window are what they
			// were. The dialog, the top bar and the tab bar, all three, must be drawn as before, to the pixel, and nothing
			// but that one move may have changed.
			const stands = safari265 && (await d.call('standing', []));
			if (stands && stood?.dialog && stood.over.length === 3 && isDeepStrictEqual(stood, stands) && isDeepStrictEqual(seenBefore, seenAfter)) {
				const scale = seenAfter.devicePixelRatio;
				const over = stood.over.map((o) => ({ left: o.left * scale, top: o.top * scale, right: o.right * scale, bottom: o.bottom * scale, radius: o.radius * scale }));
				const behind = movedBehind(before, after, over);
				if (behind) {
					t.diagnostic(
						`known limit: Safari on iOS 26.5 drew the page behind the dialog one screen pixel ${behind < 0 ? 'higher' : 'lower'} after the phone was turned and turned back (${(same.share * 100).toFixed(2)}% of the picture); the dialog, the bars and the place of everything at rest are unchanged`
					);
					return;
				}
			}
			await mkdir(join(c.results, 'turning'), { recursive: true });
			await writeFile(join(c.results, 'turning', 'before.png'), picture);
			await writeFile(join(c.results, 'turning', 'after.png'), pictureAfter);
			if (same.picture) await writeFile(join(c.results, 'turning', 'difference.png'), same.picture);
			throw Error(
				same.otherSize
					? 'The page came back at another size'
					: `The ${other ? 'dialog' : 'page'} did not return to its first appearance: ${(same.share * 100).toFixed(2)}% of it changed (turning/difference.png)`
			);
		}
	});

	// Upright, to the side and back on the pages whose layout changes most between a tablet's two widths (820
	// and 1180 on an iPad): the calendar's views, the lists beside their detail from 1024 px (ListDetail.svelte),
	// a course. After each turn the page must answer within 20 s: iPadOS 26.0 hung the calendar's day view for
	// good on the way to the side (27 Dec 2026). Without a turn, a window is resized across 1024 px in one go
	// (Chrome 120 and 124 crashed on that jump). In two, each well within a scenario's time on a slow iPad.
	for (const [name, routes] of [
		['calendar, map, services and settings', ['calendar?view=day', 'calendar?view=week', 'calendar?view=month', 'map', 'services', 'services/fees', 'settings/security']],
		['E-Learning, results and exam booking', ['elearning', 'elearning/5101', 'elearning/5101/forum/7101', 'elearning/catalog', 'services/results', 'services/exams/book']]
	] as const)
		scenario(`turning a tablet both ways: ${name}`, async (t, c) => {
			const d = c.device;
			if (d.orientation && staysUpright(c.target, c.screen)) skip('A phone stays upright: "a turned phone asks to be turned back"');
			const what = c.target.kind === 'ios' ? 'the iPad' : d.orientation ? 'the tablet' : 'the window';
			const problems: string[] = [];
			for (const route of routes) {
				const start = Date.now();
				await turn(d, 'portrait', [800, 1120]);
				await visit(d, c.site, route);
				for (const to of ['landscape', 'portrait'] as const) {
					// A page that hangs answers nothing, and on iOS the turn itself waits for it: 20 s from the turn on,
					// then said at once, by name, rather than at the scenario's end. Elsewhere the turn has its own
					// limit (Android turns a second time after 15 s, for up to 30 s more), and the page 20 s after it.
					const turned = (async () => {
						if (d.orientation) await d.orientation.set(to);
						else await resize(d, to === 'portrait' ? [800, 1120] : [1210, 640]);
						await d.call('pending', [], { timeout: 20_000 });
					})();
					const limit = c.target.kind === 'ios' ? 20 : 70;
					const failed: unknown = await Promise.race([turned.then(() => undefined, (e: unknown) => e), delay(limit * 1000, Error(`nothing within ${limit} s`), { ref: false })]);
					if (failed !== undefined) {
						if (fatal(failed)) throw failed;
						const why = `${route}: the page did not answer after ${what} was turned ${to === 'landscape' ? 'to the side' : 'upright'} (${messageOf(failed)})`;
						throw Error([...problems, why].join(' || '), { cause: failed });
					}
					await settled(d);
					await audit(d, `${route}, turned ${to === 'landscape' ? 'to the side' : 'upright'}`).catch((e: unknown) => problems.push(messageOf(e)));
					// The map's list ends in its sheet, which is lowered: in a low window the page scrolls too, and the
					// end of both is to come clear of the tab bar. Raised in two steps, and lowered again for the next turn.
					if (route === 'map' && (await d.call('exists', ['.sheet button.handle[aria-expanded="true"]']))) problems.push('map: the sheet over the map was up before it was opened');
					else if (route === 'map' && to === 'landscape' && (await d.call('openSheet', []))) {
						await delay(700);
						await d.call('openSheet', []);
						await sheetUp(d)
							.then(() => audit(d, 'map, turned to the side, with the sheet raised'))
							.catch((e: unknown) => problems.push(messageOf(e)));
						await d.call('lowerSheet', []);
						await delay(700);
						if (!(await d.call('exists', ['.sheet.peek']))) problems.push('map: the sheet over the map is not lowered again');
					}
				}
				t.diagnostic(`${route}: ${((Date.now() - start) / 1000).toFixed(1)} s`);
			}
			if (problems.length) throw Error(problems.join(' || '));
		});

	scenario('probe rail', async (_t, c) => {
		const d = c.device;
		const { mkdir, writeFile } = await import('node:fs/promises');
		const folder = c.results + '/turned';
		await mkdir(folder, { recursive: true });
		let n = 0;
		const look = async (what: string) => {
			const name = String(++n).padStart(2, '0') + '-' + what.replace(/\W+/g, '-');
			console.log('PROBE', name, JSON.stringify(await d.call('turnedState', [], { again: true }).catch((e: unknown) => String(e))));
			await writeFile(folder + '/' + name + '.png', await d.screenshot('screen')).catch((e: unknown) => console.log('PROBE no picture', String(e)));
		};
		const swipe = async (share: number) => {
			const png = await d.screenshot('screen');
			const w = png.readUInt32BE(16), h = png.readUInt32BE(20);
			await d.swipe({ x: w * 0.55, y: h * (0.5 + share / 2) }, { x: w * 0.55, y: h * (0.5 - share / 2) }, 500).catch((e: unknown) => console.log('PROBE no swipe', String(e)));
			await delay(1500);
		};
		const part = async (name: string, run: () => Promise<void>) => {
			try {
				await run();
				console.log('PROBE part done', name);
			} catch (e) {
				if (fatal(e)) throw e;
				console.log('PROBE part threw', name, messageOf(e));
			}
		};
		const uprightFolded = async (route: string) => {
			await turn(d, 'portrait', [800, 1120]);
			await visit(d, c.site, route);
			await turn(d, 'landscape', [1210, 640]);
			const high = async () => ((await d.call('turnedState', [], { again: true })) as { inner: number[] }).inner[1]!;
			const before = await high();
			for (let i = 0; i < 4 && (await high()) <= before; i++) await swipe(0.4);
			await look(route + ' side');
			await turn(d, 'portrait', [800, 1120]);
			await delay(1500);
		};
		const keys = async (name: string) => {
			const field = 'main input:not([type=radio]):not([type=checkbox])';
			await d.call('watchRail', []);
			await keyboardUp(d, field);
			await delay(2500);
			console.log('PROBE', name, 'keys coming', JSON.stringify(await d.call('railSeen', [])).slice(0, 1400));
			await look(name + ' keys up');
			await d.call('watchRail', []);
			await d.keyboard!.hide();
			await delay(2500);
			console.log('PROBE', name, 'keys going', JSON.stringify(await d.call('railSeen', [])).slice(0, 1400));
			await look(name + ' keys gone');
		};
		await part('pointer', async () => {
			await visit(d, c.site, 'elearning');
			const asked = ['(pointer: coarse)', '(pointer: fine)', '(pointer: none)', '(any-pointer: coarse)', '(any-pointer: fine)', '(hover: hover)', '(any-hover: hover)'];
			for (const query of asked) console.log('PROBE media', query, await d.call('media', [query]));
			console.log('PROBE mark', await d.call('exists', ['html[data-firefox-android]']));
			const { execFileSync } = await import('node:child_process');
			const said = execFileSync('adb', ['shell', 'dumpsys', 'input'], { encoding: 'utf8', timeout: 30_000, maxBuffer: 1 << 26 });
			console.log('PROBE devices', JSON.stringify(said.split('\n').filter((l) => /^\s+(Device )?-?\d+: |Sources: |Classes: /.test(l)).map((l) => l.trim()).slice(0, 60)));
		});
		await part('rail', async () => {
			for (const route of ['elearning', 'settings']) {
				await uprightFolded(route);
				await look(route + ' turned');
				await swipe(0.4);
				await look(route + ' finger up');
				console.log('PROBE', route, 'script end', JSON.stringify(await d.call('scriptEnd', [], { timeout: 20_000 })));
				await look(route + ' after the script');
				await swipe(-0.4);
				await look(route + ' finger down');
			}
		});
		await part('keys with the bar', async () => {
			await turn(d, 'portrait', [800, 1120]);
			await visit(d, c.site, 'services/exams/book');
			await look('book first');
			await keys('bar out');
		});
		await part('keys with the bar folded', async () => {
			for (const route of ['elearning/catalog', 'services/exams/book']) {
				await uprightFolded(route);
				await look(route + ' turned');
				await keys(route + ' bar folded');
			}
		});
		await part('sheet', async () => {
			await d.apply!({ textScale: 2 });
			await turn(d, 'portrait', [800, 1120]);
			await visit(d, c.site, 'map');
			for (const to of ['landscape', 'portrait'] as const) {
				await turn(d, to, to === 'portrait' ? [800, 1120] : [1210, 640]);
				console.log('PROBE sheet', to, 'there', await d.call('exists', ['.sheet button.handle']), 'peek', await d.call('exists', ['.sheet.peek']));
				await look('map ' + to);
				await audit(d, 'map ' + to).then(() => console.log('PROBE sheet', to, 'audit ok'), (e: unknown) => console.log('PROBE sheet', to, 'audit', messageOf(e)));
				if (await d.call('openSheet', [])) {
					await delay(700);
					await d.call('openSheet', []);
					const from = Date.now();
					await sheetUp(d).then(() => console.log('PROBE sheet', to, 'up after', Date.now() - from, 'ms'));
					await look('map raised ' + to);
					await audit(d, 'map raised ' + to).then(() => console.log('PROBE sheet', to, 'raised audit ok'), (e: unknown) => console.log('PROBE sheet', to, 'raised audit', messageOf(e)));
					await d.call('lowerSheet', []);
					await delay(700);
					console.log('PROBE sheet', to, 'lowered', await d.call('exists', ['.sheet.peek']));
				}
			}
		});
	});

	scenario('turning while typing', async (_t, c) => {
		const d = c.device;
		if (!d.orientation || !d.keyboard) skip('Only phones and tablets turn with an on-screen keyboard up');
		if (staysUpright(c.target, c.screen)) skip(TURNED_BY);
		await d.orientation.set('portrait');
		await openPin(d, c.site);
		await keyboardUp(d, PIN.field);
		for (const to of ['landscape', 'portrait'] as const) {
			await d.orientation.set(to);
			await settled(d);
			if (!(await d.keyboard.shown())) continue;
			// What is typed must show; some keyboards leave hardly more than the field's own height.
			const { height } = await d.call('inspect', []);
			if (height >= 60) await inspect(d, PIN.field);
			else if (height >= 36 && !(await d.call('reachable', [PIN.field]))) throw Error(`The field is hidden in the ${height}px left`);
		}
		await d.keyboard.hide();
		await settled(d);
		await inspect(d, PIN.submit);
		await onceFree(() => d.press({ css: PIN.cancel }));
		await until(() => d.call('exists', [PIN.dialog], { again: true }), (e) => !e, 'Cancel to close the dialog');
	});

	scenario('swiping behind a dialog', async (_t, c) => {
		const d = c.device;
		if (!d.info.touch) skip('A mouse does not swipe the page behind a dialog');
		await openPin(d, c.site);
		if (d.keyboard && (await d.keyboard.shown())) await d.keyboard.hide();
		await settled(d);
		const png = await d.screenshot('screen');
		const width = png.readUInt32BE(16);
		const height = png.readUInt32BE(20);
		const x = Math.round(width / 2);
		for (const [from, to] of [
			[0.68, 0.3],
			[0.3, 0.68]
		]) {
			// Up, then down, through the middle of the screen as a thumb swipes: over the dialog
			// itself, which hands a drag it does not scroll to the page and the browser's bars behind it.
			await d.swipe({ x, y: Math.round(height * from) }, { x, y: Math.round(height * to) }, 380);
			await settled(d);
			// Browser bars that fold or return behind the dialog must not take its buttons away.
			await inspect(d, PIN.submit);
			await inspect(d, PIN.cancel);
		}
		await onceFree(() => d.press({ css: PIN.cancel }));
		await until(() => d.call('exists', [PIN.dialog], { again: true }), (e) => !e, 'Cancel to close the dialog');
	});

	// The phone turned with a sheet open and digits typed in its field: the message covers the whole
	// window, nothing beneath it can be reached by a finger, Tab or a screen reader, and turned back the
	// page, the sheet, the digits and the focus are as they were. Upright, with the keyboard up too, no
	// message. Each check fails either way: a message missing, or one where it must not be.
	scenario('a turned phone asks to be turned back', async (t, c) => {
		const d = c.device;
		if (!staysUpright(c.target, c.screen)) skip('Not a phone: it turns ("a turned tablet shows no message")');
		await turnUpright(d, 'portrait');
		await visit(d, c.site, 'services');
		await noMessage(d, 'upright');
		// The page scrolled down: turned and back, it stands where it stood.
		const placed = await d.call('scrollPlace', [300]);
		await turnUpright(d, 'landscape');
		await messageShows(d, `turned, the page scrolled to ${placed} px`);
		await turnUpright(d, 'portrait');
		await noMessage(d, 'turned back from the scrolled page');
		const back = await d.call('scrollPlace', [], { again: true });
		if (placed < 100) t.diagnostic(`The services page scrolls only ${placed} px here: the scroll place is not proven`);
		else if (Math.abs(back - placed) > 2) throw Error(`Turned back, the page stands at ${back} px, not at ${placed} px`);
		await openPin(d, c.site);
		await onceFree(() => d.fill({ css: PIN.field }, '2468'));
		if (d.keyboard) await untilSaying(d, () => d.keyboard!.shown(), (up) => up, 'the on-screen keyboard', 20_000);
		await noMessage(d, 'upright, the keyboard up');
		const before = await d.call('fieldKept', [PIN.field]);
		await turnUpright(d, 'landscape');
		await messageShows(d, 'turned, the PIN sheet open with digits typed');
		await turnUpright(d, 'portrait');
		await noMessage(d, 'turned back');
		const after = await d.call('fieldKept', [PIN.field], { again: true });
		if (!after) throw Error('Turned back, the PIN sheet is gone');
		if (after.value !== before?.value) throw Error(`Turned back, the field holds "${after.value}", not "${before?.value}"`);
		if (before?.focused && !after.focused) throw Error('Turned back, the field has lost the focus');
		if (after.focused) await keysAreHeard(c.target, d, (line) => t.diagnostic(line));
		await onceFree(() => d.press({ css: PIN.cancel }));
		await until(() => d.call('exists', [PIN.dialog], { again: true }), (e) => !e, 'Cancel to close the dialog');
	});

	// Opened while the phone already lies on its side, as a student may start it (the services page, and
	// the first page of the onboarding): the message at once, and turned upright the page is whole and
	// has its data.
	scenario('a phone opened while turned asks to be turned back', async (_t, c) => {
		const d = c.device;
		if (!staysUpright(c.target, c.screen)) skip('Not a phone: it turns ("a turned tablet shows no message")');
		for (const route of ['services', 'login']) {
			await d.open(c.site.url('demo', '__ci/blank'));
			await d.call('forget', []);
			await turnUpright(d, 'landscape');
			await d.open(c.site.url('demo', route));
			await messageShows(d, `${route} opened turned`);
			await turnUpright(d, 'portrait');
			await noMessage(d, `${route} turned upright`);
			await shown(d, `${route}, opened turned and then turned upright`, 45_000);
		}
	});

	// What lies in the browser's top layer as well, a menu and a toast: the message still covers it, and
	// turned back the menu is open again.
	scenario('the message over a menu and a toast', async (t, c) => {
		const d = c.device;
		if (!staysUpright(c.target, c.screen)) skip('Not a phone: it turns ("a turned tablet shows no message")');
		const menu = layerNamed('file-menu');
		await turnUpright(d, 'portrait');
		await visit(d, c.site, menu.route);
		await runSteps(d, menu.open);
		await untilSaying(d, () => d.call('layer', [], { again: true }), (kind) => kind !== null, 'the file menu to open');
		await turnUpright(d, 'landscape');
		await messageShows(d, 'turned with a menu open');
		await turnUpright(d, 'portrait');
		await noMessage(d, 'turned back with a menu open');
		if ((await d.call('layer', [], { again: true })) === null) throw Error('Turned back, the menu has closed');
		const flow = calendarFlows.find((f) => f.name === 'calendar-link')!;
		const toast = flow.steps.findIndex((s) => s.do === 'see' && s.css === '.toaster .message');
		if (toast < 0) throw Error('calendar-link has no step that sees its toast: nothing to turn over');
		await visit(d, c.site, flow.route, { redirect: true });
		await runSteps(d, flow.steps.slice(0, toast + 1));
		await turnUpright(d, 'landscape');
		// The toast may have gone by itself during the turn: said, so a pass over no toast is not taken for more.
		t.diagnostic(`The toast was ${(await d.call('exists', ['.toaster .message'], { again: true })) ? 'still there' : 'gone'} once the phone had turned`);
		await messageShows(d, 'turned with a toast showing');
		await turnUpright(d, 'portrait');
		await noMessage(d, 'turned back after the toast');
	});

	// A browser that has full screen for the page, or for the video alone (an iPhone), gets the player's
	// button; one that says it has none does not: a press would do nothing. That one is the suite's own app,
	// whose WebView has no `onShowCustomView`, like many apps that show a link inside themselves. Any other
	// browser saying so fails here, and so does a missing button.
	scenario("the player's full-screen button", async (t, c) => {
		const d = c.device;
		const player = layerNamed('player-menu');
		const why = await cannotOpen(d, player);
		if (why) skip(why);
		await visit(d, c.site, player.route, { player: false });
		// What the browser says needs no lesson: asked first, so that no device is let off it.
		const says = await d.call('fullScreen', []);
		if (hasNoFullScreen(c.target) !== (says === false)) throw Error(`${d.info.browser} on ${d.info.system} says ${says ?? 'nothing'} of full screen for a page`);
		await onLesson(d, c.site, player.route, async () => {
			// The controls come once the lesson has loaded, all at once.
			await until(() => d.call('exists', ['button[aria-label="Impostazioni di riproduzione"]'], { again: true }), (e) => e, "the player's controls", 60_000);
			await settled(d);
			const button = await d.call('exists', [FULL_SCREEN]);
			t.diagnostic(`Full screen for a page: the browser says ${says ?? 'nothing'}, the player shows ${button ? 'its button' : 'no button'}`);
			if (button !== (says !== false)) throw Error(button ? 'The player offers a full screen the browser does not have' : 'The player offers no full screen, and the browser has it');
		});
	});

	// A video in full screen may turn on a phone: no message over it; left while the phone is still turned,
	// the message at once; upright, the page again.
	scenario('a full-screen video turns on a phone', async (t, c) => {
		const d = c.device;
		if (!staysUpright(c.target, c.screen)) skip('Not a phone: it turns ("a turned tablet shows no message")');
		if (hasNoFullScreen(c.target)) skip(NO_FULL_SCREEN);
		if (!d.leaveVideo && !d.backKey) skip(`${d.info.browser} on ${d.info.system} has no Back key to leave full screen with`);
		const player = layerNamed('player-menu');
		const why = await cannotOpen(d, player);
		if (why) skip(why);
		await turnUpright(d, 'portrait');
		await visit(d, c.site, player.route, { player: false });
		// The controls come once the lesson has loaded, which a phone takes up to a minute for (player-menu's own step).
		const full = FULL_SCREEN;
		await onLesson(d, c.site, player.route, async () => {
			await until(() => d.call('exists', [full], { again: true }), (e) => e, "the player's full-screen button", 60_000);
			// The player sizes its video a few times as the lesson loads: pressed once it holds still.
			await settled(d);
			await pressShowing(t, d, full);
			await until(() => d.call('turnMessage', [], { again: true }), (m) => m.fullscreen, 'the video in full screen', 15_000);
		});
		await answerFullScreenHint(t, d, 'Full screen, upright');
		await turnUpright(d, 'landscape');
		await answerFullScreenHint(t, d, 'Full screen, turned');
		await noMessage(d, 'a full-screen video, turned');
		// Left by the player's own button, the system's on an iPhone ("Back while a video is full screen" is a
		// scenario of its own).
		if (d.leaveVideo) await d.leaveVideo();
		else await pressShowing(t, d, 'button[aria-label="Esci dallo schermo intero"]');
		await until(() => d.call('turnMessage', [], { again: true }), (m) => !m.fullscreen, 'the video out of full screen', 15_000);
		await messageShows(d, 'out of full screen, still turned');
		await turnUpright(d, 'portrait');
		await noMessage(d, 'out of full screen, upright');
	});

	// Android's Back leaves a full-screen video, as most people leave it, and stays on the lesson: upright, and
	// turned on a phone (where the message must not show while it plays full screen). Any Android browser, the
	// turn message or not.
	scenario('Back leaves a full-screen video', async (t, c) => {
		const d = c.device;
		if (!d.backKey) skip(`${d.info.browser} on ${d.info.system} has no Back key`);
		if (hasNoFullScreen(c.target)) skip(NO_FULL_SCREEN);
		const player = layerNamed('player-menu');
		const why = await cannotOpen(d, player);
		if (why) skip(why);
		const full = FULL_SCREEN;
		for (const to of ['portrait', 'landscape'] as const) {
			await turnUpright(d, 'portrait');
			await visit(d, c.site, player.route, { player: false });
			await onLesson(d, c.site, player.route, async () => {
				await until(() => d.call('exists', [full], { again: true }), (e) => e, "the player's full-screen button", 60_000);
				await settled(d);
				await pressShowing(t, d, full);
				await until(() => d.call('turnMessage', [], { again: true }), (m) => m.fullscreen, 'the video in full screen', 15_000);
			});
			await answerFullScreenHint(t, d, 'Full screen, upright');
			if (to === 'landscape') {
				await turnUpright(d, 'landscape');
				await answerFullScreenHint(t, d, 'Full screen, turned');
			}
			// Still full screen, now and a second later: a video that left it by itself on the turn would let Back pass
			// with nothing to leave.
			for (const wait of [0, 1000]) {
				if (wait) await delay(wait);
				const { fullscreen, screen } = await d.call('turnMessage', [], { again: true });
				if (!fullscreen) throw Error(`The video left full screen by itself, ${to === 'landscape' ? 'turned' : 'upright'}, before Back was pressed (${screen})`);
			}
			const at = await d.call('url', [], { again: true });
			// One Back, never a second.
			await d.backKey!();
			const left = await until(() => d.call('turnMessage', [], { again: true }), (m) => !m.fullscreen, 'the video out of full screen after Back', 15_000).then(
				() => true,
				() => false
			);
			// The address once the page holds still: a Back that also leaves the lesson may change it later.
			await settled(d);
			await delay(1000);
			const now = await d.call('url', [], { again: true });
			const how = to === 'landscape' ? 'turned' : 'upright';
			t.diagnostic(`Back with the video full screen, ${how}: ${left ? 'out of full screen' : 'still full screen after 15 s'}, ${now === at ? 'on the same page' : `now at ${new URL(now).pathname}`}`);
			if (!left) {
				// A hint that came late is named, not answered: the failure says what took the key.
				const late = await d.fullScreenHint?.(0, false);
				throw Error(`Back with the video full screen, ${how}, did not leave full screen in 15 s${late ? `; Android's full-screen hint stands over it: ${late}` : ''}`);
			}
			// Back leaves full screen and stays on the lesson.
			if (now !== at) throw Error(`Back with the video full screen, ${how}, left the lesson: from ${at} to ${now}`);
		}
		await turnUpright(d, 'portrait');
	});

	// Back while turned, once and then twice, with the PIN sheet open beneath the message and digits typed in
	// it. What Back does upright it may do turned as well, closing the sheet included (the sheet has no
	// history entry of its own): what happens to the sheet, the digits and the address is noted. It fails
	// only if Back leaves the app, or if the message goes while the phone still lies on its side. Two pages
	// of the app come first, so that going back through the history stays in the app. Safari may keep the visible part
	// at the keyboard's height with no keyboard up (its own fault, seen in Safari on iOS 27.2 and in its in-app view on
	// 15.5; keyboardStuck.ts): the app must put that right, or it fails. Once it is judged, the browser is started
	// afresh where the height is still so: the scenarios after it test the app again.
	scenario('Back while turned', async (t, c) => {
		const d = c.device;
		if (!staysUpright(c.target, c.screen)) skip('Not a phone: it turns ("a turned tablet shows no message")');
		undo(async (device, site) => void (await afreshIfStuck(c.target, device, site, (line) => t.diagnostic(line))));
		const app = new URL(c.site.url('demo', '')).origin;
		/** Where Back went: a page of the app's, or the scenario fails. */
		const inApp = async (when: string) => {
			const at = new URL(await d.call('url', [], { again: true }));
			if (at.origin !== app || at.pathname.startsWith('/__ci/')) throw Error(`${when}, the app is left, for ${at.origin}${at.pathname}`);
			return at.pathname;
		};
		await turnUpright(d, 'portrait');
		await visit(d, c.site, 'services');
		for (const route of ['elearning', 'settings/security']) {
			await d.open(c.site.url('demo', route));
			await shown(d, route);
		}
		await runSteps(d, layerNamed('pin-create').open);
		await until(() => d.call('exists', [PIN.field], { again: true }), (e) => e, 'the PIN dialog');
		await onceFree(() => d.fill({ css: PIN.field }, '2468'));
		await turnUpright(d, 'landscape');
		await messageShows(d, 'turned with the PIN sheet open');
		for (const times of ['once', 'twice']) {
			// With the keyboard up, the first Back only puts it away.
			const keyboard = d.keyboard ? await d.keyboard.shown().catch(() => false) : false;
			// The Back key alone where the device has one: Back may stay on the page. On an iPhone Back is the
			// browser's history, which always goes to another page.
			if (d.backKey) await d.backKey();
			else await d.back();
			await settled(d);
			const at = await inApp(`After Back ${times} while turned`);
			const kept = await d.call('fieldKept', [PIN.field], { again: true });
			t.diagnostic(`After Back ${times} while turned (the keyboard ${keyboard ? 'up' : 'down'} before it): ${kept ? `the PIN sheet open, the field holding "${kept.value}"` : 'the PIN sheet closed'}, at ${at}`);
			await messageShows(d, `still turned after Back ${times}, at ${at}`);
		}
		await turnUpright(d, 'portrait');
		// A page Back loaded late is caught here: the app must still be there, upright.
		const upright = await inApp('Upright after Back twice');
		await noMessage(d, 'upright after Back twice');
		const after = await d.call('fieldKept', [PIN.field], { again: true });
		t.diagnostic(`Upright after Back twice: ${after ? `the PIN sheet open, the field holding "${after.value}"` : 'the PIN sheet closed'}, at ${upright}`);
		await heightComesBack(c.target, d, (line) => t.diagnostic(line));
	});

	// A closed foldable is a phone; unfolded it is a tablet: turned and closed, the message; unfolded while
	// turned, it goes at once; folded again, it comes back.
	scenario('a turned foldable unfolded and folded again', async (_t, c) => {
		const d = c.device;
		if (c.target.kind !== 'android' || c.target.family !== 'foldable' || !d.posture) skip('Only a foldable folds');
		if (!staysUpright(c.target, c.screen)) skip('Configured unfolded: "a turned tablet shows no message" covers it');
		await turnUpright(d, 'portrait');
		await visit(d, c.site, 'services');
		await turnUpright(d, 'landscape');
		await messageShows(d, 'closed and turned');
		await d.posture.set('open');
		await settled(d);
		await noMessage(d, 'unfolded while turned');
		await d.posture.set('closed');
		await settled(d);
		await messageShows(d, 'folded again, still turned');
		await turnUpright(d, 'portrait');
		await noMessage(d, 'closed and upright');
	});

	// Upright in split screen (the upper half: a window wider than high) no message; turned there, what the
	// page says is noted only, until the rule for it is settled from the measurements.
	scenario('a phone in split screen', async (t, c) => {
		const d = c.device;
		if (!staysUpright(c.target, c.screen)) skip('Not a phone: its split screen is "window split-half"');
		if (!d.windowing?.modes.includes('split-half')) skip(`${d.info.system} on ${d.info.device} offers no split screen here`);
		await turnUpright(d, 'portrait');
		await d.windowing.set('split-half');
		await visit(d, c.site, 'services');
		await noMessage(d, 'upright in split screen');
		await turnUpright(d, 'landscape');
		const turned = await d.call('turnMessage', [], { again: true });
		t.diagnostic(`Turned in split screen: ${turned.marked ? 'marked turned' : 'not marked'}, ${turned.message ? `the message ("${turned.words}")` : 'no message'}`);
		await turnUpright(d, 'portrait');
		await d.windowing.set('full');
	});

	// A tablet and an unfolded foldable turn: no message either way, the 1200x1920 tablet (600 px on its
	// short side) too; nor in a desktop window as low as a turned phone.
	scenario('a turned tablet shows no message', async (_t, c) => {
		const d = c.device;
		if (staysUpright(c.target, c.screen)) skip('A phone: "a turned phone asks to be turned back"');
		if (!d.orientation) {
			if (!d.window?.emulated || !fits(d, [PHONE[1], PHONE[0]])) skip(`${d.info.browser} on ${d.info.system} can neither turn nor be as low as a turned phone`);
			await resize(d, [PHONE[1], PHONE[0]]);
			await visit(d, c.site, 'services');
			return noMessage(d, `a desktop window of ${PHONE[1]}x${PHONE[0]}`);
		}
		for (const to of ['landscape', 'portrait'] as const) {
			await turnUpright(d, to);
			await visit(d, c.site, 'services');
			await noMessage(d, `${to}`);
			await openPin(d, c.site);
			await noMessage(d, `${to}, the PIN dialog open`);
		}
	});
});
