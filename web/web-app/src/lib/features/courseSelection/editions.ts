import { esse3Date } from '#lib/data/esse3/dates.ts';
import type { IsoDate } from '#lib/format/days.ts';
import { personName } from '#lib/format/names.ts';
import type { OwnPartition, Partition } from './model.ts';

/** `chiavePartizione`, as the SDK decodes it. */
export interface WirePartitionKey {
	academicYearOfferId: number | null;
	activityLogId: number | null;
	domicilePartialCode: string;
	domicilePartialDescription: string | null;
	invoicePartialCode: string;
	partialCode: string;
}

/** What is read of a row of `GET /logistica`, asked by course or by programme. */
export interface WireLogisticsRow {
	/** `dataInizio`, `dd/MM/yyyy HH:mm:ss`. */
	startDate: string | null;
	endDate: string | null;
	/** `chiaveADFisica`. */
	physicalTeachingActivityKey: {
		courseOfStudyCode: string | null;
		/** `adCod`: tells the courses apart in a programme's rows. */
		activityCode?: string | null;
		/** `adId`. */
		activityId?: number | null;
	} | null;
	/** The SDK types it as always there, but decodes a row without one. */
	partitionKey: WirePartitionKey | null;
}

/** A lecturer of a partition, as `CaricoDocenti` names them. */
export interface WireLecturer {
	name: string | null;
	surname: string | null;
}

/** What is read of an entry of `GET /logistica/{adLogId}/udLogConDettagli`. */
export interface WireUnitDetail {
	/** `uGovArId`. */
	uGovAreaId: number | null;
	partitionKey: WirePartitionKey | null;
	/** `CaricoDocenti[]`: who teaches the partition. */
	lecturers: readonly WireLecturer[];
	/** `SyllabusUD[]`. */
	syllabusTeachingUnit: readonly {
		masterFlag: number | null;
		contextualizedTeachingUnitKey: {
			teachingUnitCode: string | null;
			contextualizedTeachingActivityKey: {
				activityCode: string | null;
				courseOfStudyCode: string | null;
			};
		};
	}[];
}

/** What is read of an entry of the transcript's `partizioni`. */
export interface WireOwnPartition {
	/** `adsceId`. */
	activityChoiceId: number;
	partitionKey: WirePartitionKey | null;
}

const isoDate = (text: string | null): IsoDate | null => esse3Date(text)?.toString() ?? null;

const partitionId = (unitId: number, code: string) => `${unitId}|${code}`;

/** The partitions the student's transcript names, those without a logistic unit left out. */
export function ownPartitions(entries: readonly WireOwnPartition[]): OwnPartition[] {
	return entries.flatMap(({ activityChoiceId, partitionKey }) =>
		partitionKey === null ||
		partitionKey.activityLogId === null ||
		partitionKey.academicYearOfferId === null
			? []
			: [
					{
						rowId: activityChoiceId,
						unitId: partitionKey.activityLogId,
						year: partitionKey.academicYearOfferId,
						code: partitionKey.domicilePartialCode
					}
				]
	);
}

/**
 * The partitions the logistics rows of an edition list, one per unit and code, with their dates
 * and programme; their teaching units are still unknown.
 */
export function partitionsFromRows(rows: readonly WireLogisticsRow[], year: number): Partition[] {
	const partitions = new Map<string, Partition>();
	for (const row of rows) {
		const key = row.partitionKey;
		if (key === null || key.activityLogId === null) continue;
		const id = partitionId(key.activityLogId, key.domicilePartialCode);
		const start = isoDate(row.startDate);
		const end = isoDate(row.endDate);
		const known = partitions.get(id);
		if (known) {
			/* The same partition over two periods: its lessons run from the first to the last. */
			if (start !== null && (known.start === null || start < known.start)) known.start = start;
			if (end !== null && (known.end === null || end > known.end)) known.end = end;
			continue;
		}
		partitions.set(id, {
			unitId: key.activityLogId,
			year: key.academicYearOfferId ?? year,
			code: key.domicilePartialCode,
			description: key.domicilePartialDescription,
			factor: key.invoicePartialCode,
			period: key.partialCode,
			start,
			end,
			programCode: row.physicalTeachingActivityKey?.courseOfStudyCode ?? null,
			detailed: false,
			areaIds: [],
			unitCodes: [],
			ownUnitCodes: [],
			hosts: []
		});
	}
	return [...partitions.values()];
}

/**
 * A course's own rows come by `adId`, then by partition code; a programme's come in another
 * order.
 */
function byCourseOrder(a: WireLogisticsRow, b: WireLogisticsRow): number {
	const first = a.partitionKey?.domicilePartialCode ?? '';
	const second = b.partitionKey?.domicilePartialCode ?? '';
	return (
		(a.physicalTeachingActivityKey?.activityId ?? 0) -
			(b.physicalTeachingActivityKey?.activityId ?? 0) ||
		(first < second ? -1 : first > second ? 1 : 0)
	);
}

/**
 * The partitions of every course a programme's logistics rows list, by `adCod`: each course's
 * are what its own rows alone would give, in the same order.
 */
export function partitionsByCourse(
	rows: readonly WireLogisticsRow[],
	year: number
): Record<string, Partition[]> {
	const byCourse = new Map<string, WireLogisticsRow[]>();
	for (const row of rows) {
		const adCod = row.physicalTeachingActivityKey?.activityCode;
		if (!adCod) continue;
		const list = byCourse.get(adCod);
		if (list) list.push(row);
		else byCourse.set(adCod, [row]);
	}
	return Object.fromEntries(
		[...byCourse].map(([adCod, list]) => [
			adCod,
			partitionsFromRows(list.sort(byCourseOrder), year)
		])
	);
}

const push = <T>(list: T[], value: T | null | undefined): void => {
	if (value !== null && value !== undefined && value !== '' && !list.includes(value)) {
		list.push(value);
	}
};

/**
 * The partitions with what their units' details say: the `uGovArId`s EasyStaff codes its
 * lessons by, the units' `udCod`s, those of the course itself, and the master course when it is
 * another one. That other course is the host of a shared (mutuato) course: logistics list a
 * shared course only under its host, so its unit is known from the student's own partition and
 * its partitions only from these details, with no dates yet.
 *
 * @param details The details of each unit, by `adLogId`.
 * @param adCod The student's course.
 */
export function withUnitDetails(
	partitions: readonly Partition[],
	details: ReadonlyMap<number, readonly WireUnitDetail[]>,
	adCod: string,
	year: number
): Partition[] {
	const byId = new Map(
		partitions.map((partition) => [
			partitionId(partition.unitId, partition.code),
			{
				...partition,
				detailed: details.has(partition.unitId),
				areaIds: [...partition.areaIds],
				unitCodes: [...partition.unitCodes],
				ownUnitCodes: [...partition.ownUnitCodes],
				hosts: [...partition.hosts]
			}
		])
	);
	for (const [unitId, entries] of details) {
		for (const entry of entries) {
			const key = entry.partitionKey;
			if (key === null) continue;
			const id = partitionId(unitId, key.domicilePartialCode);
			let partition = byId.get(id);
			if (partition === undefined) {
				partition = {
					unitId,
					year: key.academicYearOfferId ?? year,
					code: key.domicilePartialCode,
					description: key.domicilePartialDescription,
					factor: key.invoicePartialCode,
					period: key.partialCode,
					start: null,
					end: null,
					programCode: null,
					detailed: true,
					areaIds: [],
					unitCodes: [],
					ownUnitCodes: [],
					hosts: []
				};
				byId.set(id, partition);
			}
			push(partition.areaIds, entry.uGovAreaId);
			for (const unit of entry.syllabusTeachingUnit) {
				const { teachingUnitCode, contextualizedTeachingActivityKey: activity } =
					unit.contextualizedTeachingUnitKey;
				push(partition.unitCodes, teachingUnitCode);
				if (activity.activityCode === adCod) push(partition.ownUnitCodes, teachingUnitCode);
				if (unit.masterFlag === 1 && activity.activityCode !== adCod) {
					push(partition.hosts, activity.activityCode);
					partition.programCode ??= activity.courseOfStudyCode;
				}
			}
		}
	}
	return [...byId.values()];
}

/**
 * The partitions with the dates and programme the host's logistics give them, for the
 * units reached through the student's own partition.
 */
export function withHostDates(
	partitions: readonly Partition[],
	hostPartitions: readonly Pick<Partition, 'unitId' | 'code' | 'start' | 'end' | 'programCode'>[]
): Partition[] {
	const dated = new Map(hostPartitions.map((row) => [partitionId(row.unitId, row.code), row]));
	return partitions.map((partition) => {
		const row = dated.get(partitionId(partition.unitId, partition.code));
		return row === undefined
			? partition
			: {
					...partition,
					start: partition.start ?? row.start,
					end: partition.end ?? row.end,
					programCode: row.programCode ?? partition.programCode
				};
	});
}

/** The units of the student's own partitions for `rowId` in `year`, by `adLogId`. */
export function ownUnitIds(
	own: readonly OwnPartition[],
	rowId: number | null,
	year: number
): number[] {
	return [
		...new Set(
			own.filter((entry) => entry.rowId === rowId && entry.year === year).map((e) => e.unitId)
		)
	];
}

/** S1, the whole year, S2, anything else: the order courses are listed in within a year. */
const PERIOD_RANKS: Readonly<Record<string, number>> = { S1: 1, A1: 2, S2: 3 };
const NO_PERIOD = 9;

/** The period a rank stands for (`S1`, `A1`, `S2`); undefined for any other, or none. */
export function rankedPeriod(rank: number): string | undefined {
	return Object.keys(PERIOD_RANKS).find((period) => PERIOD_RANKS[period] === rank);
}

/** The rank of the earliest period a course is taught in; last when it has no lessons. */
export function semesterRank(partitions: readonly Pick<Partition, 'period'>[]): number {
	return partitions.reduce(
		(best, { period }) => Math.min(best, PERIOD_RANKS[period] ?? NO_PERIOD - 1),
		NO_PERIOD
	);
}

/** The programmes whose EasyStaff timetable holds the edition's lessons. */
export function programmesOf(
	careerProgram: string | null,
	partitions: readonly Pick<Partition, 'programCode'>[]
): string[] {
	const programmes: string[] = [];
	push(programmes, careerProgram);
	for (const { programCode } of partitions) push(programmes, programCode);
	return programmes;
}

/**
 * The lecturers of the partitions `shows` accepts among a unit's details, each once and named
 * "Name Surname", in Esse3's order.
 */
export function lecturersOf(
	details: Iterable<Pick<WireUnitDetail, 'partitionKey' | 'lecturers'>>,
	shows: (partitionCode: string) => boolean
): string[] {
	const names = new Set<string>();
	for (const { partitionKey, lecturers } of details) {
		if (partitionKey === null || !shows(partitionKey.domicilePartialCode)) continue;
		for (const { name, surname } of lecturers) {
			const full = personName([name, surname].filter(Boolean).join(' '));
			if (full !== '') names.add(full);
		}
	}
	return [...names];
}
