/** The Android app's version name, like "1.2.0" or "1.2.0-nightly.34". */
export type VersionName = `${number}.${string}`;

/**
 * Who an announcement is for. All but `everyone` are only phones with the Android app: those with a
 * nightly, those with a release, or those with exactly one version.
 */
export type Audience = 'everyone' | 'nightly' | 'release' | VersionName;

/** It ends up inside a condition of Firebase, so nothing else may look like one. */
export const isVersionName = (v: unknown): v is VersionName =>
	typeof v === 'string' &&
	v.length <= 40 &&
	/^\d{1,4}(?:\.\d{1,5}){1,3}(?:-[0-9a-z]+(?:\.[0-9a-z]+)*)?$/i.test(v);

export const isAudience = (v: unknown): v is Audience =>
	v === 'everyone' || v === 'nightly' || v === 'release' || isVersionName(v);

const NIGHTLY = 'nightly';
/** What tells nightlies from releases, for Firebase as well: their name says so. */
const channelOf = (app: VersionName) => (app.includes(NIGHTLY) ? 'nightly' : 'release');

/** Whether the phones of `one` are all among those of `other`, which are more. */
export const within = (one: Audience, other: Audience): boolean =>
	one !== other && (other === 'everyone' || (isVersionName(one) && channelOf(one) === other));

/** Whether no phone belongs to both. */
export const apart = (one: Audience, other: Audience): boolean =>
	one !== other && !within(one, other) && !within(other, one);

/** The condition that finds an audience's phones, for one app in Firebase. */
export function expressionFor(to: Exclude<Audience, 'everyone'>, app: string): string {
	const version =
		to === 'nightly'
			? `contains(['${NIGHTLY}'])`
			: to === 'release'
				? `notContains(['${NIGHTLY}'])`
				: `exactlyMatches(['${to}'])`;
	return `app.id == '${app}' && app.version.${version}`;
}

/**
 * The audience that a condition finds, whatever it is called and however it is spaced; null for any
 * that says something else, or something more.
 */
export function audienceOf(
	expression: string,
	apps: readonly string[]
): Exclude<Audience, 'everyone'> | null {
	const parts = expression.split('&&').map((part) => part.trim().replace(/^\((.*)\)$/, '$1'));
	if (parts.length !== 2) return null;
	const [id] = parts.flatMap((p) => /^app\.id\s*==\s*(['"])([^'"]+)\1$/.exec(p)?.[2] ?? []);
	const [version] = parts.flatMap((p) => {
		const found = /^app\.version\.(\w+)\(\s*\[\s*(['"])([^'"]+)\2\s*\]\s*\)$/.exec(p);
		return found ? { how: found[1], what: found[3] } : [];
	});
	if (!id || !apps.includes(id) || !version) return null;
	const { how, what } = version;
	if (how === 'exactlyMatches') return isVersionName(what) ? what : null;
	if (what !== NIGHTLY) return null;
	return how === 'contains' ? 'nightly' : how === 'notContains' ? 'release' : null;
}
