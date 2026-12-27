import { describe, expect, it } from 'vitest';
import { offersFullscreen } from './offersFullscreen.ts';

const page = (fullscreenEnabled: boolean | undefined, asks: boolean) =>
	({
		fullscreenEnabled,
		documentElement: asks ? { requestFullscreen: () => undefined } : {}
	}) as unknown as Document;

describe('offersFullscreen', () => {
	it('does not where the browser has the call and says it is not for this page', () => {
		expect(offersFullscreen(page(false, true))).toBe(false);
	});

	it('does where the browser fills the screen, or, on an iPhone, enlarges the video itself', () => {
		expect(offersFullscreen(page(true, true))).toBe(true);
		expect(offersFullscreen(page(undefined, false))).toBe(true);
		expect(offersFullscreen(page(false, false))).toBe(true);
	});
});
