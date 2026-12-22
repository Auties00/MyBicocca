import IconArrowCircleDown from '~icons/ph/arrow-circle-down-fill';
import IconPauseCircle from '~icons/ph/pause-circle-fill';
import { academicYearLabel } from '#lib/data/academicYear.ts';
import { isOpen, type Career, type CareerLevel, type CareerStatus } from '#lib/data/account.ts';
import { careerTitle } from '#lib/format/names.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Icon, Status } from '#lib/ui/types.ts';

export interface CareerStatusView {
	label: string;
	tone: Status;
	icon?: Icon;
}

export interface CareerFact {
	label: string;
	value: string;
	/** An identifier (the student number): tabular figures, never translated. */
	code?: boolean;
}

/** A career as the picker draws it. */
export interface CareerView {
	id: number;
	title: string;
	/** "Laurea magistrale"; absent for a degree type the app has no name for. */
	degree: string | undefined;
	/** The programme's code, such as "F1801Q". */
	code: string | undefined;
	status: CareerStatusView;
	ended: boolean;
	facts: CareerFact[];
}

function levelLabel(level: CareerLevel | null): string | undefined {
	switch (level) {
		case 'bachelor':
			return m.auth_career_level_bachelor();
		case 'master':
			return m.auth_career_level_master();
		case 'singleCycle':
			return m.auth_career_level_single_cycle();
		case null:
			return undefined;
	}
}

/** The chip of a career, with the account menu's wording and tones for the ones it names. */
function statusView(status: CareerStatus): CareerStatusView {
	switch (status) {
		case 'active':
			return { label: m.auth_career_status_active(), tone: 'success' };
		case 'suspended':
			return { label: m.shell_career_suspended(), tone: 'warning', icon: IconPauseCircle };
		case 'provisional':
			return { label: m.shell_career_provisional(), tone: 'info' };
		case 'graduated':
			return { label: m.shell_career_graduated(), tone: 'gold' };
		case 'interrupted':
			return { label: m.shell_career_interrupted(), tone: 'neutral', icon: IconArrowCircleDown };
		case 'other':
			return { label: m.auth_career_status_closed(), tone: 'neutral' };
	}
}

/**
 * What tells one career from another: the year of the degree while it is open, when it started,
 * the student number, and Esse3's reason ("Cons. Titolo", "Rinuncia") once it is closed.
 */
function facts(career: Career): CareerFact[] {
	const open = isOpen(career.status);
	const list: CareerFact[] = [];
	if (open && career.courseYear) {
		list.push({ label: m.auth_career_fact_course_year(), value: String(career.courseYear) });
	}
	if (career.academicYear > 0) {
		list.push({
			label: m.auth_career_fact_enrolled(),
			value: academicYearLabel(career.academicYear)
		});
	}
	if (career.studentNumber) {
		list.push({ label: m.auth_career_fact_number(), value: career.studentNumber, code: true });
	}
	if (!open && career.statusReason) {
		list.push({ label: m.auth_career_fact_reason(), value: career.statusReason });
	}
	return list;
}

export function careerView(career: Career): CareerView {
	return {
		id: career.id,
		title: career.description ? careerTitle(career) : m.auth_career_fallback({ id: career.id }),
		degree: levelLabel(career.level),
		code: career.easyStaffProgramCode || undefined,
		status: statusView(career.status),
		ended: !isOpen(career.status),
		facts: facts(career)
	};
}

/** The careers a student can still study in, apart from the ones that are over. */
export function careerGroups<T extends Pick<Career, 'status'>>(
	careers: readonly T[]
): { open: T[]; ended: T[] } {
	return {
		open: careers.filter((career) => isOpen(career.status)),
		ended: careers.filter((career) => !isOpen(career.status))
	};
}
