// What a PDF a browser printed holds, read without a PDF library: how many pages it has.
import { inflateSync } from 'node:zlib';

/** A page object's type, not the page tree's (`/Pages`). */
const PAGE = /\/Type\s*\/Page(?![A-Za-z0-9])/g;
/** A stream object's dictionary and where its data starts: `obj << … >> stream` and its line end. */
const STREAM = /\bobj\s*<<((?:(?!endobj|stream)[^])*)>>\s*stream\r?\n/g;

/**
 * The page objects of a PDF: in its plain text, and in its object streams (PDF 1.5 and later), where
 * a writer may keep them compressed, as cairo does (Firefox on Linux, before Skia's PDF).
 */
export function pdfPages(pdf: Buffer): number {
	const text = pdf.toString('latin1');
	let pages = text.match(PAGE)?.length ?? 0;
	for (const stream of text.matchAll(STREAM)) {
		const dictionary = stream[1];
		if (!/\/Type\s*\/ObjStm\b/.test(dictionary) || !/\/FlateDecode\b/.test(dictionary)) continue;
		const start = stream.index + stream[0].length;
		const end = text.indexOf('endstream', start);
		if (end < 0) continue;
		try {
			pages += inflateSync(pdf.subarray(start, end)).toString('latin1').match(PAGE)?.length ?? 0;
		} catch {
			// A stream that does not inflate holds no page this can read.
		}
	}
	return pages;
}
