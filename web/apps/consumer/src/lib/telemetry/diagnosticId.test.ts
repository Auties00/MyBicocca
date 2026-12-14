import { DIAGNOSTIC_ID } from '@mybicocca/relay/protocol';
import { describe, expect, it } from 'vitest';
import { DIAGNOSTIC_ID_LENGTH, newDiagnosticId, supportCode } from './diagnosticId.ts';

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

describe('newDiagnosticId', () => {
	it('is ten random Crockford base32 characters, as the relay accepts', () => {
		for (let run = 0; run < 100; run++) {
			const id = newDiagnosticId();
			expect(id).toHaveLength(DIAGNOSTIC_ID_LENGTH);
			expect(id).toMatch(DIAGNOSTIC_ID);
		}
		expect(DIAGNOSTIC_ID_LENGTH).toBe(10);
	});

	it('never uses I, L, O or U', () => {
		const seen = new Set(Array.from({ length: 200 }, () => newDiagnosticId()).join(''));
		for (const letter of 'ILOU') expect(seen.has(letter)).toBe(false);
	});

	it('takes five bits of each random byte from the given source', () => {
		const bytes = [0, 1, 9, 10, 17, 18, 21, 26, 31, 0xff];
		const id = newDiagnosticId((buffer) => buffer.set(bytes));
		expect(id).toBe('019AHJNTZZ');
		expect(id).toBe(bytes.map((byte) => CROCKFORD[byte & 31]).join(''));
	});

	it('asks the source for exactly as many bytes as characters', () => {
		let asked = 0;
		newDiagnosticId((buffer) => void (asked = buffer.length));
		expect(asked).toBe(DIAGNOSTIC_ID_LENGTH);
	});

	it('differs from one call to the next', () => {
		const ids = new Set(Array.from({ length: 50 }, () => newDiagnosticId()));
		expect(ids.size).toBe(50);
	});
});

describe('supportCode', () => {
	it('splits the id into two groups of five', () => {
		expect(supportCode('ABCDE12345')).toBe('ABCDE-12345');
	});

	it('has the shape users quote for any new id', () => {
		expect(supportCode(newDiagnosticId())).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
	});
});
