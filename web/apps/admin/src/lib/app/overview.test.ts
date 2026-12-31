import type { AppCrashes, CrashIssue, Tried, Usage } from '@mybicocca/lab-server/protocol';
import { expect, test } from 'vitest';
import { byConcern, change, pressing } from './overview.ts';

const of = (times: number, ok: number, cancelled = 0): Tried => ({
	times,
	ok,
	cancelled,
	medianMs: null,
	slowMs: null
});
const journey = (
	name: string,
	now: Tried,
	before: Tried | null = null
): Usage['journeys'][number] => ({ name, ...now, before, fault: null });

test('a change counts from three points on, and only between enough tries', () => {
	expect(change(journey('x', of(100, 80), of(100, 95)))).toBeCloseTo(-15);
	expect(change(journey('x', of(100, 94), of(100, 96)))).toBe(0);
	expect(change(journey('x', of(10, 2), of(100, 96)))).toBe(0);
	expect(change(journey('x', of(100, 80)))).toBe(0);
	// Nobody failed here: twenty changed their mind.
	expect(change(journey('x', of(100, 80, 20), of(100, 100)))).toBe(0);
});

test('what got worse comes first, then what fails, then what works and is done most', () => {
	const sorted = byConcern([
		journey('rare', of(3, 1)),
		journey('fine', of(900, 899)),
		journey('often fine', of(2000, 2000)),
		journey('always bad', of(100, 60), of(100, 60)),
		journey('worse', of(100, 90), of(100, 99)),
		journey('much worse', of(100, 70), of(100, 99)),
		journey('better', of(100, 99), of(100, 60))
	]);
	expect(sorted.map((j) => j.name)).toEqual([
		'much worse',
		'worse',
		'always bad',
		'better',
		'rare',
		'often fine',
		'fine'
	]);
});

test('what is new or back comes first, then the latest; what the app survived stays out', () => {
	const issue = (id: string, lastSeenAtMs: number, more: Partial<CrashIssue> = {}): CrashIssue => ({
		id,
		title: id,
		subtitle: '',
		type: 'crash',
		events: 1,
		installs: 1,
		firstVersion: '1',
		lastVersion: '1',
		lastSeenAtMs,
		signals: [],
		url: null,
		...more
	});
	const apps: AppCrashes[] = [
		{
			platform: 'android',
			crashFree: null,
			issues: [
				issue('old', 10),
				issue('late', 90),
				issue('survived', 99, { type: 'error', signals: ['new'] }),
				issue('new', 5, { signals: ['early', 'new'] })
			]
		}
	];
	const web = [{ name: 'TypeError', stack: '', times: 2, installs: 1, lastSeenAtMs: 50 }];
	const found = pressing(apps, web);
	expect(found.map((b) => b.title)).toEqual(['new', 'late', 'TypeError', 'old']);
	expect(found[0]).toMatchObject({ signal: 'new', where: 'Android' });
});
