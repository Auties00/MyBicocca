import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { followBandRoom, type BandRoom, type BandRoomChange } from './bandRoom.ts';

const HEIGHT = 48;

let view: EventTarget & { scrollY: number };
let told: BandRoomChange[];
let follow: BandRoom;
let gliding: {
	transitionProperty?: string;
	playState: string;
	currentTime: number;
	pause(): void;
	play(): void;
}[];

const start = (up = false) => {
	const main = { getAnimations: () => gliding } as unknown as Element;
	follow = followBandRoom(
		() => main,
		up,
		(change) => told.push(change)
	);
};
const tell = (type: string, pointerType = 'touch') =>
	view.dispatchEvent(Object.assign(new Event(type), { pointerType }));
const after = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const scrollTo = async (top: number) => {
	view.scrollY = top;
	view.dispatchEvent(new Event('scroll'));
	await after(0);
};

beforeEach(() => {
	vi.useFakeTimers();
	view = Object.assign(new EventTarget(), { scrollY: 0 });
	vi.stubGlobal('window', view);
	told = [];
	gliding = [];
});
afterEach(() => {
	follow.stop();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe('followBandRoom', () => {
	it('makes room for the notice at the top of the page, and takes it back', async () => {
		start();
		follow.band(true, HEIGHT);
		await after(0);
		follow.band(false, HEIGHT);
		await after(0);
		expect(told).toEqual([
			{ over: true, room: HEIGHT, glides: true },
			{ over: false, room: 0, glides: true }
		]);
	});

	it('starts with the room, without a glide, where the page loads offline', async () => {
		start(true);
		follow.band(true, 0);
		await after(0);
		expect(told).toEqual([]);
		follow.band(true, HEIGHT);
		await after(0);
		expect(told).toEqual([{ over: true, room: HEIGHT, glides: false }]);
	});

	it.each(['touch', 'mouse'])(
		'moves nothing between a press and its click (%s)',
		async (pointer) => {
			start();
			follow.band(true, HEIGHT);
			await after(0);
			told = [];

			tell('pointerdown', pointer);
			follow.band(false, HEIGHT);
			await after(75);
			tell('pointerup', pointer);
			await after(45);
			expect(told).toEqual([]);

			tell('click', pointer);
			expect(told).toEqual([]);
			await after(0);
			expect(told).toEqual([{ over: false, room: 0, glides: true }]);
		}
	);

	it('holds a glide under way for a press that comes meanwhile', async () => {
		start();
		const heldAt: number[] = [];
		const glide = {
			transitionProperty: 'padding-top',
			playState: 'running',
			get currentTime() {
				return 30;
			},
			set currentTime(time) {
				heldAt.push(time);
			},
			pause: () => void (glide.playState = 'paused'),
			play: () => void (glide.playState = 'running')
		};
		const fade = { playState: 'running', currentTime: 30, pause: vi.fn(), play: vi.fn() };
		gliding = [glide, fade];
		tell('pointerdown');
		expect(glide.playState).toBe('paused');
		expect(heldAt).toEqual([30]);
		expect(fade.pause).not.toHaveBeenCalled();
		tell('pointerup');
		await after(45);
		expect(glide.playState).toBe('paused');
		tell('click');
		await after(0);
		expect(glide.playState).toBe('running');
	});

	it('leaves a scrolled page where it is, until it is back at its top', async () => {
		start();
		view.scrollY = 472;
		follow.band(true, HEIGHT);
		await after(0);
		// What sticks to the top still keeps clear of the notice.
		expect(told).toEqual([{ over: true, room: 0, glides: true }]);

		await scrollTo(200);
		expect(told).toHaveLength(1);
		await scrollTo(0);
		expect(told.at(-1)).toEqual({ over: true, room: HEIGHT, glides: true });

		await scrollTo(472);
		follow.band(false, HEIGHT);
		await after(0);
		expect(told.at(-1)).toEqual({ over: false, room: HEIGHT, glides: true });
		await scrollTo(0);
		expect(told.at(-1)).toEqual({ over: false, room: 0, glides: true });
		expect(told).toHaveLength(4);
	});

	it('opens the next page as the notice wants it, without a glide', async () => {
		start();
		view.scrollY = 472;
		follow.band(true, HEIGHT);
		await after(0);

		view.scrollY = 0;
		follow.opened();
		expect(told.at(-1)).toEqual({ over: true, room: HEIGHT, glides: false });
	});

	it('hears nothing once stopped', async () => {
		start();
		view.scrollY = 472;
		follow.band(true, HEIGHT);
		await after(0);
		follow.stop();
		await scrollTo(0);
		expect(told).toHaveLength(1);
	});
});
