// Printing and PDF: pages of several kinds, printed by the browser into a PDF with pages; and a PDF file
// opened in the app's viewer, its first page drawn.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pages } from '../../config/pages.ts';
import { area, scenario, skip } from '../context.ts';
import { pdfPages } from '../pdf.ts';
import { settled, shown, until, visit } from '../steps.ts';

/** Chrome before 108 fills a sheet after the other, 32,018 of them, for an empty row with a gap (the app's emptyRowsOnPaper.ts). */
const ENDLESS = 100;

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
			if (!d.print) skip(`${d.info.browser} on ${d.info.system} cannot print to PDF through its driver`);
			await visit(d, c.site, route);
			// The app shows its placeholders only after a moment with nothing (150 ms), which `visit` may take for the finished page.
			await settled(d);
			await shown(d, route);
			const pdf = await d.print();
			const folder = join(c.results, 'print');
			await mkdir(folder, { recursive: true });
			const file = route.replace(/[^\w.-]+/g, '_') + '.pdf';
			await writeFile(join(folder, file), pdf);
			if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw Error(`The print of ${route} is not a PDF (print/${file})`);
			const count = pdfPages(pdf);
			if (!count) throw Error(`The print of ${route} has no page (print/${file})`);
			if (count > ENDLESS) throw Error(`The print of ${route} does not end: ${count} pages (print/${file})`);
			t.diagnostic(`${count} pages, ${Math.round(pdf.length / 1024)} KB: print/${file}`);
			if (pdf.how) t.diagnostic(pdf.how);
		});

	scenario('a PDF in the viewer', async (_t, c) => {
		const d = c.device;
		await visit(d, c.site, pages.find((route) => route.includes('/file?'))!);
		await until(() => d.call('canvasDrawn', ['.pages canvas'], { again: true }), (drawn) => drawn, 'a page drawn from the file', 30_000);
	});
});
