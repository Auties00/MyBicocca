// Writes the report page into a folder: the page itself (index.html, page.css, page.js, the same for
// every run) and its data (report.json, devices/<id>.json), from src/publish/page/model.ts.
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DeviceDetail, Report } from './model.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
/** The page's own files, beside this one. */
export const PAGE_FILES = ['index.html', 'page.css', 'guard.js', 'progress.js', 'page.js', 'checks.json', 'icon-passed.svg', 'icon-failed.svg', 'icon-running.svg'] as const;

export function writePage(folder: string, report: Report, details: Map<string, DeviceDetail>) {
	mkdirSync(join(folder, 'devices'), { recursive: true });
	const written: string[] = [];
	for (const file of PAGE_FILES) {
		copyFileSync(join(HERE, file), join(folder, file));
		written.push(file);
	}
	writeFileSync(join(folder, 'report.json'), JSON.stringify(report));
	written.push('report.json');
	for (const device of report.devices) {
		const detail = details.get(device.id);
		if (!detail) continue;
		writeFileSync(join(folder, device.file), JSON.stringify(detail));
		written.push(device.file);
	}
	return written;
}
