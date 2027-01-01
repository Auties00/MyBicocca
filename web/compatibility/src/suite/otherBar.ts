// Safari on an iPhone with iOS 27.2 draws its bottom bar in two ways: over the page, or some 5 px higher on a
// ground of its own. The page's window is 649 or 651 px high with the one and 640 with the other, and after
// two turns Safari may have changed from one to the other (CI run 51976516744: 649 to 640). What stands in the
// window's middle then stands elsewhere, by half of that: the dialog of "dialog after turning twice" (areas/turning.ts).
import { isDeepStrictEqual } from 'node:util';
import type { Viewport } from '../page/contract.ts';
import type { DialogPlaces, Rounded } from '../page/layers.ts';

/** The most the window's height differs between the two, in CSS pixels: 9 and 11 were seen. */
const OTHER_BAR = 12;
/** Safari puts what it centres on a whole pixel of a screen with three to a CSS pixel. */
const PIXEL = 1 / 3;
/** `dialogPlaces` (page/layers.ts) rounds to the hundredth. */
const ROUNDED = 0.011;

/** The places as a failure names them: two that are the same say the same. */
export const placesTold = ({ parts, state, enlarged }: DialogPlaces) => JSON.stringify([parts, state, enlarged]);

/**
 * How far the dialog moved down with the middle of a window that changed in nothing but its height, or
 * undefined where anything else changed: a part of it alone, its size, another distance, the page's scroll.
 * `placed` and `moved` are `dialogPlaces` before and after.
 */
export function withTheWindow(placed: DialogPlaces, moved: DialogPlaces, before: Viewport, after: Viewport): number | undefined {
	const [was, is] = [before, after].map(({ innerHeight, visual: { height, ...visual }, ...rest }) => ({ innerHeight, height, rest: { ...rest, visual } }));
	const taller = is.innerHeight - was.innerHeight;
	if (!taller || Math.abs(taller) > OTHER_BAR || is.height - was.height !== taller || !isDeepStrictEqual(is.rest, was.rest)) return undefined;
	const [{ parts, ...state }, { parts: partsAfter, ...stateAfter }] = [placed, moved];
	if (!parts.length || parts.length !== partsAfter.length || !isDeepStrictEqual(state, stateAfter)) return undefined;
	const down = Number(partsAfter[0][1]) - Number(parts[0][1]);
	if (Math.abs(down - taller / 2) > PIXEL + ROUNDED) return undefined;
	const together = parts.every(([x, y, ...size], i) => {
		const [xAfter, yAfter, ...sizeAfter] = partsAfter[i];
		return x === xAfter && isDeepStrictEqual(size, sizeAfter) && Math.abs(Number(yAfter) - Number(y) - down) <= ROUNDED;
	});
	return together ? down : undefined;
}

/**
 * What is wrong with the app's own two bars after such a change, or undefined: the top bar must stand where it
 * stood, the tab bar at the window's new foot (the pictures of CI run 51976516744: 0 and 9 px, the dialog 4.5).
 * `stood` and `stands` are the `over` of `standing` (page/layers.ts): the dialog, then the bars.
 */
export function barsAstray(stood: readonly Rounded[], stands: readonly Rounded[], taller: number): string | undefined {
	const [was, is] = [stood, stands].map((over) => over.slice(1).sort((a, b) => a.top - b.top));
	if (was.length !== 2 || is.length !== 2) return `the app's bars: ${was.length} became ${is.length}, not two and two`;
	const wrong = ['top bar', 'tab bar'].filter((_, i) => {
		const down = i ? taller : 0;
		const near = (a: number, b: number) => Math.abs(a - b) <= PIXEL + ROUNDED;
		return !near(is[i].top, was[i].top + down) || !near(is[i].bottom, was[i].bottom + down) || !near(is[i].left, was[i].left) || !near(is[i].right, was[i].right);
	});
	return wrong.length ? `the ${wrong.join(' and the ')} did not follow the window, ${taller} px higher: ${JSON.stringify(was)} became ${JSON.stringify(is)}` : undefined;
}
