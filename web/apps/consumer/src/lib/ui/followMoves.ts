/**
 * Places what the app put beside something by hand again whenever that has moved or the window has
 * changed, looked at once a frame until the returned function stops it. Not all that moves it tells:
 * as an iPad is turned the app's bar widens after the window did, and a page is laid out again.
 */
export function followMoves(
	beside: () => Element | null | undefined,
	place: () => void,
	{
		frame = (run: () => void) => requestAnimationFrame(run),
		cancel = (id: number) => cancelAnimationFrame(id)
	}: { frame?: (run: () => void) => number; cancel?: (id: number) => void } = {}
): () => void {
	let placed: string | undefined;
	let next = frame(look);
	function look() {
		next = frame(look);
		const box = beside()?.getBoundingClientRect();
		if (!box) return;
		const { innerWidth, innerHeight } = window;
		const now = [box.left, box.top, box.right, box.bottom, innerWidth, innerHeight].join();
		if (now === placed) return;
		placed = now;
		place();
	}
	return () => cancel(next);
}
