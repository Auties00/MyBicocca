import { describe, expect, it } from 'vitest';
import {
	emptyEntries,
	pinProgress,
	pinSteps,
	returnTo,
	stepBack,
	stepError,
	type PinDialogMode,
	type PinEntries
} from './pinSteps.ts';

/** The dialog as a student moves through it: a value typed on the step shown, then Next or Back. */
function walk(mode: PinDialogMode) {
	const entries = emptyEntries();
	let index = 0;
	return {
		entries,
		get step() {
			return pinSteps(mode)[index];
		},
		get index() {
			return index;
		},
		/** Types `value` on the step shown and submits it: the error, or undefined once it moved on. */
		submit(value: string) {
			const step = pinSteps(mode)[index];
			entries[step] = value;
			const error = stepError(step, entries);
			if (!error && index < pinSteps(mode).length - 1) index++;
			return error;
		},
		back() {
			index = stepBack(mode, index, entries);
		}
	};
}

describe('pinSteps', () => {
	it('asks for one PIN at a time', () => {
		expect(pinSteps('create')).toEqual(['next', 'confirm']);
		expect(pinSteps('change')).toEqual(['current', 'next', 'confirm']);
		expect(pinSteps('disable')).toEqual(['current']);
	});

	it('creates a PIN: its rules on its own step, the match on the confirmation', () => {
		const dialog = walk('create');
		expect(dialog.submit('')).toBe('invalid');
		expect(dialog.submit('12a')).toBe('invalid');
		expect(dialog.submit('123')).toBe('invalid');
		expect(dialog.step).toBe('next');
		expect(dialog.submit('1234')).toBeUndefined();
		expect(dialog.step).toBe('confirm');
		expect(dialog.submit('1234')).toBeUndefined();
		expect(dialog.entries).toEqual({ current: '', next: '1234', confirm: '1234' });
	});

	it('changes a PIN: a mismatch stays on the confirmation, and Back asks for the new one again', () => {
		const dialog = walk('change');
		expect(dialog.submit('')).toBe('required');
		expect(dialog.submit('0000')).toBeUndefined();
		expect(dialog.submit('123456')).toBeUndefined();
		expect(dialog.submit('654321')).toBe('mismatch');
		expect(dialog.step).toBe('confirm');

		dialog.back();
		expect(dialog.step).toBe('next');
		expect(dialog.entries).toEqual({ current: '0000', next: '', confirm: '' });
		expect(dialog.submit('2468')).toBeUndefined();
		expect(dialog.submit('2468')).toBeUndefined();
		expect(dialog.entries).toEqual({ current: '0000', next: '2468', confirm: '2468' });

		dialog.back();
		dialog.back();
		expect(dialog.index).toBe(0);
		expect(dialog.entries).toEqual({ current: '', next: '', confirm: '' });
		dialog.back();
		expect(dialog.index).toBe(0);
	});

	it('turns the lock off with the current PIN alone', () => {
		const dialog = walk('disable');
		expect(dialog.submit('')).toBe('required');
		expect(dialog.submit('1234')).toBeUndefined();
		expect(dialog.step).toBe('current');
	});

	it('asks for the current PIN again, and what follows it, once it was refused', () => {
		const entries: PinEntries = { current: '0000', next: '2468', confirm: '2468' };
		expect(returnTo('change', pinSteps('change').indexOf('current'), entries)).toBe(0);
		expect(entries).toEqual(emptyEntries());
	});

	it('says where each step stands, but not for a lone one', () => {
		expect(pinProgress('create', 1)).toEqual({ step: 2, count: 2 });
		expect(pinProgress('change', 0)).toEqual({ step: 1, count: 3 });
		expect(pinProgress('disable', 0)).toBeUndefined();
	});
});
