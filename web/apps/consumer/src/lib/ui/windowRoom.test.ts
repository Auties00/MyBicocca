import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { leavesWindow, sideWithRoom, squeezed, systemEdges, untransformed } from './windowRoom.ts';

afterEach(() => vi.unstubAllGlobals());

/** A menu at (left, top), as it is drawn the moment it starts to open: at 97%, 4 px higher. */
function opening(left: number, top: number, width: number, height: number, origin: 'top' | 'end') {
	const scale = 0.97;
	const shift = scale * (origin === 'top' ? -4 : 4);
	const [originX, originY] = origin === 'top' ? [0, 0] : [width, height];
	vi.stubGlobal('getComputedStyle', () => ({
		transform: `matrix(${scale}, 0, 0, ${scale}, 0, ${shift})`,
		transformOrigin: `${originX}px ${originY}px`
	}));
	vi.stubGlobal(
		'DOMMatrixReadOnly',
		class {
			a = scale;
			d = scale;
			e = 0;
			f = shift;
		}
	);
	return {
		offsetWidth: width,
		offsetHeight: height,
		getBoundingClientRect: () => ({
			left: left + originX * (1 - scale),
			top: top + originY * (1 - scale) + shift
		})
	} as unknown as HTMLElement;
}

/** A window of a page laid out `page` px wide, pinched or not. */
function seenAs(innerWidth: number, innerHeight: number, { page = innerWidth, scale = 1 } = {}) {
	const visualViewport = { scale, width: innerWidth, height: innerHeight };
	vi.stubGlobal('window', { innerWidth, innerHeight, visualViewport });
	vi.stubGlobal('document', { documentElement: { clientWidth: page } });
}

function leaves([left, right, top, bottom]: number[], ...seen: Parameters<typeof seenAs>) {
	seenAs(...seen);
	return leavesWindow({ left, right, top, bottom });
}

it('a menu is measured where it stands once open, not as its opening draws it', () => {
	for (const origin of ['top', 'end'] as const) {
		const box = untransformed(opening(6, 104, 114, 183, origin));
		expect(box.left).toBeCloseTo(6);
		expect(box.top).toBeCloseTo(104);
		expect(box.right).toBeCloseTo(120);
		expect(box.bottom).toBeCloseTo(287);
	}
});

it('a menu Safari 26.5 lets run out of the window is noticed, one that fits is left alone', () => {
	// Measured on an iPhone: the calendars' menu at 300% and 200%, a file's menu at both.
	expect(leaves([6, 120, 104, 287], 130, 215)).toBe(true);
	expect(leaves([6, 185, 194, 393], 195, 323)).toBe(true);
	expect(leaves([24, 138, 157, 266], 130, 300)).toBe(true);
	expect(leaves([6, 185, 210, 317], 195, 323)).toBe(false);
	expect(leaves([-8, 100, 10, 90], 390, 700)).toBe(true);
	expect(leaves([8, 100, -20, 90], 390, 700)).toBe(true);
	// Safari 18.6 and later count their own page zoom as a scale.
	expect(leaves([6, 120, 104, 287], 130, 215, { scale: 3 })).toBe(true);
	// Half a pixel is rounding.
	expect(leaves([-0.5, 390.5, -0.5, 700.5], 390, 700)).toBe(false);
});

it('in a page pinched to twice its size a menu stays by its button', () => {
	expect(leaves([150, 370, 420, 600], 195, 350, { page: 390, scale: 2 })).toBe(false);
});

it('a menu squeezed on the side with less room is turned to the other', () => {
	/** A menu `shown` px high at `top`, with 101 px in it, and its 36 px button. */
	const isSqueezed = (top: number, shown: number, button: number) =>
		squeezed(
			Object.assign(opening(144, top, 220, shown, 'top'), {
				clientHeight: shown,
				scrollHeight: 101
			}),
			{ getBoundingClientRect: () => ({ top: button, bottom: button + 36 }) } as HTMLElement
		);
	seenAs(390, 645);
	// Measured on iOS 26.5: 72 px under the button, 537 above it.
	expect(isSqueezed(579.5, 60, 537)).toBe(true);
	// All of it in sight, or already on the better side.
	expect(isSqueezed(541, 101, 499)).toBe(false);
	expect(isSqueezed(16, 60, 82)).toBe(true);
	expect(isSqueezed(116, 90, 74)).toBe(false);
	seenAs(195, 322, { page: 390, scale: 2 });
	expect(isSqueezed(579.5, 60, 537)).toBe(false);
});

it('what the system keeps of the window is read from the styles, none where they say nothing', () => {
	const said = new Map([['--safe-bottom', ' 32px']]);
	vi.stubGlobal('document', { documentElement: {} });
	vi.stubGlobal('getComputedStyle', () => ({
		getPropertyValue: (name: string) => said.get(name) ?? ''
	}));
	expect(systemEdges()).toEqual({ top: 0, bottom: 32 });
	said.set('--safe-top', '47px');
	expect(systemEdges()).toEqual({ top: 47, bottom: 32 });
});

it('every menu that leaves the window is placed again inside it, and scrolls there', () => {
	const source = readFileSync(new URL('./Popover.svelte', import.meta.url), 'utf8').replaceAll(
		/\s+/g,
		' '
	);
	// Shown, looked at, and only then placed: first its new class, then its size.
	expect(source).toMatch(
		/showPopover\(\);.*if \(squeezed\(surface, source\)\) setSide\(surface, true\);.*if \(leavesWindow\(untransformed\(surface\)\)\) \{ setByHand\(surface, true\); place\(source\); \} \} if \(byHand\) keepInside\(surface, room\);/
	);
	const byHand = /\.manual \{([^}]*)\}/.exec(source)![1];
	expect(byHand).toContain('position-area: none;');
	expect(byHand).toContain('position-try-fallbacks: none;');
	// Its width is what it holds, not what its last place left it.
	expect(byHand).toContain('inline-size: max-content;');
	expect(source).toMatch(
		/\.popover \{[^}]*max-block-size: min\( calc\(var\(--vv-height, 100dvh\) - 32px/
	);
	expect(source).toMatch(/\.popover \{[^}]*overflow: auto;/);
	// Neither place lets it reach into what the system keeps.
	expect(source).toContain('calc(100% - 12px - max(var(--safe-top), var(--safe-bottom)))');
});

it('a menu placed by hand goes to the side with more room, only where it does not fit on its own', () => {
	const window = { top: 0, bottom: 800 };
	const low = { top: 700, bottom: 744 };
	expect(sideWithRoom(false, 300, low, window)).toEqual({ above: true, high: 700 });
	expect(sideWithRoom(false, 50, low, window)).toEqual({ above: false, high: 56 });
	expect(sideWithRoom(true, 300, low, window)).toEqual({ above: true, high: 700 });
	// Higher than both: the higher side, and it scrolls there.
	expect(sideWithRoom(true, 900, { top: 100, bottom: 144 }, window)).toEqual({
		above: false,
		high: 656
	});
});
