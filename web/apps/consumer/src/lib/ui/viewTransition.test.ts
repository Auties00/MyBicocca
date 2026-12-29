import { afterEach, describe, expect, it, vi } from 'vitest';
import { startTypedTransition } from './viewTransition.ts';

/** A transition the browser gave up on, as Chrome does when the window changes size during it. */
function aborted() {
	const reason = new DOMException('Viewport size changed', 'InvalidStateError');
	return {
		ready: Promise.reject(reason),
		finished: Promise.reject(reason),
		updateCallbackDone: Promise.reject(reason),
		skipTransition: () => undefined
	};
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('startTypedTransition', () => {
	it('leaves no rejection unhandled when the browser gives the transition up', async () => {
		const unhandled: unknown[] = [];
		const note = (reason: unknown) => unhandled.push(reason);
		process.on('unhandledRejection', note);
		const update = vi.fn();
		vi.stubGlobal('document', { startViewTransition: () => aborted() });
		try {
			startTypedTransition(update, 'theme');
			await new Promise((done) => setTimeout(done, 10));
		} finally {
			process.off('unhandledRejection', note);
		}
		expect(unhandled).toEqual([]);
	});
});
