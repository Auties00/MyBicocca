import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	edgeFirstSeen,
	firefoxReleased,
	latestReleasedBy,
	monthEnd,
	parseStatcounterCsv,
	previousMonth,
	statcounterCsvUrl
} from './statcounter.ts';

test('the snapshot is of the newest complete month', () => {
	assert.equal(previousMonth(new Date('2026-12-20T10:00:00Z')), '2026-11');
	assert.equal(previousMonth(new Date('2027-01-01T00:00:00Z')), '2026-12');
	assert.equal(monthEnd('2026-11'), Date.UTC(2026, 11, 1));
	assert.equal(monthEnd('2026-12'), Date.UTC(2027, 0, 1));
	const url = new URL(statcounterCsvUrl('2026-11'));
	assert.equal(url.origin + url.pathname, 'https://gs.statcounter.com/chart.php');
	assert.equal(url.searchParams.get('region_hidden'), 'IT');
	assert.equal(url.searchParams.get('device_hidden'), 'desktop');
	assert.equal(url.searchParams.get('statType_hidden'), 'browser_version');
	assert.equal(url.searchParams.get('fromInt'), '202611');
	assert.equal(url.searchParams.get('toMonthYear'), '2026-11');
	assert.equal(url.searchParams.get('csv'), '1');
});

test("StatCounter's CSV is taken only when it is the month asked for and adds up", () => {
	const csv = [
		'"Browser Version","Market Share Perc. (Nov 2026)"',
		'"Chrome 157.0",60',
		'"Edge 157",20',
		'"Firefox 160.0",19.5',
		'"Other",0.5'
	].join('\n');
	assert.deepEqual(parseStatcounterCsv(csv + '\n', '2026-11'), {
		'Chrome 157.0': 60,
		'Edge 157': 20,
		'Firefox 160.0': 19.5,
		Other: 0.5
	});
	assert.throws(() => parseStatcounterCsv(csv, '2026-10'), /not "Browser Version","Market Share Perc\. \(Oct 2026\)"/);
	assert.throws(() => parseStatcounterCsv(csv.replace('60', '40'), '2026-11'), /add up to 80\.00%/);
	assert.throws(() => parseStatcounterCsv(csv.replace('"Edge 157",20', '"Safari 27.2",20'), '2026-11'), /no Edge release/);
	assert.throws(() => parseStatcounterCsv('<html>blocked</html>', '2026-11'), /starts/);
	assert.throws(() => parseStatcounterCsv(csv + '\n"Opera",n/a', '2026-11'), /not "label",share/);
});

test("each browser's stable major at a month's end comes from its first release before it", () => {
	const end = monthEnd('2026-11');
	const firefox = firefoxReleased({ '160.0': '2026-11-10', '161.0': '2026-11-24', '162.0': '2026-12-08', '161.0.1': '2026-11-30' });
	assert.equal(latestReleasedBy(firefox, end), 161);
	const listing = [
		'<a href="./microsoft-edge-stable_157.0.4341.60-1_amd64.deb">microsoft-edge-stable_157.0.4341.60-1_amd64.deb</a>   13-Nov-2026 21:58  206.3 MB',
		'<a href="./microsoft-edge-stable_158.0.4370.61-1_amd64.deb">microsoft-edge-stable_158.0.4370.61-1_amd64.deb</a>   03-Dec-2026 21:07  206.5 MB',
		'<a href="./microsoft-edge-stable_158.0.4370.33-1_amd64.deb">microsoft-edge-stable_158.0.4370.33-1_amd64.deb</a>   30-Nov-2026 23:59  206.3 MB',
		'<a href="./microsoft-edge-stable_159.0.4402.55-1_amd64.deb">microsoft-edge-stable_159.0.4402.55-1_amd64.deb</a>   01-Dec-2026 00:00  206.9 MB'
	].join('\n');
	const edge = edgeFirstSeen(listing);
	assert.equal(edge.get(158), Date.UTC(2026, 10, 30, 23, 59), 'the first package of a major counts');
	assert.equal(latestReleasedBy(edge, end), 158, 'a package on the 1st belongs to the next month');
	assert.equal(latestReleasedBy(new Map(), end), undefined);
});
