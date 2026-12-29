// The keyboard's focus is never hidden in full by the page's bars (WCAG 2.2 Focus Not Obscured,
// Minimum): Shift+Tab up a course's content, every section open, and at each stop the focused control
// shows at least in part above the top bar and the course's tabs stuck under it. Before the app kept
// room for a strip stuck under the top bar (ui/stickyStrip.ts), 12 stops in Chrome and 4 in Firefox
// put the control under the tabs or the top bar.
//
// On the same walk, the tooltip of the focused control stands next to it: placed by a property Chrome
// has from 104 (`translate`), all of them stood in the window's corner in the ones before.
//
// The walk starts from a control of the page and ends where the focus goes to the browser's own
// interface. With nothing focused, the driver's first Shift+Tab in Firefox takes the focus out of the
// page, and every further key still goes to the page, which then moves its focus without having it: no
// focus event, no ring and no tooltip at any of the 50 stops (Firefox 115 and 161).
//
// It fails, rather than passes, where nothing was looked at: sections that did not open, a focus
// that did not move through the page's own controls, or a focus that did not go up the page.
import type { Device } from '../../devices/device.ts';
import { fits, PHONE, resize } from '../boxes.ts';
import { area, scenario, skip } from '../context.ts';
import { passedOver, passesLinks } from '../focusWalk.ts';
import { until, visit } from '../steps.ts';

/** The stops taken: the course's content with its seven sections open has about 40 controls. */
const STOPS = 50;
/** The demo course's sections (elearning/5101/content), each with its toggle. */
const SECTIONS = 7;
/** Different controls of the page's own the focus must have met on the way up: about half of them. */
const LEAST_CONTROLS = 20;

/** Tooltips the walk must have met beside their control: 11 in a wide window, 13 or 14 in a phone's (Chrome 90). */
const LEAST_TOOLTIPS = 3;

/** Where the focus is once it and the page hold still (page `focusPlace`): a stop is judged at rest. */
async function settledStop(d: Device) {
	let last = '';
	let stop: { at: number | null; names: string[]; links: number[]; pageFocused: boolean; inMain: boolean; depth: number | null; top: number | null; stuck: boolean } | undefined;
	await until(
		async () => {
			const state = await d.call('focusState', [], { again: true });
			const place = await d.call('focusPlace', [], { again: true });
			stop = { at: state.stop, names: state.names, links: state.links, pageFocused: state.pageFocused, ...place };
			const now = JSON.stringify(stop);
			const same = now === last;
			last = now;
			return same;
		},
		(same) => same,
		'the focus and the page to hold still',
		5000,
		200
	);
	return stop!;
}

area(() => {
	scenario('focus up a page stays clear of its sticky bars', async (t, c) => {
		const d = c.device;
		if (!d.key) skip(`${d.info.browser} on ${d.info.system} has no keyboard with keys`);
		// A phone's width where a desktop can give one: there the course's tabs stick under the top bar.
		// Where a window cannot be that narrow, its smallest (as the dialog's sizes do).
		const canBePhone = !!d.window && fits(d, PHONE);
		if (d.window) await resize(d, canBePhone ? PHONE : [d.window.min.width, Math.max(d.window.min.height, 600)]);
		await visit(d, c.site, 'elearning/5101/content');
		// Every section open, as a student reading the course has them: the page then scrolls under the
		// tabs. Opening them is the setup; a setup that did nothing fails.
		for (let i = 0; i < 20 && (await d.call('click', ['.section .toggle[aria-expanded=false]'])); i++);
		if (await d.call('exists', ['.section .toggle[aria-expanded=false]']))
			throw Error('A section of the course stays closed: the page to walk is not the whole course');
		if (!(await d.call('exists', [`main li:nth-child(${SECTIONS}) .section .toggle[aria-expanded=true]`])))
			throw Error(`The course does not show its ${SECTIONS} sections open (main li:nth-child(${SECTIONS}) .section .toggle)`);
		if (!(await d.call('center', ['main li:last-child .section']))) throw Error('The last section could not be brought to the middle of the page');
		if (!(await d.call('focusOn', ['main li:last-child .section .toggle']))) throw Error("The last section's toggle did not take the focus: the walk had nowhere to start");
		// The sections' contents settle in over 6 px: a tooltip placed meanwhile stands that much off. Tab goes to a
		// link first, which has none, and Vivaldi's to a button.
		const rest = await d.call('still', []);
		if (rest !== true) t.diagnostic(`The page to walk was ${rest}`);
		const hidden: string[] = [];
		let tooltips = 0;
		const astray: string[] = [];
		// Told apart by their place in Tab's order: two buttons may well say the same.
		const met = new Set<number>();
		// The highest the focus came in the page: 50 presses on a page of about 50 stops may go round to
		// its bottom again. In the page's own layout, whichever box scrolls it.
		let highest: number | undefined;
		let first: number | undefined;
		// Whether the course's tabs stuck under the top bar at a stop: else nothing could hide a control.
		let stuckOnce = false;
		// Some browsers never say the page has the focus and take the keys all the same (on GitHub's Linux
		// Chrome 91 in a window, today's headless): its loss can't be told there, and the walk goes all the way.
		const told = (await d.call('focusState', [])).pageFocused;
		// The stops walked before the focus left the page, and how a failure names that. It may leave only
		// from the page's first stop: what stands above any other was not looked at.
		let walked = 0;
		let lastAt: number | null = null;
		// The links above the start, for a browser whose Tab passes over them (focusWalk.ts); emptied once one is reached.
		let links: Map<number, string> | undefined;
		let end = '';
		let early = false;
		while (walked < STOPS) {
			await d.key('Shift+Tab');
			const stop = await settledStop(d);
			if (told && !stop.pageFocused) {
				end = `, where the focus left the page for the browser's own interface`;
				early = lastAt === null || [...Array(lastAt).keys()].some((at) => !links?.has(at));
				break;
			}
			walked++;
			if (stop.at !== null) lastAt = stop.at;
			if (passesLinks(c.target.browser)) links ??= new Map(stop.links.filter((at) => stop.at === null || at <= stop.at).map((at) => [at, stop.names[at]!]));
			if (stop.at !== null && links?.has(stop.at)) links.clear();
			if (stop.inMain && stop.at !== null) met.add(stop.at);
			if (stop.inMain && stop.stuck) stuckOnce = true;
			if (stop.inMain && stop.depth !== null) {
				first ??= stop.depth;
				highest = Math.min(highest ?? stop.depth, stop.depth);
			}
			const under = await d.call('focusObscured', []);
			if (under && !hidden.includes(under)) hidden.push(under);
			// None where the page scrolled to the control after it took the focus: that hides its tooltip.
			const tooltip = await d.call('focusTooltip', []);
			if (tooltip) tooltips++;
			if (tooltip && !tooltip.next && !astray.includes(tooltip.how)) astray.push(tooltip.how);
		}
		t.diagnostic(`Tooltips of the focused control met: ${tooltips}, at ${walked} stops${end}${told ? '' : ' (the page never said it had the focus)'}`);
		const said = passedOver([...(links?.values() ?? [])]);
		if (said) t.diagnostic(said);
		if (hidden.length) throw Error(`The focused control was hidden in full: ${hidden.join(' | ')}`);
		if (astray.length) throw Error(`The tooltip does not stand next to the focused control: ${astray.join(' | ')}`);
		if (early) throw Error(`After ${walked} presses of Shift+Tab${end}, last on ${lastAt === null ? 'no stop' : `stop ${lastAt + 1}`} of the page, not on its first: the controls above were not looked at`);
		if (!stuckOnce) {
			const { innerWidth } = await d.call('viewport', [], { again: true });
			// Wide, the course shows its sections in a side column: no strip that could hide a control. A
			// strip in the page that never stuck fails, whatever the width.
			if (!canBePhone && !(await d.call('exists', ['[data-course-subtabs]'])))
				skip(`At ${innerWidth} px the course shows its sections in a side column, without the tabs that stick (${d.info.browser} on ${d.info.system} cannot be made a phone's width)`);
			throw Error(`The course's tabs never stuck under the top bar at ${innerWidth} px: nothing could be hidden`);
		}
		if (met.size < LEAST_CONTROLS)
			throw Error(`The focus met ${met.size} controls of the page in ${walked} presses of Shift+Tab${end}, not ${LEAST_CONTROLS}: the walk looked at too little`);
		if (first === undefined || !(highest! < first)) throw Error(`The focus did not go up the page (from ${first ?? 'nowhere'}, never above ${highest ?? 'it'} px below main's top)`);
		if (tooltips < LEAST_TOOLTIPS) throw Error(`${tooltips} of the ${walked} stops${end} showed a tooltip, not ${LEAST_TOOLTIPS}: where they stand was not looked at`);
	});
});
