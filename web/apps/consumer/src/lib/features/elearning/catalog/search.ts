import { QueryMatcher, Tier, type FoldedText, type Match } from '../search/matcher.ts';
import { pathTo, placeOf, resolveKey, type CatalogIndex } from './index.ts';
import type {
	CatalogCategoryHit,
	CatalogCourseHit,
	CatalogEdition,
	CatalogSearchResult
} from './model.ts';

/** The most hits a search answers with: past them a better word helps more than a longer list. */
export const MOST_HITS = 90;

/** A subsequence lit in more pieces than this is letters picked across a title, not an abbreviation. */
const SCATTERED_PIECES = 3;

const NO_HIT = Number.MAX_SAFE_INTEGER;

/** The rank's span of one band: tier, place and kind fit below it. */
const BAND = 64;

/**
 * How good a hit is, lower first. Hits fall in bands: a substring, word prefixes or initials; then
 * abbreviations and typos; then letters scattered across a title. Only the best band present is
 * shown, so a few close matches never drown in loose ones. Within a band the matcher's tier
 * orders, but for a word that only holds the query ("Theoretical" for "reti"): it comes after every
 * word that starts with it. Then where the match starts (the title's start, a word's); then a
 * category comes before a course: it gathers courses.
 */
function rankOf(match: Match, text: FoldedText, course: boolean): number {
	const band =
		match.tier <= Tier.acronym
			? 0
			: match.tier === Tier.subsequence && match.ranges.length > SCATTERED_PIECES
				? 2
				: 1;
	const start = match.ranges[0]?.[0] ?? 0;
	const place = start === 0 ? 0 : text.tokens.some((token) => token.start === start) ? 1 : 2;
	const tier = match.tier === Tier.substring && place === 2 ? Tier.acronym : match.tier;
	return band * BAND + tier * 8 + place * 2 + (course ? 1 : 0);
}

const bandOf = (rank: number) => Math.floor(rank / BAND);

interface CategoryHit {
	kind: 'category';
	at: number;
	match: Match;
	rank: number;
}

interface CourseHit {
	kind: 'course';
	at: number;
	name: Match | null;
	code: Match | null;
	rank: number;
	editions: CatalogEdition[];
}

/**
 * Editions of one teaching among the hits join in one: the newest stands for them and lists the
 * others. Editions share their activity code, or their name under the same programme, whose code
 * may change from a year to the next.
 */
function mergeEditions(index: CatalogIndex, hits: CourseHit[]): CourseHit[] {
	const parent = hits.map((_, i) => i);
	const find = (i: number): number => {
		while (parent[i] !== i) i = parent[i] = parent[parent[i]];
		return i;
	};
	const join = (a: number, b: number) => {
		parent[find(a)] = find(b);
	};
	const byCode = new Map<string, number>();
	const byName = new Map<string, number[]>();
	hits.forEach((hit, i) => {
		const course = index.courses[hit.at];
		if (course.codeKey !== null) {
			const first = byCode.get(course.codeKey);
			if (first === undefined) byCode.set(course.codeKey, i);
			else join(i, first);
		}
		if (course.nameKey !== null) {
			const bucket = byName.get(course.nameKey) ?? [];
			// One name twice in a year is two teachings (two years of study), not two editions.
			for (const j of bucket) if (index.courses[hits[j].at].year !== course.year) join(i, j);
			bucket.push(i);
			byName.set(course.nameKey, bucket);
		}
	});
	const groups = Map.groupBy(hits.keys(), find);
	const newestFirst = (a: number, b: number) => {
		const x = index.courses[hits[a].at];
		const y = index.courses[hits[b].at];
		return (y.year ?? -1) - (x.year ?? -1) || x.order - y.order;
	};
	return [...groups.values()].map((members) => {
		const [newest, ...others] = members.toSorted(newestFirst);
		return {
			...hits[newest],
			rank: Math.min(...members.map((i) => hits[i].rank)),
			editions: others.map((i) => {
				const { id, name, code, year } = index.courses[hits[i].at];
				return { course: { id, name, code }, year };
			})
		};
	});
}

/**
 * The catalog searched with the five-tier matcher (substring, word prefixes, acronym,
 * abbreviation, typos), at the root across every area, inside a level only below it. Course codes
 * match only as written (a substring or a prefix): a code one digit off is another course.
 *
 * The answer is a flat list of the best band of matches, strongest first; between equals the newest
 * edition comes first, then the catalog's order. The editions of a teaching are one hit. The areas
 * are always counted over the whole catalog, so a list that shows one still says what the others hold.
 */
export function searchCatalog(
	index: CatalogIndex,
	query: string,
	scope: string | null
): CatalogSearchResult {
	const matcher = new QueryMatcher(query);
	const at = scope === null ? undefined : resolveKey(index, scope);
	const result: CatalogSearchResult = {
		query,
		scope,
		unknownScope: scope !== null && at === undefined,
		hits: [],
		total: 0,
		everywhere: 0,
		areas: []
	};
	if (matcher.isEmpty || result.unknownScope) return result;

	const found: Found = { categories: [], courses: [] };
	const below: Found = { categories: [], courses: [] };
	const visit = (node: number, inside: boolean) => {
		const { folded, target, courses, children } = index.nodes[node];
		// An empty cross-listing is the category it leads to, which is a hit of its own.
		const match = target === node ? matcher.matchFolded(folded) : null;
		if (match) {
			const hit: CategoryHit = {
				kind: 'category',
				at: node,
				match,
				rank: rankOf(match, folded, false)
			};
			found.categories.push(hit);
			if (inside) below.categories.push(hit);
		}
		const within = inside || node === at;
		for (const course of courses) {
			const hit = matchCourse(index, matcher, course);
			if (hit === null) continue;
			found.courses.push(hit);
			if (within) below.courses.push(hit);
		}
		for (const child of children) visit(child, within);
	};
	for (const section of index.sections) for (const area of section.areas) visit(area, false);

	const everywhere = best(index, found);
	const counts = new Map<number, number>();
	for (const hit of everywhere) {
		const area = areaOf(index, hit);
		counts.set(area, (counts.get(area) ?? 0) + 1);
	}
	result.everywhere = everywhere.length;
	result.areas = index.sections
		.flatMap((section) => section.areas)
		.filter((area) => counts.has(area))
		.map((area) => ({
			key: index.nodes[index.nodes[area].target].key,
			name: index.nodes[area].name,
			count: counts.get(area) ?? 0
		}));

	const hits = at === undefined ? everywhere : best(index, below);
	result.total = hits.length;
	result.hits = hits
		.slice(0, MOST_HITS)
		.map((hit) => (hit.kind === 'course' ? courseHit(index, hit) : categoryHit(index, hit)));
	return result;
}

interface Found {
	categories: CategoryHit[];
	courses: CourseHit[];
}

function matchCourse(index: CatalogIndex, matcher: QueryMatcher, course: number): CourseHit | null {
	const { foldedName, foldedCode } = index.courses[course];
	const name = matcher.matchFolded(foldedName);
	const code = matcher.matchFolded(foldedCode, Tier.prefix);
	if (name === null && code === null) return null;
	const nameRank = name ? rankOf(name, foldedName, true) : NO_HIT;
	const codeRank = code ? rankOf(code, foldedCode, true) : NO_HIT;
	const rank = Math.min(nameRank, codeRank);
	// Only the matches of the course's best band light up: an exact code, not a typo in the name.
	const lit = (match: Match | null, own: number) => (bandOf(own) === bandOf(rank) ? match : null);
	return {
		kind: 'course',
		at: course,
		name: lit(name, nameRank),
		code: lit(code, codeRank),
		rank,
		editions: []
	};
}

/** The best band of what was found, strongest first. */
function best(index: CatalogIndex, { categories, courses }: Found): (CategoryHit | CourseHit)[] {
	let band = Number.POSITIVE_INFINITY;
	for (const hit of categories) band = Math.min(band, bandOf(hit.rank));
	for (const hit of courses) band = Math.min(band, bandOf(hit.rank));
	const inBand = (hit: CategoryHit | CourseHit) => bandOf(hit.rank) === band;
	const entry = (hit: CategoryHit | CourseHit) =>
		hit.kind === 'course' ? index.courses[hit.at] : index.nodes[hit.at];
	return [...categories.filter(inBand), ...mergeEditions(index, courses.filter(inBand))].sort(
		(a, b) => {
			const [x, y] = [entry(a), entry(b)];
			return a.rank - b.rank || (y.year ?? -1) - (x.year ?? -1) || x.order - y.order;
		}
	);
}

const areaOf = (index: CatalogIndex, hit: CategoryHit | CourseHit) =>
	index.nodes[hit.kind === 'course' ? index.courses[hit.at].parent : hit.at].area;

const areaKey = (index: CatalogIndex, hit: CategoryHit | CourseHit) =>
	index.nodes[index.nodes[areaOf(index, hit)].target].key;

function courseHit(index: CatalogIndex, hit: CourseHit): CatalogCourseHit {
	const { id, name, code, year, parent } = index.courses[hit.at];
	return {
		kind: 'course',
		course: { id, name, code },
		year,
		nameRanges: hit.name?.ranges ?? [],
		codeRanges: hit.code?.ranges ?? [],
		area: areaKey(index, hit),
		...placeOf(index, parent),
		editions: hit.editions
	};
}

function categoryHit(index: CatalogIndex, hit: CategoryHit): CatalogCategoryHit {
	const { key, name, total } = index.nodes[hit.at];
	const above = pathTo(index, hit.at).slice(0, -1);
	return {
		kind: 'category',
		key,
		name,
		nameRanges: hit.match.ranges,
		area: areaKey(index, hit),
		trail: (above.length > 1 ? above.slice(1) : above).map((node) => index.nodes[node].name),
		courses: total
	};
}
