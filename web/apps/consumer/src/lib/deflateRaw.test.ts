import { afterEach, describe, expect, it, vi } from 'vitest';
import { deflateRaw, inflateRaw } from './deflateRaw.ts';

const text = new TextEncoder().encode('MyBicocca '.repeat(400));

describe.each([
	['the browser', false],
	['the fallback (Chrome before 103, Safari before 16.4)', true]
])('raw DEFLATE with %s', (_, fallback) => {
	afterEach(() => vi.unstubAllGlobals());

	const stubbed = () => {
		if (!fallback) return;
		vi.stubGlobal('CompressionStream', undefined);
		vi.stubGlobal('DecompressionStream', undefined);
	};

	it('inflates what it deflated', async () => {
		stubbed();
		const compressed = await deflateRaw(text);
		expect(compressed.length).toBeLessThan(text.length);
		expect(await inflateRaw(compressed)).toEqual(text);
	});

	it('reads what the other one wrote', async () => {
		const compressed = await deflateRaw(text);
		stubbed();
		expect(await inflateRaw(compressed)).toEqual(text);
	});

	it('stops past its limit', async () => {
		const compressed = await deflateRaw(text);
		stubbed();
		await expect(inflateRaw(compressed, 1000)).rejects.toThrow(RangeError);
	});

	it('refuses bytes that are not raw DEFLATE', async () => {
		stubbed();
		await expect(inflateRaw(new Uint8Array([0xff, 0xff, 0xff, 0xff]))).rejects.toThrow();
	});
});
