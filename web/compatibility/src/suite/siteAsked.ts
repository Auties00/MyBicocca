// Which site the page was asked for, said with every scenario of an Android target. A browser may ask
// for the desktop site on its own (Firefox 152 on a tablet's screen, CI run 51889561023), and a step
// meant for the mobile site then ran on the desktop one with nothing in the results to say so.
import type { Device } from '../devices/device.ts';

/** Whether the page asks for the desktop site (page/features.ts `asksDesktop`); null where it cannot be read. */
export function askedSite(d: Device): Promise<boolean | null> {
	return d.call('asksDesktop', [], { again: true, timeout: 5_000 }).then(
		(desktop) => desktop,
		() => null
	);
}

const site = (desktop: boolean) => (desktop ? 'the desktop site' : 'the mobile site');

/** The scenario's note: the site at its start, and at its end where that differs or was not read. */
export function siteNote(start: boolean | null, end: boolean | null): string {
	if (start === null) return end === null ? 'The site asked for could not be read' : `Asked for ${site(end)} at the end (not read at the start)`;
	if (end === null) return `Asked for ${site(start)} (not read at the end)`;
	if (start === end) return `Asked for ${site(start)}`;
	return `Asked for ${site(start)} at the start, ${site(end)} at the end`;
}
