import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Esse3ExamSessionEnrollment } from '@mybicocca/data-api/esse3';
import { DataFailure } from '#lib/data/errors.ts';
import type { CareerScope } from '#lib/data/session.svelte.ts';
import { UnclearWrite } from '#lib/data/unclear.ts';
import { m } from '#lib/paraglide/messages.js';
import { decide, decisionFailure } from './decide.ts';
import type { ExamResult } from './model.ts';

const cache = vi.hoisted(() => ({
	rows: [] as Esse3ExamSessionEnrollment[],
	invalidated: [] as unknown[][]
}));

vi.mock('#lib/data/query.svelte.ts', async (original) => ({
	...(await original<typeof import('#lib/data/query.svelte.ts')>()),
	async mutate<T>(run: () => Promise<T>, options: { invalidate?: unknown[][] } = {}) {
		try {
			return await run();
		} finally {
			cache.invalidated.push(...(options.invalidate ?? []));
		}
	},
	setQueryData(_key: unknown, update: (rows: Esse3ExamSessionEnrollment[]) => unknown) {
		cache.rows = update(cache.rows) as Esse3ExamSessionEnrollment[];
	}
}));

const row = (applicationListId: number) =>
	({ applicationListId, acknowledgmentOfReceipt: 'N' }) as Esse3ExamSessionEnrollment;

const result = { id: '901', applicationListId: 901 } as ExamResult;

let sessions = 0;

/** A session whose Esse3 answers the acknowledgment with `reply`, and then holds `rows`. */
function scope(reply: () => Promise<unknown>, rows: () => Promise<unknown> = async () => []) {
	const put = vi.fn(reply);
	const value = {
		account: { id: `a${++sessions}` },
		career: { id: 7, enrollmentTraitId: 42 },
		api: {
			esse3: {
				examsCalendar: { putAcknowledgmentOfReceiptApplicationList: put },
				transcript: { getBookingsByMatId: rows }
			}
		}
	} as unknown as CareerScope;
	return { value, put };
}

beforeEach(() => {
	cache.rows = [row(900), row(901)];
	cache.invalidated = [];
});

describe('decide', () => {
	it('sends the answer, marks the result answered and reloads the bookings and the record book', async () => {
		const { value, put } = scope(() => Promise.resolve({}));
		await decide(value, result, 'accepted');
		expect(put).toHaveBeenCalledWith(42, 901, 'A');
		expect(cache.rows.map((item) => item.acknowledgmentOfReceipt)).toEqual(['N', 'A']);
		expect(cache.invalidated.map((key) => key.at(-1))).toEqual([
			'esse3.transcript.getBookingsByMatId',
			'esse3.transcript.getRecordBookRows'
		]);
	});

	it('takes a reply that doesn’t decode as the answer recorded', async () => {
		const { value } = scope(() =>
			Promise.reject(new DataFailure({ kind: 'decode', detail: 'not a booking' }))
		);
		await expect(decide(value, result, 'rejected')).resolves.toBeUndefined();
		expect(cache.rows[1].acknowledgmentOfReceipt).toBe('R');
		expect(cache.invalidated).toHaveLength(1);
	});

	it('leaves the result waiting when Esse3 refuses', async () => {
		const refused = new DataFailure({
			kind: 'rejected',
			service: 'esse3',
			status: 422,
			message: 'Termine scaduto'
		});
		const { value } = scope(() => Promise.reject(refused));
		await expect(decide(value, result, 'rejected')).rejects.toBe(refused);
		expect(cache.rows[1].acknowledgmentOfReceipt).toBe('N');
	});

	const lost = () => Promise.reject(new DOMException('timed out', 'TimeoutError'));
	const holding = (acknowledgmentOfReceipt: string) => async () => [
		{ ...row(901), acknowledgmentOfReceipt }
	];

	it('an answer lost: a decision Esse3 shows was taken', async () => {
		await decide(scope(lost, holding('R')).value, result, 'rejected');
		expect(cache.rows[1].acknowledgmentOfReceipt).toBe('R');
	});

	it.each([
		['still waiting', holding('N')],
		['decided the other way', holding('A')],
		['not to be read', lost]
	])(
		'an answer lost and the result %s: nobody knows, and the student is told so',
		async (_, rows) => {
			const { value, put } = scope(lost, rows);
			const failure = await decide(value, result, 'rejected').catch((thrown: unknown) => thrown);
			expect(failure).toBeInstanceOf(UnclearWrite);
			expect(decisionFailure(failure)).toBe(m.results_unclear());
			expect(cache.rows[1].acknowledgmentOfReceipt).toBe('N');
			expect(put).toHaveBeenCalledTimes(1);
		}
	);

	it('refuses a result no booking id addresses, without calling Esse3', async () => {
		const { value, put } = scope(() => Promise.resolve({}));
		await expect(decide(value, { ...result, applicationListId: null }, 'accepted')).rejects.toThrow(
			DataFailure
		);
		expect(put).not.toHaveBeenCalled();
	});
});
