import { beforeEach, expect, it, vi } from 'vitest';

let said: Map<string, string>;
let setFabTop: typeof import('./fabTop.ts').setFabTop;

const button = (offsetHeight: number, bottom: number | 'auto', position = 'fixed') =>
	({ offsetHeight, bottom, position }) as unknown as HTMLElement;

let chromeBottom: number;

beforeEach(async () => {
	vi.resetModules();
	said = new Map();
	chromeBottom = 0;
	vi.stubGlobal('document', {
		documentElement: {
			style: {
				setProperty: (name: string, value: string) => said.set(name, value),
				getPropertyValue: (name: string) => said.get(name) ?? '',
				removeProperty: (name: string) => said.delete(name)
			}
		}
	});
	vi.stubGlobal('getComputedStyle', (of: { bottom: number | 'auto'; position: string }) => ({
		position: of.position,
		bottom: of.bottom === 'auto' ? of.bottom : `${of.bottom}px`,
		getPropertyValue: () => `${chromeBottom}px`
	}));
	({ setFabTop } = await import('./fabTop.ts'));
	return () => vi.unstubAllGlobals();
});

const top = (px: number) => `calc(${px}px + var(--chrome-bottom))`;

it('says how far up the highest of the buttons reaches, until it goes', () => {
	const [main, second] = [button(52, 90), button(44, 154)];
	setFabTop(second);
	setFabTop(main);
	expect(said.get('--fab-top')).toBe(top(198));
	setFabTop(second, true);
	expect(said.get('--fab-top')).toBe(top(142));
	setFabTop(main, true);
	expect(said.has('--fab-top')).toBe(false);
});

it("leaves out what the browser's own bar adds", () => {
	chromeBottom = 60;
	setFabTop(button(52, 150));
	expect(said.get('--fab-top')).toBe(top(142));
});

it('leaves out a button that is not drawn', () => {
	setFabTop(button(52, 90));
	setFabTop(button(0, 'auto'));
	setFabTop(button(0, 154));
	expect(said.get('--fab-top')).toBe(top(142));
});

it('says nothing for a button that stands in the page', () => {
	const main = button(52, 90);
	setFabTop(main);
	Object.assign(main, { position: 'relative' });
	setFabTop(main);
	expect(said.has('--fab-top')).toBe(false);
});
