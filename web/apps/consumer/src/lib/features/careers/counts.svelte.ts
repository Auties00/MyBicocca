import { now, today } from '#lib/data/clock.svelte.ts';
import { openCareers } from '#lib/data/careers.ts';
import { CareersQuery } from '#lib/data/careersQuery.svelte.ts';
import type { QueryOptions } from '#lib/data/query.svelte.ts';
import type { CareerScope } from '#lib/data/session.svelte.ts';
import { toExamCall } from '#lib/features/exams/model.ts';
import { examCallsQuery } from '#lib/features/exams/queries.ts';
import { isPending, toActivities } from '#lib/features/questionnaires/model.ts';
import { recordBookQuestionnairesQuery } from '#lib/features/questionnaires/queries.ts';
import { splitResults } from '#lib/features/results/model.ts';
import { URGENT_DAYS } from '#lib/features/services/deadlines.ts';
import { publishedResultsQuery } from '#lib/features/services/sources.ts';

/**
 * What each open career has to do, for the career tabs to show on the careers not in view: the
 * same answers the pages read, so a tab's count matches the page it opens. Asked only where the
 * account has more than one career. Create it while a component initializes.
 */
export class CareerCounts<T> {
	readonly #query: CareersQuery<T>;
	readonly #count: (data: T) => number;
	/* Kept, not a getter: the tabs read it once each, and it goes through every career's rows. */
	readonly counts: ReadonlyMap<number, number> = $derived.by(
		() =>
			// eslint-disable-next-line svelte/prefer-svelte-reactivity -- rebuilt whole by the derived
			new Map(
				this.#query.careers.flatMap((item) =>
					item.data === undefined ? [] : [[item.career.id, this.#count(item.data)] as const]
				)
			)
	);

	constructor(options: (scope: CareerScope) => QueryOptions<T>, count: (data: T) => number) {
		this.#query = new CareersQuery(options, (all) => (all.length > 1 ? openCareers(all) : []));
		this.#count = count;
	}
}

const DAY = 24 * 60 * 60_000;

/** Calls whose booking window is open and closes within a week. */
export function closingCallCounts() {
	return new CareerCounts(examCallsQuery, (rows) => {
		const at = now.current.getTime();
		return rows
			.map(toExamCall)
			.filter(
				(call) =>
					call?.closesAt != null &&
					(call.opensAt === null || call.opensAt.getTime() <= at) &&
					call.closesAt.getTime() >= at &&
					call.closesAt.getTime() - at <= URGENT_DAYS * DAY
			).length;
	});
}

/** Published results waiting for the student's decision. */
export function pendingResultCounts() {
	return new CareerCounts(
		publishedResultsQuery,
		(rows) => splitResults(rows, today.current).pending.length
	);
}

/** Questionnaires left to fill in. */
export function pendingQuestionnaireCounts() {
	return new CareerCounts(
		recordBookQuestionnairesQuery,
		(rows) => toActivities(rows).filter((activity) => isPending(activity.status)).length
	);
}
