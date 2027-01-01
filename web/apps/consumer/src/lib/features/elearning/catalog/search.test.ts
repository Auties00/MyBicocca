import type {
	MoodleWebCatalog,
	MoodleWebCatalogCategory,
	MoodleWebCatalogCourse
} from '@mybicocca/data-api/elearning';
import { describe, expect, it } from 'vitest';
import { buildCatalogIndex, catalogLevel, catalogRoot, nodeKey } from './index.ts';
import type { CatalogCourseHit, CatalogHit } from './model.ts';
import { MOST_HITS, searchCatalog } from './search.ts';

const SITE = 'https://elearning.unimib.it';
let nextCourse = 1;
let nextCategory = 100;

function category(
	name: string,
	categories: MoodleWebCatalogCategory[] = [],
	courses: MoodleWebCatalogCourse[] = [],
	url = `course/index.php?categoryid=${nextCategory++}`
): MoodleWebCatalogCategory {
	return { name, url: `${SITE}/${url}`, categories, courses };
}

function course(name: string, code = `CDS-X${nextCourse}-DOC`): MoodleWebCatalogCourse {
	const id = nextCourse++;
	return { id, name, code, url: `${SITE}/course/view.php?id=${id}` };
}

const algorithms = course('Algoritmi e Strutture Dati', '2627-2-E3101Q106');
const databases = course('Basi di Dati', '2627-2-E3101Q107');
const oldDatabases = course('Basi di Dati', '2526-2-E3101Q107');
const olderDatabases = course('Basi di Dati', '2425-2-E3101Q107');
const maths = course('Matematica Generale', '2627-1-E1807M001');
// The programme changed code: last year's edition carries another one.
const oldMaths = course('Matematica Generale', '2526-1-E1802M034');
const statistics = course('Statistica', '2627-1-E1805M010');
const marketing = course(
	'CCD di CdL Marketing, Comunicazione Aziendale e Mercati Globali - Laboratori Tematici Multimediali Integrati'
);

const catalog: MoodleWebCatalog = {
	fetchedAt: '2026-10-26T00:59:54Z',
	areas: [
		{
			name: 'Didattica online',
			categories: [
				category(
					'Area Economico-Statistica',
					[
						category('Economia [E1805M]', [
							category('Insegnamenti', [
								category('A.A. 2026-2027', [category('1° anno', [], [maths, statistics])]),
								category('A.A. 2025-2026', [category('1° anno', [], [oldMaths])])
							])
						]),
						category('Marketing', [], [marketing, course('Igene ambientale')]),
						category('Tutorato')
					],
					[],
					'area-economicostatistica'
				),
				category(
					'Area di Scienze',
					[
						category(
							'Informatica [E3101Q]',
							[
								category('Insegnamenti', [
									category(
										'A.A. 2026-2027',
										[
											category(
												'2° anno',
												[],
												[algorithms, databases],
												'course/index.php?categoryid=11'
											)
										],
										[],
										'course/index.php?categoryid=14'
									),
									category('A.A. 2025-2026', [category('2° anno', [], [oldDatabases])]),
									category('A.A. 2024-2025', [category('2° anno', [], [olderDatabases])])
								])
							],
							[],
							'course/index.php?categoryid=10'
						),
						category('Strutture dati avanzate', [], [course('Grafi')])
					],
					[],
					'area-scienze'
				)
			]
		},
		{
			name: 'Post-Laurea',
			categories: [
				category('Scuole di Specializzazione', [], [course('Igiene')], 'scuole-specializzazione'),
				// An empty cross-listing of a category that lives elsewhere.
				category('Informatica [E3101Q]', [], [], 'course/index.php?categoryid=10')
			]
		}
	]
};

const index = buildCatalogIndex(catalog);

/** Each hit by its name, courses with a bullet. */
const names = (hits: readonly CatalogHit[]) =>
	hits.map((hit) => (hit.kind === 'course' ? `· ${hit.course.name}` : hit.name));

const search = (query: string, scope: string | null = null) =>
	searchCatalog(index, query, scope).hits;
const courses = (hits: readonly CatalogHit[]) =>
	hits.filter((hit): hit is CatalogCourseHit => hit.kind === 'course');

describe('catalog index', () => {
	it('keys categories by Moodle id, areas by their page', () => {
		expect(nodeKey(`${SITE}/course/index.php?categoryid=12510`)).toBe('12510');
		expect(nodeKey(`${SITE}/area-giuridica`)).toBe('area-giuridica');
		expect(nodeKey(`${SITE}/bicoccaacademy/`)).toBe('bicoccaacademy');
		expect(nodeKey(null)).toBeNull();
	});

	it('lists the areas with their course totals', () => {
		const root = catalogRoot(index);
		expect(root.sections.map((s) => s.areas.map((a) => [a.key, a.courses]))).toEqual([
			[
				['area-economicostatistica', 5],
				['area-scienze', 5]
			],
			[
				['scuole-specializzazione', 1],
				['10', 4]
			]
		]);
	});

	it('opens a level with its breadcrumb and siblings', () => {
		const level = catalogLevel(index, '11');
		expect(level?.ancestors.map((a) => a.name)).toEqual([
			'Area di Scienze',
			'Informatica [E3101Q]',
			'Insegnamenti',
			'A.A. 2026-2027'
		]);
		expect(level?.area.key).toBe('area-scienze');
		expect(level?.courses.map((c) => c.id)).toEqual([algorithms.id, databases.id]);
		expect(catalogLevel(index, '999')).toBeUndefined();
	});

	/* Folding the 22,000 courses takes most of the time and memory: only a search may ask for it. */
	it('holds no more of a course than its page shows until a search asks', () => {
		for (const course of buildCatalogIndex(catalog).courses)
			expect(Object.keys(course).sort()).toEqual(['code', 'id', 'name', 'order', 'parent']);
	});

	it('follows an empty cross-listing to the category that holds its contents', () => {
		const level = catalogLevel(index, '10');
		expect(level?.ancestors.map((a) => a.name)).toEqual(['Area di Scienze']);
		expect(level?.categories.map((c) => c.name)).toEqual(['Insegnamenti']);
	});

	it('dates courses by their code, else by their academic-year category', () => {
		const year = (id: number) => index.courses.find((c) => c.id === id)?.year;
		expect(year(oldDatabases.id)).toBe(2025);
		expect(year(marketing.id)).toBeNull();
	});
});

describe('searchCatalog', () => {
	it('answers one row per course, with its programme, its part of it and its area', () => {
		const [hit, ...others] = search('algoritmi');
		expect(others).toEqual([]);
		expect(hit).toMatchObject({
			kind: 'course',
			course: { id: algorithms.id },
			year: 2026,
			nameRanges: [[0, 9]],
			area: 'area-scienze',
			programme: { key: '10', name: 'Informatica' },
			part: '2° anno'
		});
	});

	it('names the category above a course that no programme holds', () => {
		expect(search('grafi')[0]).toMatchObject({
			programme: { name: 'Strutture dati avanzate' },
			part: null
		});
		// The area alone: the row's colour and the filters say it.
		expect(search('igiene')[0]).toMatchObject({ programme: null, part: null });
	});

	it('takes the category above an edition whose name is no academic year', () => {
		const academy = buildCatalogIndex({
			fetchedAt: '',
			areas: [
				{
					name: 'Post-Laurea',
					categories: [
						category('Academy', [
							category('Master', [
								category('Data Analysis', [
									category('Second Edition - April 2023 - March 2024', [], [course('Practice')])
								])
							]),
							category('Dottorato', [
								category('Computer Science', [
									category('2023-2024', [category('Curricular', [], [course('Geometry')])])
								])
							])
						])
					]
				}
			]
		});
		expect(searchCatalog(academy, 'practice', null).hits[0]).toMatchObject({
			programme: { name: 'Data Analysis' },
			part: 'Second Edition - April 2023 - March 2024'
		});
		expect(searchCatalog(academy, 'geometry', null).hits[0]).toMatchObject({
			programme: { name: 'Computer Science' },
			part: 'Curricular',
			year: 2023
		});
	});

	it('answers a category with the way to it and its courses', () => {
		expect(search('informatica')).toEqual([
			{
				kind: 'category',
				key: '10',
				name: 'Informatica [E3101Q]',
				nameRanges: [[0, 11]],
				area: 'area-scienze',
				trail: ['Area di Scienze'],
				courses: 4
			}
		]);
	});

	it('shows the editions of a teaching as one hit, the newest standing for the others', () => {
		const result = searchCatalog(index, 'basi di dati', null);
		expect(result.total).toBe(1);
		const [hit] = courses(result.hits);
		expect(hit.course.id).toBe(databases.id);
		expect(hit.editions.map((e) => [e.course.id, e.year])).toEqual([
			[oldDatabases.id, 2025],
			[olderDatabases.id, 2024]
		]);
	});

	it('joins editions by name within a programme when the code changed', () => {
		const [hit] = courses(search('matematica'));
		expect(hit.course.id).toBe(maths.id);
		expect(hit.editions.map((e) => e.course.id)).toEqual([oldMaths.id]);
	});

	it('matches codes only as written', () => {
		expect(names(courses(search('E3101Q10')))).toEqual([
			'· Algoritmi e Strutture Dati',
			'· Basi di Dati'
		]);
		// One digit off is another course, not a typo.
		expect(names(search('E3101Q107'))).toEqual(['· Basi di Dati']);
		expect(search('E3101Q107')[0]).toMatchObject({ codeRanges: [[7, 16]], nameRanges: [] });
	});

	it('drops loose matches when close ones exist', () => {
		// "Igene ambientale" is an abbreviation of "igiene": shown only when nothing matches better.
		expect(names(search('igiene'))).toEqual(['· Igiene']);
		expect(names(search('igiene', 'area-economicostatistica'))).toEqual(['· Igene ambientale']);
	});

	it('shows letters scattered across a title only when nothing else matches', () => {
		expect(names(search('algortmi'))).toEqual(['· Algoritmi e Strutture Dati']);
		expect(names(search('algortmi', 'area-economicostatistica'))).toEqual([
			'· CCD di CdL Marketing, Comunicazione Aziendale e Mercati Globali - Laboratori Tematici Multimediali Integrati'
		]);
	});

	const flat = (children: MoodleWebCatalogCategory[], own: MoodleWebCatalogCourse[] = []) =>
		buildCatalogIndex({
			fetchedAt: '',
			areas: [{ name: 'Didattica online', categories: [category('Area', children, own, 'area')] }]
		});

	it('ranks a title that starts with it first, then a word that does, a category before a course', () => {
		const ranked = flat([
			category('Bioinformatica'),
			category('Corsi', [], [course('Laboratorio di Informatica')]),
			category('Corsi avanzati', [], [course('Informatica Generale')]),
			category('Informatica e Società')
		]);
		expect(names(searchCatalog(ranked, 'informatica', null).hits)).toEqual([
			'Informatica e Società',
			'· Informatica Generale',
			'· Laboratorio di Informatica',
			'Bioinformatica'
		]);
	});

	it('puts a word that only holds the query after every word that starts with it', () => {
		const ranked = flat(
			[],
			[
				course('Theoretical Physics'),
				course('Theoretical Reti'),
				course('Laboratorio di Reti'),
				course('Reti di Calcolatori')
			]
		);
		const { hits } = searchCatalog(ranked, 'reti', null);
		expect(names(hits)).toEqual([
			'· Reti di Calcolatori',
			'· Theoretical Reti',
			'· Laboratorio di Reti',
			'· Theoretical Physics'
		]);
		// And lights the word that starts with it.
		expect(hits[1].nameRanges).toEqual([[12, 16]]);
	});

	it('puts the newest edition first between equally good hits', () => {
		const ranked = flat(
			[],
			[course('Fisica 1', '2223-1-E3001Q001'), course('Fisica 2', '2627-1-E3001Q002')]
		);
		expect(names(searchCatalog(ranked, 'fisica', null).hits)).toEqual(['· Fisica 2', '· Fisica 1']);
	});

	it('searches only below the level it is scoped to, and counts the areas everywhere', () => {
		const result = searchCatalog(index, 'dati', '10');
		expect(result.scope).toBe('10');
		expect(names(result.hits)).toEqual(['· Algoritmi e Strutture Dati', '· Basi di Dati']);
		expect(result.total).toBe(2);
		expect(result.areas).toEqual([{ key: 'area-scienze', name: 'Area di Scienze', count: 3 }]);
		expect(result.everywhere).toBe(3);
		const none = searchCatalog(index, 'igiene', '10');
		expect(none.hits).toEqual([]);
		expect(none.areas.map((area) => area.key)).toEqual(['scuole-specializzazione']);
	});

	it('answers an unknown level as unknown, without searching elsewhere', () => {
		expect(searchCatalog(index, 'dati', 'gone')).toMatchObject({
			scope: 'gone',
			unknownScope: true,
			hits: [],
			total: 0
		});
		expect(searchCatalog(index, 'dati', '10').unknownScope).toBe(false);
	});

	it('finds nothing for an empty query', () => {
		expect(searchCatalog(index, '   ', null)).toMatchObject({ hits: [], total: 0, areas: [] });
	});

	it('answers with the best of a broad query, and says how many there are', () => {
		const wide = flat(
			[],
			Array.from({ length: MOST_HITS + 5 }, (_, i) => course(`Chimica ${i}`))
		);
		const result = searchCatalog(wide, 'chimica', 'area');
		expect(result.hits).toHaveLength(MOST_HITS);
		expect(result.total).toBe(MOST_HITS + 5);
	});
});
