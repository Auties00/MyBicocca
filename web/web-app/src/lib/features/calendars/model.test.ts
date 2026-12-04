import { describe, expect, it } from 'vitest';
import { fixtureJson } from '#lib/testing/fixtures.ts';
import {
	canAddEvents,
	isEditable,
	isNewer,
	isSystemEventUid,
	nextUpdatedAt,
	systemCalendarId,
	systemCalendars,
	systemEventIds,
	systemEventUid,
	systemSourceOf
} from './model.ts';

describe('system calendars', () => {
	it('match the shared list', () => {
		expect(systemCalendars).toEqual(fixtureJson('calendar/system-calendars.json'));
	});

	it('map ids and sources both ways', () => {
		expect(systemCalendarId('library')).toBe('system:library');
		expect(systemSourceOf('system:exam')).toBe('exam');
		expect(systemSourceOf('3f2a1b0c-9d8e-4f7a-b6c5-d4e3f2a1b0c9')).toBeNull();
	});
});

describe('capabilities', () => {
	it('follow the kind, and an unknown kind is read-only', () => {
		expect(isEditable({ kind: 'LOCAL', ownerId: null })).toBe(true);
		expect(canAddEvents({ kind: 'IMPORTED', ownerId: null })).toBe(true);
		expect(isEditable({ kind: 'STUDY_GROUP', ownerId: null })).toBe(false);
		expect(isEditable({ kind: 'X-FUTURE', ownerId: null })).toBe(false);
		expect(isEditable({ kind: 'LOCAL', ownerId: 'srv_user_1' })).toBe(false);
	});
});

describe('event UIDs', () => {
	it('suffix the calendar event id, and imports recognise them', () => {
		const exam = systemEventIds.exam({ courseOfStudyId: 10001, activityId: 25102, callId: 3 });
		expect(exam).toBe('exam_10001_25102_3');
		expect(systemEventUid(exam)).toBe('exam_10001_25102_3@mybicocca');
		expect(systemEventUid(systemEventIds.appointment('BK-1'))).toBe('appointment_BK-1@mybicocca');
		expect(systemEventUid(systemEventIds.library(42))).toBe('library_42@mybicocca');
		expect(isSystemEventUid('lesson_991@mybicocca')).toBe(true);
		expect(isSystemEventUid('9c4d6b2a-1f3e-4a5b-8c7d-0e1f2a3b4c5d@mybicocca')).toBe(false);
		expect(isSystemEventUid('lesson_991@google.com')).toBe(false);
	});
});

describe('updatedAt', () => {
	it('only grows', () => {
		const now = Date.parse('2026-12-04T10:00:00.000Z');
		expect(nextUpdatedAt(null, now)).toBe('2026-12-04T10:00:00.000Z');
		expect(nextUpdatedAt('2026-12-04T09:00:00.000Z', now)).toBe('2026-12-04T10:00:00.000Z');
		expect(nextUpdatedAt('2026-12-04T10:00:00.000Z', now)).toBe('2026-12-04T10:00:00.001Z');
		expect(nextUpdatedAt('2027-01-01T00:00:00.000Z', now)).toBe('2027-01-01T00:00:00.001Z');
	});

	it('orders changes, then ids on a tie', () => {
		const at = '2026-12-04T10:00:00.000Z';
		expect(
			isNewer({ updatedAt: '2026-12-04T10:00:00.001Z', id: 'a' }, { updatedAt: at, id: 'b' })
		).toBe(true);
		expect(isNewer({ updatedAt: at, id: 'b' }, { updatedAt: at, id: 'a' })).toBe(true);
		expect(isNewer({ updatedAt: at, id: 'a' }, { updatedAt: at, id: 'a' })).toBe(false);
	});
});
