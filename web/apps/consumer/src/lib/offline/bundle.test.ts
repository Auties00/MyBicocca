import { describe, expect, it } from 'vitest';
import { type BundleFile, joinBundle, openBundle, packIndex, UnknownFormat } from './bundle.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const packBundle = (files: BundleFile[]) =>
	joinBundle(
		packIndex(files),
		files.map(({ body }) => body)
	);
const FILES = [
	{ path: 'a.js', type: 'text/javascript', body: bytes('export const è = 1;') },
	{ path: 'empty.css', type: 'text/css', body: bytes('') },
	{ path: 'art/b.webp', type: 'image/webp', body: new Uint8Array([0, 255, 10, 13, 0]) }
];

describe.each([true, false])('a bundle (in memory: %s)', (inMemory) => {
	const open = (...parts: BlobPart[]) => openBundle(new Response(new Blob(parts)), inMemory);

	it('gives back each file with its bytes and type', async () => {
		const bundle = await open(packBundle(FILES));
		for (const { path, type, body } of FILES) {
			const answer = await bundle.read(path, 'no-cache');
			expect(answer?.headers.get('Content-Type')).toBe(type);
			expect(new Uint8Array((await answer?.arrayBuffer()) ?? [1])).toEqual(new Uint8Array(body));
		}
		expect(await bundle.read('other.js', 'no-cache')).toBeUndefined();
	});

	it('is the same for the same files', () => {
		expect(packBundle(FILES)).toEqual(packBundle(FILES));
	});

	it('may be empty', async () => {
		const bundle = await open(packBundle([]));
		expect(await bundle.read('a.js', 'no-cache')).toBeUndefined();
	});

	it('is refused when cut short anywhere, too long, or something else', async () => {
		const whole = packBundle(FILES);
		for (const length of [0, 3, 7, 8, 40, whole.length - 1])
			await expect(open(whole.slice(0, length))).rejects.toThrow();
		await expect(open(whole, 'x')).rejects.toThrow();
		await expect(open('MBB2 of a later version')).rejects.toThrow(UnknownFormat);
		await expect(open('<!doctype html><html></html>')).rejects.toThrow();
	});
});

it('rejects a file it can no longer read, rather than answer with part of it', async () => {
	const kept = new Blob([packBundle(FILES)]);
	const bundle = await openBundle({ blob: async () => kept } as unknown as Response, false);
	kept.slice = () => new Blob(['ex']);
	await expect(bundle.read('a.js', 'no-cache')).rejects.toThrow('cut short');
});
