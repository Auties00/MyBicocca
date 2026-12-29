import { describe, expect, it } from 'vitest';
import { descriptionLines, titleLines } from './rowLines.ts';

describe('descriptionLines', () => {
	it('shows the whole description of a row with a switch, checkbox or radio, dense or not', () => {
		expect(descriptionLines({ control: true, dense: false, lines: 2 })).toBe('none');
		expect(descriptionLines({ control: true, dense: true, lines: 1 })).toBe('none');
	});

	it('keeps the clamp of a row that opens something, where the whole text stands', () => {
		expect(descriptionLines({ control: false, dense: false, lines: 2 })).toBe(2);
		expect(descriptionLines({ control: false, dense: false, lines: 3 })).toBe(3);
		expect(descriptionLines({ control: false, dense: true, lines: 3 })).toBe(1);
	});
});

describe('titleLines', () => {
	it('shows the whole title of a row with a switch, checkbox or radio, dense or not', () => {
		expect(titleLines({ control: true, dense: false, titleLines: 2 })).toBe('none');
		expect(titleLines({ control: true, dense: true, titleLines: 1 })).toBe('none');
	});

	it('keeps the clamp of a row that opens something; all shows it whole', () => {
		expect(titleLines({ control: false, dense: false, titleLines: 2 })).toBe(2);
		expect(titleLines({ control: false, dense: false, titleLines: 'all' })).toBe('none');
		expect(titleLines({ control: false, dense: true, titleLines: 'all' })).toBe(1);
	});
});
