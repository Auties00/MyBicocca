import type { Area, Known, Level, Me, Tag } from '@mybicocca/lab-server/protocol';
import type { AccountApi } from '#lib/api.ts';

/** What the parts that show people have to know, in the Lab and everywhere else. */
export interface Crowd {
	me: Me;
	/** Whether this person's tags allow something. */
	may: (area: Area, level: Exclude<Level, 'none'>) => boolean;
	account: AccountApi;
	/** Everyone by each of the emails they sign in with, as far as this person gets to know them. */
	readonly profiles: ReadonlyMap<string, Known>;
}

/** Everyone, by each of the emails they sign in with. */
export const byLogin = (people: readonly Known[]) =>
	new Map(people.flatMap((p) => p.logins.map((login) => [login, p] as const)));

/** What to call the person with this login. */
export function nameIn(profiles: Crowd['profiles'], login: string): string {
	const person = profiles.get(login);
	return person?.name ?? person?.email ?? login;
}

/** Tags by their ids, in the order of the tags. */
export const tagsOf = (ids: readonly string[], all: readonly Tag[]) =>
	all.filter((t) => ids.includes(t.id));
