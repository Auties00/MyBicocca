import { createContext, untrack } from 'svelte';
import { leadCareer, orderedCareers } from '#lib/data/careers.ts';
import { cache, observe, reload, type QueryOptions } from '#lib/data/query.svelte.ts';
import type { QuerySnapshot } from '#lib/data/queryCache.ts';
import { session, type SessionScope } from '#lib/data/session.svelte.ts';
import { externalCalendarsStore } from '#lib/features/calendars/store.svelte.ts';
import {
	courseIndexQuery,
	invalidatePlans,
	type CourseIndex
} from '#lib/features/courseSelection/courseIndex.ts';
import { pressOver } from '#lib/ui/steady.svelte.ts';
import type { CourseShelves, EnrolledCourse } from './courses.ts';
import { courseOwners } from './owners.ts';

/**
 * How long a list's courses wait for the index, from its opening. A healthy Esse3 answers in one to
 * three seconds; one that hangs or refuses takes up to a minute to fail, and so does a plan with
 * more units to read than Esse3's 60 requests a minute.
 */
export const INDEX_WAIT_MS = 4_000;

const NONE: Pick<CourseIndex, 'careers' | 'calendars'> = { careers: [], calendars: [] };

function indexQuery(scope: SessionScope): QueryOptions<CourseIndex> {
	return courseIndexQuery(
		scope,
		orderedCareers(scope.account.careers),
		externalCalendarsStore(scope.account.id).calendars
	);
}

/** One account's stay in E-learning: the index its lists were first drawn with holds to the end. */
class Visit {
	#answer = $state.raw<Pick<QuerySnapshot<CourseIndex>, 'data' | 'status'>>({
		data: undefined,
		status: 'pending'
	});
	#late = $state(false);
	#held: { index: CourseIndex | undefined } | undefined;

	constructor(scope: SessionScope) {
		if (externalCalendarsStore(scope.account.id).settled) {
			this.#answer = cache.peek<CourseIndex>(indexQuery(scope).key);
		}
	}

	/** Whether the index may still come in time. */
	get waiting(): boolean {
		const { data, status } = this.#answer;
		return this.#held === undefined && data === undefined && status !== 'error' && !this.#late;
	}

	/** The index to draw with, none when it failed or is late; undefined while it may still come. */
	hold(): { index: CourseIndex | undefined } | undefined {
		if (!this.waiting) this.#held ??= { index: this.#answer.data };
		return this.#held;
	}

	/** Starts the wait. Returns the function that ends it. */
	wait(): () => void {
		let ended = false;
		const timer = setTimeout(async () => {
			await pressOver();
			if (!ended) this.#late = true;
		}, INDEX_WAIT_MS);
		return () => {
			ended = true;
			clearTimeout(timer);
		};
	}

	/** Loads the index, and keeps it fresh for the next visit. Returns the function that stops. */
	follow(scope: SessionScope): () => void {
		return observe(indexQuery(scope), (answer) => (this.#answer = answer));
	}
}

/** What a list of courses reads of the filing. */
export interface FiledList {
	/** Whether the courses can be drawn: their order is known, and holds from here on. */
	readonly settled: boolean;
	/** Where `courses` go. */
	shelves(courses: readonly EnrolledCourse[]): CourseShelves;
	/** Whether the order can still change: the list waits for it, or for its refresh. */
	readonly refreshing: boolean;
	/**
	 * Reads the plans again, as the student asked, and files the courses by what comes. An answer
	 * that finds the list gone waits for the next visit: the list on screen then isn't the one the
	 * student refreshed.
	 */
	refresh(): Promise<void>;
}

/**
 * How the active account's courses are filed, by its careers' plans and external calendars. The
 * course list and the pane beside an open course share it (routes/(app)/elearning/+layout.svelte),
 * so they never differ, and no course moves while the student stays in E-learning: an index that
 * comes late, or differs from the saved one, waits for a refresh or the next visit. Create it while a
 * component initializes; nothing loads until a list asks.
 */
export class CourseFiling {
	readonly careers = $derived(orderedCareers(session.current?.account.careers ?? []));
	readonly calendars = $derived(
		session.current ? externalCalendarsStore(session.current.account.id).calendars : []
	);
	readonly #accountId = $derived(session.current?.account.id);
	/** The lists on screen. */
	#lists = $state(0);
	readonly #shown = $derived(this.#lists > 0);
	/** The refreshes done. */
	#round = $state(0);
	readonly #visit = $derived.by(() => {
		void this.#round;
		void this.#accountId;
		return untrack(() => session.current && new Visit(session.current));
	});

	constructor() {
		$effect(() => (this.#shown ? this.#visit?.wait() : undefined));
		$effect(() => {
			const accountId = this.#accountId;
			if (this.#shown && accountId !== undefined) {
				void externalCalendarsStore(accountId)
					.load()
					.catch(() => undefined);
			}
		});
		$effect(() => {
			const scope = session.current;
			if (!this.#shown || !scope || !externalCalendarsStore(scope.account.id).settled) return;
			return this.#visit?.follow(scope);
		});
	}

	/**
	 * A list on the page, called while its component initializes. `ready` says whether the rest of
	 * what it waits for is there: until then, a newer index still counts.
	 */
	list(ready: () => boolean): FiledList {
		let gone = false;
		let refreshes = $state(0);
		$effect(() => {
			untrack(() => this.#lists++);
			return () => {
				gone = true;
				untrack(() => this.#lists--);
			};
		});
		const held = $derived(ready() ? this.#visit?.hold() : undefined);
		const shelves = (courses: readonly EnrolledCourse[]): CourseShelves => ({
			owners: courseOwners(courses, held?.index ?? NONE),
			careers: this.careers.map((career) => career.id),
			calendars: this.calendars.map((calendar) => calendar.id),
			lead: leadCareer(this.careers)?.id
		});
		const waiting = $derived(this.#visit?.waiting === true);
		const refresh = async () => {
			const visit = this.#visit;
			const scope = session.current;
			if (!visit || !scope) return;
			const { key } = indexQuery(scope);
			invalidatePlans(scope, this.careers);
			refreshes++;
			await reload(key);
			refreshes--;
			/* Without an answer, as while the calendars are read, a new visit would wait all over. */
			if (!gone && visit === this.#visit && cache.peek(key).data !== undefined) this.#round++;
		};
		return {
			get settled() {
				return held !== undefined;
			},
			get refreshing() {
				return refreshes > 0 || waiting;
			},
			shelves,
			refresh
		};
	}
}

export const [getCourseFiling, setCourseFiling] = createContext<CourseFiling>();
