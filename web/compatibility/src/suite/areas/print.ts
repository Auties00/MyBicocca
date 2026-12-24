// Printing and PDF: the study plan, which has its own print button, printed by the browser into a PDF
// with pages; and a PDF file opened in the app's viewer, its first page drawn.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pages } from '../../config/pages.ts';
import { area, scenario, skip } from '../context.ts';
import { pdfPages } from '../pdf.ts';
import { until, visit } from '../steps.ts';

area(() => {
	for (const route of ['services/study-plan', 'services/exams/10001-25104-1', 'profile/exams'])
		scenario(`print ${route}`, async (t, c) => {
			const d = c.device;
			if (!d.print) skip(`${d.info.browser} on ${d.info.system} cannot print to PDF through its driver`);
			await visit(d, c.site, route);
			const pdf = await d.print();
			const folder = join(c.results, 'print');
			await mkdir(folder, { recursive: true });
			const file = route.replace(/[^\w.-]+/g, '_') + '.pdf';
			await writeFile(join(folder, file), pdf);
			if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw Error(`The print of ${route} is not a PDF (print/${file})`);
			const count = pdfPages(pdf);
			if (!count) throw Error(`The print of ${route} has no page (print/${file})`);
			t.diagnostic(`${count} pages, ${Math.round(pdf.length / 1024)} KB: print/${file}`);
			if (pdf.how) t.diagnostic(pdf.how);
		});

	scenario('a PDF in the viewer', async (_t, c) => {
		const d = c.device;
		await visit(d, c.site, pages.find((route) => route.includes('/file?'))!);
		await until(() => d.call('canvasDrawn', ['.pages canvas'], { again: true }), (drawn) => drawn, 'a page drawn from the file', 30_000);
	});
});
