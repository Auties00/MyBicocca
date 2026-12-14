import { describe, expect, it } from 'vitest';
import { encodeCode128B } from './code128.ts';

describe('encodeCode128B', () => {
	it('encodes reservation pickup and user badge barcodes cleanly', () => {
		const res = encodeCode128B('P-1201989');
		expect(res).not.toBeNull();
		expect(res!.bars.length).toBeGreaterThan(10);
		expect(res!.width).toBeGreaterThan(40);
		// Verify checksum matches mod-103 formula: StartB(104) + sum((ascii-32) * (i+1))
		const value = 'P-1201989';
		let expected = 104;
		for (let i = 0; i < value.length; i++) expected += (value.charCodeAt(i) - 32) * (i + 1);
		expect(res!.checksum).toBe(expected % 103);
	});

	it('returns null for empty or non-ASCII inputs', () => {
		expect(encodeCode128B('   ')).toBeNull();
		expect(encodeCode128B('P-€')).toBeNull();
	});
});
