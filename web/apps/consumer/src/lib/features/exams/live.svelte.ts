import type { Esse3ExamSessionEnrollment } from '@mybicocca/data-api/esse3';
import { SentAlreadyError, type Sent } from '#lib/data/sendOnce.ts';
import type { CareerScope } from '#lib/data/session.svelte.ts';
import { pressOver } from '#lib/ui/steady.svelte.ts';
import { examBookings, isShown, type ExamSent } from './writes.ts';

/**
 * The account's exam bookings that got no answer, for a component: until the student closes what is said of
 * them, the bookings of their career (`list`) show them, or the exam is over.
 */
export function unclearBookings(
	scopeOf: () => CareerScope | undefined,
	list: { data: Esse3ExamSessionEnrollment[] | undefined; updatedAt: number | undefined }
) {
	let sent = $state.raw<readonly Sent<ExamSent>[]>([]);
	/** Those the student closed. */
	let told: readonly Sent<ExamSent>[] = [];
	/** Still under way in another tab, whose answer may yet come: by `at`. */
	let underway: readonly number[] = [];
	const accountId = $derived(scopeOf()?.account.id);

	const read = (id: string) => examBookings.unanswered(id).catch(() => []);

	$effect(() => {
		const id = accountId;
		sent = told = [];
		if (id === undefined) return;
		let live = true;
		void read(id).then(async (found) => {
			await pressOver();
			if (live) sent = found;
		});
		return () => {
			live = false;
		};
	});

	$effect(() => {
		const { data, updatedAt } = list;
		const scope = scopeOf();
		if (!scope || !data || updatedAt === undefined) return;
		const over = sent.filter((one) => isShown(one, scope.career.id, data, updatedAt));
		if (over.length === 0) return;
		sent = sent.filter((one) => !over.includes(one));
		for (const one of over) settle(scope.account.id, one);
	});

	function settle(id: string, one: Sent<ExamSent>) {
		void examBookings.settle(id, one).catch(() => undefined);
	}

	return {
		get sent() {
			return sent;
		},
		get told() {
			return told;
		},
		/** Says why a booking ended in `error`: it got no answer, or wasn't sent for another. Whether it could. */
		async tell(error: unknown): Promise<boolean> {
			const id = accountId;
			if (id === undefined) return false;
			let found: readonly Sent<ExamSent>[];
			if (error instanceof SentAlreadyError) {
				found = error.sent as readonly Sent<ExamSent>[];
				underway = error.underway ? found.map(({ at }) => at) : [];
			} else {
				found = await read(id);
				underway = [];
			}
			if (id !== accountId || found.length === 0) return false;
			sent = found;
			return true;
		},
		/** The student has read what is said of `one`. */
		close(one: Sent<ExamSent>) {
			sent = sent.filter((other) => other !== one);
			if (accountId === undefined || underway.includes(one.at)) return;
			told = [...told, one];
			settle(accountId, one);
		}
	};
}

export type UnclearBookings = ReturnType<typeof unclearBookings>;
