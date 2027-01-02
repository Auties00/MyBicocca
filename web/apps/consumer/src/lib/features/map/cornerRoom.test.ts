import { describe, expect, it } from 'vitest';
import { cornerFits } from './cornerRoom.ts';

describe('the buttons over the map', () => {
	const lying = { top: 56, corner: 44 };

	it('fit on a phone held upright', () => {
		expect(cornerFits({ height: 740, top: 56, sheet: 210, corner: 44 })).toBe(true);
	});

	it('do not when they would stand under the top bar', () => {
		/* Their tops were at 11 and at 42 px, on Android phones on their side with larger text. */
		expect(cornerFits({ ...lying, height: 286, sheet: 219 })).toBe(false);
		expect(cornerFits({ ...lying, height: 276, sheet: 178 })).toBe(false);
	});

	it('fit right up to the bar, and no further', () => {
		expect(cornerFits({ ...lying, height: 286, sheet: 174 })).toBe(true);
		expect(cornerFits({ ...lying, height: 286, sheet: 175 })).toBe(false);
	});

	it('are not taken away before anything is measured', () => {
		expect(cornerFits({ ...lying, height: 0, sheet: 0 })).toBe(true);
		expect(cornerFits({ ...lying, height: 286, sheet: 219, corner: 0 })).toBe(true);
	});
});
