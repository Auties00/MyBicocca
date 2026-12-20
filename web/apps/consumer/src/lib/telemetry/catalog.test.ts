import { describe, expect, it } from 'vitest';
import type { DataError } from '#lib/data/errors.ts';
import { OUTCOMES } from './catalog.ts';

/*
 * Every kind a DataError can have. A Record over the union makes the compiler fail this test's
 * type check when a kind is added to DataError and not here.
 */
const DATA_ERROR_KINDS: Record<DataError['kind'], true> = {
	offline: true,
	network: true,
	timeout: true,
	relay: true,
	auth: true,
	forbidden: true,
	not_found: true,
	rejected: true,
	unavailable: true,
	no_file: true,
	decode: true,
	unknown: true
};

/*
 * catalog.ts is generated from common/telemetry/catalog.json, so it can't drift from it. What the
 * catalog can't know is the app's own errors: each must have an outcome to be reported as.
 */
describe('the web catalog', () => {
	it('has an outcome for every kind of data error', () => {
		for (const kind of Object.keys(DATA_ERROR_KINDS)) expect(OUTCOMES).toContain(kind);
	});
});
