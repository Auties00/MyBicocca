import { academicYearCode } from '#lib/data/academicYear.ts';

/** A Moodle course as a search or the enrolled list gives it; `idnumber` equals `shortname`. */
export interface MoodleCandidate {
	id: number;
	shortName: string;
	name: string;
}

/**
 * What a Moodle space is to a course: its base space, the space of one of its modules, a
 * variant (a stream's or any other), or a space of the course that hosts a shared course.
 */
export type SpaceRole = 'base' | 'module' | 'variant' | 'host';

export interface CourseSpace<T extends MoodleCandidate = MoodleCandidate> {
	course: T;
	role: SpaceRole;
	/** What follows the `adCod` in the shortname: `F1802Q15101`, `T1`, `AL`; null for a base. */
	suffix: string | null;
	/**
	 * Whether it belongs to the student's own split: a base space, a module, the variant of the
	 * chosen stream, the host's own. Other variants can't be told apart: listed, unmarked.
	 */
	own: boolean;
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

interface FamilyMember<T> {
	course: T;
	courseYear: number;
	/** The shortname after the `adCod` and its dash, or null. */
	rest: string | null;
}

/**
 * The spaces of `adCod` in the academic year `year`: the courses whose shortname is exactly
 * `<YY><YY+1>-<annoCorso>-<adCod>[-<rest>]`. The whole shortname is matched, never a part of it:
 * `2627-3-E3303M021-E3303M024M` holds `E3303M024` but belongs to `E3303M021`. When the family
 * exists under several years of course, the one of `courseYear` is preferred; else all are kept.
 */
export function courseFamily<T extends MoodleCandidate>(
	candidates: readonly T[],
	year: number,
	adCod: string,
	courseYear: number | null
): FamilyMember<T>[] {
	const pattern = new RegExp(`^${academicYearCode(year)}-(\\d+)-${escaped(adCod)}(?:-(.+))?$`);
	const family = candidates.flatMap((course) => {
		const match = pattern.exec(course.shortName);
		return match ? [{ course, courseYear: Number(match[1]), rest: match[2] ?? null }] : [];
	});
	const years = new Set(family.map((member) => member.courseYear));
	const preferred =
		courseYear !== null && years.has(courseYear)
			? courseYear
			: years.size === 1
				? [...years][0]
				: null;
	return preferred === null ? family : family.filter((member) => member.courseYear === preferred);
}

export interface SpaceQuery {
	/** The edition's academic year. */
	year: number;
	adCod: string;
	/** `annoCorso` of the course in the student's plan. */
	courseYear: number | null;
	/** The course's own `udCod`s, from the edition's partitions: its modules. */
	ownUnitCodes: readonly string[];
	/** The chosen lecture stream's code, if any. */
	stream?: string;
	/** The master `adCod`s of a shared course: its hosts. */
	hosts?: readonly string[];
}

/**
 * The Moodle spaces of a course among `candidates`, classified: base, modules, variants, then
 * the family of each host under any year of course. A variant is the student's only when its
 * suffix is the chosen stream's code (`-T1` for `T1`); suffixes such as `AL` or `TA` map to no
 * partition. A shared course's own space is usually an empty shell: the material is in the
 * host's, which is why the host's family is returned too.
 */
export function courseSpaces<T extends MoodleCandidate>(
	candidates: readonly T[],
	query: SpaceQuery
): CourseSpace<T>[] {
	const modules = new Set(query.ownUnitCodes);
	const byName = (a: CourseSpace<T>, b: CourseSpace<T>) =>
		a.course.shortName.localeCompare(b.course.shortName, 'en');
	const variantOwn = (suffix: string | null) =>
		suffix === null || (query.stream !== undefined && suffix === query.stream);

	const own = courseFamily(candidates, query.year, query.adCod, query.courseYear)
		.map(({ course, rest }): CourseSpace<T> => {
			if (rest === null) return { course, role: 'base', suffix: null, own: true };
			const [first, ...others] = rest.split('-');
			if (modules.has(first)) {
				/* A module's own variant (`…-<udCod>-T1`) is the student's only for their stream. */
				const variant = others.length > 0 ? others.join('-') : null;
				return { course, role: 'module', suffix: rest, own: variantOwn(variant) };
			}
			return { course, role: 'variant', suffix: rest, own: variantOwn(rest) };
		})
		.sort(byName);

	const listed = new Set(own.map((space) => space.course.id));
	const hosted = (query.hosts ?? [])
		.filter((host) => host !== query.adCod)
		.flatMap((host) => courseFamily(candidates, query.year, host, null))
		.filter(({ course }) => !listed.has(course.id))
		.map(({ course, rest }): CourseSpace<T> => ({
			course,
			role: 'host',
			suffix: rest,
			own: variantOwn(rest)
		}))
		.sort(byName);
	return [...own, ...hosted];
}
