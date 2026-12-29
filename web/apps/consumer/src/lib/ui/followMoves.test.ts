import { afterEach, expect, it, vi } from 'vitest';
import { followMoves } from './followMoves.ts';

afterEach(() => vi.unstubAllGlobals());

it('places again in the frame after a button moved, told of or not, and only then', () => {
	const view = { innerWidth: 1180, innerHeight: 820 };
	vi.stubGlobal('window', view);
	const due = new Map<number, () => void>();
	let id = 0;
	const runs = () => {
		const now = [...due.values()];
		due.clear();
		now.forEach((run) => run());
	};
	let box: object | undefined = { left: 16, top: 640, right: 64, bottom: 688 };
	const place = vi.fn();
	const stop = followMoves(
		() => box && ({ getBoundingClientRect: () => box } as unknown as Element),
		place,
		{ frame: (run) => (due.set(++id, run), id), cancel: (gone) => void due.delete(gone) }
	);
	const placed = () => {
		place.mockClear();
		runs();
		return place.mock.calls.length;
	};
	expect(placed()).toBe(1);
	expect(placed()).toBe(0);
	// The app's bar widens, after the window has.
	box = { left: 12, top: 634, right: 244, bottom: 688 };
	expect(placed()).toBe(1);
	expect(placed()).toBe(0);
	view.innerHeight = 700;
	expect(placed()).toBe(1);
	// Its card is out of the week shown, and back.
	box = undefined;
	expect(placed()).toBe(0);
	box = { left: 300, top: 634, right: 500, bottom: 688 };
	expect(placed()).toBe(1);
	stop();
	expect(due.size).toBe(0);
});
