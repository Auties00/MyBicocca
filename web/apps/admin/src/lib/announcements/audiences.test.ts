import type { Aimed, Announced, Audience } from '@mybicocca/lab-server/protocol';
import { expect, test } from 'vitest';
import { except, live, named, question, whomIn } from './audiences.ts';

const aimed = (to: Audience | null, shown = true, behind: string | null = null): Aimed => ({
	to,
	condition: to === 'everyone' ? null : { name: 'Half', expression: 'percent <= 50' },
	announcement: { id: '1', title: 'A', html: '<p>B</p>', message: 'B', shown },
	picked: false,
	behind
});
const now = (...others: Aimed[]): Announced => ({
	everyone: aimed('everyone', false),
	others,
	version: '1'
});

test('what only some phones see is live too, unless none of them gets it', () => {
	const all = now(
		aimed('nightly'),
		aimed('1.0-nightly.1', true, 'Nightly'),
		aimed('release', false)
	);
	expect(live(all).map((one) => one.to)).toEqual(['nightly']);
});

test('every question names who it is about, and who has something else', () => {
	const all = now(aimed('1.0-nightly.1'), aimed('nightly'), aimed(null));
	expect(question('show', 'everyone', all)).toMatchObject({
		title: 'Show this to everyone?',
		text: expect.stringMatching(
			/web app.*Not for Android 1\.0-nightly\.1, Android nightlies and the phones that “Half” finds: they have their own\.$/
		) as string
	});
	expect(question('show', 'nightly', all).text).toMatch(
		/don't see the one for everyone.*Not for Android 1\.0-nightly\.1 and the phones/
	);
	expect(question('show', 'nightly', all).text).not.toMatch(/web app/);
	expect(question('end', 'release', all)).toMatchObject({
		title: 'Stop showing it to Android releases?',
		text: expect.stringMatching(/the one for everyone again/) as string
	});
	expect(except(now(aimed('nightly')), 'release')).toBeNull();
});

test('a condition that nobody understands goes by its own name', () => {
	expect(named(aimed(null))).toBe('“Half”');
	expect(whomIn('')).toBe('everyone');
	expect(whomIn('1.2.0')).toBe('Android 1.2.0');
});
