import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { pdfPages, pdfText, printedWords } from './pdf.ts';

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

/** A page as Skia (Chromium) and cairo (Firefox) write it: codes of two bytes or one, their text in the font's map. */
const printed = (content: string, { wide = true, packed = false } = {}) => {
	const cmap = deflateSync(
		Buffer.from(
			wide
				? 'begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange 2 beginbfchar <0001> <0054> <0005> <00660069> endbfchar 2 beginbfrange <0002> <0003> <0061> <0010> <0011> [<0073> <0065>] endbfrange endcmap'
				: 'begincmap 1 begincodespacerange <00> <FF> endcodespacerange 1 beginbfrange <01> <04> <0061> endbfrange endcmap',
			'latin1'
		)
	);
	const drawn = deflateSync(Buffer.from(content, 'latin1'));
	const page = '<</Type /Page /Parent 1 0 R /Resources <</ExtGState <</G3 3 0 R>> /Font <</F4 4 0 R /F9 9 0 R>>>> /Contents 5 0 R>>';
	const fonts = [`<</Type /Font /Subtype ${wide ? '/Type0' : '/TrueType'} /ToUnicode 6 0 R>>`, '<</Type /Font /Subtype /Type3>>'];
	const inside = deflateSync(Buffer.from(`2 0 4 ${page.length + 1} ${page} ${fonts[0]}`, 'latin1'));
	return pdf(
		'%PDF-1.7\n',
		packed
			? pdf(`20 0 obj\n<< /Type /ObjStm /N 2 /First ${`2 0 4 ${page.length + 1} `.length} /Length ${inside.length} /Filter /FlateDecode >>\nstream\n`, inside, '\nendstream\nendobj\n')
			: `2 0 obj\n${page}\nendobj\n4 0 obj\n${fonts[0]}\nendobj\n`,
		`9 0 obj\n${fonts[1]}\nendobj\n5 0 obj\n<</Filter /FlateDecode /Length ${drawn.length}>> stream\n`,
		drawn,
		`\nendstream\nendobj\n6 0 obj\n<</Filter /FlateDecode /Length 7 0 R>> stream\n`,
		cmap,
		'\nendstream\nendobj\n7 0 obj\n' + cmap.length + '\nendobj\n%%EOF'
	);
};

test('the text of a PDF: glyphs read by their font, in pieces and by numbers, plainly and in object streams', () => {
	const content = 'q BT /F4 16 Tf 1 0 0 -1 24 30 Tm <00010002> Tj [<0010> -20 <0010> <0011>] TJ (\\000\\005) Tj ET Q';
	for (const packed of [false, true]) assert.deepEqual(pdfText(printed(content, { packed })), { text: 'Tassefi', unknown: 0 });
	assert.deepEqual(pdfText(printed('BT /F4 1 Tf <010203> Tj ET', { wide: false })), { text: 'abc', unknown: 0 });
});

test('the text of a PDF: none where nothing is drawn, and signs a font does not name are counted', () => {
	assert.deepEqual(pdfText(printed('q 1 0 0 1 0 0 cm Q')), { text: '', unknown: 0 });
	assert.deepEqual(pdfText(printed('BT /F9 1 Tf <010203> Tj /F4 1 Tf <0001> Tj ET')), { text: 'T', unknown: 3 });
	assert.deepEqual(pdfText(pdf('%PDF-1.7\n%%EOF')), { text: '', unknown: 0 });
});

test('the page\u2019s words in a print: whatever their case, over a line, in letters drawn as one', () => {
	const page = ['Contributo onnicomprensivo', 'Pagata', 'il 3 di', 'Verifica'];
	assert.deepEqual(printedWords(page, 'CONTRIBUTO onnicompren-sivoPagataVeri\ufb01ca'), { held: ['contributo', 'onnicomprensivo', 'pagata', 'verifica'], lost: [] });
	assert.deepEqual(printedWords(page, 'Tasse'), { held: [], lost: ['contributo', 'onnicomprensivo', 'pagata', 'verifica'] });
});
