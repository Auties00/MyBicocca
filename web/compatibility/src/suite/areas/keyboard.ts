// Keyboard and focus: Enter moves the sign-in on to the password; for every layer (dialogs, menus,
// popovers, sheets) the focus moves into it, Escape returns it to the control that opened it, Tab goes
// round it with its focus ring showing (a dialog holds the focus; a menu, popover or sheet may let Tab
// move on only by closing);
// and the on-screen keyboard covering part of the page (a real one on phones and tablets, the visual
// viewport as real phones' keyboards leave it on desktops) never hides the dialog's field or buttons.
import { setTimeout as delay } from 'node:timers/promises';
import { chrome138 } from '../../config/android.ts';
import { DIALOG, layers, toEsse3, USERNAME } from '../../config/scenarios.ts';
import type { Device } from '../../devices/device.ts';
import type { PageApi } from '../../page/index.ts';
import { area, scenario, skip } from '../context.ts';
import { DESKTOP, fits, resize } from '../boxes.ts';
import { layerFits, leftOut, onLesson, openPin, PIN, useTheDialog } from '../layers.ts';
import { describeStep, inspect, onceFree, runSteps, settled, steady, until, untilSaying, visit } from '../steps.ts';
import { messageOf } from '../../errors.ts';
import { alike, closedByEscape, escapeReaches, focusBack, heard, passedOver, passesLinks, secondEscape, walkDialog } from '../focusWalk.ts';
import { keyboardGone } from '../keyboardGone.ts';
import { staysUpright } from '../upright.ts';

type Focus = Awaited<ReturnType<PageApi['focusState']>>;

/** The focus once it has stopped moving (an opening animation, a field taking it): two readings agree. */
async function focusSettled(d: Device): Promise<Focus> {
	return alike(
		() => d.call('focusState', [], { again: true }),
		(state) => JSON.stringify([state.layer, state.active, state.inside]),
		'the focus to settle'
	);
}

/** Presses a Tab and waits until the page has had it: where the focus went is asked after. */
const tab = (d: Device, key: NonNullable<Device['key']>, name: string) => heard(() => key(name), () => d.call('keysSeen', [], { again: true }));

/** Presses Escape for the layer at `depth` (`escapeReaches`). */
const escape = (d: Device, key: NonNullable<Device['key']>, depth: number, note: (text: string) => void) =>
	escapeReaches(!!d.keyboard, {
		press: () => key('Escape'),
		seen: () => d.call('keysSeen', [], { again: true }),
		open: async () => (await d.call('depth', [], { again: true })) >= depth,
		note
	});

/** Needs keys to press, and a keyboard's focus rather than touch. */
function keys(d: Device): NonNullable<Device['key']> {
	if (!d.key) skip(`${d.info.browser} on ${d.info.system} has no keyboard with keys`);
	return d.key;
}

/**
 * Before an Escape under test, the on-screen keyboard put away, as setup: every key adb presses goes to
 * the on-screen keyboard first, and the keyboard takes an Escape to hide itself. The layers must stay as
 * they were; a Back that closed one would hide a fault, so the problem is returned instead. A keyboard whose
 * field has lost the focus to the layer goes by itself, and is waited for (keyboardGone.ts).
 */
async function keyboardAway(d: Device, note: (text: string) => void): Promise<string | null> {
	if (!d.keyboard || !(await d.keyboard.shown())) return null;
	const depth = await d.call('depth', [], { again: true });
	const typing = await d.call('focused', ['input, textarea, [contenteditable]'], { again: true });
	const how = typing ? await d.keyboard.hide() : await keyboardGone(d.keyboard);
	const after = await d.call('depth', [], { again: true });
	if (after !== depth) return `Putting the on-screen keyboard away before the Escape closed a layer (${depth} open before, ${after} after)`;
	note(`Setup: the on-screen keyboard was up, and ${how === 'went' ? 'went by itself' : 'was put away'} before the Escape`);
	return null;
}

area((c) => {
	scenario('Enter moves the sign-in to the password', async (_t, c) => {
		const d = c.device;
		const key = keys(d);
		await visit(d, c.site, 'login', { build: 'prod' });
		// The Esse3 sign-in, in its dialog of the onboarding.
		await runSteps(d, [...toEsse3, { do: 'fill', css: DIALOG + ' input[name=username]', value: USERNAME }]);
		await key('Enter');
		await until(() => d.call('focused', [DIALOG + ' input[name=password]'], { again: true }), (f) => f, 'the password to take the focus', 10_000);
	});

	const desktop = c.target.kind !== 'ios' && c.target.kind !== 'android';
	for (const layer of layers) {
		const box = desktop ? DESKTOP : undefined;
		if (!layerFits(layer, c.target, box)) continue;
		scenario(`focus in ${layer.name}`, async (t, c) => {
			const d = c.device;
			const key = keys(d);
			if (box && fits(d, box)) await resize(d, box);
			const why = await leftOut(d, c.target, layer, box);
			if (why) skip(why);
			const problems: string[] = [];
			const steps = layer.open;

			// Opened by its control: the focus moves in, and Escape brings it back to that control. Each
			// control pressed on the way is remembered with the layers open before it: when the opener sits
			// in a menu that closes as the layer opens, the focus may return to the control that opened
			// that menu instead, and to nothing else.
			const lesson = layer.needs === 'video';
			await visit(d, c.site, layer.route, lesson ? { player: false } : {});
			const last = steps.at(-1);
			let base = 0;
			let opener = false;
			const openIt = async () => {
				for (const step of steps.slice(0, -1)) {
					const before = step.do === 'press' ? await d.call('depth', [], { again: true }) : undefined;
					await runSteps(d, [step]);
					if (before !== undefined) await d.call('markTrigger', [before], { again: true });
				}
				base = await d.call('depth', [], { again: true });
				if (last?.do === 'press') {
					await steady(d, { css: last.css, text: last.text }, last.timeout);
					opener = await d.call('markOpener', []);
					await onceFree(() => d.press({ css: last.css, text: last.text }));
					const other = await d.call('openerPressed', []);
					if (other) t.diagnostic(other);
				} else if (last) await runSteps(d, [last]);
			};
			if (lesson) await onLesson(d, c.site, layer.route, openIt);
			else await openIt();
			await untilSaying(d, () => d.call('layer', [], { again: true }), (kind) => kind !== null, `${layer.name} to open`);
			if (layer.shows) await runSteps(d, [layer.shows]);
			if (layer.fill) await runSteps(d, [layer.fill]);
			const first = await focusSettled(d);
			if (!first.inside) problems.push(`The focus did not move into the ${first.layer ?? 'layer'} (it is on ${first.active ?? 'nothing'})`);
			const open = await d.call('depth', []);
			const away = await keyboardAway(d, (text) => t.diagnostic(text));
			if (away) throw Error([...problems, away].join(' | '));
			// The first one empties a search box, unless the browser takes it for Back: that closes the box, and
			// another would leave the page.
			let gone = false;
			if (layer.fill) {
				gone = await escape(d, key, open, (text) => t.diagnostic(text));
				if (gone) t.diagnostic('The browser took the first Escape for Back: the box closed with its text in it, and the page had no key');
				const again = await keyboardAway(d, (text) => t.diagnostic(text));
				if (again) throw Error([...problems, again].join(' | '));
				// Chrome 138 gives Android's Back as well as the key: the one Escape closes the layer too. A second
				// would then leave the page itself.
				if (!gone && c.target.kind === 'android' && chrome138(c.target)) {
					gone = await until(() => d.call('depth', [], { again: true }), (depth) => depth < open, 'the first Escape to close the layer too', 3000).then(
						() => true,
						() => false
					);
					if (gone) t.diagnostic('One Escape emptied the field and closed the layer: Chrome 138 takes it as Back too');
				}
			}
			const safariOnMac = c.target.browser === 'safari' && desktop;
			let closed = gone || (await closedByEscape(
				{
					press: () => escape(d, key, open, (text) => t.diagnostic(text)),
					closed: (what, ms) => until(() => d.call('depth', [], { again: true }), (depth) => depth < open, what, ms),
					wait: (ms) => delay(ms)
				},
				secondEscape(safariOnMac, first)
			).then(
				(said) => (said && t.diagnostic(said), true),
				(e: unknown) => (problems.push(messageOf(e)), false)
			));
			// A control may open more than one layer (a dialog, and the camera's scanner over it): each
			// Escape closes the top one, and the focus is back with the control once all it opened are.
			for (let more = 0; closed && more < 3; more++) {
				const now = await d.call('depth', [], { again: true });
				if (now <= base) break;
				const away = await keyboardAway(d, (text) => t.diagnostic(text));
				if (away) throw Error([...problems, away].join(' | '));
				await key('Escape');
				closed = await until(() => d.call('depth', [], { again: true }), (depth) => depth < now, 'Escape to close the layer under it', 8000).then(
					() => true,
					(e: unknown) => (problems.push(messageOf(e)), false)
				);
			}
			if (closed && opener) {
				const back = await focusBack(() => d.call('drawn', [], { again: true }), () => focusSettled(d), (text) => t.diagnostic(text));
				if (back.trigger) t.diagnostic(`The opener closed with its menu: the focus returned to the menu's own control (${back.active})`);
				else if (!back.opener) problems.push(`Escape did not return the focus to the control that opened the layer, or to the control of the closed menu it was in (it is on ${back.active ?? 'nothing'})`);
			} else if (!opener) t.diagnostic(`No control opens it (${steps.map(describeStep).join(', ') || 'its address does'}): where the focus returns is not checked`);

			// Opened afresh, Tab goes round it. A modal dialog (a sheet too) holds the focus, by the rule of
			// focusWalk.ts: Tab and Shift+Tab go round inside it, never out to the page behind or the browser's
			// own interface, every stop reached each way with its ring; Escape then closes it. A menu or a
			// popover may let Tab move on, as the ARIA menu pattern does, but only by closing: the focus never
			// sits outside a layer still open.
			const openAgain = async () => {
				await visit(d, c.site, layer.route);
				await runSteps(d, steps);
				await untilSaying(d, () => d.call('layer', [], { again: true }), (kind) => kind !== null, `${layer.name} to open again`);
				if (layer.shows) await runSteps(d, [layer.shows]);
				if (layer.fill) await runSteps(d, [layer.fill]);
				// A field's keyboard may still be on its way out as the dialog opens. In the little room until then
				// the dialog's text scrolls, and is a stop of its own (the app's scrollStop): counted at the start and
				// gone after, or the other way round, the walk never came out even (Firefox on Android 12, a post's
				// draft discarded, CI run 51976516744; in the presses on record, the last rounds, every button had its turn).
				if (d.keyboard) await settled(d);
				return focusSettled(d);
			};
			const start = await openAgain();
			const depth = await d.call('depth', []);
			if (start.layer === 'dialog') {
				const walker = { key: async (k: 'Tab' | 'Shift+Tab') => void (await tab(d, key, k)), focus: () => focusSettled(d) };
				const walked = await walkDialog(walker, start, passesLinks(c.target.browser));
				problems.push(...walked.problems);
				const said = passedOver(walked.passed);
				if (said) t.diagnostic(said);
				if (walked.inside) {
					// The walk ends where it began, which may be a field with text in it (the palette's, filled
					// above): there the first Escape empties the field, and the next one closes the dialog.
					const depthNow = () => d.call('depth', [], { again: true });
					const away = await keyboardAway(d, (text) => t.diagnostic(text));
					if (away) throw Error([...problems, away].join(' | '));
					await escape(d, key, depth, (text) => t.diagnostic(text));
					const shut = await until(depthNow, (now) => now < depth, 'Escape to close the dialog after the walk', 3000).then(
						() => true,
						() => false
					);
					if (!shut) {
						const again = await keyboardAway(d, (text) => t.diagnostic(text));
						if (again) throw Error([...problems, again].join(' | '));
						await escape(d, key, depth, (text) => t.diagnostic(text));
						await until(depthNow, (now) => now < depth, 'Escape, pressed twice, to close the dialog after the walk', 8000).then(
							() => t.diagnostic(`The first Escape after the walk did not close the dialog (${secondEscape(safariOnMac, start) ?? 'it emptied a field'}); the second did`),
							(e: unknown) => problems.push(messageOf(e))
						);
					}
				}
			} else {
				let ring: boolean | undefined;
				const links = new Set(start.links);
				for (let i = 0; i < Math.max(1, start.stops) + 1; i++) {
					await tab(d, key, 'Tab');
					const state = await focusSettled(d);
					if (state.inside) {
						if (state.stop !== null) links.delete(state.stop);
						if (ring === undefined) {
							ring = state.ring.visible;
							if (!ring) problems.push(`No focus ring after Tab: ${state.ring.how}`);
						}
						continue;
					}
					if ((await d.call('depth', [])) >= depth)
						problems.push(`Tab ${i + 1} left the open ${start.layer ?? 'layer'} for ${state.active ?? 'nothing'} without closing it`);
					break;
				}
				if (ring === undefined) t.diagnostic(`Tab closed the ${start.layer ?? 'layer'} at once: its focus ring is not checked`);
				const said = passesLinks(c.target.browser) && links.size === start.links.length ? passedOver([...links].map((at) => start.names[at]!)) : null;
				if (said) t.diagnostic(said);
				// Safari's plain Tab makes fewer stops than the Option+Tab pressed above (scripts.ts `focusKey`), and
				// may leave from any of them: by closing too.
				if (safariOnMac) {
					const plain = await openAgain();
					let stops = 0;
					for (let i = 0; i < Math.max(1, plain.stops) + 1; i++) {
						await tab(d, key, 'Plain Tab');
						const state = await focusSettled(d);
						if (state.inside) {
							stops++;
							continue;
						}
						if ((await d.call('depth', [])) >= depth)
							problems.push(`Safari's plain Tab ${i + 1} left the open ${plain.layer ?? 'layer'} for ${state.active ?? 'nothing'} without closing it`);
						break;
					}
					t.diagnostic(`Safari's plain Tab: ${stops} presses stayed in the ${plain.layer ?? 'layer'}, of ${plain.stops} stops`);
				}
			}
			if (problems.length) throw Error(problems.join(' | '));
		});
	}

	scenario('keyboard covering part of the page', async (_t, c) => {
		const d = c.device;
		if (d.keyboard) return useTheDialog(d, c.site, { keyboard: true, upright: staysUpright(c.target, c.screen) });
		if (!d.window?.emulated) skip(`${d.info.browser} has neither an on-screen keyboard nor a window small enough to stand for one`);
		await resize(d, [360, 560]);
		await openPin(d, c.site);
		// Page height, visible height and how far the visible part moved, from real phones.
		for (const [page, height, offsetTop] of [
			[560, 304, 0],
			[560, 304, 72],
			[560, 191, 0],
			[241, 193, 0]
		]) {
			await resize(d, [360, page]);
			if (!(await d.call('fakeKeyboard', [{ height, offsetTop }]))) skip('This browser has no visual viewport to stand for a keyboard');
			await settled(d);
			for (const target of [PIN.field, PIN.cancel, PIN.submit]) await inspect(d, target);
		}
		// A small phone on its side leaves this much. The field shows; the actions are a scroll away.
		await resize(d, [603, 83]);
		await d.call('fakeKeyboard', [null]);
		await settled(d);
		await inspect(d, PIN.field);
		for (const target of [PIN.cancel, PIN.submit]) {
			await d.call('center', [target]);
			await inspect(d, target);
		}
	});
});
