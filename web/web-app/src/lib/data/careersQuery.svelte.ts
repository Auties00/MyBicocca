import type { Career } from './account.ts';
import type { DataError } from './errors.ts';
import type { QueryOptions, QueryStatus } from './query.svelte.ts';
import { QueryGroup } from './queryGroup.svelte.ts';
import { keyString, type QuerySnapshot } from './queryCache.ts';
import { careerScope, session, type CareerScope } from './session.svelte.ts';

/** One career's answer to a {@link CareersQuery}. */
export interface CareerSnapshot<T> extends QuerySnapshot<T> {
	career: Career;
}

/**
 * One query asked of several careers of the active account, such as the charges of each: what
 * Esse3 keeps per career for pages that show the person's whole picture. Its `data` joins every
 * career's answer once each has answered; a career that failed leaves its share out and its
 * error in `error`. Create it while a component initializes.
 */
export class CareersQuery<T> {
	readonly #options: (scope: CareerScope) => QueryOptions<T>;
	readonly #careers: (all: readonly Career[]) => readonly Career[];
	readonly #list = $derived.by(() => {
		const scope = session.current;
		if (scope === undefined) return [];
		return this.#careers(scope.account.careers).map((career) => ({
			career,
			options: this.#options(careerScope(scope, career))
		}));
	});
	readonly #group: QueryGroup<T>;

	constructor(
		options: (scope: CareerScope) => QueryOptions<T>,
		/** Which of the account's careers to ask; all of them by default. */
		careers: (all: readonly Career[]) => readonly Career[] = (all) => all
	) {
		this.#options = options;
		this.#careers = careers;
		this.#group = new QueryGroup(() => this.#list.map((item) => item.options));
	}

	/** Each career's state, in the order the careers were given. */
	get careers(): CareerSnapshot<T>[] {
		return this.#list.map(({ career, options }) => ({
			...this.#group.get(keyString(options.key)),
			career
		}));
	}

	/** Every career's data, once each has data or failed; undefined while any is still out. */
	get parts(): { career: Career; data: T }[] | undefined {
		const all = this.careers;
		if (all.some((item) => item.data === undefined && item.error === undefined)) return undefined;
		return all.flatMap((item) =>
			item.data === undefined ? [] : [{ career: item.career, data: item.data }]
		);
	}

	get error(): DataError | undefined {
		return this.careers.find((item) => item.error !== undefined)?.error;
	}

	get status(): QueryStatus {
		const parts = this.parts;
		if (parts === undefined) return 'pending';
		return parts.length === 0 && this.error !== undefined ? 'error' : 'success';
	}

	get refreshing(): boolean {
		return this.careers.some((item) => item.refreshing);
	}

	/** When the oldest of the answers shown was loaded. */
	get updatedAt(): number | undefined {
		const times = this.careers.flatMap((item) =>
			item.data !== undefined && item.updatedAt !== undefined ? [item.updatedAt] : []
		);
		return times.length === 0 ? undefined : Math.min(...times);
	}

	refresh = (): Promise<void> => this.#group.refresh();
}

/** Joins list answers into one list. */
export function joined<T>(parts: { data: readonly T[] }[] | undefined): T[] | undefined {
	return parts?.flatMap((part) => part.data);
}
