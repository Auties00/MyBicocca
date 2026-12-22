import { describe, expect, it } from 'vitest';
import {
	DIAL_REGIONS,
	dialRegion,
	dialRegionOptions,
	formatPhone,
	normalizePhone
} from './phone.ts';

describe('normalizePhone', () => {
	it('adds the chosen country to a national number', () => {
		expect(normalizePhone('333 123 4567')).toBe('+393331234567');
		expect(normalizePhone('(333) 123-4567', 'IT')).toBe('+393331234567');
		expect(normalizePhone('7911 123456', 'GB')).toBe('+447911123456');
	});

	it('keeps Italy’s leading 0 and drops other countries’ trunk prefix', () => {
		expect(normalizePhone('02 1234 5678', 'IT')).toBe('+390212345678');
		expect(normalizePhone('07911 123456', 'GB')).toBe('+447911123456');
	});

	it('keeps a number typed with its own prefix', () => {
		expect(normalizePhone('+41 79 123 45 67', 'IT')).toBe('+41791234567');
		expect(normalizePhone('0041 79 123 45 67', 'IT')).toBe('+41791234567');
		expect(normalizePhone('393331234567', 'IT')).toBe('+393331234567');
	});

	it('refuses what can’t be a phone number', () => {
		expect(normalizePhone('')).toBeNull();
		expect(normalizePhone('12')).toBeNull();
		expect(normalizePhone('+0123456789')).toBeNull();
		expect(normalizePhone('+1234567890123456')).toBeNull();
	});
});

describe('formatPhone', () => {
	it('groups a number for reading, by its country code', () => {
		expect(formatPhone('+393331234567')).toBe('+39 333 123 4567');
		expect(formatPhone('+14155552671')).toBe('+1 415 555 2671');
		expect(formatPhone('+3545511234')).toBe('+354 551 1234');
	});

	it('shows anything else as it came', () => {
		expect(formatPhone('333 123')).toBe('333 123');
		expect(formatPhone('+999123456789')).toBe('+999123456789');
	});
});

describe('dial regions', () => {
	it('falls back to Italy for a country it doesn’t know', () => {
		expect(dialRegion('us').dialCode).toBe('1');
		expect(dialRegion('??').iso).toBe('IT');
	});

	it('lists the countries by name in the UI language, with their codes', () => {
		const options = dialRegionOptions('it');
		expect(options).toHaveLength(DIAL_REGIONS.length);
		expect(options.find((option) => option.value === 'IT')?.label).toBe('Italia (+39)');
		const names = options.map((option) => option.label.replace(/ \(\+\d+\)$/, ''));
		expect(names).toEqual([...names].sort(new Intl.Collator('it').compare));
	});
});
