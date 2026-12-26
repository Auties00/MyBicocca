import { icsFile, type IcsEvent } from '#lib/format/ics.ts';
import { openNewTab } from '#lib/newTab.ts';
import { pdfOverPage } from './shownPdf.svelte.ts';

/**
 * Safari on iPhone follows a link to a file it can show, whatever its `download` says (WebKit bug
 * 263608): the file took the app's place. Of a type it cannot show, it saves it; what the file is, its
 * name tells. Only an event keeps its type: iPhones offer to add it to the calendar.
 *
 * Not in the installed app: there iOS 26.5 saved a PDF neither way, and as plain data it showed only the
 * file's name, where the PDF as such can at least be read. Nor in another app's own browser, which has
 * no "Safari/" in its name and may not save files either: untested, so left as it was.
 */
function toSave(blob: Blob): Blob {
	const ios = typeof CSS !== 'undefined' && CSS.supports('-webkit-touch-callout', 'none');
	const installed = (navigator as Navigator & { standalone?: boolean }).standalone === true;
	const saves = ios && !installed && navigator.userAgent.includes('Safari/');
	if (!saves || /^text\/calendar\b/i.test(blob.type)) return blob;
	return blob.slice(0, blob.size, 'application/octet-stream');
}

/** Saves `blob` to the device's downloads as `name`, through a temporary link. */
export function download(blob: Blob, name: string): void {
	const url = URL.createObjectURL(toSave(blob));
	const link = document.createElement('a');
	link.href = url;
	link.download = name;
	link.rel = 'noopener';
	document.body.append(link);
	link.click();
	link.remove();
	// The download reads the blob after this task ends; a minute is ample.
	setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Shows a PDF that has still to be fetched in a new tab. The tab opens at once, inside the click,
 * so popup blockers allow it, and receives the file when it arrives; when no tab could be opened,
 * the file is downloaded instead. Where there are no tabs, in an app that shows the web inside itself,
 * it is shown over the page: such an app may drop a download, and nothing would say it.
 *
 * @param waiting Text the empty tab shows meanwhile.
 * @param title What the document is, for its heading over the page.
 * @throws What `load` throws, after closing the tab.
 */
export async function openPdf(
	load: () => Promise<Uint8Array>,
	name: string,
	waiting: string,
	title: string
): Promise<void> {
	const tab = openNewTab();
	const show = pdfOverPage.ask();
	if (tab) {
		tab.document.title = name;
		tab.document.body.style.font = '15px system-ui, sans-serif';
		tab.document.body.textContent = waiting;
	}
	let bytes: Uint8Array;
	try {
		bytes = await load();
	} catch (error) {
		tab?.close();
		throw error;
	}
	if (tab === undefined) {
		show({ bytes, name, title });
		return;
	}
	const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
	if (!tab || tab.closed) {
		download(blob, name);
		return;
	}
	const url = URL.createObjectURL(blob);
	tab.location.href = url;
	setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
}

/**
 * Saves `event` as an iCalendar file, which calendar apps open as "add this event". The file is
 * named after `name`, kept to letters and digits.
 */
export function saveCalendarEvent(event: IcsEvent, name: string): void {
	saveCalendarFile(icsFile(event), name);
}

/** Saves iCalendar `text` as `<name>.ics`, the name kept to letters and digits. */
export function saveCalendarFile(text: string, name: string): void {
	const base = name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'MyBicocca';
	download(new Blob([text], { type: 'text/calendar;charset=utf-8' }), `${base}.ics`);
}

/** Whether the device's share sheet takes `files` (phones, some desktops). */
export function canShareFiles(files: readonly File[]): boolean {
	return typeof navigator.canShare === 'function' && navigator.canShare({ files: [...files] });
}

/** Hands `files` to the share sheet; false when the user closed it without sharing. */
export async function shareFiles(files: readonly File[]): Promise<boolean> {
	try {
		await navigator.share({ files: [...files] });
		return true;
	} catch (error) {
		if (error instanceof DOMException && error.name === 'AbortError') return false;
		throw error;
	}
}
