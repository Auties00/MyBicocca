// Writes the report page into a folder: the page itself (index.html, page.css, page.js, the same for
// every run) and its data (report.json, devices/<id>.json), from src/publish/page/model.ts.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error: plain JavaScript, run by the pull request page's action too.
import { FAVICON, icons } from './icons.mjs';
import type { DeviceDetail, Report } from './model.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
/** The page's own files: beside this one, and its icons, made from the app's (icons.mjs). */
export const PAGE_FILES = ['index.html', 'page.css', 'guard.js', 'progress.js', 'page.js', 'checks.json', 'icon.svg', 'icon-passed.svg', 'icon-failed.svg', 'icon-running.svg'] as const;

/** A page file's bytes: the file beside this one, or the icon made from the app's. */
export function pageFile(file: (typeof PAGE_FILES)[number]): Buffer {
	if (file.startsWith('icon')) return Buffer.from((icons(readFileSync(FAVICON, 'utf8')) as Record<string, string>)[file], 'utf8');
	return readFileSync(join(HERE, file));
}

export function writePage(folder: string, report: Report, details: Map<string, DeviceDetail>) {
	mkdirSync(join(folder, 'devices'), { recursive: true });
	const written: string[] = [];
	for (const file of PAGE_FILES) {
		writeFileSync(join(folder, file), pageFile(file));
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
