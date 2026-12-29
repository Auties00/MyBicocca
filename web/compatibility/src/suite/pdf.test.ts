import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { lostAtTheEnd, pdfPages, pdfText, printedWords, printHolds } from './pdf.ts';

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
	for (const packed of [false, true]) assert.deepEqual(pdfText(printed(content, { packed })), { text: 'Tassefi', unknown: 0, shapes: false });
	assert.deepEqual(pdfText(printed('BT /F4 1 Tf <010203> Tj ET', { wide: false })), { text: 'abc', unknown: 0, shapes: false });
});

test('the text of a PDF: what a marked piece says of itself, instead of the signs in it', () => {
	const content = 'BT /F4 16 Tf <0001> Tj /Span<</ActualText <FEFF00660069>>> BDC <0002> Tj /P <</MCID 0>> BDC <0002> Tj EMC <0002> Tj EMC <0003> Tj /P <</MCID 1>> BDC <0010> Tj EMC ET';
	assert.deepEqual(pdfText(printed(content)), { text: 'Tfibs', unknown: 0, shapes: false });
});

test('the text of a PDF: a page behind a stream shorter than the number of its length', () => {
	const short = deflateSync(Buffer.from('q'));
	const page = printed('BT /F4 16 Tf <0001> Tj ET').subarray(8);
	const all = pdf(`%PDF-1.7\n410 0 obj\n<< /Length 411 0 R /Filter /FlateDecode >>\nstream\n`, short, `\nendstream\nendobj\n411 0 obj\n${short.length}\nendobj\n`, page);
	assert.equal(pdfText(all).text, 'T');
});

test('the text of a PDF: none where nothing is drawn, and signs a font does not name are counted', () => {
	assert.deepEqual(pdfText(printed('q 1 0 0 1 0 0 cm Q')), { text: '', unknown: 0, shapes: false });
	assert.deepEqual(pdfText(printed('BT /F9 1 Tf <010203> Tj /F4 1 Tf <0001> Tj ET')), { text: 'T', unknown: 3, shapes: false });
	assert.deepEqual(pdfText(pdf('%PDF-1.7\n%%EOF')), { text: '', unknown: 0, shapes: false });
});

test('the page\u2019s words in a print: whatever their case, over a line, in letters drawn as one', () => {
	const page = ['Contributo onnicomprensivo', 'Pagata', 'il 3 di', 'Verifica'];
	assert.deepEqual(printedWords(page, 'CONTRIBUTO onnicompren-sivoPagataVeri\ufb01ca'), { held: ['contributo', 'onnicomprensivo', 'pagata', 'verifica'], lost: [] });
	assert.deepEqual(printedWords(page, 'Tasse'), { held: [], lost: ['contributo', 'onnicomprensivo', 'pagata', 'verifica'] });
});

test('a print holds a heading whole, over a line too, or not', () => {
	assert.equal(printHolds('Probabilit\u00e0 e Statistica', 'Appelli\nPROBABILIT\u00c0 E\nSTATISTICA'), true);
	assert.equal(printHolds('Probabilit\u00e0 e Statistica', 'Appelli Statistica Probabilit\u00e0'), false);
});

test('a print holds the end of its page: its lowest texts, as often as the page', () => {
	const row = (bottom: number) => ({ text: 'Da sostenere', bottom });
	const page = [row(100), { text: 'Superato il 2 giu 2025', bottom: 200 }, row(300), { text: 'Propedeuticit\u00e0 non soddisfatte', bottom: 400 }, row(500), { text: '\u2013', bottom: 510 }];
	assert.deepEqual(lostAtTheEnd(page, 'Da sostenereSuperato il 2 giu 2025Da soste-\nnerePropedeuticit\u00e0 non sodd\u2026Da sostenere'), []);
	assert.deepEqual(lostAtTheEnd(page, 'Da sostenereSuperato il 2 giu 2025Da sostenere'), [
		{ text: 'Da sostenere', page: 3, print: 2 },
		{ text: 'Propedeuticit\u00e0 non soddisfatte', page: 1, print: 0 }
	]);
	assert.deepEqual(lostAtTheEnd(page, 'Da sostenereDa sosterePropedeuticit\u00e0 non soddisfatteDa sostenere, da sostenere'), [], 'what stands higher may stay off the paper');
	assert.deepEqual(lostAtTheEnd(page, ''), lostAtTheEnd(page, 'Superato'));
	const beside = [{ text: 'ieri \u00b7 Laura Conti', bottom: 100 }, { text: 'Laura Conti', bottom: 200 }];
	assert.deepEqual(lostAtTheEnd(beside, 'Laura Conti'), [{ text: 'ieri \u00b7 Laura Conti', page: 1, print: 0 }], 'a name within another text is that text');
});

test('a PDF says that cairo wrote it, in the open or in an object stream', () => {
	const info = '1 0 obj\n<< /Producer (cairo 1.17.4 (https://cairographics.org))\n>>\nendobj\n';
	assert.equal(pdfText(Buffer.from('%PDF-1.5\n' + info)).shapes, true);
	const inside = '<< /Producer (cairo 1.18.0 (https://cairographics.org)) >>';
	const data = deflateSync(Buffer.from('7 0 ' + inside));
	const packed = Buffer.concat([Buffer.from(`%PDF-1.5\n2 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Length ${data.length} /Filter /FlateDecode >>\nstream\n`), data, Buffer.from('\nendstream\nendobj\n')]);
	assert.equal(pdfText(packed).shapes, true);
	assert.equal(pdfText(Buffer.from('%PDF-1.4\n1 0 obj\n<< /Producer (Skia/PDF m149) >>\nendobj\n')).shapes, false);
});
