import { describe, expect, it } from 'vitest';
import { decodeQr } from './decode.ts';
import { encodeQr, qrPath } from './encode.ts';
import { readFormat, readVersion } from './format.ts';
import { readSymbol } from './read.ts';

const link = (length: number) =>
	`https://web.mybicocca.it/calendario#${'q1ZKU7JSyq1MykzOT05O1EvLz0lJLVLSUSpTsjL'.repeat(20).slice(0, length)}`;

describe('encodeQr', () => {
	it.each([
		['a short text', 'MyBicocca'],
		['accented text', 'Presenza già registrata'],
		['a calendar link', link(300)],
		['a long calendar link', link(900)]
	])('draws %s that the reader reads back', (_, text) => {
		const matrix = encodeQr(text);
		expect(readSymbol(matrix)).toBe(text);
	});

	it('takes the smallest version that holds the text', () => {
		expect(readVersion(encodeQr('MyBicocca'))).toBe(1);
		const version = readVersion(encodeQr(link(400)));
		expect(version).toBeGreaterThan(9);
		expect(readSymbol(encodeQr(link(400)))).toBe(link(400));
	});

	it('keeps the level asked for while the text fits it, and drops to L when it does not', () => {
		expect(readFormat(encodeQr('MyBicocca'))?.level).toBe('M');
		expect(readFormat(encodeQr('x'.repeat(2500)))?.level).toBe('L');
		expect(() => encodeQr('x'.repeat(3000))).toThrow(RangeError);
	});

	it('draws a symbol a camera frame of it decodes, finders and alignment included', () => {
		const text = link(300);
		const matrix = encodeQr(text);
		const scale = 4;
		const side = (matrix.width + 8) * scale;
		const rgba = new Uint8ClampedArray(side * side * 4).fill(255);
		for (let y = 0; y < side; y++) {
			for (let x = 0; x < side; x++) {
				if (!matrix.get(Math.floor(x / scale) - 4, Math.floor(y / scale) - 4)) continue;
				rgba.fill(0, (y * side + x) * 4, (y * side + x) * 4 + 3);
			}
		}
		expect(decodeQr(rgba, side, side)).toBe(text);
	});

	it('draws one square per dark module', () => {
		const matrix = encodeQr('MyBicocca');
		const dark = matrix.bits.reduce((sum, bit) => sum + bit, 0);
		expect(qrPath(matrix).split('M').length - 1).toBe(dark);
	});
});
