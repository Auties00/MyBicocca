import { icsFile, type IcsEvent } from '#lib/format/ics.ts';
import { openNewTab } from '#lib/newTab.ts';
import { saveSheet } from './saveSheet.svelte.ts';
import { pdfOverPage } from './shownPdf.svelte.ts';

function onIos(): boolean {
	return typeof CSS !== 'undefined' && CSS.supports('-webkit-touch-callout', 'none');
}

/** The app opened from an iPhone's Home Screen: only from iOS 26 on, before that the icon opens Safari. */
export function installedOnIos(): boolean {
	return onIos() && (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/**
 * Safari on iPhone follows a link to a file it can show, whatever its `download` says (WebKit bug
 * 263608): the file took the app's place. Of a type it cannot show, it saves it; what the file is, its
 * name tells. Only an event keeps its type: iPhones offer to add it to the calendar.
 *
 * Not in the installed app, which saves neither (`download`): as plain data iOS 26.5 showed only the
 * file's name, where a PDF as such can at least be read. Nor in another app's own browser, which has
 * no "Safari/" in its name and may not save files either: untested, so left as it was.
 */
function toSave(blob: Blob): Blob {
	const saves = onIos() && !installedOnIos() && navigator.userAgent.includes('Safari/');
	if (!saves || isEvent(blob)) return blob;
	return blob.slice(0, blob.size, 'application/octet-stream');
}

function isEvent(blob: Blob): boolean {
	return /^text\/calendar\b/i.test(blob.type);
}

/**
 * Saves `blob` to the device's downloads as `name`. The app installed on an iPhone has no downloads: a
 * link would show the file in the app's place. There the share sheet opens, whose "Save to Files" keeps
 * it. An event goes by a link there too: iPhones offer to add it to the calendar.
 */
export function download(blob: Blob, name: string): void {
	const file = installedOnIos() && !isEvent(blob) && new File([blob], name, { type: blob.type });
	if (file && canShareFiles([file])) void handOver(file, () => saveByLink(blob, name));
	else saveByLink(blob, name);
}

/**
 * Called as a file that has still to load is asked for: gives what saves it then. The installed app
 * leaves it out if the account has changed by then, whose share sheet or dialog would offer it.
 */
export function askDownload(): typeof download {
	const wanted = saveSheet.ask();
	return (blob, name) => {
		if (!installedOnIos() || wanted()) download(blob, name);
	};
}

/**
 * Opens the share sheet with `file` at once. WebKit allows that only shortly after a tap (on iOS 26.5
 * after 3 s, not after 5): a file that took longer to load asks for a tap of its own.
 */
async function handOver(file: File, otherwise: () => void): Promise<void> {
	try {
		await shareFiles([file]);
	} catch (error) {
		if (error instanceof DOMException && error.name === 'NotAllowedError') saveSheet.offer(file);
		else otherwise();
	}
}

/** Through a temporary link. */
function saveByLink(blob: Blob, name: string): void {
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
	const save = askDownload();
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
		save(blob, name);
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

/**
 * Hands `files` to the share sheet; false when the user closed it without sharing, or tapped twice and
 * it is open already.
 */
export async function shareFiles(files: readonly File[]): Promise<boolean> {
	try {
		await navigator.share({ files: [...files] });
		return true;
	} catch (error) {
		if (error instanceof DOMException && ['AbortError', 'InvalidStateError'].includes(error.name))
			return false;
		throw error;
	}
}
