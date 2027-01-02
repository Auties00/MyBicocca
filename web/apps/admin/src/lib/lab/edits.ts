import type { AnyItem, Edit, Item, Kind } from '@mybicocca/lab-server/protocol';

export type Fields = Record<string, unknown>;

/** What one gesture did to one item, enough to take it back or do it again. */
export interface Step {
	kind: Kind;
	id: string;
	before: Fields | null;
	after: Fields | null;
}

export const keyOf = (item: { kind: Kind; id: string }) => `${item.kind} ${item.id}`;

export const same = (a: unknown, b: unknown) =>
	JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** An item after an edit, as the server will have it; undefined once deleted. */
export function edited(item: AnyItem | undefined, edit: Edit): AnyItem | undefined {
	if (edit.op === 'delete') return undefined;
	const fields: Fields = { ...item?.fields };
	for (const [key, value] of Object.entries(edit.fields)) {
		if (value === null) delete fields[key];
		else fields[key] = value;
	}
	return { kind: edit.kind, id: edit.id, rev: item?.rev ?? 0, fields } as Item as AnyItem;
}

/** What `edit` changes on `item`; null if nothing. */
export function stepOf(item: AnyItem | undefined, edit: Edit): Step | null {
	const { kind, id } = edit;
	if (edit.op === 'delete')
		return item ? { kind, id, before: item.fields as unknown as Fields, after: null } : null;
	if (!item) return { kind, id, before: null, after: edit.fields };
	const now = item.fields as unknown as Fields;
	const before: Fields = {};
	const after: Fields = {};
	for (const [key, value] of Object.entries(edit.fields)) {
		if (same(now[key], value)) continue;
		before[key] = now[key] ?? null;
		after[key] = value;
	}
	return Object.keys(after).length > 0 ? { kind, id, before, after } : null;
}

export const reversed = (steps: readonly Step[]): Step[] =>
	steps
		.toReversed()
		.map(({ kind, id, before, after }) => ({ kind, id, before: after, after: before }));

/**
 * The edits that do `steps`. Whatever someone else has changed since `before` stays as it is; `kept`
 * says there was such a thing.
 */
export function replay(
	steps: readonly Step[],
	itemOf: (key: string) => AnyItem | undefined
): { edits: Edit[]; kept: boolean } {
	const edits: Edit[] = [];
	let kept = false;
	for (const { kind, id, before, after } of steps) {
		const now = itemOf(keyOf({ kind, id }))?.fields as Fields | undefined;
		if (after === null) {
			if (now) edits.push({ op: 'delete', kind, id });
		} else if (before === null) {
			if (now) kept = true;
			else edits.push({ op: 'set', kind, id, fields: after });
		} else if (!now) {
			kept = true;
		} else {
			const mine = Object.entries(after).filter(([key]) => same(now[key], before[key]));
			if (mine.length < Object.keys(after).length) kept = true;
			if (mine.length > 0) edits.push({ op: 'set', kind, id, fields: Object.fromEntries(mine) });
		}
	}
	return { edits, kept };
}
