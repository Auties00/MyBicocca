import type { MoodleEnrolledCourse } from '@mybicocca/data-api/elearning';
import type { CourseOwner } from './owners.ts';
import { parseCourseCode, type CourseCode } from './courseCode.ts';
import { stripMlang } from './mlang.ts';

/** A Moodle course the student is enrolled in, as the course list shows it. */
export interface EnrolledCourse {
	id: number;
	shortName: string;
	fullName: string;
	displayName: string;
	/** Blank idnumbers are null. */
	idNumber: string | null;
	code: CourseCode;
	/** Moodle's own flag; the list shows the local choice over it (see `favourites`). */
	moodleFavourite: boolean;
	hidden: boolean;
	/** Moodle's order: the position in its answer. */
	order: number;
	/** Epoch milliseconds. */
	lastAccess: number | null;
}

/**
 * The list's view of Moodle's answer: names in `lang` from their `{mlang}` blocks, the
 * idnumber parsed, Moodle's order kept.
 */
export function toEnrolledCourses(
	courses: readonly MoodleEnrolledCourse[],
	lang: string
): EnrolledCourse[] {
	return courses.map((course, order) => {
		const fullName = stripMlang(course.fullName, lang);
		const idNumber = course.idNumber.trim() === '' ? null : course.idNumber;
		return {
			id: course.id,
			shortName: stripMlang(course.shortName, lang),
			fullName,
			displayName: course.displayName ? stripMlang(course.displayName, lang) : fullName,
			idNumber,
			code: parseCourseCode(idNumber),
			moodleFavourite: course.isFavourite === true,
			hidden: course.hidden === true,
			order,
			lastAccess: course.lastAccess ? course.lastAccess * 1000 : null
		};
	});
}

const NO_YEAR = Number.MIN_SAFE_INTEGER;

export type CourseFilter =
	| { kind: 'all' }
	| { kind: 'favourites' }
	/** A year of a career's degree; a career of null is the newest open one (an older link). */
	| { kind: 'year'; careerId: number | null; year: number }
	| { kind: 'calendar'; calendarId: string }
	/** The courses no career or external calendar claims. */
	| { kind: 'other' };

export const ALL: CourseFilter = { kind: 'all' };

/**
 * `all`, `favourites`, `year:700001:2`, `ext:<uuid>`, `other`: the filter in URLs and storage.
 */
export function filterToken(filter: CourseFilter): string {
	switch (filter.kind) {
		case 'all':
		case 'favourites':
		case 'other':
			return filter.kind;
		case 'year':
			return filter.careerId === null
				? `year:${filter.year}`
				: `year:${filter.careerId}:${filter.year}`;
		case 'calendar':
			return `ext:${filter.calendarId}`;
	}
}

/** A filter from its token; accepts both `ext:<id>` and legacy `folder:<id>`. */
export function parseFilter(token: string | null | undefined): CourseFilter | null {
	if (token === 'all') return ALL;
	if (token === 'favourites' || token === 'other') return { kind: token };
	const year = /^year:(?:(\d+):)?(\d+)$/.exec(token ?? '');
	if (year) {
		return {
			kind: 'year',
			careerId: year[1] === undefined ? null : Number(year[1]),
			year: Number(year[2])
		};
	}
	const calendar = /^(?:ext|folder):([0-9a-f-]+)$/i.exec(token ?? '');
	return calendar ? { kind: 'calendar', calendarId: calendar[1].toLowerCase() } : null;
}

/** Who the list is filed by: the account's careers and external calendars in list order, and the lead. */
export interface CourseShelves {
	owners: ReadonlyMap<number, CourseOwner>;
	/** Career ids in the order every career control lists them. */
	careers: readonly number[];
	/** The ids of the external calendars the student added, in their order. */
	calendars: readonly string[];
	/** The newest open career, which an older `year:<n>` filter means. */
	lead: number | undefined;
}

/** The chip a course falls under. */
function chipOf(owner: CourseOwner | undefined): CourseFilter {
	if (owner?.kind === 'calendar') return { kind: 'calendar', calendarId: owner.calendarId };
	if (owner?.kind === 'career' && owner.courseYear > 0) {
		return { kind: 'year', careerId: owner.careerId, year: owner.courseYear };
	}
	return { kind: 'other' };
}

/**
 * The chips beyond All and Favourites, in their order: each career's years with courses, the
 * latest first, careers in list order; then the external calendars; then "Other courses" when some
 * course has no place.
 */
export function filterOptions(
	courses: readonly EnrolledCourse[],
	shelves: CourseShelves
): CourseFilter[] {
	const used = new Set(
		courses
			.filter((course) => !course.hidden)
			.map((course) => filterToken(chipOf(shelves.owners.get(course.id))))
	);
	const years = shelves.careers.flatMap((careerId) =>
		[...used]
			.flatMap((token) => {
				const filter = parseFilter(token);
				return filter?.kind === 'year' && filter.careerId === careerId ? [filter] : [];
			})
			.sort((a, b) => b.year - a.year)
	);
	const calendars = shelves.calendars
		.filter((calendarId) => used.has(`ext:${calendarId}`))
		.map((calendarId): CourseFilter => ({ kind: 'calendar', calendarId }));
	return [...years, ...calendars, ...(used.has('other') ? [{ kind: 'other' } as const] : [])];
}

/** The filter if its chip still exists, else All: a year or a calendar can vanish. */
export function resolveFilter(
	filter: CourseFilter,
	options: readonly CourseFilter[],
	lead: number | undefined
): CourseFilter {
	if (filter.kind === 'all' || filter.kind === 'favourites') return filter;
	const asked =
		filter.kind === 'year' && filter.careerId === null
			? { ...filter, careerId: lead ?? null }
			: filter;
	const token = filterToken(asked);
	return options.find((option) => filterToken(option) === token) ?? ALL;
}

/** One teaching: its editions, latest first. */
export interface CourseGroup {
	/** Stable across refreshes: the course it is filed under, the shared code, else the latest edition's id. */
	key: string;
	editions: EnrolledCourse[];
}

export function latestEdition(group: CourseGroup): EnrolledCourse {
	return group.editions[0];
}

/**
 * Whether two courses that share a code or a name may join, given what each is filed under (null for
 * nothing). A course filed under nothing joins one that is; on Android it stays apart: `a === b`.
 */
function mayJoin(a: string | null, b: string | null): boolean {
	return a === null || b === null || a === b;
}

/**
 * Groups editions of one teaching: two courses join when they share the parsed code, the exact
 * trimmed full name or the course `joinKey` files them under, transitively (Esse3 reissues codes
 * across years and rewords names; a shared course's empty space of its own joins its host's).
 * Courses `joinKey` files under different courses never join, however alike their names.
 * Groups keep Moodle's order of first appearance; editions go latest academic year first (none
 * last), then the ones `first` ranks lower, the base course before its streams.
 */
export function groupEditions(
	courses: readonly EnrolledCourse[],
	joinKey: (course: EnrolledCourse) => string | null = () => null,
	first: (course: EnrolledCourse) => number = () => 0
): CourseGroup[] {
	const parent = courses.map((_, index) => index);
	const find = (index: number): number => {
		let root = index;
		while (parent[root] !== root) root = parent[root];
		let node = index;
		while (parent[node] !== root) {
			const next = parent[node];
			parent[node] = root;
			node = next;
		}
		return root;
	};
	/* The course each group is filed under: two courses filed apart never join by name or code. */
	const keys = courses.map((course) => joinKey(course));
	const filed = [...keys];
	const union = (a: number, b: number) => {
		const [from, to] = [find(a), find(b)];
		if (from === to) return;
		if (!mayJoin(filed[from], filed[to])) return;
		parent[from] = to;
		filed[to] ??= filed[from];
	};
	const sharing = new Map<string, number[]>();
	const join = (key: string, index: number) => {
		const earlier = sharing.get(key) ?? [];
		/* Each of them: the first may be filed elsewhere, and another not. */
		for (const other of earlier) union(other, index);
		sharing.set(key, [...earlier, index]);
	};
	courses.forEach((course, index) => {
		const code = course.code.code;
		if (code !== null) join(`code:${code}`, index);
		const name = course.fullName.trim();
		if (name !== '') join(`name:${name}`, index);
		const key = keys[index];
		if (key !== null) join(`key:${key}`, index);
	});
	const components = Map.groupBy(courses.keys(), find);
	return [...components].map(([root, indexes]) => {
		const members = indexes.map((index) => courses[index]);
		const editions = members.toSorted(
			(a, b) =>
				(b.code.academicYear ?? NO_YEAR) - (a.code.academicYear ?? NO_YEAR) ||
				first(a) - first(b) ||
				(a.code.stream ?? 0) - (b.code.stream ?? 0)
		);
		const latest = editions[0];
		return {
			/* Not the code alone: one course can host two of a plan, a group each. */
			key:
				filed[root] ?? (latest.code.code === null ? `id:${latest.id}` : `code:${latest.code.code}`),
			editions
		};
	});
}

export interface FilteredCourses {
	/** The filter applied: the asked one, or All when its chip is gone. */
	filter: CourseFilter;
	/** The chips beyond All and Favourites. */
	options: CourseFilter[];
	groups: CourseGroup[];
}

/**
 * The course list: hidden courses out, the filter applied, editions grouped, a shared course's
 * own space with its host's. All lists the courses in the order of their chips; Favourites and
 * the chips keep Moodle's order. Sorts are stable.
 */
export function filterCourses(
	courses: readonly EnrolledCourse[],
	asked: CourseFilter,
	shelves: CourseShelves,
	favourite: (course: EnrolledCourse) => boolean
): FilteredCourses {
	const options = filterOptions(courses, shelves);
	const filter = resolveFilter(asked, options, shelves.lead);
	const token = filterToken(filter);
	const chip = (course: EnrolledCourse) => filterToken(chipOf(shelves.owners.get(course.id)));
	const visible = courses.filter((course) => {
		if (course.hidden) return false;
		switch (filter.kind) {
			case 'all':
				return true;
			case 'favourites':
				return favourite(course);
			default:
				return chip(course) === token;
		}
	});
	const joinKey = (course: EnrolledCourse) => {
		const owner = shelves.owners.get(course.id);
		if (owner === undefined) return null;
		return owner.kind === 'career'
			? `career:${owner.careerId}:${owner.code}`
			: `ext:${owner.calendarId}:${owner.code}`;
	};
	/* A shared course's own space is usually empty: its host's is the face of the card. */
	const hostFirst = (course: EnrolledCourse) => {
		const owner = shelves.owners.get(course.id);
		return owner?.kind === 'career' && owner.hosted ? 0 : 1;
	};
	const groups = groupEditions(visible, joinKey, hostFirst);
	if (filter.kind !== 'all') return { filter, options, groups };
	const rank = new Map(options.map((option, index) => [filterToken(option), index]));
	/* By the latest edition a plan or a calendar files: they can have two under different years. */
	const order = (group: CourseGroup) => {
		const filed = group.editions.find((course) => shelves.owners.has(course.id));
		return (filed && rank.get(chip(filed))) ?? options.length;
	};
	return { filter, options, groups: groups.toSorted((a, b) => order(a) - order(b)) };
}

/**
 * The courses listed beside the open one, `current`: what the list shows under All, in its order
 * and with its editions, cut down to those `search` finds. The open course is there even when
 * hidden in Moodle.
 */
export function coursesBeside(
	courses: readonly EnrolledCourse[],
	current: number,
	shelves: CourseShelves,
	search: string
): CourseGroup[] {
	const shown = courses.map((course) =>
		course.id === current ? { ...course, hidden: false } : course
	);
	const { groups } = filterCourses(shown, ALL, shelves, () => false);
	const words = search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
	return groups.flatMap((group) => {
		const editions = group.editions.filter((course) => {
			const text = `${course.fullName} ${course.idNumber ?? ''}`.toLocaleLowerCase();
			return words.every((word) => text.includes(word));
		});
		return editions.length > 0 ? [{ ...group, editions }] : [];
	});
}
