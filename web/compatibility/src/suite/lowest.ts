// The lowest control of an open layer, proven drawn where a finger or the mouse reaches it.
import type { Device } from '../devices/device.ts';
import { fatal } from './wait.ts';
import { onceFree } from './press.ts';

/**
 * Finds the open layer's lowest control on the screen. The app may put an equal one in its place between its marking
 * and the look at it: the library's menu stood open on the film while its marked row was missing (macOS 26's Edge,
 * "library-bookings-menu", CI run 53017330283). Only where the marked one is gone from the page and the lowest there is
 * says the same is that one looked for, once, and the line to report is given back: a layer that closed by itself or
 * lost its last row stays the error it was.
 */
export async function lowestDrawn(d: Pick<Device, 'call' | 'locate'>): Promise<string | undefined> {
	const css = await d.call('lowest', []);
	if (!css) return undefined;
	const said = await d.call('saying', [css]);
	try {
		await onceFree(() => d.locate({ css }));
		return undefined;
	} catch (error) {
		if (fatal(error) || !said || (await d.call('exists', [css]))) throw error;
		const again = await d.call('lowest', []);
		if (!again || (await d.call('saying', [again])) !== said) throw error;
		await onceFree(() => d.locate({ css: again }));
		return `The layer's lowest control ("${said.slice(0, 60)}") was put anew in its place as it was looked for: looked for once more`;
	}
}
