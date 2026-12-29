import type { Person, Role } from '@mybicocca/lab-server/protocol';

/** Where someone goes in the list: before whom among the editors or viewers, or last. */
export interface Place {
	email: string;
	role: Role;
	before: string | null;
}

export const among = (people: readonly Person[], role: Role) =>
	people.filter((p) => p.role === role);

/** The list with one person moved. Editors come before viewers. */
export function placed(people: readonly Person[], { email, role, before }: Place): Person[] {
	const moving = people.find((p) => p.email === email);
	const others = people.filter((p) => p !== moving);
	if (!moving) return others;
	const theirs = among(others, role);
	const at = theirs.findIndex((p) => p.email === before);
	const joined = theirs.toSpliced(at < 0 ? theirs.length : at, 0, { ...moving, role });
	return role === 'editor'
		? [...joined, ...among(others, 'viewer')]
		: [...among(others, 'editor'), ...joined];
}

/** The place after `steps` moves down the list, from the last editor on to the first viewer. */
export function stepped(people: readonly Person[], email: string, steps: 1 | -1): Place | null {
	const person = people.find((p) => p.email === email);
	if (!person) return null;
	const { role } = person;
	const theirs = among(people, role);
	const at = theirs.indexOf(person) + steps;
	if (at >= 0 && at < theirs.length)
		return { email, role, before: theirs[steps === 1 ? at + 1 : at]?.email ?? null };
	if (role === 'editor' && steps === 1)
		return { email, role: 'viewer', before: among(people, 'viewer')[0]?.email ?? null };
	return role === 'viewer' && steps === -1 ? { email, role: 'editor', before: null } : null;
}

export const sameOrder = (a: readonly Person[], b: readonly Person[]) =>
	a.length === b.length && a.every((p, i) => p.email === b[i].email && p.role === b[i].role);
