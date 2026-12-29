// The suite's calendar links are the app's: the canonical JSON is byte for byte the one every platform
// writes (common/fixtures/calendar/calendar-link), and the links committed there open to it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { inflateRawSync } from 'node:zlib';
import { appPath } from './app.ts';
import { calendarFragment, canonical, type LinkedCalendar } from './calendarLink.ts';
import { calendarFlows } from './scenarios.ts';

const FIXTURES = appPath('../../../common/fixtures/calendar/calendar-link/');

interface Fixture {
	calendar: Omit<LinkedCalendar, 'exams'> & { include: { exams: boolean } };
	canonical: string;
}

const read = (name: string) => readFileSync(FIXTURES + name, 'utf8').trim();
const inflate = (link: string) => inflateRawSync(Buffer.from(link.slice(link.indexOf('#') + 1), 'base64url')).toString('utf8');

for (const name of ['lessons-only', 'lessons-and-exams'])
	test(`${name}: the canonical JSON every platform writes, and the link opens to it`, () => {
		const fixture = JSON.parse(read(`${name}.json`)) as Fixture;
		const calendar = { ...fixture.calendar, exams: fixture.calendar.include.exams };
		assert.equal(canonical(calendar), fixture.canonical);
		assert.equal(inflate(read(`${name}.link.txt`)), fixture.canonical);
		assert.equal(inflate('#' + calendarFragment(calendar)), fixture.canonical);
	});

test('the legacy /cartella# link carries the older format name', () => {
	assert.match(inflate(read('legacy-cartella.link.txt')), /^\{"f":"mybicocca\.folder"/);
});

test('the calendar flows open a link of each kind, its fragment decoding to a calendar', () => {
	const routes = calendarFlows.map((flow) => flow.route.split('#')[0]);
	assert.deepEqual(routes.sort(), ['calendario', 'cartella']);
	for (const flow of calendarFlows) {
		const json = JSON.parse(inflate(flow.route)) as { f: string; c: unknown[] };
		assert.equal(json.f, flow.route.startsWith('cartella') ? 'mybicocca.folder' : 'mybicocca.calendar');
		assert.ok(json.c.length > 0);
	}
});
