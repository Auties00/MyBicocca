// What the page's exceptions leave a scenario to answer for: all of them, but those the browser's own
// console names as a script of the browser's, and those Firefox brought about as it left a page.
import type { Device, Thrower } from '../devices/device.ts';
import { firstLine, messageOf } from '../errors.ts';
import type { Site } from '../site/contract.ts';

/**
 * The errors that fail the scenario. One without a source is set aside only where the device names the
 * script of the browser's own that threw it, and each is noted; with no such answer it stays, with what the
 * browser's console said about then.
 */
export async function pageErrors(
	site: Pick<Site, 'errors' | 'sourceless' | 'left'>,
	device: Pick<Device, 'ownErrors'>,
	note: (line: string) => void
): Promise<string[]> {
	for (const entry of site.left) note(`Not the page's: Firefox ended its script as it left it: ${entry}`);
	const left = [...site.errors];
	if (!site.sourceless.length || !device.ownErrors) return left;
	const errors = [...site.sourceless];
	let throwers: Thrower[] = [];
	try {
		throwers = await device.ownErrors(errors);
	} catch (error) {
		note(`The browser's console could not be read, so "Script error." stays the page's: ${messageOf(error)}`);
	}
	errors.forEach(({ entry }, i) => {
		const { own, said } = throwers[i] ?? {};
		const at = left.indexOf(entry);
		if (at < 0) return;
		if (own) {
			left.splice(at, 1);
			note(`Not the page's: ${firstLine(entry)} was thrown by ${own}`);
		} else if (said) left[at] = `${entry}\n${said}`;
	});
	return left;
}
