import { getContext, hasContext, setContext, untrack } from 'svelte';
import { page } from '$app/state';
import { leadScope, viewScope } from '#lib/data/careerInView.svelte.ts';
import { isOpenCareer } from '#lib/data/careers.ts';
import { careerScope, session, type CareerScope } from '#lib/data/session.svelte.ts';

/**
 * The career a career-dependent page shows: the one its URL names, else the career in view.
 * Reactive when read in `$derived`.
 */
export function pageScope(): CareerScope | undefined {
	return viewScope(page.url);
}

const SCOPE = Symbol('career scope');

/**
 * Has the components below read their career from `read` rather than from the page: the Profile
 * pane shows the career in view whatever the address of the page under it.
 */
export function provideScope(read: () => CareerScope | undefined): void {
	setContext(SCOPE, read);
}

/** Where a component reads its career: what a parent provides, else the page. */
export function scopeReader(): () => CareerScope | undefined {
	return hasContext(SCOPE) ? getContext<() => CareerScope | undefined>(SCOPE) : pageScope;
}

/**
 * The career an action open to any career acts in, such as a check-in, which EasyBadge and Moodle
 * tie to the student rather than to a career: the career on the page while it is open, else the
 * newest open one.
 */
export function openScope(): CareerScope | undefined {
	const scope = pageScope();
	return scope && isOpenCareer(scope.career) ? scope : leadScope();
}

/**
 * For a flow (booking, compiling, editing the plan): the career it opened on, kept
 * when the career in view changes meanwhile. Call it while the component initializes, and read
 * the returned function in `$derived`.
 */
export function flowScope(): () => CareerScope | undefined {
	const id = untrack(() => pageScope()?.career.id);
	return () => {
		const scope = session.current;
		const career = scope?.account.careers.find((item) => item.id === id);
		return scope && career ? careerScope(scope, career) : pageScope();
	};
}
