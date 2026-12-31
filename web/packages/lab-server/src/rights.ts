/** Who may do what on admin.mybicocca.it. The server enforces it; the pages only hide the rest. */

/** Each area's levels include the ones before them. */
export const LEVELS = ['none', 'view', 'edit'] as const;
export type Level = (typeof LEVELS)[number];

export const AREAS = [
	'map',
	'recordings',
	'phones',
	'insights',
	'support',
	'announcements',
	'pulls',
	'people'
] as const;
export type Area = (typeof AREAS)[number];

export type Rights = Record<Area, Level>;

/** The areas where there is nothing to change. */
export const VIEW_ONLY: readonly Area[] = ['insights', 'support', 'pulls'];

const rank = (level: Level) => LEVELS.indexOf(level);
const higher = (a: Level, b: Level): Level => (rank(a) < rank(b) ? b : a);
const each = (level: (area: Area) => Level): Rights =>
	Object.fromEntries(AREAS.map((area) => [area, level(area)])) as Rights;

export const NO_RIGHTS: Rights = each(() => 'none');
export const ALL_RIGHTS: Rights = each((area) => (VIEW_ONLY.includes(area) ? 'view' : 'edit'));
/**
 * What the tag "Editor" allows at first. An area that comes later isn't theirs by itself, as it may be
 * about students.
 */
export const EDITOR_RIGHTS: Rights = {
	...NO_RIGHTS,
	map: 'edit',
	recordings: 'edit',
	phones: 'edit',
	pulls: 'view',
	people: 'edit'
};
/** What everyone new gets, and all that viewers had before there were tags. */
export const VIEWER_RIGHTS: Rights = { ...NO_RIGHTS, map: 'view', recordings: 'view' };
/** A paired phone or computer brings its walks and corrects the map with them. */
export const DEVICE_RIGHTS: Rights = { ...NO_RIGHTS, map: 'edit', recordings: 'edit' };

/** Whether `rights` are enough for something. */
export const may = (rights: Rights, area: Area, level: Exclude<Level, 'none'>): boolean =>
	rank(rights[area]) >= rank(level);

/** The highest of each. */
export const together = (all: Iterable<Rights>): Rights =>
	[...all].reduce((a, b) => each((area) => higher(a[area], b[area])), NO_RIGHTS);

/** Whether whoever has `mine` lacks nothing of `theirs`. */
export const covers = (mine: Rights, theirs: Rights): boolean =>
	AREAS.every((area) => rank(mine[area]) >= rank(theirs[area]));

/** What of the higher one of two rights the other lacks: what is given or taken between them. */
export const between = (a: Rights, b: Rights): Rights =>
	each((area) => (a[area] === b[area] ? 'none' : higher(a[area], b[area])));

/** What an area can't do without. Whoever pairs a phone can do through it all that phones may. */
const NEEDS: Partial<Record<Area, Partial<Record<Level, Partial<Rights>>>>> = {
	recordings: { view: { map: 'view' }, edit: { map: 'view' } },
	phones: { view: { map: 'view' }, edit: DEVICE_RIGHTS }
};

/** The same, with whatever they can't do without. */
export const complete = (rights: Rights): Rights =>
	together([rights, ...AREAS.map((area) => ({ ...NO_RIGHTS, ...NEEDS[area]?.[rights[area]] }))]);

/** Sets one area, raising what it needs, or lowering what needs more of it than is left. */
export function withLevel(rights: Rights, area: Area, level: Level): Rights {
	if (rank(level) >= rank(rights[area])) return complete({ ...rights, [area]: level });
	const next = { ...rights, [area]: level };
	for (const other of AREAS)
		while (other !== area && rank(NEEDS[other]?.[next[other]]?.[area] ?? 'none') > rank(level))
			next[other] = LEVELS[rank(next[other]) - 1];
	return next;
}

/** Undefined for anything that isn't a level for every area; more areas may come from a newer page. */
export function parseRights(v: unknown): Rights | undefined {
	if (typeof v !== 'object' || v === null) return undefined;
	const given = v as Record<string, unknown>;
	for (const area of AREAS) {
		const level = given[area] as Level;
		if (!LEVELS.includes(level) || (level === 'edit' && VIEW_ONLY.includes(area))) return undefined;
	}
	return complete(each((area) => given[area] as Level));
}

/** Rights as they were stored: an area that came later is nobody's yet. */
export function readRights(text: string): Rights {
	const stored = JSON.parse(text) as Partial<Rights>;
	return each((area) => (LEVELS.includes(stored[area]!) ? stored[area]! : 'none'));
}
