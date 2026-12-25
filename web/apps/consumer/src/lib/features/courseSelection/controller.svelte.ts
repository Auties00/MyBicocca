/* eslint-disable svelte/prefer-svelte-reactivity -- the year maps are replaced whole; the other maps and sets are local to one load, which nothing renders */
import { SvelteSet } from 'svelte/reactivity';
import { toDataError, type DataError } from '#lib/data/errors.ts';
import { keyString } from '#lib/data/queryCache.ts';
import type { CareerScope } from '#lib/data/session.svelte.ts';
import { partitionText, splitText } from './labels.ts';
import type { AddedCourse, PlanCourse, SavedCourse, SplitSelection } from './model.ts';
import { hasChoice, splitOptions, validSelection, type SplitOption } from './partitions.ts';
import { semesterRank } from './editions.ts';
import { courseYearOffered, groupByCourseYear, type CourseYearGroup } from './plan.ts';
import {
	addedCourseQuery,
	courseCatalogQuery,
	courseOutlineQuery,
	courseYearQuery,
	fetchQuery,
	loadCourseSpaces,
	offeredSplitQuery,
	planCoursesQuery,
	programmeCatalogQuery,
	programmeSplitQuery,
	subscribe,
	type ProgrammeRef,
	type CatalogCourse,
	type CourseCatalog,
	type CourseSpaces,
	type OfferedSplit,
	type SpaceEntry
} from './queries.ts';
import type { FoundCourse } from './search.ts';
import { addedPlanCourse, savedAdded, savedCourse } from './selection.ts';
import { isShared, orderSpaces } from './spaces.ts';

export type SplitPart = keyof SplitSelection;

/** A course the student has still to pass. */
const isToTake = (course: Pick<PlanCourse, 'status'>): boolean => course.status !== 'passed';

/** What a course row's trailing control shows. */
export type SplitControl =
	/** No lessons: nothing to show. */
	| { kind: 'none' }
	/** A course whose splits are still being read: one just added, or one waiting for its timetable. */
	| { kind: 'loading' }
	/** A course just added whose splits couldn't be read: the row offers to read them again. */
	| { kind: 'failed' }
	/** Lessons, and nothing to choose: "Unico". */
	| { kind: 'single' }
	/**
	 * A choice: the chosen split's label, or null while nothing is chosen, and whether the first
	 * thing to choose is a lecture stream or a group.
	 */
	| { kind: 'choice'; label: string | null; first: 'stream' | 'group' };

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
 * until whoever owns it saves `selection`. The student can add courses of other degree
 * programmes to a year; those live in the selection only, so one saved unchecked is gone.
 *
 * The list is up as soon as Esse3 has answered. Which partitions of a split course have lessons
 * is EasyStaff's to say, and slower: it follows course by course, at once for the courses still
 * to pass and the checked ones, and for a passed one when the student checks it or opens its
 * split. A row waits for it before offering its split.
 */
export class CourseSelectionController {
	catalog = $state.raw<CourseCatalog>();
	/**
	 * The plan's courses, in before the catalog: their lessons and splits take a logistics read
	 * each, and the list is worth showing while they come.
	 */
	plan = $state.raw<readonly PlanCourse[]>();
	loading = $state(false);
	error = $state.raw<DataError>();
	/**
	 * The programme whose courses are listed, for a folder of another programme; null for the
	 * career's own plan. Its courses are listed unchecked, and nothing more can be added to them.
	 */
	programme = $state.raw<ProgrammeRef | null>(null);

	readonly #checked = new SvelteSet<string>();
	/** Whether the checks were set from the saved selection or the defaults. */
	#seeded = $state(false);
	#splits = $state.raw<Readonly<Record<string, SplitSelection>>>({});
	/** The courses of other programmes in the list, each under the year of the degree it joined. */
	#added = $state.raw<readonly CatalogCourse[]>([]);
	/** The added courses whose splits are still being read. */
	readonly #resolving = new SvelteSet<string>();
	/** The added courses whose splits couldn't be read. */
	readonly #failed = new SvelteSet<string>();
	/** The splits narrowed to the partitions with lessons, by `adCod`. */
	#offers = $state.raw<Readonly<Record<string, OfferedSplit>>>({});
	/** The plan courses whose split is being narrowed. */
	readonly #narrowing = new SvelteSet<string>();
	/** The checks and splits it was seeded with: what `selection` is measured against. */
	#initialChecked = $state.raw<readonly string[]>([]);
	#initialSplits = $state.raw<Readonly<Record<string, SplitSelection>>>({});
	/**
	 * A selection kept over a reload ({@link restore}) and the years it was read in: those years
	 * take their checks and splits from it when read again, and it stands in for what isn't read yet.
	 */
	#restored = $state.raw<{ courses: readonly SavedCourse[]; years: ReadonlySet<number> }>();
	/** The scope the state belongs to: another career starts over. */
	#key: string | undefined;
	#scope: CareerScope | undefined;
	#run = 0;

	/**
	 * Loading year by year ({@link loadYears}): the years whose courses are in, their lessons and
	 * splits read, so a year is shown once and never rearranges after.
	 */
	readonly loadedYears = new SvelteSet<number>();
	/** The years being read right now. */
	readonly loadingYears = new SvelteSet<number>();
	/** Why a year couldn't be read, by `courseYear`: each is retried by itself. */
	yearErrors = $state.raw<ReadonlyMap<number, DataError>>(new Map());
	/** Whether the list loads year by year. */
	#byYear = false;
	/** Whether the passed courses are left out of the list, years left empty included. */
	#withoutPassed = false;

	/** Every course in the list: the plan's, then the added ones. */
	readonly courses: readonly CatalogCourse[] = $derived([
		...(this.catalog?.courses ?? []).map((course) => this.#narrowed(course)),
		...this.#added
	]);

	readonly groups: CourseYearGroup<CatalogCourse>[] = $derived(
		groupByCourseYear(this.courses, (course) => course.semester)
	);

	/** The years of the plan alone, by name, for the list shown while the catalog loads. */
	readonly planGroups: CourseYearGroup[] = $derived(groupByCourseYear(this.plan ?? [], () => 0));

	/**
	 * The selection as it would be saved: the checked courses with their splits, and those of a
	 * restored selection not listed again yet.
	 */
	readonly selection: SavedCourse[] = $derived.by(() => {
		const listed = this.courses
			.filter((course) => this.#checked.has(course.code))
			.map((course) => savedCourse(course.code, this.splitOf(course), course.added));
		const restored = this.#restored;
		if (restored === undefined) return listed;
		const known = new Set(this.courses.map((course) => course.code));
		return [...listed, ...restored.courses.filter((course) => !known.has(course.adCod))];
	});

	/**
	 * The selection it started from, as it would be saved now: equal to `selection` until the
	 * student changes something, whatever the timetables narrow meanwhile.
	 */
	readonly initial: SavedCourse[] = $derived(
		this.courses
			.filter((course) => this.#initialChecked.includes(course.code))
			.map((course) =>
				savedCourse(
					course.code,
					validSelection(course.options, this.#initialSplits[course.code] ?? {}),
					course.added
				)
			)
	);

	readonly ready: boolean = $derived(this.catalog !== undefined && this.#seeded);

	/** Whether a year can be shown as it will stay: read whole, or the whole list when not loading by year. */
	yearReady(courseYear: number): boolean {
		return this.#byYear ? this.loadedYears.has(courseYear) : this.ready;
	}

	/** Why a year couldn't be read; while no year could, the plan's own failure. */
	yearError(courseYear: number): DataError | undefined {
		return this.yearErrors.get(courseYear) ?? (this.#byYear ? this.error : undefined);
	}

	/** Whether a year is still to come: read now, or waiting for its turn. */
	yearLoading(courseYear: number): boolean {
		return !this.yearReady(courseYear) && this.yearError(courseYear) === undefined;
	}

	/** The scope whose courses are listed, for the search of other programmes' courses. */
	get scope(): CareerScope | undefined {
		return this.#scope;
	}

	/**
	 * Loads the courses of `scope`'s career. The checks and splits start from `saved`, or from the
	 * defaults when there is none; a reload for the same career keeps what the student changed.
	 */
	async load(scope: CareerScope, saved?: readonly SavedCourse[]): Promise<void> {
		this.programme = null;
		this.#byYear = false;
		const options = courseCatalogQuery(scope);
		const key = keyString(options.key);
		if (key !== this.#key) this.#startOver(key);
		this.#scope = scope;
		const run = ++this.#run;
		this.loading = true;
		this.error = undefined;
		void fetchQuery(planCoursesQuery(scope)).then(
			(plan) => {
				if (run === this.#run) this.plan = plan;
			},
			/* The catalog reads the plan too, and reports the failure. */
			() => undefined
		);
		try {
			const catalog = await fetchQuery(options);
			/* The saved courses of other programmes come with the rest: a list missing some is wrong. */
			const added = this.#seeded
				? undefined
				: await Promise.all(
						savedAdded(saved, catalog.courses).map((course) =>
							fetchQuery(addedCourseQuery(scope, course.adCod, course.added))
						)
					);
			if (run !== this.#run) return;
			this.catalog = catalog;
			if (added !== undefined && !this.#seeded) this.#seed(catalog, saved, added);
			this.#narrowShown();
		} catch (error) {
			if (run === this.#run) this.error = toDataError(error);
		} finally {
			if (run === this.#run) this.loading = false;
		}
	}

	#startOver(key: string): void {
		this.#key = key;
		this.catalog = undefined;
		this.plan = undefined;
		this.#seeded = false;
		this.#splits = {};
		this.#added = [];
		this.#resolving.clear();
		this.#failed.clear();
		this.#offers = {};
		this.#narrowing.clear();
		this.loadedYears.clear();
		this.loadingYears.clear();
		this.yearErrors = new Map();
	}

	/**
	 * Loads the courses of `scope`'s career a year at a time, as Android's onboarding does: the
	 * plan first, which names every year at once, then each year's lessons and splits whole, the
	 * year `shown` names first and the others after it, one at a time so Esse3 serves the year on
	 * screen. Each year starts from the default checks; a year that fails is retried by itself
	 * ({@link retryYear}). Loading again for the same career keeps the years read and what the
	 * student changed in them.
	 *
	 * @param withoutPassed Leaves out the courses already passed, whose lessons no longer matter,
	 *   and the years with nothing else: onboarding offers only the courses still to take.
	 */
	async loadYears(
		scope: CareerScope,
		shown: () => number | undefined,
		{ withoutPassed = false }: { withoutPassed?: boolean } = {}
	): Promise<void> {
		this.programme = null;
		this.#byYear = true;
		this.#withoutPassed = withoutPassed;
		const key = `${keyString(courseOutlineQuery(scope).key)}|years|${withoutPassed}`;
		if (key !== this.#key) this.#startOver(key);
		this.#scope = scope;
		const run = ++this.#run;
		this.loading = true;
		this.error = undefined;
		try {
			const outline = await fetchQuery(courseOutlineQuery(scope));
			if (run !== this.#run) return;
			/* The plan says which courses are passed, so a year with none left never gets a page. */
			this.plan = withoutPassed ? outline.courses.filter(isToTake) : outline.courses;
			this.catalog ??= { currentYear: outline.currentYear, courses: [] };
			this.#placeRestored();
			this.loading = false;
			const attempted = new Set<number>();
			while (run === this.#run) {
				const remaining = this.planGroups
					.map((group) => group.courseYear)
					.filter((year) => !this.loadedYears.has(year) && !attempted.has(year));
				if (remaining.length === 0) break;
				const active = shown();
				const next = active !== undefined && remaining.includes(active) ? active : remaining[0];
				attempted.add(next);
				await this.#loadYear(scope, next, run);
			}
		} catch (error) {
			if (run === this.#run) this.error = toDataError(error);
		} finally {
			if (run === this.#run) this.loading = false;
		}
	}

	/** Reads a year that failed again, by itself. */
	async retryYear(courseYear: number): Promise<void> {
		const scope = this.#scope;
		if (scope === undefined || !this.#byYear || !this.yearErrors.has(courseYear)) return;
		await this.#loadYear(scope, courseYear, this.#run);
	}

	/**
	 * Reads one year's courses and the splits of the ones the student is likely to pick, then
	 * shows the year whole: its courses checked by default, the other years untouched.
	 */
	async #loadYear(scope: CareerScope, courseYear: number, run: number): Promise<void> {
		const key = this.#key;
		this.loadingYears.add(courseYear);
		this.#forgetError(courseYear);
		try {
			const read = await fetchQuery(courseYearQuery(scope, courseYear));
			if (run !== this.#run || key !== this.#key || this.catalog === undefined) return;
			const courses = this.#withoutPassed ? read.filter(isToTake) : read;
			const codes = new Set(courses.map((course) => course.code));
			this.catalog = {
				...this.catalog,
				courses: [...this.catalog.courses.filter((course) => !codes.has(course.code)), ...courses]
			};
			const splits = { ...this.#splits };
			const restored = this.#restored?.years.has(courseYear)
				? new Map(this.#restored.courses.map((course) => [course.adCod, course]))
				: undefined;
			for (const course of courses) {
				const kept = restored?.get(course.code);
				splits[course.code] = kept ? splitOfSaved(kept) : course.known;
				if (restored ? kept !== undefined : course.selectedByDefault)
					this.#checked.add(course.code);
				else this.#checked.delete(course.code);
			}
			this.#splits = splits;
			this.#initialSplits = { ...this.#initialSplits, ...splits };
			this.#initialChecked = [...this.#checked];
			this.#seeded = true;
			/* The splits come with the year, so its rows never change under the student's eyes. */
			await Promise.all(
				courses
					.filter((course) => course.status !== 'passed' || this.#checked.has(course.code))
					.map((course) => this.narrow(this.#narrowed(course)))
			);
			if (key === this.#key) this.loadedYears.add(courseYear);
		} catch (error) {
			if (key === this.#key) {
				this.yearErrors = new Map([...this.yearErrors, [courseYear, toDataError(error)]]);
			}
		} finally {
			if (key === this.#key) this.loadingYears.delete(courseYear);
		}
	}

	#forgetError(courseYear: number): void {
		if (!this.yearErrors.has(courseYear)) return;
		const errors = new Map(this.yearErrors);
		errors.delete(courseYear);
		this.yearErrors = errors;
	}

	/**
	 * Loads the courses `programme` offers in `year`, for a folder of that programme, every one of
	 * them listed under `courseYear` and unchecked.
	 */
	async loadProgramme(
		scope: CareerScope,
		programme: ProgrammeRef,
		year: number,
		courseYear: number
	): Promise<void> {
		const options = programmeCatalogQuery(scope, programme, year, courseYear);
		const key = keyString(options.key);
		this.#byYear = false;
		if (key !== this.#key) this.#startOver(key);
		this.programme = programme;
		this.#scope = scope;
		const run = ++this.#run;
		this.loading = true;
		this.error = undefined;
		try {
			const catalog = await fetchQuery(options);
			if (run !== this.#run) return;
			this.catalog = catalog;
			if (!this.#seeded) this.#seed(catalog, undefined, []);
		} catch (error) {
			if (run === this.#run) this.error = toDataError(error);
		} finally {
			if (run === this.#run) this.loading = false;
		}
	}

	/**
	 * Keeps a selection over a reload: the courses checked and their splits, read in `years`. The
	 * list loaded after ({@link loadYears}) checks them in those years, and the courses added from
	 * other programmes are added again; the years not read before start from the defaults.
	 */
	restore(courses: readonly SavedCourse[], years: readonly number[]): void {
		this.#restored = { courses, years: new Set(years) };
	}

	/** Lists the restored courses of other programmes again, under the year they joined, checked. */
	#placeRestored(): void {
		const restored = this.#restored;
		const plan = this.plan;
		if (restored === undefined || plan === undefined) return;
		const years = groupByCourseYear(plan, () => 0);
		for (const saved of savedAdded(restored.courses, plan)) {
			const { adCod, added } = saved;
			if (this.#added.some((course) => course.code === adCod)) continue;
			const courseYear = courseYearOffered(years, added.offerYear);
			this.#checked.add(adCod);
			this.#place({
				...addedPlanCourse(adCod, added),
				courseYear,
				hasLessons: true,
				semester: semesterRank([]),
				splitYear: added.offerYear,
				options: [],
				known: {},
				selectedByDefault: false,
				unfiltered: false
			});
			const key = this.#key;
			void this.#resolve(adCod, added, courseYear).then(() => {
				if (key === this.#key) this.#splits = { ...this.#splits, [adCod]: splitOfSaved(saved) };
			});
		}
	}

	/**
	 * Starts over from `saved` (or the defaults), as when "Manage courses" opens again. At once
	 * when every course of `saved` is already listed; else on the next `load`, which reads the
	 * missing ones.
	 */
	reset(saved?: readonly SavedCourse[]): void {
		this.#restored = undefined;
		const catalog = this.catalog;
		if (catalog === undefined) {
			this.#seeded = false;
			return;
		}
		const added = savedAdded(saved, catalog.courses).map(({ adCod }) =>
			this.#added.find((course) => course.code === adCod)
		);
		if (added.some((course) => course === undefined || this.#resolving.has(course.code))) {
			this.#seeded = false;
		} else {
			this.#seed(
				catalog,
				saved,
				added.filter((course) => course !== undefined)
			);
			this.#narrowShown();
		}
	}

	#seed(
		catalog: CourseCatalog,
		saved: readonly SavedCourse[] | undefined,
		added: readonly CatalogCourse[]
	): void {
		const splits: Record<string, SplitSelection> = {};
		for (const course of [...catalog.courses.map((item) => this.#narrowed(item)), ...added]) {
			splits[course.code] = course.known;
		}
		this.#checked.clear();
		this.#resolving.clear();
		this.#failed.clear();
		if (saved === undefined) {
			for (const course of catalog.courses) {
				if (course.selectedByDefault) this.#checked.add(course.code);
			}
		} else {
			for (const { adCod, stream, exerciseGroup, labGroup } of saved) {
				this.#checked.add(adCod);
				splits[adCod] = { stream, exerciseGroup, labGroup };
			}
		}
		const years = groupByCourseYear(catalog.courses, () => 0);
		this.#added = added.map((course) => ({
			...course,
			courseYear: courseYearOffered(years, course.offerYear)
		}));
		this.#splits = splits;
		this.#initialChecked = [...this.#checked];
		this.#initialSplits = splits;
		this.#seeded = true;
	}

	/** A plan course with its split narrowed, once that is known. */
	#narrowed(course: CatalogCourse): CatalogCourse {
		const offer = this.#offers[course.code];
		return offer === undefined ? course : { ...course, ...offer, unfiltered: false };
	}

	/** Narrows the splits the student is likely to look at: the courses to pass and the checked ones. */
	#narrowShown(): void {
		if (!this.#seeded || this.programme !== null) return;
		for (const course of this.courses) {
			if (course.status !== 'passed' || this.#checked.has(course.code)) void this.narrow(course);
		}
	}

	/**
	 * Narrows a plan course's split to the partitions with lessons, once. The split Esse3 names
	 * is read again among what is left, unless the student chose one since.
	 */
	async narrow(course: CatalogCourse): Promise<void> {
		const scope = this.#scope;
		const key = this.#key;
		const { code, known } = course;
		const programme = this.programme !== null;
		if (
			scope === undefined ||
			!course.unfiltered ||
			(course.added !== undefined && !programme) ||
			this.#narrowing.has(code)
		) {
			return;
		}
		this.#narrowing.add(code);
		try {
			const offer = await fetchQuery(
				programme ? programmeSplitQuery(scope, course) : offeredSplitQuery(scope, course)
			);
			if (key !== this.#key) return;
			if (this.#splits[code] === known) this.#splits = { ...this.#splits, [code]: offer.known };
			if (this.#initialSplits[code] === known) {
				this.#initialSplits = { ...this.#initialSplits, [code]: offer.known };
			}
			this.#offers = { ...this.#offers, [code]: offer };
		} catch {
			/* Nothing to narrow by: every partition stays offered, as when no timetable is published. */
			if (key === this.#key) {
				this.#offers = { ...this.#offers, [code]: { options: course.options, known } };
			}
		} finally {
			if (key === this.#key) this.#narrowing.delete(code);
		}
	}

	/**
	 * Whether courses of other programmes can be added to a year of the degree: one whose academic
	 * year is known and has come, since a later year's offer isn't published yet.
	 */
	canAddTo(group: Pick<CourseYearGroup, 'courseYear' | 'academicYear'>): boolean {
		const current = this.catalog?.currentYear;
		return (
			this.programme === null &&
			current !== undefined &&
			group.courseYear > 0 &&
			group.academicYear > 0 &&
			group.academicYear <= current
		);
	}

	/**
	 * Adds a course of another programme to a year of the degree, checked. It is listed at once;
	 * its lessons and splits follow, and its row waits for them.
	 */
	async add(found: FoundCourse, courseYear: number): Promise<void> {
		if (this.catalog === undefined || this.courses.some((course) => course.code === found.code)) {
			return;
		}
		const added: AddedCourse = {
			name: found.name,
			offerYear: found.year,
			programCode: found.programCode,
			programName: found.programName
		};
		this.#checked.add(found.code);
		this.#place({
			...addedPlanCourse(found.code, added),
			courseYear,
			hasLessons: true,
			semester: semesterRank(found.periods.map((period) => ({ period }))),
			splitYear: found.year,
			options: [],
			known: {},
			selectedByDefault: false,
			unfiltered: false
		});
		await this.#resolve(found.code, added, courseYear);
	}

	/** Reads again the lessons and splits of an added course that failed to load. */
	async retry(course: CatalogCourse): Promise<void> {
		if (course.added !== undefined && this.#failed.has(course.code)) {
			await this.#resolve(course.code, course.added, course.courseYear);
		}
	}

	#place(course: CatalogCourse): void {
		this.#added = [...this.#added.filter((item) => item.code !== course.code), course];
	}

	/* The course stays listed and selected if this fails: the calendar reads its lessons itself. */
	async #resolve(code: string, added: AddedCourse, courseYear: number): Promise<void> {
		const scope = this.#scope;
		const key = this.#key;
		if (scope === undefined) return;
		this.#failed.delete(code);
		this.#resolving.add(code);
		const current = () => key === this.#key && this.#resolving.has(code);
		try {
			const course = await fetchQuery(addedCourseQuery(scope, code, added));
			if (!current()) return;
			this.#place({ ...course, courseYear });
			this.#splits = { ...this.#splits, [code]: course.known };
		} catch {
			if (current()) this.#failed.add(code);
		} finally {
			if (key === this.#key) this.#resolving.delete(code);
		}
	}

	/** How many courses of a year are checked. */
	checkedIn(group: Pick<CourseYearGroup, 'courses'>): number {
		return group.courses.filter((course) => this.#checked.has(course.code)).length;
	}

	isChecked(code: string): boolean {
		return this.#checked.has(code);
	}

	toggle(code: string, checked: boolean): void {
		if (checked) {
			this.#checked.add(code);
			const course = this.courses.find((item) => item.code === code);
			if (course !== undefined) void this.narrow(course);
		} else {
			this.#checked.delete(code);
		}
	}

	/** The split chosen for a course, as far as its edition still offers it. */
	splitOf(course: Pick<CatalogCourse, 'code' | 'options'>): SplitSelection {
		return validSelection(course.options, this.#splits[course.code] ?? {});
	}

	control(course: CatalogCourse): SplitControl {
		if (this.#resolving.has(course.code) || this.#narrowing.has(course.code)) {
			return { kind: 'loading' };
		}
		if (this.#failed.has(course.code)) return { kind: 'failed' };
		if (!course.hasLessons) return { kind: 'none' };
		if (!hasChoice(course.options)) return { kind: 'single' };
		return {
			kind: 'choice',
			label: splitText(course.options, this.splitOf(course)),
			first: splitOptions(course.options, {}).streams.length > 0 ? 'stream' : 'group'
		};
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

/** A year of the degree whose picked courses the Elearning courses step looks up, known before Moodle answers. */
export interface PlannedYear {
	/** `annoCorso`; 0 for the courses tied to no year. */
	courseYear: number;
	/** The academic year most of its courses are offered in; 0 when none says. */
	academicYear: number;
	/** How many picked courses it has. */
	count: number;
}

/** A career's picked courses, with the list they were picked from, which says each one's year. */
export interface CareerPicks {
	scope: CareerScope;
	selection: readonly SavedCourse[];
	courses: readonly CatalogCourse[];
}

/** The most frequent non-zero value, the earliest on a tie; 0 for none. */
function mostCommon(values: readonly number[]): number {
	const counts = new Map<number, number>();
	for (const value of values) if (value !== 0) counts.set(value, (counts.get(value) ?? 0) + 1);
	let best = 0;
	let bestCount = 0;
	for (const [value, count] of [...counts].sort(([a], [b]) => a - b)) {
		if (count > bestCount) [best, bestCount] = [value, count];
	}
	return best;
}

/** How a space stands in the Elearning courses step, the student's own actions included. */
export type SpaceStatus = 'enrolled' | 'open' | 'closed' | 'subscribing' | 'browser';

/** A selected course with its spaces as the step lists them: the ones to follow first. */
export interface SpaceGroup {
	course: CourseSpaces['course'];
	/** Taught by another course, whose spaces hold the material. */
	shared: boolean;
	spaces: SpaceEntry[];
	/** The student's own spaces still to subscribe to. */
	missing: number;
}

/**
 * The Elearning courses step: the Moodle spaces of the selected courses, which ones the
 * student follows already, and subscribing to the others. A space Moodle won't enrol in from
 * here (it asks a key, or the call fails) is handed to the browser.
 */
export class ElearningCoursesController {
	courses = $state.raw<CourseSpaces[]>();
	loading = $state(false);
	error = $state.raw<DataError>();
	/** How far "subscribe to all" is, while it runs. */
	progress = $state.raw<{ done: number; total: number }>();

	#scope: CareerScope | undefined;
	readonly #subscribing = new SvelteSet<number>();
	readonly #subscribed = new SvelteSet<number>();
	readonly #refused = new SvelteSet<number>();
	#run = 0;

	readonly #spaces: SpaceEntry[] = $derived((this.courses ?? []).flatMap(({ spaces }) => spaces));

	readonly groups: SpaceGroup[] | undefined = $derived(
		this.courses?.map(({ course, spaces }) => ({
			course,
			shared: isShared(spaces),
			spaces: orderSpaces(spaces),
			missing: spaces.filter((space) => space.own && this.#toDo(space)).length
		}))
	);

	/** The open spaces of the student's own split, still to subscribe to. */
	readonly pending: SpaceEntry[] = $derived(
		this.#spaces.filter((space) => space.own && this.statusOf(space) === 'open')
	);

	/** The spaces Moodle refused to enrol in from here. */
	readonly refused: SpaceEntry[] = $derived(
		this.#spaces.filter((space) => this.statusOf(space) === 'browser')
	);

	/** Whether the student follows every space of their own split, and there is at least one. */
	readonly complete: boolean = $derived.by(() => {
		const own = this.#spaces.filter((space) => space.own);
		return own.length > 0 && own.every((space) => this.statusOf(space) === 'enrolled');
	});

	readonly busy: boolean = $derived(this.#subscribing.size > 0);

	/**
	 * Loading year by year ({@link loadYears}): the years of the picked courses, known at once,
	 * and which of them Moodle has answered for.
	 */
	plannedYears = $state.raw<readonly PlannedYear[]>([]);
	readonly loadedYears = new SvelteSet<number>();
	readonly loadingYears = new SvelteSet<number>();
	yearErrors = $state.raw<ReadonlyMap<number, DataError>>(new Map());
	/** The year each looked-up course is listed under, by `adCod`. */
	#yearOf = $state.raw<ReadonlyMap<string, number>>(new Map());
	/** Each year's picks, career by career. */
	#plan = new Map<number, { scope: CareerScope; selection: SavedCourse[] }[]>();
	/** The picks the years were planned from: the same picks are not looked up again. */
	#picked: string | undefined;

	/** The courses of a year, or of every year without one. */
	groupsIn(courseYear?: number): SpaceGroup[] | undefined {
		if (courseYear === undefined) return this.groups;
		return this.groups?.filter((group) => this.#yearOf.get(group.course.code) === courseYear);
	}

	#spacesIn(courseYear?: number): SpaceEntry[] {
		return (this.groupsIn(courseYear) ?? []).flatMap(({ spaces }) => spaces);
	}

	/** The open spaces of the student's own split still to subscribe to, in a year or in all. */
	pendingIn(courseYear?: number): SpaceEntry[] {
		return this.#spacesIn(courseYear).filter(
			(space) => space.own && this.statusOf(space) === 'open'
		);
	}

	refusedIn(courseYear?: number): SpaceEntry[] {
		return this.#spacesIn(courseYear).filter((space) => this.statusOf(space) === 'browser');
	}

	/** Whether the student follows every space of their own split in a year, and it has one. */
	completeIn(courseYear?: number): boolean {
		const own = this.#spacesIn(courseYear).filter((space) => space.own);
		return own.length > 0 && own.every((space) => this.statusOf(space) === 'enrolled');
	}

	yearReady(courseYear: number): boolean {
		return this.loadedYears.has(courseYear);
	}

	yearError(courseYear: number): DataError | undefined {
		return this.yearErrors.get(courseYear);
	}

	/** Whether Moodle has yet to answer for a year, or for the first list before the years are known. */
	yearLoading(courseYear: number | undefined): boolean {
		if (courseYear === undefined) return this.courses === undefined && this.error === undefined;
		return !this.yearReady(courseYear) && this.yearError(courseYear) === undefined;
	}

	/**
	 * Looks up the spaces of the courses picked in each career a year at a time, as Android's
	 * onboarding does: the years are known from the picks at once, then Moodle is asked for one
	 * year after the other, the year `shown` names first. The same picks again keep what was
	 * found, unless `again`.
	 */
	async loadYears(
		careers: readonly CareerPicks[],
		shown: () => number | undefined,
		again = false
	): Promise<void> {
		const picked = JSON.stringify(careers.map(({ selection }) => selection));
		if (picked === this.#picked && !again) return;
		this.#picked = picked;
		this.#scope = careers[0]?.scope;
		const run = ++this.#run;
		this.#planYears(careers);
		this.courses = undefined;
		this.loading = false;
		this.error = undefined;
		this.loadedYears.clear();
		this.loadingYears.clear();
		this.yearErrors = new Map();
		const attempted = new Set<number>();
		while (run === this.#run) {
			const remaining = this.plannedYears
				.map((year) => year.courseYear)
				.filter((year) => !this.loadedYears.has(year) && !attempted.has(year));
			if (remaining.length === 0) break;
			const active = shown();
			const next = active !== undefined && remaining.includes(active) ? active : remaining[0];
			attempted.add(next);
			await this.#loadYear(next, run);
		}
	}

	/** Looks up a year that failed again, by itself. */
	async retryYear(courseYear: number): Promise<void> {
		if (this.yearErrors.has(courseYear)) await this.#loadYear(courseYear, this.#run);
	}

	#planYears(careers: readonly CareerPicks[]): void {
		const yearOf = new Map<string, number>();
		const offers = new Map<number, number[]>();
		this.#plan = new Map();
		for (const { scope, selection, courses } of careers) {
			const listed = new Map(courses.map((course) => [course.code, course]));
			const perYear = new Map<number, SavedCourse[]>();
			for (const saved of selection) {
				const course = listed.get(saved.adCod);
				const year = course?.courseYear ?? 0;
				if (!yearOf.has(saved.adCod)) yearOf.set(saved.adCod, year);
				perYear.set(year, [...(perYear.get(year) ?? []), saved]);
				if (course !== undefined && course.added === undefined) {
					offers.set(year, [...(offers.get(year) ?? []), course.offerYear]);
				}
			}
			for (const [year, list] of perYear) {
				this.#plan.set(year, [...(this.#plan.get(year) ?? []), { scope, selection: list }]);
			}
		}
		this.#yearOf = yearOf;
		this.plannedYears = [...this.#plan.keys()]
			.sort((a, b) => (a === 0 ? Infinity : a) - (b === 0 ? Infinity : b))
			.map((courseYear) => ({
				courseYear,
				academicYear: mostCommon(offers.get(courseYear) ?? []),
				count: new Set(
					(this.#plan.get(courseYear) ?? []).flatMap(({ selection }) =>
						selection.map(({ adCod }) => adCod)
					)
				).size
			}));
	}

	/** Asks Moodle for one year's spaces and adds them to the list, the other years untouched. */
	async #loadYear(courseYear: number, run: number): Promise<void> {
		this.loadingYears.add(courseYear);
		if (this.yearErrors.has(courseYear)) {
			const errors = new Map(this.yearErrors);
			errors.delete(courseYear);
			this.yearErrors = errors;
		}
		try {
			const parts = this.#plan.get(courseYear) ?? [];
			const lists = await Promise.all(
				parts.map(({ scope, selection }) => loadCourseSpaces(scope, selection))
			);
			if (run !== this.#run) return;
			const found = lists.flat();
			const codes = new Set(found.map(({ course }) => course.code));
			const seen = new Set<string>();
			this.courses = [
				...(this.courses ?? []).filter(({ course }) => !codes.has(course.code)),
				...found
			].filter(({ course }) => !seen.has(course.code) && Boolean(seen.add(course.code)));
			this.loadedYears.add(courseYear);
		} catch (error) {
			if (run === this.#run) {
				this.yearErrors = new Map([...this.yearErrors, [courseYear, toDataError(error)]]);
			}
		} finally {
			if (run === this.#run) this.loadingYears.delete(courseYear);
		}
	}

	/**
	 * Loads the spaces of the courses selected in each career, as one list: a course two careers
	 * share is listed once, under the first.
	 */
	async load(
		careers: readonly { scope: CareerScope; selection: readonly SavedCourse[] }[]
	): Promise<void> {
		/* Moodle knows the account, not its careers: any of them subscribes. */
		this.#scope = careers[0]?.scope;
		const run = ++this.#run;
		this.loading = true;
		this.error = undefined;
		try {
			const lists = await Promise.all(
				careers.map(({ scope, selection }) => loadCourseSpaces(scope, selection))
			);
			const seen = new Set<string>();
			const courses = lists.flat().filter(({ course }) => {
				if (seen.has(course.code)) return false;
				seen.add(course.code);
				return true;
			});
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

	/** Something is left for the student to do about the space, here or in the browser. */
	#toDo(space: SpaceEntry): boolean {
		const status = this.statusOf(space);
		return status !== 'enrolled' && status !== 'closed';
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

	/** One after the other: Moodle is asked for one enrolment at a time. Only a year's, given one. */
	async subscribeAll(courseYear?: number): Promise<void> {
		if (this.progress !== undefined) return;
		const spaces = this.pendingIn(courseYear);
		this.progress = { done: 0, total: spaces.length };
		for (const [index, space] of spaces.entries()) {
			await this.subscribe(space);
			this.progress = { done: index + 1, total: spaces.length };
		}
		this.progress = undefined;
	}
}

/** The split a saved course names. */
function splitOfSaved({ stream, exerciseGroup, labGroup }: SavedCourse): SplitSelection {
	return { stream, exerciseGroup, labGroup };
}
