import type { Account, Career } from './account.ts';
import { careerFromParam, leadCareer } from './careers.ts';
import { careerScope, session, type CareerScope } from './session.svelte.ts';

/** The query parameter that names a career in a link. */
export const CAREER_PARAM = 'carriera';

/** What is read of an address: its query, as `page.url` and `URL` both have it. */
type Address = { readonly searchParams: { get(name: string): string | null } };

/**
 * The career every career-dependent page of Servizi and the Profile show, one per account. It
 * lives as long as the tab: a new session starts again from the newest open career, and a link
 * with `?carriera=` sets it.
 */
class CareerInView {
	#picked = $state.raw<Readonly<Record<string, number>>>({});

	/** The account's career in view: the one picked, else the newest open one. */
	of(account: Account): Career | undefined {
		const id = this.#picked[account.id];
		return account.careers.find((career) => career.id === id) ?? leadCareer(account.careers);
	}

	set(accountId: string, careerId: number): void {
		if (this.#picked[accountId] === careerId) return;
		this.#picked = { ...this.#picked, [accountId]: careerId };
	}

	/** Takes the career a URL names, if it names one of the active account's. */
	follow(url: Address): void {
		const account = session.active;
		if (account === undefined) return;
		const career = careerFromParam(url.searchParams.get(CAREER_PARAM), account.careers);
		if (career !== undefined) this.set(account.id, career.id);
	}
}

export const careerInView = new CareerInView();

/**
 * The scope of the career a page shows: the one its URL names, else the career in view. Reactive
 * when read in `$derived`.
 */
export function viewScope(url?: Address): CareerScope | undefined {
	const scope = session.current;
	if (scope === undefined) return undefined;
	const named = careerFromParam(url?.searchParams.get(CAREER_PARAM), scope.account.careers);
	const career = named ?? careerInView.of(scope.account);
	return career && careerScope(scope, career);
}

/** The scope of the newest open career, for what needs a career and shows none. */
export function leadScope(): CareerScope | undefined {
	const scope = session.current;
	const career = scope && leadCareer(scope.account.careers);
	return scope && career && careerScope(scope, career);
}
