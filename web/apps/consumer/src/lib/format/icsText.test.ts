import { describe, expect, it } from 'vitest';
import { compactDateTime, escapeText, foldLine, unescapeText, utcStamp } from './icsText.ts';

describe('icsText', () => {
	it('escapes and unescapes text', () => {
		const text = 'Lab; gruppo A, B\nRiga \\ due';
		expect(escapeText(text)).toBe('Lab\\; gruppo A\\, B\\nRiga \\\\ due');
		expect(unescapeText(escapeText(text))).toBe(text);
		expect(unescapeText('a\\Nb\\:c')).toBe('a\nb:c');
	});

	it('folds at 75 octets without splitting a character', () => {
		const line = `SUMMARY:${'è'.repeat(80)}`;
		const pieces = foldLine(line).split('\r\n');
		for (const piece of pieces)
			expect(new TextEncoder().encode(piece).length).toBeLessThanOrEqual(75);
		expect(pieces.map((piece, index) => (index ? piece.slice(1) : piece)).join('')).toBe(line);
		expect(foldLine('SHORT:x')).toBe('SHORT:x');
	});

	it('writes instants and wall-clock times', () => {
		expect(utcStamp(Date.parse('2026-11-02T07:00:59.999Z'))).toBe('20261102T070059Z');
		expect(compactDateTime('2026-10-05', 15 * 60 + 30)).toBe('20261005T153000');
	});
});
