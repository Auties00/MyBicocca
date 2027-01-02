let least = 0;
const listeners = new Set<() => void>();

/** The height of the page a sheet over it asks for, in px; 0 with none. */
export const leastWindow = () => least;

/**
 * For a sheet that stays over the page: in a lower one the shell's bars and the sheet with them are
 * unpinned (barRoom.ts), and 0 once the sheet is gone.
 */
export function askWindow(height: number) {
	if (height === least) return;
	least = height;
	for (const listener of listeners) listener();
}

/** Calls `listener` when that changes, until the function returned is called. */
export function onLeastWindow(listener: () => void): () => void {
	listeners.add(listener);
	return () => void listeners.delete(listener);
}
