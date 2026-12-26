import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawnBar } from './drawnBar.ts';

/** A phone's page with a sheet open: the positions its bar was laid out in, and its keyboard. */
function phone({ vendor = 'Apple Computer, Inc.', sheet = true } = {}) {
	const view = Object.assign(new EventTarget(), { height: 407 });
	const frames: (() => void)[] = [];
	const laidOut: string[] = [];
	const style = { position: '' };
	const bar = {
		style,
		get offsetWidth() {
			laidOut.push(style.position);
			return 390;
		}
	} as unknown as HTMLElement;
	vi.stubGlobal('window', { visualViewport: view });
	vi.stubGlobal('navigator', { vendor });
	vi.stubGlobal('document', { documentElement: { hasAttribute: () => sheet } });
	vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
	vi.stubGlobal('cancelAnimationFrame', (id: number) => (frames[id - 1] = () => {}));
	const remove = drawnBar(bar);
	return {
		laidOut,
		style,
		remove,
		show(height: number) {
			view.height = height;
			view.dispatchEvent(new Event('resize'));
		},
		draw: () => frames.splice(0).forEach((run) => run())
	};
}

afterEach(() => vi.unstubAllGlobals());

describe('the top bar behind a sheet, in Safari', () => {
	it('is laid out anew as the keyboard goes, and left as it was', () => {
		const { show, draw, laidOut, style } = phone();
		show(645);
		draw();
		expect(laidOut).toEqual(['relative', '']);
		expect(style.position).toBe('');
	});

	it('is left alone as the keyboard comes, and with no sheet open', () => {
		const coming = phone();
		coming.show(300);
		coming.draw();
		expect(coming.laidOut).toEqual([]);
		const page = phone({ sheet: false });
		page.show(645);
		page.draw();
		expect(page.laidOut).toEqual([]);
	});

	it('is left alone in the other browsers', () => {
		const { show, draw, laidOut } = phone({ vendor: 'Google Inc.' });
		show(645);
		draw();
		expect(laidOut).toEqual([]);
	});

	it('is left alone once it is gone', () => {
		const { show, draw, laidOut, remove } = phone();
		show(645);
		remove!();
		draw();
		show(300);
		show(645);
		draw();
		expect(laidOut).toEqual([]);
	});
});
