/*
 * The offline notice stands over the page's top, and the page makes room for it: everything moves by a
 * row, and once more as the notice goes. A box tapped as the connection came back slid out from under the
 * finger between its lift and the click, which went to what had come there (Safari 27). So nothing moves
 * under a press, and a page scrolled away from its top, where nobody sees the room, not at all: that room
 * comes or goes once the page is back there.
 */
import { watchTaps } from '#lib/ui/tapWatch.ts';

export interface BandRoomChange {
	/** Whether what sticks to the top stands below the notice. */
	over: boolean;
	/** What the page keeps free for the notice at its top (px). */
	room: number;
	/** Whether the page glides there, or simply starts there. */
	glides: boolean;
}

export interface BandRoom {
	/** Whether the notice is up, and how high it is. */
	band(up: boolean, height: number): void;
	/** Another page was opened: it starts where the notice wants it, without a glide. */
	opened(): void;
	stop(): void;
}

/** Follows the notice, which was already `up` as the page loaded or not, for `main`, the page below it. */
export function followBandRoom(
	main: () => Element | undefined,
	up: boolean,
	tell: (change: BandRoomChange) => void
): BandRoom {
	const taps = watchTaps(window, { mouse: true });
	const given: BandRoomChange = { over: up, room: 0, glides: false };
	let wanted = { over: up, room: 0 };
	/* The connection may come and go from then on; before, the page is only starting. */
	let changed = false;

	const settle = (glides: boolean) => {
		const room = window.scrollY > 0 ? given.room : wanted.room;
		if (room === given.room && wanted.over === given.over) return;
		Object.assign(given, { over: wanted.over, room, glides });
		tell({ ...given });
	};
	const settleSoon = () => void taps.over().then(() => settle(changed));

	/* A press that comes while the page glides holds it where it is. */
	const pressed = () => {
		const gliding = (main()?.getAnimations?.() ?? []).filter(
			(animation) =>
				(animation as CSSTransition).transitionProperty?.startsWith('padding') &&
				animation.playState === 'running'
		);
		for (const animation of gliding) {
			const { currentTime } = animation;
			animation.pause();
			/* Held where it was last drawn: a pause alone takes effect only with the next frame. */
			animation.currentTime = currentTime;
		}
		if (gliding.length > 0)
			void taps.over().then(() => {
				for (const animation of gliding) if (animation.playState === 'paused') animation.play();
			});
	};
	const scrolled = () => {
		if (window.scrollY <= 0 && wanted.room !== given.room) settleSoon();
	};
	const early = { capture: true };
	window.addEventListener('pointerdown', pressed, early);
	window.addEventListener('scroll', scrolled, { passive: true });

	return {
		band(over, height) {
			if (over !== wanted.over) changed = true;
			wanted = { over, room: over ? height : 0 };
			settleSoon();
		},
		opened: () => settle(false),
		stop() {
			window.removeEventListener('pointerdown', pressed, early);
			window.removeEventListener('scroll', scrolled);
			taps.release();
		}
	};
}
