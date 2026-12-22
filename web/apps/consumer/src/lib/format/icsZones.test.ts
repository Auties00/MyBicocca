import { describe, expect, it } from 'vitest';
import { fixtureJson, fixtureText } from '#lib/testing/fixtures.ts';
import { resolveTimeZone, ROME_VTIMEZONE, WINDOWS_ZONES, zonedInstant } from './icsZones.ts';

describe('time zones', () => {
	it('map the shared Windows names', () => {
		expect(WINDOWS_ZONES).toEqual(fixtureJson('calendar/windows-zones.json'));
	});

	it('resolve IANA names, Windows names and prefixed names', () => {
		expect(resolveTimeZone('America/New_York')).toBe('America/New_York');
		expect(resolveTimeZone('W. Europe Standard Time')).toBe('Europe/Berlin');
		expect(resolveTimeZone('eastern standard time')).toBe('America/New_York');
		expect(resolveTimeZone('/mozilla.org/20050126_1/Europe/Rome')).toBe('Europe/Rome');
		expect(resolveTimeZone('Mars/Olympus_Mons')).toBeNull();
		expect(resolveTimeZone('')).toBeNull();
	});

	it('find the instant on either side of a change', () => {
		expect(zonedInstant('2026-10-24', 9 * 3600, 'Europe/Rome')).toBe(Date.UTC(2026, 9, 24, 7));
		expect(zonedInstant('2026-10-26', 9 * 3600, 'Europe/Rome')).toBe(Date.UTC(2026, 9, 26, 8));
		expect(zonedInstant('2026-11-02', 12 * 3600, 'America/New_York')).toBe(
			Date.UTC(2026, 10, 2, 17)
		);
	});

	it('write the shared Rome VTIMEZONE', () => {
		expect(`${ROME_VTIMEZONE.join('\r\n')}\r\n`).toBe(
			fixtureText('calendar/vtimezone-europe-rome.ics')
		);
	});
});
