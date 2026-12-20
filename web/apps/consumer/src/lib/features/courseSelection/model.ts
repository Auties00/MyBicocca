import type { IsoDate } from '#lib/format/days.ts';

/**
 * The courses whose lessons go in the calendar, and what Esse3 says of them. Esse3, EasyStaff
 * and Moodle spell course names differently, so every join here is by identifier (`adCod`,
 * `adsceId`, `adLogId`, `uGovArId`, `udCod`, Moodle shortnames), never by name.
 */

/** What the transcript says of a course of the plan. */
export type CourseStatus = 'passed' | 'attended' | 'planned' | 'not_started';

/** A course of a career's approved study plan. */
export interface PlanCourse {
	/** `adCod`. */
	code: string;
	/** `adDes`, as Esse3 writes it (capitals). */
	name: string;
	/** `annoCorso` of the plan activity: the year of the degree; 0 when Esse3 gives none. */
	courseYear: number;
	/** `aaOffId`: the academic year the course was offered to the student in; 0 when unknown. */
	offerYear: number;
	/** `cdsCod` of the offering. */
	programCode: string | null;
	status: CourseStatus;
	/** The grade of a passed course, when its row has one. */
	grade: number | null;
	cumLaude: boolean;
	/** `adsceId` of the transcript row; null while the course has none. */
	rowId: number | null;
	/** Set on a course the student added from another degree programme, which no plan lists. */
	added?: AddedCourse;
}

/**
 * What is kept of a course of another degree programme, as Esse3's logistics named it when the
 * student added it: the plan and the transcript know nothing of it.
 */
export interface AddedCourse {
	/** `adDes`. */
	name: string;
	/** `aaOffId` of the edition it was picked from. */
	offerYear: number;
	/** `cdsCod` of the programme that offers it. */
	programCode: string | null;
	/** `cdsDes`. */
	programName: string | null;
}

/** One logistic partition of a course's edition: a lecture stream or a group. */
export interface Partition {
	/** `adLogId`: the logistic unit it belongs to. */
	unitId: number;
	/** `aaOffId`. */
	year: number;
	/** `domPartCod`: `N0`, `TU`, `T1`, `T1GEA`, `A-L`, `BER_T5`… */
	code: string;
	/** `domPartDes`. */
	description: string | null;
	/** `fatPartCod`: `N0`, `CLA`, `A1` (alphabetical)… */
	factor: string;
	/** `partCod`: `S1`, `S2`, `A1` (the whole year). */
	period: string;
	start: IsoDate | null;
	end: IsoDate | null;
	/** `cdsCod` of the programme that teaches it: the host's, for a shared course. */
	programCode: string | null;
	/** Whether the unit's details were read: `areaIds`, `unitCodes` and `hosts` are known. */
	detailed: boolean;
	/** `uGovArId` of each teaching unit of the partition: EasyStaff's `EC<id>` codes. */
	areaIds: number[];
	/** Every `udCod` the partition's units carry, the host's included. */
	unitCodes: string[];
	/** The `udCod`s that belong to the course itself: its Moodle modules. */
	ownUnitCodes: string[];
	/** The `adCod` of each master course that isn't the course: a shared course's hosts. */
	hosts: string[];
}

/** The partition the student is in, as their transcript names it. */
export interface OwnPartition {
	/** `adsceId`. */
	rowId: number;
	/** `adLogId`. */
	unitId: number;
	/** `aaOffId`. */
	year: number;
	/** `domPartCod`. */
	code: string;
}

/** The split followed in a course, by partition code. */
export interface SplitSelection {
	stream?: string;
	exerciseGroup?: string;
	labGroup?: string;
}

/** One course of the saved selection. */
export interface SavedCourse extends SplitSelection {
	adCod: string;
	/** Only on a course added from another degree programme. */
	added?: AddedCourse;
}
