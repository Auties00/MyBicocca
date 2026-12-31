import { untrack } from 'svelte';
import type { Career } from '#lib/data/account.ts';
import { careerParam, careerShortLabels, openCareers } from '#lib/data/careers.ts';
import { today } from '#lib/data/clock.svelte.ts';
import type { DataError } from '#lib/data/errors.ts';
import { network } from '#lib/data/network.svelte.ts';
import {
	cache,
	observe,
	policies,
	type QueryOptions,
	type QueryPolicy
} from '#lib/data/query.svelte.ts';
import { careerScope, type CareerScope, type SessionScope } from '#lib/data/session.svelte.ts';
import { clock } from '#lib/features/calendar/clock.svelte.ts';
import { lessonsQuery } from '#lib/features/calendar/queries.ts';
import { toEnrolledCourses } from '#lib/features/elearning/courses.ts';
import { courseDeadlinesQuery, enrolledCoursesQuery } from '#lib/features/elearning/queries.ts';
import { bookingsQuery, examCallsQuery } from '#lib/features/exams/queries.ts';
import { roomsCatalogQuery } from '#lib/features/map/queries.ts';
import { recordBookRowsQuery } from '#lib/features/profile/queries.ts';
import { recordBookQuestionnairesQuery } from '#lib/features/questionnaires/queries.ts';
import {
	currentPlanId,
	mergeDeadlines,
	type CareerSources,
	type DeadlineCareer
} from '#lib/features/services/deadlines.ts';
import {
	chargesQuery,
	invoicesQuery,
	planHeadersQuery,
	publishedResultsQuery,
	studentPlanQuery
} from '#lib/features/services/sources.ts';
import { addMonths, monthOf, toIsoDate } from '#lib/format/days.ts';
import { cached, intlLocale } from '#lib/format/locale.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import { MAX_PER_GROUP, type PaletteItem, type PaletteNotice } from '#lib/shell/palette.svelte.ts';
import { pressOver } from '#lib/ui/steady.svelte.ts';
import { category } from './categories.ts';
import { searchMemory, type HistoryEntry } from './history.ts';
import { prepareQuery } from './match.ts';
import { itemsById, rank, type SearchDoc } from './rank.ts';
import { dayRow, lessonDocs } from './sources/calendar.ts';
import { careerDocs } from './sources/career.ts';
import { catalogDocs, shellDoc } from './sources/catalog.ts';
import { assignmentDocs, catalogRow, courseDocs } from './sources/elearning.ts';
import { mapRow, placeDocs } from './sources/places.ts';
import { examDocs, questionnaireDocs, todoDocs } from './sources/todo.ts';

/** Past this many, what failed is too long a list to name. */
const NAMED_PARTS = 3;

/** A row found this well, by its name or one of its others, answers a query without the catalog. */
const NAMED = 0.75;

/**
 * One feature query the index reads. Search never asks a server for what a page has loaded: it
 * takes the cache's data, however old (pages keep it fresh), or the copy kept in IndexedDB. A
 * source with a `label` is what search is mostly for, one request: it is fetched while the palette
 * is open when nothing is kept, and named when that fails.
 */
class Source<T, S extends SessionScope = SessionScope> {
	data = $state.raw<T>();
	/** Being loaded, with nothing to show yet. */
	waiting = $state(false);
	/** Why it has nothing to show. */
	error = $state.raw<DataError>();
	#key: QueryOptions<T>['key'] | undefined;
	#stop: (() => void) | undefined;
	/** Bumped by every reset, so a stored copy read for another account is dropped. */
	#generation = 0;

	constructor(
		readonly options: (scope: S) => QueryOptions<T> | undefined,
		readonly label?: () => string
	) {}

	/** Resolves once whatever was kept has been read. */
	async open(scope: S): Promise<void> {
		const options = this.options(scope);
		if (options === undefined) return;
		const cached = cache.peek<T>(options.key).data;
		if (cached !== undefined) {
			this.data = cached;
			return;
		}
		if (this.label === undefined) return this.#readStored(options);
		if (this.#stop) return;
		this.#key = options.key;
		this.#stop = observe(options, (snapshot) => {
			if (snapshot.data !== undefined) this.data = snapshot.data;
			const missing = snapshot.data === undefined;
			this.waiting = missing && (snapshot.status === 'pending' || snapshot.refreshing);
			this.error = missing && !snapshot.refreshing ? snapshot.error : undefined;
		});
	}

	async #readStored(options: QueryOptions<T>): Promise<void> {
		const policy: QueryPolicy<T> = options.policy ?? policies.live;
		if (this.data !== undefined || policy.persist !== true) return;
		const generation = this.#generation;
		const stored = await cache.peekStored(options.key, policy);
		await pressOver();
		if (generation !== this.#generation) return;
		if (stored !== undefined && this.data === undefined) this.data = stored;
	}

	retry(): void {
		if (this.error !== undefined && this.#key !== undefined) void cache.refresh(this.#key);
	}

	close(): void {
		this.#stop?.();
		this.#stop = undefined;
		this.#key = undefined;
		this.waiting = false;
		this.error = undefined;
	}

	reset(): void {
		this.close();
		this.#generation++;
		this.data = undefined;
	}
}

function listOf(names: readonly string[]): string {
	const locale = intlLocale();
	return cached('search-list', locale, {}, () => new Intl.ListFormat(locale)).format(names);
}

/**
 * What search reads of one open career: its records, things to do and lessons, each asked with
 * the career's own ids.
 */
class CareerPart {
	readonly transcript = new Source(recordBookRowsQuery, m.search_part_transcript);
	readonly questionnaires = new Source(recordBookQuestionnairesQuery, m.search_part_questionnaires);
	readonly results = new Source(publishedResultsQuery, m.search_part_results);
	readonly bookings = new Source(bookingsQuery, m.search_part_bookings);
	readonly calls = new Source(examCallsQuery, m.search_part_calls);
	readonly charges = new Source(chargesQuery);
	readonly planHeaders = new Source(planHeadersQuery);
	readonly plan = new Source((scope: CareerScope) => {
		const headers = this.planHeaders.data;
		const planId = headers && currentPlanId(headers);
		return planId === null || planId === undefined ? undefined : studentPlanQuery(scope, planId);
	});
	readonly lessons = [0, 1].map(
		(offset) =>
			new Source((scope: CareerScope) =>
				lessonsQuery(scope, addMonths(monthOf(toIsoDate(today.current)), offset))
			)
	);
	readonly sources: AnySource[] = [
		this.transcript,
		this.questionnaires,
		this.results,
		this.bookings,
		this.calls,
		this.charges,
		this.planHeaders,
		this.plan,
		...this.lessons
	];

	constructor(readonly career: Career) {}

	async open(scope: SessionScope): Promise<void> {
		const inCareer = careerScope(scope, this.career);
		// The study plan is found through its headers.
		const first = [
			this.transcript,
			this.questionnaires,
			this.results,
			this.bookings,
			this.calls,
			this.charges,
			this.planHeaders
		];
		await Promise.all([
			...first.map((source) => source.open(inCareer)),
			...this.lessons.map((source) => source.open(inCareer))
		]);
		await this.plan.open(inCareer);
	}
}

/** What the index asks of every source, whatever its data. */
type AnySource = Pick<Source<unknown>, 'waiting' | 'error' | 'label' | 'retry' | 'close' | 'reset'>;

/**
 * The session's search index: what the student can open, as docs folded for the matcher. Built
 * from the features' own queries, read when the palette opens; each part rebuilds only when its
 * data changes. The records, things to do and lessons are those of every open career, each read
 * with its own ids.
 */
export class SearchIndex {
	#account: string | undefined;
	/** Opens whose stored copies are still being read. */
	#reading = $state(0);
	#opened = $state(false);

	readonly #courses = new Source(enrolledCoursesQuery, m.search_part_courses);
	readonly #assignments = new Source(courseDeadlinesQuery, m.search_part_deadlines);
	readonly #rooms = new Source(roomsCatalogQuery, m.search_part_rooms);
	readonly #invoices = new Source(invoicesQuery);
	/** One part per open career, in list order; a career that stays keeps what it read. */
	#careers = $state.raw<CareerPart[]>([]);
	/** Every career of the account, closed ones too: how links tell them apart. */
	#all = $state.raw<readonly Career[]>([]);

	readonly #sources: AnySource[] = $derived([
		this.#courses,
		this.#assignments,
		this.#rooms,
		this.#invoices,
		...this.#careers.flatMap((part): AnySource[] => part.sources)
	]);

	/**
	 * How each open career is named where the account has more than one career: its links say
	 * which, and its rows carry its short name while more than one is open, as in Servizi.
	 */
	readonly #tags: ReadonlyMap<number, DeadlineCareer> = $derived.by(() => {
		const all = this.#all;
		const labels = careerShortLabels(all);
		const tagged = this.#careers.length > 1;
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- rebuilt whole by the derived
		return new Map(
			all.length < 2
				? []
				: this.#careers.map(({ career }) => [
						career.id,
						{
							id: career.id,
							param: careerParam(career, all),
							tag: tagged ? (labels.get(career.id) ?? null) : null
						}
					])
		);
	});

	readonly #catalog = $derived(catalogDocs());

	readonly #enrolled = $derived(
		this.#courses.data && toEnrolledCourses(this.#courses.data, getLocale())
	);

	readonly #courseDocs = $derived(courseDocs(this.#enrolled ?? []));

	readonly #assignmentDocs = $derived(
		assignmentDocs(this.#assignments.data ?? [], this.#enrolled ?? [], today.current)
	);

	readonly #careerDocs = $derived(
		this.#careers.flatMap((part) =>
			careerDocs(part.transcript.data ?? [], this.#tags.get(part.career.id))
		)
	);

	readonly #placeDocs = $derived(placeDocs(this.#rooms.data));

	readonly #deadlines = $derived(
		mergeDeadlines(
			this.#careers.map((part): CareerSources => ({
				career: this.#tags.get(part.career.id),
				sources: {
					results: part.results.data,
					bookings: part.bookings.data,
					calls: part.calls.data,
					plan: part.plan.data
				}
			})),
			{
				invoices: this.#invoices.data,
				charges: this.#careers.flatMap((part) => part.charges.data ?? [])
			},
			today.current
		)
	);

	readonly #todoDocs = $derived([
		...todoDocs(this.#deadlines),
		...this.#careers.flatMap((part) =>
			questionnaireDocs(part.questionnaires.data ?? [], this.#tags.get(part.career.id))
		)
	]);

	readonly #examDocs = $derived(examDocs(this.#deadlines));

	readonly #lessonDocs = $derived(
		lessonDocs(
			this.#careers.flatMap((part) => part.lessons.flatMap((source) => source.data ?? [])),
			clock.now
		)
	);

	/** Every doc, the things to do first. */
	readonly docs: SearchDoc[] = $derived([
		...this.#todoDocs,
		...this.#catalog,
		...this.#courseDocs,
		...this.#assignmentDocs,
		...this.#examDocs,
		...this.#lessonDocs,
		...this.#placeDocs,
		...this.#careerDocs
	]);

	/** The rows by id, for history entries to show as they are now. */
	readonly byId: ReadonlyMap<string, PaletteItem> = $derived(itemsById(this.docs));

	/** What the student has to do, the most urgent first: results, calls, fees, questionnaires. */
	readonly todo: PaletteItem[] = $derived(this.#todoDocs.map((doc) => doc.item));

	readonly loading: boolean = $derived(
		this.#reading > 0 || this.#sources.some((source) => source.waiting)
	);

	readonly #failed = $derived(this.#sources.filter((source) => source.error !== undefined));

	/** Everything read and nothing failed: a row missing from the index is gone. */
	readonly settled: boolean = $derived(this.#opened && !this.loading && this.#failed.length === 0);

	/** What couldn't be loaded, with a retry; offline, that only saved data is searched. */
	readonly notice: PaletteNotice | undefined = $derived.by(() => {
		if (this.#failed.length === 0) return undefined;
		if (!network.online || this.#failed.every((source) => source.error?.kind === 'offline'))
			return { message: m.search_notice_offline(), offline: true };
		const labels = this.#failed.map((source) => source.label?.() ?? '');
		const parts = labels.filter((label, at) => labels.indexOf(label) === at);
		return {
			message:
				parts.length > NAMED_PARTS
					? m.search_notice_failed_many()
					: m.search_notice_failed({ parts: listOf(parts) }),
			retry: () => this.retry()
		};
	});

	/** Reads the account's data and its open careers', loading what search needs and nobody loaded. */
	open(scope: SessionScope): void {
		untrack(() => {
			if (scope.account.id !== this.#account) {
				for (const source of this.#sources) source.reset();
				this.#careers = [];
				this.#account = scope.account.id;
			}
			this.#all = scope.account.careers;
			const open = openCareers(scope.account.careers);
			const kept = this.#careers.filter((part) =>
				open.some((career) => career.id === part.career.id)
			);
			for (const part of this.#careers) {
				if (!kept.includes(part)) for (const source of part.sources) source.reset();
			}
			this.#careers = open.map(
				(career) => kept.find((part) => part.career.id === career.id) ?? new CareerPart(career)
			);
			this.#opened = true;
			this.#reading++;
			const account = [this.#courses, this.#assignments, this.#rooms, this.#invoices];
			void Promise.all([
				...account.map((source) => source.open(scope)),
				...this.#careers.map((part) => part.open(scope))
			]).finally(() => this.#reading--);
		});
	}

	/** Stops loading, keeping what was read for the next time. */
	close(): void {
		for (const source of this.#sources) source.close();
	}

	retry(): void {
		for (const source of this.#sources) source.retry();
	}

	/** Another provider's row, scored as the index scores its own; null when the query misses it. */
	rescore(item: PaletteItem, query: string, history: readonly HistoryEntry[]): PaletteItem | null {
		const prepared = prepareQuery(query);
		if (prepared === null) return null;
		return rank(prepared, [shellDoc(item)], searchMemory(history, query))[0] ?? null;
	}

	/**
	 * The ranked rows for `query`: a day it names first, the map's directory last when the places
	 * found fill their group, and the course catalog last unless a row of the palette's, from any
	 * provider, is named by it (only fuzzy matches, or none).
	 */
	search(query: string, history: readonly HistoryEntry[]): PaletteItem[] {
		const prepared = prepareQuery(query);
		if (prepared === null) return [];
		const day = dayRow(query, today.current);
		const found = rank(prepared, this.docs, searchMemory(history, query), day ? [day] : []);
		const places = category('places').group;
		const more =
			found.filter((item) => item.group === places).length >= MAX_PER_GROUP ? [mapRow(query)] : [];
		if (day || query.length < 3 || !/\p{L}/u.test(query)) return [...found, ...more];
		return [...found, ...more, { ...catalogRow(query), unlessScored: NAMED }];
	}
}
