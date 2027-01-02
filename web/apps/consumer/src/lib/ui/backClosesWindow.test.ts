import { afterEach, describe, expect, it, vi } from 'vitest';
import { backClosesWindow, closeOnBack, windowOpened } from './backClosesWindow.ts';

const closing: (() => void)[] = [];
afterEach(() => closing.splice(0).forEach((gone) => gone()));

function open(dismissible = true) {
	const dismiss = vi.fn();
	const gone = windowOpened({ dismissible: () => dismissible, dismiss });
	closing.push(gone);
	return { dismiss, gone };
}

function step(type: 'popstate' | 'link' | 'goto', delta?: number, shallow = false) {
	return { type, delta, shallow, cancel: vi.fn() };
}

describe('closeOnBack', () => {
	it('closes the window on top, and only that one, instead of leaving the page', () => {
		const under = open();
		const top = open();
		const back = step('popstate', -1);
		closeOnBack(back);
		expect(back.cancel).toHaveBeenCalledOnce();
		expect(top.dismiss).toHaveBeenCalledOnce();
		expect(under.dismiss).not.toHaveBeenCalled();
	});

	it('lets every other way through: a link, forward, an entry of the window itself', () => {
		const { dismiss } = open();
		for (const other of [step('link'), step('goto'), step('popstate', 1)]) {
			closeOnBack(other);
			expect(other.cancel).not.toHaveBeenCalled();
		}
		expect(backClosesWindow(step('popstate', -1, true))).toBe(false);
		expect(dismiss).not.toHaveBeenCalled();
	});

	it('leaves the entry that opened the window, but closes a question over it first', () => {
		const pane = vi.fn();
		closing.push(windowOpened({ dismissible: () => true, ownEntry: () => true, dismiss: pane }));
		const away = step('popstate', -1);
		closeOnBack(away);
		expect(away.cancel).not.toHaveBeenCalled();
		const question = open();
		closeOnBack(step('popstate', -1));
		expect(question.dismiss).toHaveBeenCalledOnce();
		expect(pane).not.toHaveBeenCalled();
	});

	it('leaves the page with no window open, or one that cannot be dismissed', () => {
		expect(backClosesWindow(step('popstate', -1))).toBe(false);
		const { gone } = open();
		gone();
		expect(backClosesWindow(step('popstate', -1))).toBe(false);
		open(false);
		expect(backClosesWindow(step('popstate', -1))).toBe(false);
	});
});
