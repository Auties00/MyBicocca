import { NotPressable } from '../device.ts';
import { isDead } from './page.ts';

// Firefox draws a page that a script scrolled near its end elsewhere than it says, while its toolbar takes
// room from it: 115, a phone on its side, said 72 px and drew 22, off by the toolbar's height, for as long as
// it was left (emulator, API 34, 25 Dec 2026). The suite brings a control into view by a script, and the page
// was thrown back at every look. A person's finger folds the toolbar away as it scrolls, and there the two
// agree: where the page moved under the control (`Moved`), the suite scrolls with a finger, says so, and
// proves the control from the start. A control that moves in a page that stands still fails, and so does one
// that still moves after it. Not with the keyboard up: the finger would land on its keys.
//
// The same where a control at such a page's end shows only in part (`Covered`): what the app keeps at the
// window's foot stands higher by the toolbar, over the page's last lines, until a finger's scroll folds it
// away (the quiz's dock over the last 7 px of an answer: 320 px wide, text at 200 %, CI run 52676678460). Only
// where the scroll did give the page the toolbar's room, and with no layer open, a sheet the finger could
// drag; what still covers the control after it fails. Whether the page is at its end is not looked at: any
// cover a finger's scroll takes away is passed, as a student passes it, and the log has the warning.

/** The page, not the control in it, moved between the seek and the press, at a second look too. */
export class Moved extends Error {}
/**
 * Part of the control's marks showed, and it stood still: something lies over the rest of it. Or none of them, where
 * Firefox had just taken the page back at its end (input/press.ts `#prove`).
 */
export class Covered extends Error {}

/** The driver places the control outside the part of the page the screen shows. */
export class OutsideView extends Error {}

/** What a finger's scroll did: whether the page grew by it, and the swipes and heights for the log. */
export interface Scrolled {
	grew: boolean;
	said: string;
}

/**
 * Scrolls with a finger until the page has the toolbar's room, three times at most. On a page at its end one
 * swipe may slide the toolbar only half away, and Firefox then slides it back (the emulator above, in the
 * career step), or it stays there, and no further swipe moves it: three left a booking's "Cancella
 * prenotazione" under the tab bar (CI run 52878852159, 162 on Android 9; 115 the same, run 52915526355). Only a
 * script stops at the end with the toolbar out, a student's finger folds it on the way: before each further
 * swipe the page goes `back` a little, and the finger has that way again. The page says it: the bars measured
 * on the screen stayed the same there.
 *
 * Nor is it done where the page got only a part of that room: the toolbar gone, a blank strip over the page and
 * 445 of 468 px said, for as long as it was looked at, and the page was thrown back once more (run 52935789431,
 * Firefox 122 on Android 12L; once in 86 such scrolls). It is swiped again then, within the same three; what it
 * has at the end counts as before. `room` is the toolbar's height in CSS px, undefined where it is not known; from
 * Firefox 144 on the address box's, less than the toolbar's: a part larger than the box still counts as the whole.
 */
export async function fingerScroll(o: {
	height: () => Promise<number>;
	room?: () => Promise<number | undefined>;
	swipe: () => Promise<unknown>;
	back: () => Promise<unknown>;
}): Promise<Scrolled> {
	const room = Math.max(4, ((await o.room?.().catch(() => undefined)) ?? 0) - 4);
	const before = await o.height();
	let after = before;
	let swipes = 0;
	let same = false;
	// The same part of the room twice is all there is: the toolbar was already half away before the first.
	while (swipes < 3 && after <= before + room && !(same && after > before + 4)) {
		if (swipes) await o.back();
		await o.swipe();
		swipes++;
		const now = await o.height();
		same = Math.abs(now - after) <= 1;
		after = now;
	}
	return { grew: after > before + 4, said: `${swipes} swipe${swipes === 1 ? '' : 's'}, the page ${Math.round(before)} px high, then ${Math.round(after)}` };
}

/** `prove`, and in Firefox once more after a finger's scroll where the page's end explains why it failed (above). */
export async function provenAfterScroll<T>(o: {
	prove: () => Promise<T>;
	engine: string | undefined;
	keyboardShown: () => Promise<boolean>;
	/** The layer open on the page, if one is; a layer that cannot be read counts as open. */
	layer: () => Promise<unknown>;
	scroll: () => Promise<Scrolled>;
	/** Said before the scroll, with why, and after it, with what it did. */
	warn: (line: string) => void;
	note: (line: string) => void;
}): Promise<T> {
	try {
		return await o.prove();
	} catch (error) {
		if (!(error instanceof Moved || error instanceof Covered) || o.engine !== 'gecko' || (await o.keyboardShown())) throw error;
		if (error instanceof Covered && (await o.layer().catch(() => 'unread'))) throw error;
		o.warn(`${error.message}; scrolled with a finger, then looked for again`);
		let swiped = 'before any swipe ended';
		try {
			const scrolled = await o.scroll();
			swiped = scrolled.said;
			o.note(`Finger's scroll: ${swiped}`);
			if (error instanceof Covered && !scrolled.grew) throw Error('still covered, the page no higher');
			return await o.prove();
		} catch (second) {
			if (!(second instanceof Error) || isDead(second)) throw second;
			second.message += `; after a finger's scroll (${swiped}), before it: ${error.message}`;
			// A finger has been down: a control busy, disabled or missing by now fails its step at once, and is not waited
			// for as one is that no finger has touched (suite/press.ts `notNow`, `onceFree`). One that went still is.
			if (second instanceof NotPressable && second.why !== 'gone') throw Error(second.message, { cause: second });
			throw second;
		}
	}
}
