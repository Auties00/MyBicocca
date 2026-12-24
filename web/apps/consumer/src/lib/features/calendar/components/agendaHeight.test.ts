import { describe, expect, it } from 'vitest';
import { openHeight } from './agendaHeight.ts';

describe('the open agenda', () => {
	it('takes its share of an upright phone, with a notch or without', () => {
		expect(openHeight(568, 64, 0)).toBe(449);
		expect(openHeight(844, 123, 0)).toBe(667);
	});

	it('stops under the top bar in a low window', () => {
		expect(openHeight(276, 64, 0)).toBe(212);
		expect(openHeight(276, 100, 24)).toBe(152);
	});
});
