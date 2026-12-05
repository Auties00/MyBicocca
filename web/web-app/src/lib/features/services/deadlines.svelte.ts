import type { Esse3StudyPlan } from '@mybicocca/data-api/esse3';
import { today } from '#lib/data/clock.svelte.ts';
import type { DataError } from '#lib/data/errors.ts';
import type { Career } from '#lib/data/account.ts';
import { careerParam, careerShortLabels, openCareers } from '#lib/data/careers.ts';
import { CareersQuery, joined } from '#lib/data/careersQuery.svelte.ts';
import { query } from '#lib/data/query.svelte.ts';
import { keyString } from '#lib/data/queryCache.ts';
import { QueryGroup } from '#lib/data/queryGroup.svelte.ts';
import { careerScope, session } from '#lib/data/session.svelte.ts';
import { bookingsQuery, examCallsQuery } from '#lib/features/exams/queries.ts';
import {
	currentPlanId,
	mergeDeadlines,
	serviceStatus,
	summarize,
	type CareerSources,
	type Deadline,
	type DeadlineCareer,
	type DeadlineSources,
	type DeadlineSummary,
	type ServiceStatus
} from './deadlines.ts';
import { provideShared, shared } from './shared.svelte.ts';
import {
	chargesQuery,
	invoicesQuery,
	planHeadersQuery,
	publishedResultsQuery,
	studentPlanQuery
} from './sources.ts';
import {
	mergeStatus,
	streamOf,
	type DeadlineStream,
	type MergeStatus,
	type StreamFailure
} from './streams.ts';

export type { DeadlineStream, StreamFailure } from './streams.ts';

interface Source {
	data: unknown;
	error: DataError | undefined;
	updatedAt: number | undefined;
	refreshing: boolean;
	refresh(): Promise<void>;
}

/** A per-career query as one stream source: data once every career answered, the first error. */
function sourceOf<T>(careers: CareersQuery<T>): Source {
	return {
		get data() {
			return careers.parts;
		},
		get error() {
			return careers.error;
		},
		get updatedAt() {
			return careers.updatedAt;
		},
		get refreshing() {
			return careers.refreshing;
		},
		refresh: careers.refresh
	};
}

const settled = (q: { data: unknown; error: DataError | undefined }) =>
	q.data !== undefined || q.error !== undefined;

function dataOf<T>(careers: CareersQuery<T>, career: Career): T | undefined {
	return careers.careers.find((item) => item.career.id === career.id)?.data;
}

/**
 * The merged deadlines of every open career and of the person, live: each source is its own
 * cached query shared with the page that owns it, so a booking or a payment there shows up here.
 * Create it while a component initializes, as `query`.
 *
 * Nothing is told before every stream answered once (see `mergeStatus`): `data`, `services` and
 * `summary` stay undefined until then, so no count contradicts another while the rest loads.
 */
export class DeadlinesQuery {
	readonly #results = new CareersQuery(publishedResultsQuery, openCareers);
	readonly #invoices = query(() => session.current && invoicesQuery(session.current));
	readonly #charges = new CareersQuery(chargesQuery, openCareers);
	readonly #bookings = new CareersQuery(bookingsQuery, openCareers);
	readonly #calls = new CareersQuery(examCallsQuery, openCareers);
	readonly #headers = new CareersQuery(planHeadersQuery, openCareers);
	/** Each open career's current plan: an id, null for none, undefined while unknown. */
	readonly #planIds: ReadonlyMap<number, number | null | undefined> = $derived(
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- rebuilt whole by the derived
		new Map(
			this.#headers.careers.map((item) => [
				item.career.id,
				item.data === undefined ? undefined : currentPlanId(item.data)
			])
		)
	);
	readonly #plans = new QueryGroup<Esse3StudyPlan>(() => {
		const scope = session.current;
		if (scope === undefined) return [];
		return this.#headers.careers.flatMap(({ career }) => {
			const planId = this.#planIds.get(career.id);
			return typeof planId === 'number'
				? [studentPlanQuery(careerScope(scope, career), planId)]
				: [];
		});
	});

	#plan(career: Career): Esse3StudyPlan | null | undefined {
		const scope = session.current;
		const planId = this.#planIds.get(career.id);
		if (scope === undefined || planId === undefined) return undefined;
		if (planId === null) return null;
		return this.#plans.get(keyString(studentPlanQuery(careerScope(scope, career), planId).key))
			.data;
	}

	/** The study plans only narrow the bookable calls, so a failure or no plan settles them. */
	readonly #planSettled = $derived(
		this.#headers.careers.every((item) => {
			if (item.error !== undefined) return true;
			const planId = this.#planIds.get(item.career.id);
			if (planId === null) return true;
			if (planId === undefined) return false;
			const scope = session.current;
			return (
				scope !== undefined &&
				settled(
					this.#plans.get(keyString(studentPlanQuery(careerScope(scope, item.career), planId).key))
				)
			);
		})
	);

	readonly #merge: MergeStatus = $derived(
		mergeStatus([
			streamOf('results', [sourceOf(this.#results)]),
			streamOf('fees', [this.#invoices, sourceOf(this.#charges)]),
			streamOf('exams', [sourceOf(this.#bookings)]),
			streamOf('bookings', [sourceOf(this.#calls)], this.#planSettled)
		])
	);

	/** Who each career is on the rows and in links, where the account has more than one. */
	readonly #careers: ReadonlyMap<number, DeadlineCareer> = $derived.by(() => {
		const careers = session.current?.account.careers ?? [];
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- rebuilt whole by the derived
		if (careers.length < 2) return new Map();
		const labels = careerShortLabels(careers);
		const tagged = openCareers(careers).length > 1;
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- rebuilt whole by the derived
		return new Map(
			careers.map((career) => [
				career.id,
				{
					id: career.id,
					param: careerParam(career, careers),
					tag: tagged ? (labels.get(career.id) ?? null) : null
				}
			])
		);
	});

	readonly #shares: CareerSources[] = $derived(
		this.#headers.careers.map(({ career }) => ({
			career: this.#careers.get(career.id),
			sources: {
				results: dataOf(this.#results, career),
				bookings: dataOf(this.#bookings, career),
				calls: dataOf(this.#calls, career),
				plan: this.#plan(career)
			}
		}))
	);

	/** Every career's sources in one, for the counts of the services hub. */
	readonly #sources: DeadlineSources = $derived({
		results: joined(this.#results.parts),
		invoices: this.#invoices.data,
		bookings: joined(this.#bookings.parts)
	});

	readonly status: MergeStatus['status'] = $derived(this.#merge.status);

	/** Every stream is in the merge: only then may an empty list say that nothing is due. */
	readonly complete: boolean = $derived(this.#merge.complete);

	/** The streams the merge lacks, failed with nothing to show. */
	readonly missing: DeadlineStream[] = $derived(this.#merge.missing);

	readonly failures: StreamFailure[] = $derived(this.#merge.failures);

	readonly data: Deadline[] | undefined = $derived(
		this.#merge.status === 'success'
			? mergeDeadlines(
					this.#shares,
					{ invoices: this.#invoices.data, charges: joined(this.#charges.parts) },
					today.current
				)
			: undefined
	);

	readonly summary: DeadlineSummary | undefined = $derived(
		this.data === undefined ? undefined : summarize(this.data)
	);

	/** Badge material for the hub; a missing stream counts nothing, so read `missing` too. */
	readonly services: ServiceStatus | undefined = $derived(
		this.data === undefined ? undefined : serviceStatus(this.#sources, this.data, today.current)
	);

	/** A refresh failed over data still shown. */
	readonly stale: boolean = $derived(this.failures.some((failure) => failure.stale));

	/** The first failure, for a one-line message. */
	readonly error: DataError | undefined = $derived(this.failures[0]?.error);

	readonly refreshing: boolean = $derived(this.#queries().some((item) => item.refreshing));

	/** When the oldest of the shown streams was loaded. */
	readonly updatedAt: number | undefined = $derived(this.#merge.updatedAt);

	/** Today as the merge sees it. */
	get today(): Date {
		return today.current;
	}

	#queries(): Source[] {
		return [
			sourceOf(this.#results),
			this.#invoices,
			sourceOf(this.#charges),
			sourceOf(this.#bookings),
			sourceOf(this.#calls),
			sourceOf(this.#headers)
		];
	}

	/** Reloads only what failed, as Android's Retry does. */
	retry = async (): Promise<void> => {
		await Promise.all(
			this.#queries()
				.filter((item) => item.error !== undefined)
				.map((item) => item.refresh())
		);
	};

	refresh = async (): Promise<void> => {
		await Promise.all([...this.#queries().map((item) => item.refresh()), this.#plans.refresh()]);
	};
}

/** The deadlines of the open careers; call it while a component initializes. */
export function deadlinesQuery(): DeadlinesQuery {
	return new DeadlinesQuery();
}

/** Lets the pages below share their deadlines; call it while the layout initializes. */
export const provideDeadlines: () => void = provideShared;

/** The deadlines a parent layout shares, or new ones; call it while a component initializes. */
export function useDeadlines(): DeadlinesQuery {
	return shared(deadlinesQuery);
}
