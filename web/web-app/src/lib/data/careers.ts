import { careerTitle } from '#lib/format/names.ts';
import { isOpen, type Career, type CareerLevel } from './account.ts';

/*
 * How every career control names and orders the careers: open ones first, the latest enrolment
 * first, then the closed ones, the latest first. A career is named after its programme and level
 * ("Informatica L"), with its enrolment year when another career would read the same.
 */

const LEVEL_SUFFIX: Readonly<Record<CareerLevel, string>> = {
	bachelor: 'L',
	master: 'LM',
	singleCycle: 'LMCU'
};

/** Whether the student can still study in `career`: active, suspended or provisional. */
export function isOpenCareer(career: Pick<Career, 'status'>): boolean {
	return isOpen(career.status);
}

/** The latest enrolment first; the ids settle a tie, so the order never changes between reads. */
function newestFirst(a: Career, b: Career): number {
	return (
		b.academicYear - a.academicYear ||
		b.academicYearEnrollmentId - a.academicYearEnrollmentId ||
		b.id - a.id
	);
}

/** The careers in the order every control lists them. */
export function orderedCareers<T extends Career>(careers: readonly T[]): T[] {
	return [
		...careers.filter(isOpenCareer).sort(newestFirst),
		...careers.filter((career) => !isOpenCareer(career)).sort(newestFirst)
	];
}

function baseLabel(career: Career): string {
	const title = careerTitle(career).trim() || String(career.id);
	const suffix = career.level === null ? undefined : LEVEL_SUFFIX[career.level];
	return suffix === undefined ? title : `${title} ${suffix}`;
}

/** The short name of each career by id: "Informatica L", "Informatica L 2023" when two match. */
export function careerShortLabels(careers: readonly Career[]): Map<number, string> {
	const bases = new Map(careers.map((career) => [career.id, baseLabel(career)]));
	const counts = new Map<string, number>();
	for (const label of bases.values()) counts.set(label, (counts.get(label) ?? 0) + 1);
	return new Map(
		careers.map((career) => {
			const label = bases.get(career.id)!;
			const repeated = (counts.get(label) ?? 0) > 1 && career.academicYear > 0;
			return [career.id, repeated ? `${label} ${career.academicYear}` : label];
		})
	);
}

/** One career's short name among `careers`. */
export function careerShortLabel(career: Career, careers: readonly Career[]): string {
	return careerShortLabels(careers).get(career.id) ?? baseLabel(career);
}

/**
 * The career the app leans on where it needs one and none is in view: the newest open career,
 * else the newest closed one.
 */
export function leadCareer<T extends Career>(careers: readonly T[]): T | undefined {
	return orderedCareers(careers)[0];
}

/** The open careers, newest first. */
export function openCareers<T extends Career>(careers: readonly T[]): T[] {
	return orderedCareers(careers).filter(isOpenCareer);
}

function programmeCode(career: Career): string {
	return career.easyStaffProgramCode?.trim().toLowerCase() ?? '';
}

/**
 * How a link names a career (`?carriera=`): its programme code in lower case, unless another
 * career shares it, then the career id. Never the student number, which careers can share.
 */
export function careerParam(career: Career, careers: readonly Career[]): string {
	const code = programmeCode(career);
	const shared = careers.some((other) => other.id !== career.id && programmeCode(other) === code);
	return code === '' || shared ? String(career.id) : code;
}

/** The career a `?carriera=` value names, by programme code or by career id. */
export function careerFromParam<T extends Career>(
	param: string | null | undefined,
	careers: readonly T[]
): T | undefined {
	const value = param?.trim().toLowerCase();
	if (!value) return undefined;
	const byCode = careers.filter((career) => programmeCode(career) === value);
	if (byCode.length > 0) return orderedCareers(byCode)[0];
	return careers.find((career) => String(career.id) === value);
}
