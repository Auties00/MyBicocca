import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readPackages, readSums } from './lists.ts';

const HASH = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);

test('SHA256SUMS: each file by its whole name, marked binary or not', () => {
	const sums = readSums(`${HASH.toUpperCase()}  linux/a.tar.bz2\n${OTHER} *linux/b.tar.bz2\n${OTHER}  win32/Firefox Setup 1.exe\n`);
	assert.deepEqual([...sums], [['linux/a.tar.bz2', HASH], ['linux/b.tar.bz2', OTHER], ['win32/Firefox Setup 1.exe', OTHER]]);
	assert.equal(sums.get('a.tar.bz2'), undefined);
});

test("a Debian index: a package's own fields, not its description's lines", () => {
	const index = [
		`Package: edge\nVersion: 1:150.0.1-1\nFilename: a.deb\nSize: 5\nSHA256: ${HASH.toUpperCase()}\nDescription: a browser\n Version: of the web\n .\n Filename: none`,
		'Package: other\nFilename: b.deb'
	].join('\n\n');
	assert.deepEqual(readPackages(index), [
		{ name: 'edge', version: '1:150.0.1-1', filename: 'a.deb', sha256: HASH, size: 5 },
		{ name: 'other', version: undefined, filename: 'b.deb', sha256: undefined }
	]);
});
