import { isValidPin } from '../../lock/pin.ts';

/** create: choose a PIN to turn the lock on; change: replace it; disable: prove it to turn off. */
export type PinDialogMode = 'create' | 'change' | 'disable';

/** One field the PIN dialog asks for, alone on its step. */
export type PinStep = 'current' | 'next' | 'confirm';

export type PinEntries = Record<PinStep, string>;

/** What is wrong with a step's own value. */
export type PinStepError = 'required' | 'invalid' | 'mismatch';

/*
 * Safari offers a strong password, and covers the dialog with it, for a form without a username that
 * shows two or three password fields: a new account, or a password changed. A single field labelled
 * PIN is nothing it fills or saves. So the dialog asks for one at a time.
 */
const STEPS: Record<PinDialogMode, readonly PinStep[]> = {
	create: ['next', 'confirm'],
	change: ['current', 'next', 'confirm'],
	disable: ['current']
};

export function pinSteps(mode: PinDialogMode): readonly PinStep[] {
	return STEPS[mode];
}

export function emptyEntries(): PinEntries {
	return { current: '', next: '', confirm: '' };
}

/** Checks the value of `step` alone: the new PIN's rules on its own step, the match on the confirmation. */
export function stepError(step: PinStep, entries: PinEntries): PinStepError | undefined {
	switch (step) {
		case 'current':
			return entries.current === '' ? 'required' : undefined;
		case 'next':
			return isValidPin(entries.next) ? undefined : 'invalid';
		case 'confirm':
			return entries.confirm === entries.next ? undefined : 'mismatch';
	}
}

/**
 * Goes back to the step before `index`: its value and those after it are cleared, as a field of
 * hidden digits is typed again rather than edited. Returns the new index.
 */
export function stepBack(mode: PinDialogMode, index: number, entries: PinEntries): number {
	return returnTo(mode, Math.max(0, index - 1), entries);
}

/** Goes to `index`, clearing its value and those of the steps after it. Returns `index`. */
export function returnTo(mode: PinDialogMode, index: number, entries: PinEntries): number {
	for (const step of STEPS[mode].slice(index)) entries[step] = '';
	return index;
}

/** Where the step at `index` stands, for the dialog to say ("Step 2 of 3"); nothing for a lone step. */
export function pinProgress(
	mode: PinDialogMode,
	index: number
): { step: number; count: number } | undefined {
	const count = STEPS[mode].length;
	return count > 1 ? { step: index + 1, count } : undefined;
}
