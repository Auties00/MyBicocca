// What may explain an iOS press without its click, and in which order it is asked. The rules themselves, each measured
// on its own, are in firstTap.ts, lostFinger.ts and device.ts.
import type { PressMissed } from '../clicked.ts';

/**
 * - `moved`: the click went elsewhere, the page still moving.
 * - `taken`: Safari took the tap for its bars.
 * - `firstTap`: Safari 26's own loss of the first tap after its bar first went to compact.
 * - `lostFinger`: the simulator lost the finger's lift.
 * - `lostClick`: Safari's loss of the click after the mouse's events.
 * - `focused`: the same loss, but the field has the focus the press was for: pressed.
 */
export type Explanation = 'moved' | 'taken' | 'firstTap' | 'lostFinger' | 'lostClick' | 'focused';

/** What is known of a press before its end. */
export interface PressKnown {
	/** 0 for the first tap. Never more than two: either cause gives the first one, and only the first, again. */
	attempt: number;
	/** The first tap after the bar first went to compact (firstTap.ts `FirstTapArm`). */
	firstTap: boolean;
	/** The document's id, or null where the page could not be asked. */
	armed: string | null;
	/** The field had the focus before the press, or may have had. */
	hadFocus: boolean;
}

/** The explanations to ask about, one after the other, until one holds; none left, the press failed. */
export function explanations(missed: PressMissed, { attempt, firstTap, armed, hadFocus }: PressKnown): Explanation[] {
	const first = attempt === 0;
	switch (missed.kind) {
		case 'elsewhere':
			return first ? ['moved'] : [];
		case 'taken':
			return first ? ['taken'] : [];
		case 'cancelled':
			return first ? ['lostFinger'] : [];
		case 'noClick':
			// A press with the sign of a lost click is that rule's alone, with its checks and its count.
			if (!missed.mouseBeforeUp) return first && firstTap ? ['firstTap'] : [];
			return [...(first && armed !== null ? (['lostClick'] as const) : []), ...(hadFocus ? [] : (['focused'] as const))];
		case 'failed':
			return [];
	}
}
