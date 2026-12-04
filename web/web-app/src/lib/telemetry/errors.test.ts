import { describe, expect, it } from 'vitest';
import { DataFailure, type DataError, type Service } from '#lib/data/errors.ts';
import { NetworkError } from '#lib/api/errors.ts';
import { SERVICES } from './catalog.ts';
import { outcomeOf, serviceOf } from './errors.ts';

describe('outcomeOf', () => {
	it('is cancelled for an abort', () => {
		expect(outcomeOf(new DOMException('The operation was aborted.', 'AbortError'))).toBe(
			'cancelled'
		);
	});

	it("is a DataFailure's kind", () => {
		const errors: DataError[] = [
			{ kind: 'offline' },
			{ kind: 'network' },
			{ kind: 'timeout' },
			{ kind: 'relay', code: 'cross_site', status: 502 },
			{ kind: 'auth', service: 'esse3', reason: 'bad_credentials' },
			{ kind: 'forbidden', service: 'moodle', message: 'Accesso negato' },
			{ kind: 'not_found', service: 'planning' },
			{ kind: 'rejected', service: 'esse3', status: 422, message: 'Appello chiuso' },
			{ kind: 'unavailable', service: 'kaltura', status: 503 },
			{ kind: 'no_file', service: 'moodleWeb' },
			{ kind: 'decode', detail: 'missing field' },
			{ kind: 'unknown', detail: 'TypeError: x is undefined' }
		];
		for (const error of errors) expect(outcomeOf(new DataFailure(error))).toBe(error.kind);
	});

	it('maps other errors the way the data layer does', () => {
		expect(outcomeOf(new NetworkError('offline', { offline: true }))).toBe('offline');
		expect(outcomeOf(new DOMException('Timed out', 'TimeoutError'))).toBe('timeout');
		expect(outcomeOf(new SyntaxError('Unexpected token'))).toBe('decode');
		expect(outcomeOf(new TypeError('x is undefined'))).toBe('unknown');
		expect(outcomeOf('a string')).toBe('unknown');
	});
});

describe('serviceOf', () => {
	it("names each service the catalog's way", () => {
		const expected: Record<Service, string> = {
			esse3: 'esse3',
			esse3Web: 'esse3_web',
			moodle: 'moodle',
			moodleWeb: 'moodle_web',
			kaltura: 'kaltura',
			easyStaff: 'easystaff',
			planning: 'planning',
			affluences: 'affluences',
			compass: 'compass'
		};
		for (const [service, name] of Object.entries(expected) as [Service, string][]) {
			expect(serviceOf({ kind: 'not_found', service })).toBe(name);
			expect(SERVICES).toContain(name);
		}
	});

	it('is none for errors no service owns', () => {
		expect(serviceOf({ kind: 'offline' })).toBe('none');
		expect(serviceOf({ kind: 'relay', code: 'cross_site', status: 502 })).toBe('none');
		expect(serviceOf({ kind: 'decode', detail: 'x' })).toBe('none');
	});
});
