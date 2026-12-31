import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sanitizeHtml } from '#lib/format/html.ts';
import { askAnnouncement, readAnnouncement, readIds, rememberRead } from './announcement.ts';

const HELLO = { id: '7', title: 'Hello', html: '<p>All <strong>fine</strong></p>' };
const URL = 'https://api.example/announcement';

const answer = (body: unknown, status = 200) =>
	vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));

describe('asking', () => {
	it('gives what is shown, without saying who asks', async () => {
		const send = answer({ announcement: HELLO });
		expect(await askAnnouncement(URL, send)).toEqual(HELLO);
		expect(send).toHaveBeenCalledWith(
			URL,
			expect.objectContaining({ credentials: 'omit', referrerPolicy: 'no-referrer' })
		);
	});

	it('tells nothing shown apart from no answer', async () => {
		expect(await askAnnouncement(URL, answer({ announcement: null }))).toBeNull();
		expect(await askAnnouncement(URL, answer({ announcement: HELLO }, 503))).toBeUndefined();
		const offline = vi.fn<typeof fetch>(() => Promise.reject(new TypeError('Failed to fetch')));
		expect(await askAnnouncement(URL, offline)).toBeUndefined();
		const page = vi.fn<typeof fetch>(() => Promise.resolve(new Response('<html>')));
		expect(await askAnnouncement(URL, page)).toBeUndefined();
	});

	it('takes only a whole one', () => {
		for (const body of [
			null,
			'x',
			{},
			{ announcement: 'x' },
			{ announcement: { ...HELLO, id: 7 } },
			{ announcement: { ...HELLO, title: '' } },
			{ announcement: { id: '1', title: 'No text' } }
		])
			expect(readAnnouncement(body)).toBeUndefined();
	});
});

describe('those that were read', () => {
	beforeEach(() => {
		const kept = new Map<string, string>();
		vi.stubGlobal('localStorage', {
			getItem: (key: string) => kept.get(key) ?? null,
			setItem: (key: string, value: string) => void kept.set(key, value)
		});
	});

	it('are remembered once each, the last twenty', () => {
		expect(readIds()).toEqual([]);
		for (let i = 0; i < 25; i++) rememberRead(String(i));
		rememberRead('10');
		expect(readIds()).toHaveLength(20);
		expect(readIds().at(-1)).toBe('10');
		expect(readIds()).not.toContain('4');
	});

	it('do no harm where nothing can be kept', () => {
		vi.stubGlobal('localStorage', {
			getItem: () => 'not json',
			setItem: () => {
				throw new Error('refused');
			}
		});
		expect(readIds()).toEqual([]);
		expect(() => rememberRead('1')).not.toThrow();
	});
});

it('keeps all that an announcement can hold, and nothing that runs', () => {
	const all =
		'<h3>Now</h3><p><strong>a</strong><em>b</em><u>c</u><br>d</p><ol><li>e</li></ol><ul><li>f</li></ul>';
	expect(sanitizeHtml(all)).toBe(all);
	const image = sanitizeHtml(
		'<img src="https://api.example/announcement/images/ab" alt="A map" width="800" height="400">'
	);
	for (const part of ['images/ab"', 'alt="A map"', 'width="800"', 'height="400"'])
		expect(image).toContain(part);
	expect(sanitizeHtml('<p onclick="x()">a<script>x()</script></p>')).toBe('<p>a</p>');
	expect(sanitizeHtml('<a href="javascript:x()">a</a>')).not.toContain('javascript');
});
