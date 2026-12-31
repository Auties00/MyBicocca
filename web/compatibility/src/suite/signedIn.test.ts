import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lessonDay } from './signedIn.ts';

test('the calendar is looked at on a day with lessons, whatever day the suite runs', () => {
	assert.equal(lessonDay(new Date(2026, 11, 30, 23, 59)), '2026-12-30', 'a Wednesday, today');
	assert.equal(lessonDay(new Date(2027, 0, 1, 0, 1)), '2027-01-01', 'a Friday');
	assert.equal(lessonDay(new Date(2027, 0, 2)), '2027-01-04', 'Saturday: Monday');
	assert.equal(lessonDay(new Date(2027, 0, 3)), '2027-01-04', 'Sunday: Monday');
	assert.equal(lessonDay(new Date(2026, 11, 8)), '2026-12-09', 'the Immacolata, a Tuesday');
	assert.equal(lessonDay(new Date(2029, 11, 8)), '2029-12-10', 'and on a Saturday');
});
