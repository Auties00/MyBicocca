import type { IsoDate } from '#lib/format/days.ts';
import type { Partition, SplitSelection } from './model.ts';
import { showsPartition } from './partitions.ts';

/**
 * A lesson of an EasyStaff programme timetable, cut down to what the calendar shows and the
 * course matching reads: plain data, so a year of a programme is cheap to keep.
 */
export interface TimetableCell {
	/** The cell's `id`: the event id, the same wherever the lesson is listed. */
	id: string;
	/** `codice_insegnamento`: `EC509287`, `EC509287-GR1`. */
	subjectCode: string;
	/** `CodiceGenerale`: the course's `adCod`, or one of its `udCod`s in 2024/25 data. */
	generalCode: string | null;
	date: IsoDate;
	/** Minutes from midnight. */
	start: number;
	end: number;
	roomCode: string | null;
	buildingCode: string | null;
	mapsUrl: string | null;
	/** EasyStaff's `Annullato` isn't "0". */
	cancelled: boolean;
	teachers: string[];
}

/** `EC498586`, `EC509287-GR1`, `EC516922_2`: the `uGovArId` behind an EasyStaff subject code. */
const AREA_CODE = /^EC(\d+)(?:-GR\d+|_\d+)?$/;

/** The `uGovArId` an EasyStaff subject code stands for; null for any other code. */
export function areaIdOf(subjectCode: string): number | null {
	const match = AREA_CODE.exec(subjectCode);
	return match ? Number(match[1]) : null;
}

/** A course with the partitions of the edition a timetable is matched against. */
export interface CourseEdition {
	/** `adCod`. */
	code: string;
	partitions: readonly Partition[];
}

/** A cell that belongs to a course, with its partition when the subject code told it. */
export interface MatchedCell {
	cell: TimetableCell;
	/** Null for a cell matched by `CodiceGenerale` only. */
	partition: Partition | null;
}

/**
 * The cells of `course` among `cells`, found by either of two keys. Key A: the subject code is
 * `EC<uGovArId>` of one of its partitions, which also tells the partition. Key B: `CodiceGenerale`
 * is its `adCod` (data from 2025/26 on) or one of its partitions' `udCod`s (2024/25 data). Both
 * are needed: a lesson listed under the host of a shared course has only B. EasyStaff's other
 * codes (`CodiceSiadi`, `CodiceCombinato`) are unreliable and unused.
 *
 * One event can be listed several times with the same id. A shared course's lessons appear under
 * its own code and its host's: the copies that name a partition win, so the split can still
 * filter them. A session several groups hold together appears under each group's code: it is
 * kept once per partition, in the partitions' order, for {@link applySplit} to pick among. The
 * order EasyStaff lists the copies in decides nothing: of two that say the same, the lower
 * subject code is kept.
 */
export function courseCells(course: CourseEdition, cells: Iterable<TimetableCell>): MatchedCell[] {
	const byArea = new Map<number, number>();
	const generalCodes = new Set([course.code]);
	course.partitions.forEach((partition, index) => {
		for (const areaId of partition.areaIds) if (!byArea.has(areaId)) byArea.set(areaId, index);
		for (const unitCode of partition.unitCodes) generalCodes.add(unitCode);
	});
	/* Per event: its copy for each partition by index, and under -1 its copy that names none. */
	const events = new Map<string, Map<number, TimetableCell>>();
	for (const cell of cells) {
		const areaId = areaIdOf(cell.subjectCode);
		const index = (areaId === null ? undefined : byArea.get(areaId)) ?? -1;
		if (index === -1 && (cell.generalCode === null || !generalCodes.has(cell.generalCode))) {
			continue;
		}
		let copies = events.get(cell.id);
		if (copies === undefined) events.set(cell.id, (copies = new Map()));
		const known = copies.get(index);
		if (known === undefined || cell.subjectCode < known.subjectCode) copies.set(index, cell);
	}
	return [...events.values()].flatMap((copies): MatchedCell[] => {
		const named = [...copies].filter(([index]) => index !== -1).sort(([a], [b]) => a - b);
		return named.length > 0
			? named.map(([index, cell]) => ({ cell, partition: course.partitions[index] }))
			: [...copies.values()].map((cell) => ({ cell, partition: null }));
	});
}

/**
 * The matched cells the student's split shows, each event once: a cell of a partition shows when
 * {@link showsPartition} says so; a cell with no partition always does. An event of several
 * partitions shows when any of them does, as the first of those in the partitions' order.
 */
export function applySplit(
	cells: readonly MatchedCell[],
	selection: SplitSelection,
	partitions: readonly Pick<Partition, 'code'>[]
): MatchedCell[] {
	const codes = partitions.map(({ code }) => code);
	const shown = new Map<string, MatchedCell>();
	for (const matched of cells) {
		const { cell, partition } = matched;
		if (shown.has(cell.id)) continue;
		if (partition === null || showsPartition(partition.code, selection, codes)) {
			shown.set(cell.id, matched);
		}
	}
	return [...shown.values()];
}

/**
 * The codes of the partitions that have lessons on EasyStaff, or undefined when the course has
 * none published for the edition (or none that names its partition): then every partition is
 * offered. The subject codes are enough, which is all the timetable's weekly slots give: a
 * partition has lessons when one of its `EC<uGovArId>` does, and a lesson found by
 * `CodiceGenerale` alone tells nothing about the partitions.
 */
export function partitionsWithLessonCodes(
	partitions: readonly Pick<Partition, 'code' | 'areaIds'>[],
	subjectCodes: Iterable<string>
): Set<string> | undefined {
	const areaIds = new Set<number>();
	for (const subjectCode of subjectCodes) {
		const areaId = areaIdOf(subjectCode);
		if (areaId !== null) areaIds.add(areaId);
	}
	const byArea = new Map<number, string>();
	for (const partition of partitions) {
		for (const areaId of partition.areaIds) {
			if (!byArea.has(areaId)) byArea.set(areaId, partition.code);
		}
	}
	const codes = new Set<string>();
	for (const [areaId, code] of byArea) if (areaIds.has(areaId)) codes.add(code);
	return codes.size === 0 ? undefined : codes;
}

/** What is read of an EasyStaff timetable cell, as the SDK decodes it. */
export interface WireScheduleCell {
	type: string;
	id: string | null;
	/** `codice_insegnamento`. */
	subjectCode: string | null;
	/** `CodiceGenerale`. */
	generalCode: string | null;
	date: { toString(): string } | null;
	startTime: { hour: number; minute: number } | null;
	endTime: { hour: number; minute: number } | null;
	roomCode: string | null;
	buildingCode: string | null;
	mapsUrl: string | null;
	/** `Annullato`: only an explicit "0" is a confirmed lesson. */
	status: string | null;
	teacherNames: readonly string[];
}

const LESSON = 'Lezione';

/** The subject codes of a timetable's weekly slots, each once: the subjects with lessons. */
export function lessonCodes(slots: readonly { subjectCode: string | null }[]): string[] {
	return [...new Set(slots.flatMap(({ subjectCode }) => (subjectCode ? [subjectCode] : [])))];
}

/**
 * The lessons of a timetable answer: closures, cells without a `codice_insegnamento` (events such
 * as open days) and cells missing their id, day or times are left out.
 */
export function timetableCells(cells: readonly WireScheduleCell[]): TimetableCell[] {
	return cells.flatMap((cell) => {
		const { id, subjectCode, date, startTime, endTime } = cell;
		if (cell.type !== LESSON || !id || !subjectCode || !date || !startTime || !endTime) return [];
		const clean = (value: string | null) => (value?.trim() ? value.trim() : null);
		return [
			{
				id,
				subjectCode,
				generalCode: clean(cell.generalCode),
				date: date.toString(),
				start: startTime.hour * 60 + startTime.minute,
				end: endTime.hour * 60 + endTime.minute,
				roomCode: clean(cell.roomCode),
				buildingCode: clean(cell.buildingCode),
				mapsUrl: clean(cell.mapsUrl),
				cancelled: cell.status !== '0',
				teachers: cell.teacherNames.map((name) => name.trim()).filter(Boolean)
			}
		];
	});
}
