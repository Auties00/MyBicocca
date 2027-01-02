import { beforeEach, expect, it, vi } from 'vitest';

class FakeElement extends EventTarget {
	parentElement: FakeElement | null = null;
	scrollWidth = 0;
	clientWidth = 390;
	closest = () => null;
	setPointerCapture = vi.fn();
}
vi.stubGlobal('Element', FakeElement);
vi.stubGlobal('window', { innerWidth: 390 });
vi.stubGlobal('getComputedStyle', (element: FakeElement) => ({
	overflowX: element.scrollWidth ? 'auto' : 'visible'
}));
const enlarged = vi.hoisted(() => ({ now: false }));
vi.mock('#lib/ui/viewport.ts', () => ({ pinched: () => enlarged.now }));

const { swipeSteps } = await import('./swipeSteps.ts');

let root: FakeElement;
let steps: number[];
beforeEach(() => {
	enlarged.now = false;
	root = new FakeElement();
	steps = [];
	swipeSteps((by) => steps.push(by))(root as unknown as HTMLElement);
});

/** A finger from one place over others to the last, on `target`. */
function draw(
	points: readonly [x: number, y: number][],
	{ target = new FakeElement(), type = 'touch', end = 'pointerup' } = {}
) {
	target.parentElement ??= root;
	const send = (name: string, [clientX, clientY]: readonly [number, number]) => {
		const event = new Event(name);
		Object.defineProperty(event, 'target', { value: target });
		Object.assign(event, { pointerId: 1, pointerType: type, isPrimary: true, clientX, clientY });
		root.dispatchEvent(event);
	};
	send('pointerdown', points[0]);
	for (const point of points.slice(1)) send('pointermove', point);
	send(end, points[points.length - 1]);
}

it('a finger drawn to the left goes on, to the right goes back', () => {
	draw([
		[300, 400],
		[270, 402],
		[200, 405]
	]);
	draw([
		[100, 400],
		[130, 402],
		[200, 405]
	]);
	expect(steps).toEqual([1, -1]);
});

it('a short, a slanting and a cut off movement go nowhere, nor does scrolling the page', () => {
	draw([
		[300, 400],
		[280, 400],
		[260, 400]
	]);
	draw([
		[300, 400],
		[280, 402],
		[230, 470]
	]);
	draw(
		[
			[300, 400],
			[270, 400],
			[200, 400]
		],
		{ end: 'pointercancel' }
	);
	draw([
		[300, 400],
		[298, 430],
		[200, 440]
	]);
	expect(steps).toEqual([]);
});

it("the screen's edges, a mouse and an enlarged page are left alone", () => {
	draw([
		[10, 400],
		[60, 400],
		[200, 400]
	]);
	draw([
		[380, 400],
		[300, 400],
		[200, 400]
	]);
	draw(
		[
			[300, 400],
			[270, 400],
			[200, 400]
		],
		{ type: 'mouse' }
	);
	enlarged.now = true;
	draw([
		[300, 400],
		[270, 400],
		[200, 400]
	]);
	expect(steps).toEqual([]);
});

it('a line of days that has more to show scrolls instead', () => {
	const days = new FakeElement();
	days.scrollWidth = 900;
	const day = new FakeElement();
	day.parentElement = days;
	days.parentElement = root;
	draw(
		[
			[300, 400],
			[270, 400],
			[200, 400]
		],
		{ target: day }
	);
	expect(steps).toEqual([]);
	days.scrollWidth = days.clientWidth;
	draw(
		[
			[300, 400],
			[270, 400],
			[200, 400]
		],
		{ target: day }
	);
	expect(steps).toEqual([1]);
});
