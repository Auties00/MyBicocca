import type { Partition, SplitSelection } from './model.ts';

/** `T1GEA`: stream `T1`, kind `E` (exercises), group `A`; a trailing number is ignored. */
const GROUP = /^(?<stream>.+?)G(?<kind>[A-Z])(?<letter>[A-Z])\d*$/;

/** A course not split (`N0`) and the single stream (`TU`): never a choice, always shown. */
const WHOLE = new Set(['N0', 'TU']);

/** What a `domPartCod` is: a group of a lecture stream, or a lecture stream. */
export type PartitionCode =
	| {
			type: 'group';
			/** The lecture stream the group belongs to: `T1`, `TU`, `BER_T5`. */
			stream: string;
			/** `E` exercises, `L` lab, `C` field work; any other letter is a generic group. */
			kind: string;
			letter: string;
	  }
	| { type: 'stream' };

/** Group partitions match {@link GROUP}; everything else is a lecture stream. */
export function parsePartitionCode(code: string): PartitionCode {
	const groups = GROUP.exec(code)?.groups;
	return groups
		? { type: 'group', stream: groups.stream, kind: groups.kind, letter: groups.letter }
		: { type: 'stream' };
}

/** The lecture stream a partition belongs to: its own code, or its group's stream. */
export function streamOf(code: string): string {
	const parsed = parsePartitionCode(code);
	return parsed.type === 'group' ? parsed.stream : code;
}

/** Whether the code is `N0` or `TU`: lessons everybody of the course follows. */
export function isWholeCourse(code: string): boolean {
	return WHOLE.has(code);
}

/**
 * How a partition reads, before it is worded in the app's language:
 * "T1 FRONTALE TURNO 1" is turno 1, "BERGAMO--T5" the Bergamo site, `T1GEA` exercise group A.
 */
export type PartitionLabel =
	| { type: 'turno'; number: string; group: string | null }
	| { type: 'single' }
	| { type: 'none' }
	| { type: 'surnames'; range: string }
	| { type: 'site'; name: string }
	| { type: 'group'; kind: 'exercise' | 'lab' | 'field' | 'other'; letter: string }
	| { type: 'text'; text: string };

const GROUP_KINDS: Readonly<Record<string, 'exercise' | 'lab' | 'field'>> = {
	E: 'exercise',
	L: 'lab',
	C: 'field'
};

const titled = (text: string): string =>
	text
		.toLocaleLowerCase('it-IT')
		.replace(/(^|[\s'’-])(\p{L})/gu, (_, lead: string, letter: string) => {
			return lead + letter.toLocaleUpperCase('it-IT');
		});

/** The label of a partition from its code, `domPartDes` and `fatPartCod`; the code as a last resort. */
export function partitionLabel(
	partition: Pick<Partition, 'code' | 'description'> & { factor?: string }
): PartitionLabel {
	const { code } = partition;
	const description = partition.description?.trim() ?? '';
	const parsed = parsePartitionCode(code);
	if (parsed.type === 'group') {
		return { type: 'group', kind: GROUP_KINDS[parsed.kind] ?? 'other', letter: parsed.letter };
	}
	if (code === 'N0') return { type: 'none' };
	if (code === 'TU') return { type: 'single' };
	const surnames = /^cognomi\s+(.+)$/i.exec(description);
	if (surnames) return { type: 'surnames', range: surnames[1].trim() };
	if (partition.factor === 'A1' && /^\p{L}+-\p{L}+$/u.test(code)) {
		return { type: 'surnames', range: code };
	}
	const site = /^(.+?)--/.exec(description);
	if (site) return { type: 'site', name: titled(site[1].trim()) };
	const turno = /\bTURNO (\d+)(?: GRUPPO ([A-Z0-9]+))?/.exec(description.toUpperCase());
	if (turno) return { type: 'turno', number: turno[1], group: turno[2] ?? null };
	const plain = /^T(\d+)$/.exec(code);
	if (plain) return { type: 'turno', number: plain[1], group: null };
	/* Any other wording, without the code it opens with: "TUDID1 TURNO DIDATTICO GRUPPO 1". */
	const rest = description.startsWith(code) ? description.slice(code.length).trim() : description;
	if (rest !== '' && rest !== code) {
		const lower = rest === rest.toLocaleUpperCase('it-IT') ? rest.toLocaleLowerCase('it-IT') : rest;
		return { type: 'text', text: lower.charAt(0).toLocaleUpperCase('it-IT') + lower.slice(1) };
	}
	return { type: 'text', text: code };
}

/** A partition as the split picker offers it. */
export type SplitOption = Pick<Partition, 'code' | 'description' | 'factor'>;

/**
 * The choices a course's split offers: each list holds something only when there is a
 * choice to make, that is two or more options.
 */
export interface SplitOptions {
	streams: SplitOption[];
	exerciseGroups: SplitOption[];
	labGroups: SplitOption[];
}

/** Each partition once, by code: several units and semesters of a course repeat them. */
export function distinctOptions(partitions: readonly SplitOption[]): SplitOption[] {
	const byCode = new Map<string, SplitOption>();
	for (const { code, description, factor } of partitions) {
		if (!byCode.has(code)) byCode.set(code, { code, description, factor });
	}
	return [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code, 'en'));
}

const choice = (options: SplitOption[]): SplitOption[] => (options.length >= 2 ? options : []);

/** The lecture streams to choose among: two or more that aren't `N0` or `TU`. */
function streamChoices(partitions: readonly SplitOption[]): SplitOption[] {
	return choice(
		distinctOptions(partitions).filter(
			({ code }) => parsePartitionCode(code).type === 'stream' && !isWholeCourse(code)
		)
	);
}

/**
 * What the student can choose in an edition, given the stream already chosen: the stream when
 * the course has several, and the exercise and lab group of the chosen stream when it has
 * several of that kind. Groups of the whole course (`TUGLA`) are offered whatever the stream.
 */
export function splitOptions(
	partitions: readonly SplitOption[],
	selection: SplitSelection = {}
): SplitOptions {
	const all = distinctOptions(partitions);
	const streams = streamChoices(all);
	const chosen = streams.some(({ code }) => code === selection.stream)
		? selection.stream
		: undefined;
	const groups = (kind: string) =>
		choice(
			all.filter(({ code }) => {
				const parsed = parsePartitionCode(code);
				if (parsed.type !== 'group' || parsed.kind !== kind) return false;
				return streams.length === 0 || isWholeCourse(parsed.stream) || parsed.stream === chosen;
			})
		);
	return { streams, exerciseGroups: groups('E'), labGroups: groups('L') };
}

/** Whether the split of an edition leaves anything to choose. */
export function hasChoice(partitions: readonly SplitOption[]): boolean {
	const all = distinctOptions(partitions);
	const streams = streamChoices(all);
	if (streams.length > 0) return true;
	const { exerciseGroups, labGroups } = splitOptions(all);
	return exerciseGroups.length > 0 || labGroups.length > 0;
}

/**
 * The selection with only what the edition still offers: a group of another stream, or a code
 * the edition doesn't have, is dropped.
 */
export function validSelection(
	partitions: readonly SplitOption[],
	selection: SplitSelection
): SplitSelection {
	const { streams } = splitOptions(partitions);
	const stream = streams.some(({ code }) => code === selection.stream)
		? selection.stream
		: undefined;
	const { exerciseGroups, labGroups } = splitOptions(partitions, { stream });
	const kept = (options: SplitOption[], code: string | undefined) =>
		options.some((option) => option.code === code) ? code : undefined;
	const exerciseGroup = kept(exerciseGroups, selection.exerciseGroup);
	const labGroup = kept(labGroups, selection.labGroup);
	return {
		...(stream === undefined ? {} : { stream }),
		...(exerciseGroup === undefined ? {} : { exerciseGroup }),
		...(labGroup === undefined ? {} : { labGroup })
	};
}

/** The chosen partitions, in the order the row names them: stream, exercises, lab. */
export function chosenOptions(
	partitions: readonly SplitOption[],
	selection: SplitSelection
): SplitOption[] {
	const valid = validSelection(partitions, selection);
	const all = distinctOptions(partitions);
	return [valid.stream, valid.exerciseGroup, valid.labGroup].flatMap(
		(code) => all.find((option) => option.code === code) ?? []
	);
}

/**
 * The split Esse3 itself names for the student: the partitions of their transcript that
 * are among the edition's choices. Empty for split courses, as Esse3 rarely knows.
 */
export function knownSplit(
	partitions: readonly SplitOption[],
	ownCodes: readonly string[]
): SplitSelection {
	const own = new Set(ownCodes);
	const { streams } = splitOptions(partitions);
	const stream = streams.find(({ code }) => own.has(code))?.code;
	const { exerciseGroups, labGroups } = splitOptions(partitions, { stream });
	return validSelection(partitions, {
		stream,
		exerciseGroup: exerciseGroups.find(({ code }) => own.has(code))?.code,
		labGroup: labGroups.find(({ code }) => own.has(code))?.code
	});
}

/**
 * Whether the lessons of the partition `code` show under `selection`: its stream is the
 * chosen one (or `N0`/`TU`), and a group is the chosen group of its kind. A chosen code the
 * edition doesn't have filters nothing, so a selection made on another edition never hides a
 * whole course.
 *
 * @param codes Every partition code of the edition shown.
 */
export function showsPartition(
	code: string,
	selection: SplitSelection,
	codes: readonly string[]
): boolean {
	const parsed = parsePartitionCode(code);
	const stream = parsed.type === 'group' ? parsed.stream : code;
	const { stream: chosenStream } = selection;
	if (
		chosenStream !== undefined &&
		!isWholeCourse(stream) &&
		stream !== chosenStream &&
		codes.some((other) => streamOf(other) === chosenStream)
	) {
		return false;
	}
	if (parsed.type !== 'group') return true;
	const chosenGroup =
		parsed.kind === 'E'
			? selection.exerciseGroup
			: parsed.kind === 'L'
				? selection.labGroup
				: undefined;
	if (chosenGroup === undefined || !codes.includes(chosenGroup)) return true;
	return code === chosenGroup;
}
