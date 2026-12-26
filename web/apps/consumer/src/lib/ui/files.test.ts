import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askDownload, download, openPdf } from './files.ts';
import { saveSheet } from './saveSheet.svelte.ts';
import { pdfOverPage } from './shownPdf.svelte.ts';

let saved: { blob: Blob; name: string }[];

beforeEach(() => {
	saved = [];
	vi.useFakeTimers();
	const made: Blob[] = [];
	vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => `blob:${made.push(blob as Blob)}`);
	vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
	vi.stubGlobal('document', {
		body: { append: () => {} },
		createElement: () => ({
			href: '',
			download: '',
			remove: () => {},
			click() {
				saved.push({ blob: made[Number(this.href.slice(5)) - 1], name: this.download });
			}
		})
	});
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

const WEB_VIEW =
	'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const SAFARI = `${WEB_VIEW.replace('Mobile', 'Version/17.5 Mobile')} Safari/604.1`;

function typeSaved(ios: boolean, type: string, standalone?: boolean, userAgent = SAFARI) {
	vi.stubGlobal('navigator', { standalone, userAgent });
	vi.stubGlobal('CSS', {
		supports: (property: string) => ios && property === '-webkit-touch-callout'
	});
	download(new Blob(['%PDF-1.7'], { type }), 'Slide 5.pdf');
	return saved.at(-1)!.blob.type;
}

const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const EVENT = 'text/calendar;charset=utf-8';

it('an iPhone is given nothing it could show in place of the app', async () => {
	for (const type of ['application/pdf', PPTX, 'image/png', 'text/html', ''])
		expect(typeSaved(true, type, false)).toBe('application/octet-stream');
	expect(saved[0].name).toBe('Slide 5.pdf');
	expect(await saved[0].blob.text()).toBe('%PDF-1.7');
});

it('an event is still offered to the calendar of an iPhone', () => {
	expect(typeSaved(true, EVENT, false)).toBe(EVENT);
});

it('the installed app on an iPhone, which saves neither, is given the file as what it is', () => {
	expect(typeSaved(true, 'application/pdf', true)).toBe('application/pdf');
});

it("another app's own browser on an iPhone is given it so too", () => {
	expect(typeSaved(true, 'application/pdf', false, WEB_VIEW)).toBe('application/pdf');
});

it('elsewhere a file is saved as what it is', () => {
	for (const type of ['application/pdf', PPTX, EVENT, ''])
		expect(typeSaved(false, type)).toBe(type);
});

const pdf = () => Promise.resolve(new TextEncoder().encode('%PDF-1.7'));

/** What is shown over the page of a PDF, the browser's answer to `window.open` being `tab`. */
async function over(tab: object | null | 'none') {
	pdfOverPage.drop();
	vi.stubGlobal('navigator', { userAgent: '' });
	const page = { stop: () => {}, open: (): unknown => (tab === 'none' ? page : tab) };
	vi.stubGlobal('window', page);
	await openPdf(pdf, 'avviso.pdf', '…', 'Avviso');
	return pdfOverPage.file;
}

const tab = (closed: boolean) => ({
	closed,
	document: { title: '', body: { style: {}, textContent: '' } },
	location: { href: '' }
});

it('a PDF whose tab was blocked is saved, and the browser shows that', async () => {
	expect(await over(null)).toBeUndefined();
	expect(saved.map((file) => file.name)).toEqual(['avviso.pdf']);
});

it('where there are no tabs, it is shown over the page, and no download is tried', async () => {
	expect(await over('none')).toMatchObject({ bytes: await pdf(), title: 'Avviso' });
	expect(saved).toEqual([]);
});

it('a PDF shown in its tab, or whose tab was closed meanwhile, is not', async () => {
	const open = tab(false);
	expect(await over(open)).toBeUndefined();
	expect(open.location.href).toMatch(/^blob:/);
	expect(saved).toEqual([]);
	expect(await over(tab(true))).toBeUndefined();
	expect(saved).toHaveLength(1);
});

it('a PDF whose page or account has gone is not shown, loaded before that or after', async () => {
	await over('none');
	pdfOverPage.drop();
	expect(pdfOverPage.file).toBeUndefined();
	let loaded: (bytes: Uint8Array) => void = () => {};
	const asked = openPdf(() => new Promise((done) => (loaded = done)), 'avviso.pdf', '…', 'Avviso');
	pdfOverPage.drop();
	loaded(await pdf());
	await asked;
	expect(pdfOverPage.file).toBeUndefined();
	expect(await over('none')).toBeDefined();
});

it('of two PDFs asked for, the one asked for last is shown, whichever comes last', async () => {
	await over(null);
	vi.stubGlobal('window', { stop: () => {}, open: () => window });
	let loaded: (bytes: Uint8Array) => void = () => {};
	const slow = openPdf(() => new Promise((done) => (loaded = done)), '1.pdf', '…', 'Primo');
	await openPdf(pdf, '2.pdf', '…', 'Secondo');
	loaded(await pdf());
	await slow;
	expect(pdfOverPage.file?.title).toBe('Secondo');
});

describe('in the app installed on an iPhone, which has no downloads', () => {
	let shared: File[];

	/** The app there, whose share sheet answers a file with `answer`. */
	function installed(answer: () => Promise<void>, { ios = true, takes = true } = {}) {
		shared = [];
		vi.stubGlobal('CSS', {
			supports: (property: string) => ios && property === '-webkit-touch-callout'
		});
		vi.stubGlobal('navigator', {
			standalone: true,
			userAgent: WEB_VIEW,
			canShare: () => takes,
			share: ({ files }: { files: File[] }) => {
				shared.push(...files);
				return answer();
			}
		});
	}
	const refused = (name: string) => () => Promise.reject(new DOMException('', name));
	const pdf = () => download(new Blob(['%PDF-1.7'], { type: 'application/pdf' }), 'Slide 5.pdf');

	beforeEach(() => {
		saveSheet.drop();
	});

	it('a file opens the share sheet in the same tap, under its name and as what it is', async () => {
		installed(async () => {});
		pdf();
		// Not a task later: the browser would no longer take it for the tap's.
		expect(shared).toHaveLength(1);
		await vi.runAllTimersAsync();
		expect([shared[0].name, shared[0].type]).toEqual(['Slide 5.pdf', 'application/pdf']);
		expect(await shared[0].text()).toBe('%PDF-1.7');
		expect([saved.length, saveSheet.open]).toEqual([0, false]);
	});

	it('one that took too long to load asks for a tap of its own', async () => {
		installed(refused('NotAllowedError'));
		pdf();
		await vi.runAllTimersAsync();
		expect([saveSheet.open, saveSheet.file]).toEqual([true, shared[0]]);
		expect(saved).toEqual([]);
	});

	it.each([
		['closing the share sheet is an answer', 'AbortError'],
		['a second tap while the share sheet is open changes nothing', 'InvalidStateError']
	])('%s: nothing more is asked or saved', async (_, answer) => {
		installed(refused(answer));
		pdf();
		await vi.runAllTimersAsync();
		expect([saved.length, saveSheet.open]).toEqual([0, false]);
	});

	it('goes by the link as before where the share sheet takes no files or fails', async () => {
		installed(async () => {}, { takes: false });
		pdf();
		expect(shared).toEqual([]);
		installed(refused('DataError'));
		pdf();
		await vi.runAllTimersAsync();
		expect(saved.map(({ blob, name }) => [blob.type, name])).toEqual([
			['application/pdf', 'Slide 5.pdf'],
			['application/pdf', 'Slide 5.pdf']
		]);
		expect(saveSheet.open).toBe(false);
	});

	it('one still loading as the account changes is offered to nobody, the next one is', async () => {
		installed(refused('NotAllowedError'));
		const late = new Blob(['%PDF-1.7'], { type: 'application/pdf' });
		const save = askDownload();
		saveSheet.drop();
		save(late, 'Ricevuta.pdf');
		await vi.runAllTimersAsync();
		expect([shared, saved, saveSheet.open]).toEqual([[], [], false]);
		askDownload()(late, 'Slide 5.pdf');
		await vi.runAllTimersAsync();
		expect([shared.length, saveSheet.file?.name]).toEqual([1, 'Slide 5.pdf']);
	});

	it('nor is a document whose tab was blocked', async () => {
		installed(async () => {});
		vi.stubGlobal('window', { open: () => null });
		let arrive: (bytes: Uint8Array) => void = () => {};
		const opening = openPdf(
			() => new Promise((resolve) => (arrive = resolve)),
			'Avviso.pdf',
			'…',
			'Avviso'
		);
		saveSheet.drop();
		arrive(new Uint8Array(1));
		await opening;
		expect([shared, saved]).toEqual([[], []]);
	});

	it('an event still goes to the calendar, and a Mac still has its downloads', () => {
		installed(async () => {});
		download(new Blob(['BEGIN'], { type: EVENT }), 'Esame.ics');
		installed(async () => {}, { ios: false });
		pdf();
		expect(shared).toEqual([]);
		expect(saved.map(({ name }) => name)).toEqual(['Esame.ics', 'Slide 5.pdf']);
	});
});
