import { NoClick } from '../clicked.ts';
import { isTablet, type IosTarget } from './versions.ts';

/**
 * Whether moving Safari's bar arms the next tap for `lostFirstTap`: the suite's first move to compact in
 * this simulator, from another layout, on an iPhone with iOS 26 or later. On iOS 26.5 the first tap after
 * that was lost in each of 5 new simulators, and none of the 80 taps after it, though Safari was started
 * again and its bar moved before each one; in a whole pass the loss came at "bars at the compact", after
 * the bar had folded, come back and stood at the top and the bottom. Seen on the iPhone that starts with
 * the bar at the bottom; on the one that starts at the top, the one pass read lost no tap there, and the
 * arm repeats only a tap that gave no click. A simulator that starts compact (`prepareBars`) gets no arm,
 * nor when the suite puts compact back there: in 2 new ones, their bar not moved, the first 3 taps
 * each gave their click.
 */
export function armsFirstTap({
	target,
	system,
	where,
	was,
	before
}: {
	target: Pick<IosTarget, 'browser' | 'family' | 'device'>;
	system: string;
	where: 'top' | 'bottom' | 'compact';
	/** The layout before the move, as the suite knows it: undefined where the browser kept its own. */
	was: 'top' | 'bottom' | 'compact' | undefined;
	/** The suite moved the bar to compact in this simulator before. */
	before: boolean;
}): boolean {
	return where === 'compact' && was !== 'compact' && !before && target.browser === 'safari' && !isTablet(target) && major(system) >= 26;
}

type Layout = 'top' | 'bottom' | 'compact';

/**
 * The arm of one simulator (`armsFirstTap`): set or taken back by every move of the bar by the suite, so
 * that a move to another layout takes back an arm no tap used; used up by the next press. A simulator
 * that starts compact counts as moved to compact before.
 */
export class FirstTapArm {
	readonly #target: Pick<IosTarget, 'browser' | 'family' | 'device'>;
	readonly #system: string;
	#compactBefore: boolean;
	#armed = false;
	constructor(target: Pick<IosTarget, 'browser' | 'family' | 'device'>, system: string, start: Layout | undefined) {
		this.#target = target;
		this.#system = system;
		this.#compactBefore = start === 'compact';
	}

	/** The suite moved the bar from `was` to `where`. */
	placed(was: Layout | undefined, where: Layout) {
		this.#armed = armsFirstTap({ target: this.#target, system: this.#system, where, was, before: this.#compactBefore });
		if (where === 'compact') this.#compactBefore = true;
	}

	/** Whether this press is the armed one: asked once as each press begins, which uses the arm up. */
	take(): boolean {
		const armed = this.#armed;
		this.#armed = false;
		return armed;
	}
}

/**
 * Whether an armed tap (`armsFirstTap`) whose click never came is Safari's own loss of it: iOS 26 and
 * later, no keyboard up, the page idle, the finger down on the control itself and up on the same thing,
 * with no cancel. Only then is the tap made once more.
 */
export function lostFirstTap(error: unknown, { system, keyboardUp }: { system: string; keyboardUp: boolean }): error is NoClick {
	if (!(error instanceof NoClick) || keyboardUp) return false;
	// On something over the control (a layer, a backdrop), a tap with no click is the page's doing.
	return major(system) >= 26 && error.onControl === true && !!error.down && error.down === error.up;
}

function major(system: string) {
	return Number(/iOS (\d+)/.exec(system)?.[1] ?? 0);
}
