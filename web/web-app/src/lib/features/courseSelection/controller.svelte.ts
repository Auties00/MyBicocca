import { SvelteSet } from 'svelte/reactivity';
import { toDataError, type DataError } from '#lib/data/errors.ts';
import { keyString } from '#lib/data/queryCache.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { partitionText, splitText } from './labels.ts';
import type { SavedCourse, SplitSelection } from './model.ts';
import { hasChoice, splitOptions, validSelection, type SplitOption } from './partitions.ts';
import { groupByCourseYear, type CourseYearGroup } from './plan.ts';
import {
	courseCatalogQuery,
	fetchQuery,
	loadCourseSpaces,
	subscribe,
	type CatalogCourse,
	type CourseCatalog,
	type CourseSpaces,
	type SpaceEntry
} from './queries.ts';
import { savedCourse } from './selection.ts';

export type SplitPart = keyof SplitSelection;

/** What a course row's trailing control shows. */
export type SplitControl =
	/** No lessons: nothing to show. */
	| { kind: 'none' }
	/** Lessons, and nothing to choose: "Unico". */
	| { kind: 'single' }
	/** A choice: the chosen split's label, or null while nothing is chosen ("Scegli"). */
	| { kind: 'choice'; label: string | null };

/** The options of one part of a split, each worded, for the picker. */
export interface SplitPartOptions {
	part: SplitPart;
	options: { code: string; label: string }[];
	chosen: string | undefined;
}

/**
 * The Courses step (and the calendar's "Manage courses"): the career's courses by year, which
 * ones are checked and the split chosen for each. It starts from the saved selection when there
 * is one, else from the default one with the splits Esse3 itself names; nothing is stored
 * until whoever owns it saves `selection`.
 */
export class CourseSelectionController {
	catalog = $state.raw<CourseCatalog>();
	loading = $state(false);
	error = $state.raw<DataError>();

	readonly #checked = new SvelteSet<string>();
	/** Whether the checks were set from the saved selection or the defaults. */
	#seeded = $state(false);
	#splits = $state.raw<Readonly<Record<string, SplitSelection>>>({});
	/** The scope the state belongs to: another career starts over. */
	#key: string | undefined;
	#run = 0;

	readonly groups: CourseYearGroup<CatalogCourse>[] = $derived(
		groupByCourseYear(this.catalog?.courses ?? [], (course) => course.semester)
	);

	/** The selection as it would be saved: the checked courses with their splits. */
	readonly selection: SavedCourse[] = $derived(
		(this.catalog?.courses ?? [])
			.filter((course) => this.#checked.has(course.code))
			.map((course) => savedCourse(course.code, this.splitOf(course)))
	);

	readonly ready: boolean = $derived(this.catalog !== undefined && this.#seeded);

	/**
	 * Loads the courses of `scope`'s career. The checks and splits start from `saved`, or from the
	 * defaults when there is none; a reload for the same career keeps what the student changed.
	 */
	async load(scope: SessionScope, saved?: readonly SavedCourse[]): Promise<void> {
		const options = courseCatalogQuery(scope);
		const key = keyString(options.key);
		if (key !== this.#key) {
			this.#key = key;
			this.catalog = undefined;
			this.#seeded = false;
			this.#splits = {};
		}
		const run = ++this.#run;
		this.loading = true;
		this.error = undefined;
		try {
			const catalog = await fetchQuery(options);
			if (run !== this.#run) return;
			this.catalog = catalog;
			if (!this.#seeded) this.#seed(catalog, saved);
		} catch (error) {
			if (run === this.#run) this.error = toDataError(error);
		} finally {
			if (run === this.#run) this.loading = false;
		}
	}

	/** Starts over from `saved` (or the defaults), as when "Manage courses" opens again. */
	reset(saved?: readonly SavedCourse[]): void {
		if (this.catalog === undefined) this.#seeded = false;
		else this.#seed(this.catalog, saved);
	}

	#seed(catalog: CourseCatalog, saved: readonly SavedCourse[] | undefined): void {
		const splits: Record<string, SplitSelection> = {};
		for (const course of catalog.courses) splits[course.code] = course.known;
		this.#checked.clear();
		if (saved === undefined) {
			for (const course of catalog.courses) {
				if (course.selectedByDefault) this.#checked.add(course.code);
			}
		} else {
			for (const { adCod, ...split } of saved) {
				this.#checked.add(adCod);
				splits[adCod] = split;
			}
		}
		this.#splits = splits;
		this.#seeded = true;
	}

	isChecked(code: string): boolean {
		return this.#checked.has(code);
	}

	toggle(code: string, checked: boolean): void {
		if (checked) this.#checked.add(code);
		else this.#checked.delete(code);
	}

	/** The split chosen for a course, as far as its edition still offers it. */
	splitOf(course: Pick<CatalogCourse, 'code' | 'options'>): SplitSelection {
		return validSelection(course.options, this.#splits[course.code] ?? {});
	}

	control(course: CatalogCourse): SplitControl {
		if (!course.hasLessons) return { kind: 'none' };
		if (!hasChoice(course.options)) return { kind: 'single' };
		return { kind: 'choice', label: splitText(course.options, this.splitOf(course)) };
	}

	/** What the picker of a course offers: the stream, then the groups of the chosen stream. */
	parts(course: CatalogCourse): SplitPartOptions[] {
		const chosen = this.splitOf(course);
		const offered = splitOptions(course.options, chosen);
		const part = (name: SplitPart, options: SplitOption[]): SplitPartOptions[] =>
			options.length === 0
				? []
				: [
						{
							part: name,
							options: options.map((option) => ({
								code: option.code,
								label: partitionText(option)
							})),
							chosen: chosen[name]
						}
					];
		return [
			...part('stream', offered.streams),
			...part('exerciseGroup', offered.exerciseGroups),
			...part('labGroup', offered.labGroups)
		];
	}

	/** Chooses one part of a course's split; undefined shows everyone's lessons again. */
	choose(course: CatalogCourse, part: SplitPart, code: string | undefined): void {
		const next: SplitSelection = { ...this.splitOf(course) };
		if (code === undefined) delete next[part];
		else next[part] = code;
		/* Another stream has its own groups. */
		this.#splits = { ...this.#splits, [course.code]: validSelection(course.options, next) };
	}
}

/** How a space stands in the Elearning courses step, the student's own actions included. */
export type SpaceStatus = 'enrolled' | 'open' | 'closed' | 'subscribing' | 'browser';

/**
 * The Elearning courses step: the Moodle spaces of the selected courses, which ones the
 * student follows already, and subscribing to the others. A space Moodle won't enrol in from
 * here (it asks a key, or the call fails) is handed to the browser.
 */
export class ElearningCoursesController {
	courses = $state.raw<CourseSpaces[]>();
	loading = $state(false);
	error = $state.raw<DataError>();

	#scope: SessionScope | undefined;
	readonly #subscribing = new SvelteSet<number>();
	readonly #subscribed = new SvelteSet<number>();
	readonly #refused = new SvelteSet<number>();
	#run = 0;

	/** The open spaces of the student's own split, still to subscribe to. */
	readonly pending: SpaceEntry[] = $derived(
		(this.courses ?? [])
			.flatMap(({ spaces }) => spaces)
			.filter((space) => space.own && this.statusOf(space) === 'open')
	);

	readonly busy: boolean = $derived(this.#subscribing.size > 0);

	async load(scope: SessionScope, selection: readonly SavedCourse[]): Promise<void> {
		this.#scope = scope;
		const run = ++this.#run;
		this.loading = true;
		this.error = undefined;
		try {
			const courses = await loadCourseSpaces(scope, selection);
			if (run === this.#run) this.courses = courses;
		} catch (error) {
			if (run === this.#run) this.error = toDataError(error);
		} finally {
			if (run === this.#run) this.loading = false;
		}
	}

	statusOf(space: SpaceEntry): SpaceStatus {
		const id = space.course.id;
		if (space.state === 'enrolled' || this.#subscribed.has(id)) return 'enrolled';
		if (this.#subscribing.has(id)) return 'subscribing';
		if (this.#refused.has(id)) return 'browser';
		return space.state;
	}

	/** True once enrolled; false when Moodle refused and the browser has to take over. */
	async subscribe(space: SpaceEntry): Promise<boolean> {
		const scope = this.#scope;
		const id = space.course.id;
		if (scope === undefined || this.statusOf(space) !== 'open') return false;
		this.#subscribing.add(id);
		const enrolled = await subscribe(scope, space);
		this.#subscribing.delete(id);
		if (enrolled) this.#subscribed.add(id);
		else this.#refused.add(id);
		return enrolled;
	}

	/** One after the other: Moodle is asked for one enrolment at a time. */
	async subscribeAll(): Promise<void> {
		for (const space of this.pending) await this.subscribe(space);
	}
}
