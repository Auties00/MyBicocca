import { afterEach, expect, it, vi } from 'vitest';
import { openNewTab } from './newTab.ts';

afterEach(() => vi.unstubAllGlobals());

/** A page whose `window.open` gives what `opened` says of its own window. */
function page(opened: (self: object) => object | null) {
	const self = {
		opener: null as object | null,
		stop: vi.fn(),
		open: vi.fn((): object | null => {
			const tab = opened(self);
			if (tab === self) self.opener = self;
			return tab;
		})
	};
	vi.stubGlobal('window', self);
	return self;
}

it('gives the tab that opened, and leaves this page alone', () => {
	const tab = {};
	const self = page(() => tab);
	expect(openNewTab('https://example.org/')).toBe(tab);
	expect(self.open).toHaveBeenCalledWith('https://example.org/', '_blank');
	expect(self.stop).not.toHaveBeenCalled();
});

it('gives nothing where the browser opens none', () => {
	const self = page(() => null);
	expect(openNewTab('https://example.org/')).toBeNull();
	expect(self.stop).not.toHaveBeenCalled();
});

it.each(['https://example.org/', undefined])(
	'tells its own window from a blocked tab, and stops the load over this page (%s)',
	(url) => {
		const self = page((own) => own);
		expect(openNewTab(url)).toBeUndefined();
		expect(self.stop).toHaveBeenCalledOnce();
		expect(self.opener).toBeNull();
	}
);
