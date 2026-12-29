import { afterEach, expect, it, vi } from 'vitest';
import { markModal, onTopDialog } from './modalMark.ts';

const marks = new Set<string>();
vi.stubGlobal('document', {
	documentElement: {
		toggleAttribute: (name: string, on: boolean) => (on ? marks.add(name) : marks.delete(name))
	}
});
const still = () => marks.has('data-modal-open');
afterEach(() => expect(still()).toBe(false));

it('keeps the page still until the last of the dialogs open over each other is closed', () => {
	const sheet = markModal();
	expect(still()).toBe(true);
	const question = markModal();
	question();
	expect(still()).toBe(true);
	sheet();
	expect(still()).toBe(false);
});

it('lets a dialog go once, though it is closed and then taken off the page', () => {
	const sheet = markModal();
	const question = markModal();
	question();
	question();
	expect(still()).toBe(true);
	sheet();
});

it('tells which dialog is the topmost, now and as they open and close in any order', () => {
	const [sheet, question] = [{}, {}] as HTMLDialogElement[];
	const tops: (HTMLDialogElement | undefined)[] = [];
	const stop = onTopDialog((top) => tops.push(top));
	const first = markModal(sheet);
	// Not one for messages: an app that is locked.
	const locked = markModal();
	const second = markModal(question);
	first();
	first();
	second();
	locked();
	expect(tops).toEqual([undefined, sheet, question, question, undefined]);
	stop();
	markModal(sheet)();
	expect(tops).toHaveLength(5);
});
