import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { assemble, isCheaper, isWhole, missingFrom } from './assemble.ts';
import { type BundleFile, joinBundle, openBundle, packIndex, parseIndex } from './bundle.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const file = (path: string, body: string, hash?: string): BundleFile => ({
	path,
	type: 'text/javascript',
	body: bytes(body),
	hash
});
const pack = (files: BundleFile[]) =>
	joinBundle(
		packIndex(files),
		files.map(({ body }) => body)
	);
const open = (files: BundleFile[]) => openBundle(new Response(pack(files)), true);

const OLD = [file('a.1.js', 'a'), file('b.1.js', 'bb'), file('art/x.svg', 'old', 'h1')];
const NEW = [file('b.1.js', 'bb'), file('c.1.js', 'ccc'), file('art/x.svg', 'new', 'h2')];
const index = packIndex(NEW);
const entries = parseIndex(index);
const fromHost = async (path: string) => {
	const found = NEW.find((candidate) => candidate.path === path);
	if (!found) throw new Error(`no ${path}`);
	return found.body;
};

describe('what is missing', () => {
	it('is what no kept bundle has by name, or by content where the name says nothing', async () => {
		const missing = missingFrom(entries, [await open(OLD)]);
		expect(missing.map(([path]) => path)).toEqual(['c.1.js', 'art/x.svg']);
	});

	it('is not a file that only moved', async () => {
		const moved = parseIndex(packIndex([file('map/2/x.svg', 'old', 'h1')]));
		expect(missingFrom(moved, [await open(OLD)])).toEqual([]);
	});

	it('is a file kept with another length', async () => {
		const longer = parseIndex(packIndex([file('b.1.js', 'bbb')]));
		expect(missingFrom(longer, [await open(OLD)])).toHaveLength(1);
	});
});

describe('one by one or whole', () => {
	const sized = (count: number, length: number) =>
		Array.from({ length: count }, (_, i): [string, string, number] => [`${i}.js`, 'js', length]);

	it('takes one by one the few files of a small change', () => {
		const all = sized(448, 8500);
		expect(isCheaper(all, all.slice(0, 1))).toBe(true);
		expect(isCheaper(all, [])).toBe(true);
	});

	it('takes the whole when most changed, or the requests cost more than the files', () => {
		const all = sized(448, 8500);
		expect(isCheaper(all, all.slice(0, 312))).toBe(false);
		const small = sized(448, 200);
		expect(isCheaper(small, small.slice(0, 50))).toBe(false);
	});
});

describe('putting it together', () => {
	it('gives the very bundle the build made, asking only for what is missing', async () => {
		const asked: string[] = [];
		const whole = await assemble(index, entries, [await open(OLD)], (path) => {
			asked.push(path);
			return fromHost(path);
		});
		expect(whole).toEqual(pack(NEW));
		expect(asked).toEqual(['c.1.js', 'art/x.svg']);
	});

	it('asks for a few files at a time', async () => {
		const many = Array.from({ length: 40 }, (_, i) => file(`${i}.js`, `${i}`));
		const manyIndex = packIndex(many);
		let now = 0;
		let most = 0;
		const whole = await assemble(manyIndex, parseIndex(manyIndex), [], async (path) => {
			most = Math.max(most, ++now);
			await new Promise((resolve) => setTimeout(resolve));
			now--;
			return many[parseInt(path)].body;
		});
		expect(whole).toEqual(pack(many));
		expect(most).toBe(6);
	});

	it('fails when a file is missing, or not as long as the index says', async () => {
		await expect(
			assemble(index, entries, [], async () => Promise.reject(new Error('gone')))
		).rejects.toThrow('gone');
		await expect(assemble(index, entries, [], async () => bytes('x'))).rejects.toThrow('not 2');
	});

	it('is told from a bundle with a wrong byte', async () => {
		const whole = pack(NEW);
		const integrity = `sha256-${createHash('sha256').update(whole).digest('base64')}`;
		expect(await isWhole(whole, integrity)).toBe(true);
		whole[whole.length - 1] ^= 1;
		expect(await isWhole(whole, integrity)).toBe(false);
	});
});

it('refuses an index that is not one', () => {
	for (const text of ['', '{}', '[["a.js"]]', '[["a.js","js",-1]]', '<!doctype html>'])
		expect(() => parseIndex(bytes(text))).toThrow();
});
