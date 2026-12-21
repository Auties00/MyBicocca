import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { pdfPages } from './pdf.ts';

const pdf = (...parts: (string | Buffer)[]) => Buffer.concat(parts.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : p)));

test('the pages of a PDF, written plainly (Skia, Chromium)', () => {
	const plain = pdf(
		'%PDF-1.4\n1 0 obj\n<</Type /Pages /Count 2 /Kids [2 0 R 3 0 R]>>\nendobj\n',
		'2 0 obj\n<</Type /Page\n/Parent 1 0 R>>\nendobj\n3 0 obj\n<</Type/Page/Parent 1 0 R>>\nendobj\n%%EOF'
	);
	assert.equal(pdfPages(plain), 2);
});

test('the pages of a PDF kept in a compressed object stream (cairo: Firefox on Linux)', () => {
	const objects = deflateSync(Buffer.from('2 0 3 40 << /Type /Page /Parent 1 0 R >> << /Type /Pages /Count 1 /Kids [2 0 R] >>', 'latin1'));
	const compressed = pdf(
		'%PDF-1.7\n14 0 obj\n<< /Length 15 0 R\n   /Filter /FlateDecode\n>>\nstream\nnot inflatable\nendstream\nendobj\n',
		`20 0 obj\n<< /Type /ObjStm\n   /Length ${objects.length}\n   /N 2\n   /First 9\n   /Filter /FlateDecode\n>>\nstream\n`,
		objects,
		'\nendstream\nendobj\n30 0 obj\n<< /Type /XRef >>\nstream\n\nendstream\nendobj\n%%EOF'
	);
	assert.equal(pdfPages(compressed), 1);
	assert.equal(pdfPages(pdf('%PDF-1.7\n%%EOF')), 0);
});
