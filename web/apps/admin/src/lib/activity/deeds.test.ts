import type { Deed, Edited, Known, Recording } from '@mybicocca/lab-server/protocol';
import { expect, test } from 'vitest';
import { byLogin } from '#lib/people/crowd.ts';
import { entries, sentence } from './deeds.ts';

const DAY = 86_400_000;
const ada: Known = { email: 'ada@x', name: 'Ada', picture: null, logins: ['ada@x', 'ada@home'] };
const profiles = byLogin([ada]);
const deed = (what: Deed['what'], to: string, detail = '', atMs = 0): Deed => ({
	atMs,
	by: 'bob@x',
	area: 'people',
	what,
	to,
	detail
});

test('deeds are told with the names people have now', () => {
	expect(sentence(deed('gave-tags', 'ada@x', 'Viewer'), profiles)).toBe('gave Ada the tag Viewer');
	expect(sentence(deed('took-tags', 'gone@x', 'Viewer, Walks'), profiles)).toBe(
		'took the tags Viewer, Walks from gone@x'
	);
	expect(sentence(deed('gave-admin', 'ada@home'), profiles)).toBe('made Ada an admin');
	expect(sentence(deed('took-admin', 'ada@x'), profiles)).toBe('removed Ada as an admin');
	expect(sentence(deed('looked-up', ''), profiles)).toBe('looked up a support code');
	expect(sentence(deed('announced', 'Hi', 'nightly'), profiles)).toBe(
		'showed “Hi” to Android nightlies'
	);
	expect(sentence(deed('ended-announcement', 'Hi', '1.2.0'), profiles)).toBe(
		'stopped showing “Hi” to Android 1.2.0'
	);
	expect(sentence(deed('changed-announcement', 'Hi'), profiles)).toBe(
		'changed the text of “Hi” for everyone'
	);
});

test("one person's changes to a map in a day are one entry, among the deeds by time", () => {
	const edit = (atMs: number, by: string, kind: Edited['kind'], count: number): Edited => ({
		atMs,
		by,
		kind,
		count
	});
	const edited = new Map([
		[
			'U',
			[
				edit(5 * DAY + 10, 'ada@x', 'line', 1),
				edit(5 * DAY + 20, 'ada@x', 'beacon', 3),
				edit(5 * DAY + 5, 'Phone', 'beacon', 1),
				edit(4 * DAY, 'ada@x', 'room', 2)
			]
		]
	]);
	const all = entries([deed('paired', 'Phone', '', 5 * DAY + 15)], edited, profiles);
	expect(all.map((e) => [e.by, e.text])).toEqual([
		['ada@x', 'changed 3 beacons and 1 wall or line in U'],
		['bob@x', 'paired Phone'],
		['Phone', 'changed 1 beacon in U'],
		['ada@x', 'changed 2 rooms in U']
	]);
});

test('the recordings that a phone sent in a day are one entry', () => {
	const recording = (uploadedAtMs: number, uploadedBy: string) =>
		({ uploadedAtMs, uploadedBy }) as Recording;
	const sent = new Map([
		['U', [recording(3 * DAY + 9, 'Phone'), recording(3 * DAY + 4, 'Phone'), recording(5, 'Phone')]]
	]);
	expect(entries([], new Map(), profiles, sent)).toEqual([
		{ atMs: 3 * DAY + 9, by: 'Phone', about: 'recordings', text: 'sent 2 recordings from U' },
		{ atMs: 5, by: 'Phone', about: 'recordings', text: 'sent a recording from U' }
	]);
});
