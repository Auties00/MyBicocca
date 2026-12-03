import { describe, expect, it } from 'vitest';
import {
	chosenOptions,
	hasChoice,
	knownSplit,
	parsePartitionCode,
	partitionLabel,
	showsPartition,
	splitOptions,
	streamOf,
	validSelection,
	type SplitOption
} from './partitions.ts';

const option = (code: string, description: string | null = null, factor = 'CLA'): SplitOption => ({
	code,
	description,
	factor
});

const codes = (options: readonly SplitOption[]) => options.map(({ code }) => code);

/* Ricerca Operativa 2025/26: two streams, each with one exercise and one lab group. */
const RICERCA_OPERATIVA = [
	option('T1', 'T1 FRONTALE TURNO 1'),
	option('T2', 'T2 FRONTALE TURNO 2'),
	option('T1GEA', 'T1GEA ESER TURNO 1 GRUPPO A'),
	option('T2GEA', 'T2GEA ESER TURNO 2 GRUPPO A'),
	option('T1GLA', 'T1GLA LAB TURNO 1 GRUPPO A'),
	option('T2GLA', 'T2GLA LAB TURNO 2 GRUPPO A')
];

/* One stream, two lab groups and two exercise groups. */
const SINGLE_STREAM = [
	option('TU', 'TU FRONTALE TURNO UNICO'),
	option('TUGLA', 'TUGLA LAB TURNO UNICO GRUPPO A'),
	option('TUGLB', 'TUGLB LAB TURNO UNICO GRUPPO B'),
	option('TUGEA', 'TUGEA ESER TURNO UNICO GRUPPO A')
];

describe('parsePartitionCode', () => {
	it('reads group partitions: stream, kind and letter', () => {
		expect(parsePartitionCode('T1GEA')).toEqual({
			type: 'group',
			stream: 'T1',
			kind: 'E',
			letter: 'A'
		});
		expect(parsePartitionCode('TUGLB')).toEqual({
			type: 'group',
			stream: 'TU',
			kind: 'L',
			letter: 'B'
		});
		expect(parsePartitionCode('TUGCA')).toMatchObject({ stream: 'TU', kind: 'C' });
		expect(parsePartitionCode('BER_T5GEA')).toMatchObject({ stream: 'BER_T5', kind: 'E' });
	});

	it('takes everything else as a lecture stream', () => {
		for (const code of ['T1', 'TU', 'N0', 'A-L', 'M-Z', 'BER_T5', 'TUDID1', 'T1A', 'TUGTAA']) {
			expect(parsePartitionCode(code)).toEqual({ type: 'stream' });
		}
		expect(streamOf('T1GEA')).toBe('T1');
		expect(streamOf('A-L')).toBe('A-L');
	});
});

describe('partitionLabel', () => {
	it('labels a partition from its description', () => {
		expect(partitionLabel(option('T1', 'T1 FRONTALE TURNO 1'))).toEqual({
			type: 'turno',
			number: '1',
			group: null
		});
		expect(partitionLabel(option('A-L', 'Cognomi A-L', 'A1'))).toEqual({
			type: 'surnames',
			range: 'A-L'
		});
		expect(partitionLabel(option('BER_T5', 'BERGAMO--T5'))).toEqual({
			type: 'site',
			name: 'Bergamo'
		});
		expect(partitionLabel(option('CAR_T6', 'CARATE BRIANZA--T6'))).toEqual({
			type: 'site',
			name: 'Carate Brianza'
		});
		expect(partitionLabel(option('T1GEA', 'T1GEA ESER TURNO 1 GRUPPO A'))).toEqual({
			type: 'group',
			kind: 'exercise',
			letter: 'A'
		});
		expect(partitionLabel(option('TUGLB', 'TUGLB LAB TURNO UNICO GRUPPO B'))).toEqual({
			type: 'group',
			kind: 'lab',
			letter: 'B'
		});
		expect(partitionLabel(option('TUGCA', 'TUGCA'))).toMatchObject({ kind: 'field', letter: 'A' });
		expect(partitionLabel(option('TUGTA', 'TUGTA'))).toMatchObject({ kind: 'other', letter: 'A' });
	});

	it('knows the course that is not split and the single stream', () => {
		expect(partitionLabel(option('N0', 'Nessun partizionamento', 'N0'))).toEqual({ type: 'none' });
		expect(partitionLabel(option('TU', 'TU FRONTALE TURNO UNICO'))).toEqual({ type: 'single' });
	});

	it('reads the alphabetical split and the turno from the code when Esse3 describes neither', () => {
		expect(partitionLabel(option('M-Z', 'M-Z', 'A1'))).toEqual({ type: 'surnames', range: 'M-Z' });
		expect(partitionLabel(option('T2', 'T2'))).toEqual({ type: 'turno', number: '2', group: null });
		expect(partitionLabel(option('T2A', 'T2A FRONTALE TURNO 2 GRUPPO A'))).toEqual({
			type: 'turno',
			number: '2',
			group: 'A'
		});
	});

	it('words any other description without its code, and falls back to the code', () => {
		expect(partitionLabel(option('TUDID1', 'TUDID1 TURNO DIDATTICO GRUPPO 1'))).toEqual({
			type: 'text',
			text: 'Turno didattico gruppo 1'
		});
		expect(partitionLabel(option('XYZ', null))).toEqual({ type: 'text', text: 'XYZ' });
		expect(partitionLabel(option('XYZ', 'XYZ'))).toEqual({ type: 'text', text: 'XYZ' });
	});
});

describe('splitOptions', () => {
	it('offers nothing for a course that is not split', () => {
		const single = [option('N0', 'Nessun partizionamento', 'N0')];
		expect(splitOptions(single)).toEqual({ streams: [], exerciseGroups: [], labGroups: [] });
		expect(hasChoice(single)).toBe(false);
		expect(hasChoice([option('TU'), option('TUGLA')])).toBe(false);
	});

	it('offers the stream of a course with several, then only the groups with a choice', () => {
		expect(codes(splitOptions(RICERCA_OPERATIVA).streams)).toEqual(['T1', 'T2']);
		expect(hasChoice(RICERCA_OPERATIVA)).toBe(true);
		/* One exercise and one lab group per stream: nothing more to choose. */
		const chosen = splitOptions(RICERCA_OPERATIVA, { stream: 'T1' });
		expect(chosen.exerciseGroups).toEqual([]);
		expect(chosen.labGroups).toEqual([]);
	});

	it("offers the chosen stream's groups when it has two or more", () => {
		const course = [...RICERCA_OPERATIVA, option('T1GEB', 'T1GEB ESER TURNO 1 GRUPPO B')];
		expect(splitOptions(course).exerciseGroups).toEqual([]);
		expect(codes(splitOptions(course, { stream: 'T1' }).exerciseGroups)).toEqual([
			'T1GEA',
			'T1GEB'
		]);
		expect(splitOptions(course, { stream: 'T2' }).exerciseGroups).toEqual([]);
	});

	it('offers the groups of a single stream, each kind when it has two or more', () => {
		const offered = splitOptions(SINGLE_STREAM);
		expect(offered.streams).toEqual([]);
		expect(codes(offered.labGroups)).toEqual(['TUGLA', 'TUGLB']);
		expect(offered.exerciseGroups).toEqual([]);
		expect(hasChoice(SINGLE_STREAM)).toBe(true);
	});

	it('offers the alphabetical and the hospital-site splits as streams', () => {
		expect(
			codes(
				splitOptions([option('A-L', 'Cognomi A-L', 'A1'), option('M-Z', 'Cognomi M-Z', 'A1')])
					.streams
			)
		).toEqual(['A-L', 'M-Z']);
		expect(
			codes(splitOptions([option('BER_T5', 'BERGAMO--T5'), option('MON_T1', 'MONZA--T1')]).streams)
		).toEqual(['BER_T5', 'MON_T1']);
	});

	it('lists a partition once, whichever units and semesters repeat it', () => {
		expect(codes(splitOptions([...RICERCA_OPERATIVA, ...RICERCA_OPERATIVA]).streams)).toEqual([
			'T1',
			'T2'
		]);
	});
});

describe('validSelection', () => {
	it('drops what the edition does not offer, and the groups of another stream', () => {
		const course = [...RICERCA_OPERATIVA, option('T1GEB'), option('T2GEB')];
		expect(validSelection(course, { stream: 'T1', exerciseGroup: 'T1GEB' })).toEqual({
			stream: 'T1',
			exerciseGroup: 'T1GEB'
		});
		expect(validSelection(course, { stream: 'T2', exerciseGroup: 'T1GEB' })).toEqual({
			stream: 'T2'
		});
		expect(validSelection(course, { stream: 'A-L' })).toEqual({});
		expect(validSelection(SINGLE_STREAM, { stream: 'T1', labGroup: 'TUGLB' })).toEqual({
			labGroup: 'TUGLB'
		});
	});

	it('names the chosen partitions in order: stream, exercises, lab', () => {
		const course = [...RICERCA_OPERATIVA, option('T1GEB'), option('T1GLB')];
		expect(
			codes(chosenOptions(course, { labGroup: 'T1GLB', stream: 'T1', exerciseGroup: 'T1GEA' }))
		).toEqual(['T1', 'T1GEA', 'T1GLB']);
		expect(chosenOptions(course, {})).toEqual([]);
	});
});

describe('knownSplit', () => {
	it('preselects the partition Esse3 names, when it is one of the choices', () => {
		expect(knownSplit(RICERCA_OPERATIVA, ['T2'])).toEqual({ stream: 'T2' });
		expect(knownSplit(SINGLE_STREAM, ['TUGLB'])).toEqual({ labGroup: 'TUGLB' });
	});

	it('chooses nothing for a split course Esse3 says nothing of, nor for N0', () => {
		expect(knownSplit(RICERCA_OPERATIVA, [])).toEqual({});
		expect(knownSplit([option('N0')], ['N0'])).toEqual({});
	});
});

describe('showsPartition', () => {
	const all = codes(RICERCA_OPERATIVA);

	it('shows every partition while no split is chosen', () => {
		for (const code of all) expect(showsPartition(code, {}, all)).toBe(true);
	});

	it("keeps the chosen stream's lectures and groups, and N0 and TU always", () => {
		const chosen = { stream: 'T1' };
		expect(all.filter((code) => showsPartition(code, chosen, all))).toEqual([
			'T1',
			'T1GEA',
			'T1GLA'
		]);
		const mixed = ['N0', 'TU', 'TUGLA', 'T1', 'T2'];
		expect(mixed.filter((code) => showsPartition(code, chosen, mixed))).toEqual([
			'N0',
			'TU',
			'TUGLA',
			'T1'
		]);
	});

	it('keeps only the chosen group of its kind', () => {
		const single = codes(SINGLE_STREAM);
		expect(single.filter((code) => showsPartition(code, { labGroup: 'TUGLB' }, single))).toEqual([
			'TU',
			'TUGLB',
			'TUGEA'
		]);
		const course = [...all, 'T1GEB'];
		expect(
			course.filter((code) =>
				showsPartition(code, { stream: 'T1', exerciseGroup: 'T1GEB' }, course)
			)
		).toEqual(['T1', 'T1GLA', 'T1GEB']);
	});

	it('hides nothing for a code the edition shown does not have', () => {
		const alphabetical = ['A-L', 'M-Z'];
		expect(
			alphabetical.filter((code) => showsPartition(code, { stream: 'T1' }, alphabetical))
		).toEqual(alphabetical);
		expect(showsPartition('TUGLA', { labGroup: 'T1GLB' }, ['TU', 'TUGLA', 'TUGLB'])).toBe(true);
	});
});
