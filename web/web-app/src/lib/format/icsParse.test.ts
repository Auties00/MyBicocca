import { describe, expect, it } from 'vitest';
import {
	parseComponents,
	parseDateTime,
	parseDuration,
	parseLine,
	unfoldLines
} from './icsParse.ts';

describe('unfoldLines', () => {
	it('joins folds in bytes, so a character split across lines survives', () => {
		const bytes = new Uint8Array([
			0xef,
			0xbb,
			0xbf,
			...new TextEncoder().encode('SUMMARY:Universit'),
			0xc3,
			0x0d,
			0x0a,
			0x20,
			0xa0,
			0x0a,
			...new TextEncoder().encode('X:y')
		]);
		expect(unfoldLines(bytes)).toEqual(['SUMMARY:Università', 'X:y']);
	});

	it('drops exactly one blank per fold', () => {
		expect(unfoldLines('LOCATION:Auditorium\r\n  U12\n\tbis')).toEqual([
			'LOCATION:Auditorium U12bis'
		]);
	});
});

describe('parseLine', () => {
	it('reads parameters, quoted ones included', () => {
		expect(
			parseLine('location;altrep="https://x/?q=U6:4";LANGUAGE=it:Edificio U6\\, Aula 4')
		).toEqual({
			name: 'LOCATION',
			params: { ALTREP: 'https://x/?q=U6:4', LANGUAGE: 'it' },
			value: 'Edificio U6\\, Aula 4'
		});
		expect(parseLine('X-CUSTOM;X-PARAM="a;b:c":ignorato')?.value).toBe('ignorato');
		expect(parseLine('QUESTA RIGA NON HA DUE PUNTI')).toBeNull();
	});
});

describe('parseComponents', () => {
	it('marks components cut off by the end of the file or an outer END', () => {
		const root = parseComponents(
			'BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:a\nEND:VCALENDAR\nBEGIN:VEVENT\nUID:b'
		);
		const [calendar, dangling] = root.components;
		expect(calendar.closed).toBe(true);
		expect(calendar.components[0]).toMatchObject({ name: 'VEVENT', closed: false });
		expect(dangling).toMatchObject({ name: 'VEVENT', closed: false });
	});
});

describe('values', () => {
	it('read dates, UTC, zoned and floating times', () => {
		expect(parseDateTime('20261208')).toEqual({ kind: 'date', date: '2026-12-08' });
		expect(parseDateTime('20261117T130000Z')).toEqual({
			kind: 'utc',
			epochMs: Date.UTC(2026, 10, 17, 13)
		});
		expect(parseDateTime('20261112T143000', { TZID: 'Europe/Rome' })).toEqual({
			kind: 'local',
			date: '2026-11-12',
			seconds: 14.5 * 3600,
			tzid: 'Europe/Rome'
		});
		expect(parseDateTime('20261201T093000')).toMatchObject({ tzid: null });
		expect(parseDateTime('20260230')).toBeNull();
		expect(parseDateTime('domani alle 10')).toBeNull();
		expect(parseDateTime('20261201T093000', { VALUE: 'DATE' })).toBeNull();
	});

	it('read durations', () => {
		expect(parseDuration('PT1H30M')).toEqual({ days: 0, seconds: 5400 });
		expect(parseDuration('P1DT2H')).toEqual({ days: 1, seconds: 7200 });
		expect(parseDuration('P1W')).toEqual({ days: 7, seconds: 0 });
		expect(parseDuration('-PT15M')).toEqual({ days: -0, seconds: -900 });
		expect(parseDuration('PT')).toBeNull();
		expect(parseDuration('P1DT')).toBeNull();
	});
});
