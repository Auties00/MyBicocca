/**
 * `value` while `open`, and what it was last once closed: a sheet or dialog still shows it while it
 * leaves the screen, when its caller has already let go of it.
 */
export function lastOpen<T>(open: () => boolean, value: () => T): { readonly current: T } {
	let last: { value: T } | undefined;
	const current = $derived.by(() => {
		if (open() || !last) last = { value: value() };
		return last.value;
	});
	return {
		get current() {
			return current;
		}
	};
}
