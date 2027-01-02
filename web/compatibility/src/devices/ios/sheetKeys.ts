import type { TypingRoom } from './scripts.ts';

/**
 * How much of the page's height a keyboard takes at least, in CSS pixels. The bars of Safari's in-app sheet
 * take less together (folded they give back 105 on an iPhone 17 with iOS 27.2 and 108 on iOS 15.5), the
 * keyboard more (293 on that iPhone 17, of the 682 the page showed).
 */
const KEYS_TAKE = 150;
/**
 * How long the keys may still be up once the field is without the focus. Past it a page that shows no more of itself
 * has no keyboard: this view can keep its height (suite/keyboardStuck.ts), the app's own field for that gone again.
 */
const KEYS_LEAVE = 3000;

/**
 * The on-screen keyboard of Safari's in-app sheet (SFSafariViewController) by the page's own room, asked only
 * where the driver says there is none. On iOS 27.2 the driver stopped seeing it once the app had been started
 * again: 86 noes over three fields, the keys plain in the film each time, after 26 yeses of 26 before (CI run
 * 51976516744). Up means: a field that takes text has the focus and the page shows clearly less of itself than
 * before the tap. A focused field alone is no keyboard, nor is a page zoomed or a small window.
 */
export class SheetKeys {
	private rest?: TypingRoom;
	private up = false;
	private typed = 0;
	private seen = false;

	/** The room before a tap. With a field focused already the keys may be up: the last one without counts. */
	beforeTap(room: TypingRoom) {
		this.seen = false;
		if (!room.typing) this.rest = room;
	}

	/** The driver sees the keyboard: until the next tap its no is believed too, however late the page moves. */
	driverSees() {
		this.seen = true;
	}

	/** Whether the page has the keyboard; `said` once for each time it comes up. */
	shown(room: TypingRoom, now = Date.now()): { up: boolean; said?: string } {
		const { rest } = this;
		if (this.seen) return { up: (this.up = false) };
		// Turned, or at another page zoom: heights that say nothing of each other.
		const alike = !!rest && Math.abs(room.width - rest.width) <= 2 && Math.abs(room.ratio - rest.ratio) < 0.01;
		const less = alike && rest.height - room.height >= KEYS_TAKE;
		if (room.typing) this.typed = now;
		// Once up it is up until the page has its room back: the field loses the focus a moment before the keys are gone.
		const was = this.up;
		this.up = less && (room.typing || (was && now - this.typed < KEYS_LEAVE));
		if (!this.up || was) return { up: this.up };
		return {
			up: true,
			said: `the driver saw no keyboard, the page has it: a text field has the focus and ${Math.round(room.height)} px of the page show, ${Math.round(rest!.height)} before the tap`
		};
	}
}
