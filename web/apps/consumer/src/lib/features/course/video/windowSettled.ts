/** How long the window has to keep its size, and the longest it is waited for. */
export const QUIET_MS = 300;
export const LONGEST_MS = 1500;

/** Resolves once `page` has kept its size for `QUIET_MS`, or after `LONGEST_MS` however often it changed. */
export function windowSettled(
	page: Pick<Window, 'addEventListener' | 'removeEventListener'>
): Promise<void> {
	return new Promise((resolve) => {
		const done = () => {
			clearTimeout(quiet);
			clearTimeout(longest);
			page.removeEventListener('resize', again);
			resolve();
		};
		const again = () => {
			clearTimeout(quiet);
			quiet = setTimeout(done, QUIET_MS);
		};
		let quiet = setTimeout(done, QUIET_MS);
		const longest = setTimeout(done, LONGEST_MS);
		page.addEventListener('resize', again);
	});
}
