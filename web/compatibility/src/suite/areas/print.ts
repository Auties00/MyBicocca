// Printing and PDF: pages of several kinds, printed by the browser into a PDF with pages; and a PDF file
// opened in the app's viewer, its first page drawn.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileName, pages } from '../../config/pages.ts';
import { area, scenario } from '../context.ts';
import { browserHere } from '../define.ts';
import { lostAtTheEnd, pdfPages, pdfText, printedWords, printHolds } from '../pdf.ts';
import { settled, until } from '../wait.ts';
import { shown, visit } from '../visit.ts';

/** Chrome before 108 fills a sheet after the other, 32,018 of them, for an empty row with a gap; Edge 109 never ends (the app's emptyRowsOnPaper.ts). */
const ENDLESS = 100;

/**
 * How many of the page's words its print must hold: what only a screen needs (buttons, the list beside a
 * page) may stay off the paper, the page itself may not. A blank print passed for months, and in October's
 * browsers one was: the transcript came out as three white sheets, with its pages counted.
 */
const HELD = 0.5;

const PRINTED = [
	'services/study-plan',
	'services/exams/10001-25104-1',
	'profile/exams',
	'elearning/5101/forum/7101',
	'elearning/5101/quiz/6201/attempt/62011/review'
];

area(() => {
	for (const route of PRINTED)
		scenario(`print ${route}`, async (t, c) => {
			const d = c.device;
			await visit(d, c.site, route);
			// The app shows its placeholders only after a moment with nothing (150 ms), which `visit` may take for the finished page.
			await settled(d);
			await shown(d, route);
			const page = await d.call('mainTexts', []);
			const plain = await d.call('plainTexts', []);
			const heading = await d.call('mainHeading', []);
			const pdf = await d.print();
			const folder = join(c.results, 'print');
			await mkdir(folder, { recursive: true });
			const file = fileName(route) + '.pdf';
			await writeFile(join(folder, file), pdf);
			if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw Error(`The print of ${route} is not a PDF (print/${file})`);
			const count = pdfPages(pdf);
			if (!count) throw Error(`The print of ${route} has no page (print/${file})`);
			if (count > ENDLESS) throw Error(`The print of ${route} does not end: ${count} pages (print/${file})`);
			const print = pdfText(pdf);
			const { held, lost } = printedWords(print.shapes ? plain.map((each) => each.text) : page, print.text);
			const all = held.length + lost.length;
			if (!all) throw Error(`${route} shows no text to look for in its print`);
			// Fonts that do not say what their signs mean leave nothing to compare but that there are as many.
			const unread = print.unknown > print.text.length;
			if (unread ? print.unknown < page.join('').length * HELD : held.length < all * HELD)
				throw Error(
					`The print of ${route} lacks the page's text: ${unread ? `${print.unknown} signs its fonts do not name` : `${held.length} of ${all} words`}, without ${lost.slice(0, 8).join(', ')} (print/${file})`
				);
			// On paper the page's own heading is its only name: Chrome 91's prints had none, and passed.
			if (!heading) throw Error(`${route} shows no heading to look for in its print`);
			if (!unread && !print.shapes && !printHolds(heading, print.text)) throw Error(`The print of ${route} lacks the page's heading, "${heading}" (print/${file})`);
			// Half of the words were there without the last page's: Firefox 115 printed a quiz review without the
			// end of its last question, and passed.
			if (!plain.length) throw Error(`${route} shows no text at its end to look for in its print`);
			const cut = unread ? [] : lostAtTheEnd(plain, print.text);
			if (cut.length)
				throw Error(
					`The print of ${route} ends too soon: ${cut.map((each) => `"${each.text}" stands ${each.page} times on the page and ${each.print} in the print`).join(', ')} (print/${file})`
				);
			if (print.shapes) t.diagnostic('Only the text in the font’s own weight was looked for: this Firefox draws headings and names as shapes');
			t.diagnostic(`${unread ? `${print.unknown} signs its fonts do not name` : `${held.length} of the page's ${all} words`} in the print`);
			t.diagnostic(`${count} pages, ${Math.round(pdf.length / 1024)} KB: print/${file}`);
			if (pdf.how) t.diagnostic(pdf.how);
		}, { needs: { print: browserHere('cannot print to PDF through its driver') } });

	scenario('a PDF in the viewer', async (_t, c) => {
		const d = c.device;
		await visit(d, c.site, pages.find((route) => route.includes('/file?'))!);
		await until(() => d.call('canvasDrawn', ['.pages canvas'], { again: true }), (drawn) => drawn, 'a page drawn from the file', 30_000);
	});
});
