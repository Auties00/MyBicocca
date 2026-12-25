import { afterEach, expect, it, vi } from 'vitest';
import { markModal } from './modalMark.ts';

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
