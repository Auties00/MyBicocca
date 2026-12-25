import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { download } from './files.ts';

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
