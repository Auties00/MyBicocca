import type { AppCrashes, CrashIssue, ServiceReport } from '@mybicocca/lab-server/protocol';
import { expect, test } from 'vitest';
import { broke, overall, worstShare } from './services.ts';

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 31, 14, 20);

/** Requests by how many hours ago, and on one day of the last 30. */
function report(
	service: string,
	hours: [ago: number, all: number, failed: number][],
	day?: [at: string, all: number, failed: number]
): ServiceReport {
	const tally = (at: string | number, all: number, failed: number) => ({
		at,
		all,
		failed,
		installs: all,
		hit: failed
	});
	return {
		service,
		hours: hours
			.toSorted((a, b) => b[0] - a[0])
			.map(([ago, all, failed]) => tally(Math.floor(NOW / HOUR) * HOUR - ago * HOUR, all, failed)),
		days: day ? [tally(...day)] : [],
		medianMs: null,
		faults: []
	};
}

test('everything works only if everything was used', () => {
	const esse3 = report('esse3', [[1, 800, 8]]);
	expect(overall([esse3], NOW)).toMatchObject({
		mood: 'good',
		title: 'All services working',
		detail: '800 requests in 24 hours, 1% failed'
	});
	expect(overall([esse3, report('kaltura', [])], NOW)).toMatchObject({
		mood: 'good',
		title: 'No trouble',
		detail: '800 requests in 24 hours, 1% failed. Nobody used Kaltura lately'
	});
});

test('a service that fails is told, and its hours stay seen among all the other requests', () => {
	const found = overall(
		[
			report('easystaff', [
				[1, 100, 38],
				[0, 100, 38]
			]),
			report('esse3', [
				[1, 11_000, 20],
				[0, 9000, 20]
			])
		],
		NOW
	);
	expect(found).toMatchObject({
		mood: 'bad',
		title: 'EasyStaff failing (38%)',
		detail: '20k requests in 24 hours, no trouble with 1 other service'
	});
	expect(found.bars).toHaveLength(24);
	expect(found.bars.map((b) => b.trouble).lastIndexOf(false)).toBe(21);
	expect(found.bars.at(-1)).toMatchObject({ all: 9100, trouble: true });
});

test('several that fail are told by name', () => {
	const bad: [number, number, number][] = [[0, 100, 60]];
	expect(overall([report('moodle', bad), report('esse3', bad)], NOW)).toMatchObject({
		title: '2 services failing',
		detail: 'Moodle and ESSE3'
	});
});

test('quiet hours after a busy morning are not a quiet day', () => {
	expect(overall([report('esse3', [[6, 500, 5]])], NOW)).toMatchObject({
		mood: 'quiet',
		title: 'Quiet now',
		ends: ['24 hours ago', 'now']
	});
	const old = report('esse3', [[30, 40, 0]], ['2026-12-20', 4820, 14]);
	const found = overall([old, report('moodle', [])], NOW);
	expect(found).toMatchObject({
		mood: 'quiet',
		title: 'Quiet today',
		detail: '4,820 requests in 30 days, 0.3% failed'
	});
	expect(found.bars).toHaveLength(30);
	expect(found.bars.filter((b) => b.all > 0)).toEqual([
		{ at: '2026-12-20', all: 4820, trouble: false }
	]);
});

test('nobody ever asked', () => {
	expect(overall([], NOW)).toMatchObject({
		title: 'Quiet today',
		detail: 'No request in the last 30 days',
		bars: []
	});
});

const issue = (type: CrashIssue['type'], events: number, ...signals: CrashIssue['signals']) =>
	({ type, events, signals }) as CrashIssue;
const android = (share: number | null, ...issues: CrashIssue[]): AppCrashes => ({
	platform: 'android',
	crashFree: share === null ? null : { installs: share, sessions: share },
	issues
});

test('what broke is counted, without the sources that said nothing', () => {
	const web = [{ name: 'TypeError', stack: '', times: 12, installs: 4, lastSeenAtMs: NOW }];
	expect(broke([android(100)], [])).toBe('0 crashes, 0 web errors');
	expect(broke([android(99, issue('crash', 41, 'new'), issue('error', 900))], web)).toBe(
		'41 crashes, 12 web errors, 1 new or back'
	);
	expect(broke([android(99, issue('crash', 1), issue('freeze', 9))])).toBe('1 crash, 9 freezes');
	expect(broke(undefined, web)).toBe('12 web errors');
	expect(broke()).toBe('');
});

test('the worst platform is the one to tell', () => {
	expect(worstShare([android(99.8), { ...android(97), platform: 'ios' }, android(null)])).toEqual({
		platform: 'ios',
		share: 97
	});
	expect(worstShare([android(null)])).toBeUndefined();
});
