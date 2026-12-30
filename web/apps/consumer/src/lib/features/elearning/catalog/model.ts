import type { Range } from '../search/matcher.ts';

/**
 * What the catalog worker answers: small views of the 3.6 MB catalog it keeps, so the page
 * never holds the whole tree. Nodes are addressed by `key`: the Moodle category id where the
 * category has one, else the slug of its page (`area-giuridica` for an area's own page).
 */

/** A category as a list shows it. */
export interface CatalogCategory {
	key: string;
	name: string;
	/** Categories directly inside. */
	categories: number;
	/** Courses anywhere below. */
	courses: number;
}

export interface CatalogCourse {
	id: number;
	name: string;
	/** The course's short name, such as `2627-2-E3101Q106` or `CDS-E1805M-DOC`. */
	code: string;
}

/** A tile of the catalog's root: one area and its accent key. */
export interface CatalogArea extends CatalogCategory {
	section: string;
}

export interface CatalogRoot {
	/** When the catalog was crawled, ISO 8601. */
	fetchedAt: string;
	sections: { name: string; areas: CatalogArea[] }[];
}

/** One level of the browse: a category, its contents and how it was reached. */
export interface CatalogLevel {
	key: string;
	name: string;
	/** The area it lies in, whose accent it wears. */
	area: { key: string; name: string };
	/** From the area down to the parent: the breadcrumb. */
	ancestors: { key: string; name: string }[];
	/** The parent's categories, this one among them; the area tiles' section for an area. */
	siblings: CatalogCategory[];
	categories: CatalogCategory[];
	courses: CatalogCourse[];
}

/** Another edition of a course hit: the same teaching in another year (or stream). */
export interface CatalogEdition {
	course: CatalogCourse;
	/** The September its academic year starts; null when neither its code nor its category says. */
	year: number | null;
}

/** A category a hit names, and what opening it takes. */
export interface CatalogPlace {
	key: string;
	name: string;
}

/** What a search found, one row each. */
export type CatalogHit = CatalogCategoryHit | CatalogCourseHit;

export interface CatalogCategoryHit {
	kind: 'category';
	/** Where opening it leads (an empty cross-listing opens the listing that holds its contents). */
	key: string;
	name: string;
	nameRanges: Range[];
	/** The key of the area it lies in, whose accent it wears. */
	area: string;
	/** The way to it: the categories between its area and it, or the area alone. */
	trail: string[];
	/** Courses anywhere below. */
	courses: number;
}

export interface CatalogCourseHit {
	kind: 'course';
	course: CatalogCourse;
	year: number | null;
	nameRanges: Range[];
	codeRanges: Range[];
	area: string;
	/** The programme it is taught in; null for a course that hangs from an area itself. */
	programme: CatalogPlace | null;
	/** Where in the programme: "2° anno". */
	part: string | null;
	/** The teaching's other editions among the hits, newest first; this row is the newest. */
	editions: CatalogEdition[];
}

/** An area, with how many hits lie in it. */
export interface CatalogSearchArea extends CatalogPlace {
	count: number;
}

export interface CatalogSearchResult {
	query: string;
	/** The level asked for, as asked: null for the whole catalog. */
	scope: string | null;
	/** The level asked for is not in the catalog (an old link). */
	unknownScope: boolean;
	/** The best first, as many as a list shows at most. */
	hits: CatalogHit[];
	/** Hits found, editions of one teaching counting once. */
	total: number;
	/** Hits in the whole catalog, whatever level is searched: what leaving it would show. */
	everywhere: number;
	/** The areas of the whole catalog that hold hits, in its order. */
	areas: CatalogSearchArea[];
}
