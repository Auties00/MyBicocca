import type { Person } from '@mybicocca/lab-server/protocol';

/** Where someone goes in the list: before whom, or last. */
export interface Place {
	email: string;
	before: string | null;
}

/** The list with one person moved. */
export function placed(people: readonly Person[], { email, before }: Place): Person[] {
	const moving = people.find((p) => p.email === email);
	const others = people.filter((p) => p !== moving);
	if (!moving) return others;
	const at = others.findIndex((p) => p.email === before);
	return others.toSpliced(at < 0 ? others.length : at, 0, moving);
}

/** The place one step down or up the list; null past its ends. */
export function stepped(people: readonly Person[], email: string, step: 1 | -1): Place | null {
	const at = people.findIndex((p) => p.email === email) + step;
	if (at - step < 0 || at < 0 || at >= people.length) return null;
	return { email, before: people[step === 1 ? at + 1 : at]?.email ?? null };
}

export const sameOrder = (a: readonly Person[], b: readonly Person[]) =>
	a.length === b.length && a.every((p, i) => p.email === b[i].email);
