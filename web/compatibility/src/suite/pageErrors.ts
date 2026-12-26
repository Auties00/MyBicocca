// What the page's exceptions leave a scenario to answer for: all of them, but those the browser's own
// console names as a script of the browser's.
import type { Device } from '../devices/device.ts';
import { messageOf } from '../errors.ts';
import type { Site } from '../site/contract.ts';

/**
 * The errors that fail the scenario. One without a source is set aside only where the device names the
 * script of the browser's own that threw it, and each is noted; with no such answer it stays.
 */
export async function pageErrors(
	site: Pick<Site, 'errors' | 'sourceless'>,
	device: Pick<Device, 'ownErrors'>,
	note: (line: string) => void
): Promise<string[]> {
	const left = [...site.errors];
	if (!site.sourceless.length || !device.ownErrors) return left;
	const errors = [...site.sourceless];
	let own: (string | undefined)[] = [];
	try {
		own = await device.ownErrors(errors);
	} catch (error) {
		note(`The browser's console could not be read, so "Script error." stays the page's: ${messageOf(error)}`);
	}
	errors.forEach(({ entry }, i) => {
		const at = own[i] ? left.indexOf(entry) : -1;
		if (at < 0) return;
		left.splice(at, 1);
		note(`Not the page's: ${entry.split('\n')[0]} was thrown by ${own[i]}`);
	});
	return left;
}
