/** The catalog's pattern for a screen name. */
export const SCREEN_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;

const MAX_LENGTH = 40;

/**
 * The fixed name telemetry gives the screen a SvelteKit route id stands for, such as
 * `services_exams` for `/(app)/services/exams/[id]`. Groups and dynamic segments are dropped, so no
 * course, exam or booking id can ever reach a name, and the names stay short enough for the
 * catalog's 40 characters; a list and its detail page therefore share a name. `unknown` when there
 * is no route (a 404) or nothing usable is left; `home` for the root, which only redirects.
 */
export function screenName(routeId: string | null | undefined): string {
	if (routeId === null || routeId === undefined) return 'unknown';
	const parts = routeId
		.split('/')
		.filter((segment) => segment !== '' && !isGroup(segment) && !segment.includes('['))
		.map((segment) => segment.toLowerCase().replace(/[^a-z0-9]+/g, '_'))
		.filter((segment) => /[a-z0-9]/.test(segment));
	if (parts.length === 0) return routeId.startsWith('/') ? 'home' : 'unknown';
	const name = parts
		.join('_')
		.replace(/_+/g, '_')
		.replace(/^_|_$/g, '')
		.slice(0, MAX_LENGTH)
		.replace(/_$/, '');
	return SCREEN_PATTERN.test(name) ? name : 'unknown';
}

/** A layout group such as `(app)`, which names no part of the address. */
function isGroup(segment: string): boolean {
	return segment.startsWith('(') && segment.endsWith(')');
}
