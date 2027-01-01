import { isVersionName } from '@mybicocca/lab-server/audience';
import type { Aimed, UsedVersion } from '@mybicocca/lab-server/protocol';
import type { Choice } from '#lib/ui/Combo.svelte';

const names = new Intl.Collator('en', { numeric: true });

/** 1.2.0, then its nightlies from the last to the first, then 1.1.0. */
export function newestFirst(a: string, b: string): number {
	const [[one, oneTail], [other, otherTail]] = [a, b].map((v) => v.split(/-(.*)/, 2));
	if (one !== other || oneTail === otherTail) return names.compare(other, one);
	if (!oneTail || !otherTail) return oneTail ? 1 : -1;
	return names.compare(otherTail, oneTail);
}

/** Every version that is known from somewhere: it was built, is used, or has its own announcement. */
export function choices(
	built: readonly string[],
	used: readonly UsedVersion[],
	aimed: readonly Aimed[]
): Choice[] {
	const installs = new Map<string, number>(used.map(({ app, installs }) => [app, installs]));
	const own = aimed.flatMap(({ to, announcement }) => (to && announcement?.shown ? [to] : []));
	return [...new Set([...built, ...installs.keys(), ...own])]
		.filter(isVersionName)
		.sort(newestFirst)
		.map((value) => {
			const count = installs.get(value);
			const notes = [
				own.includes(value) && 'Has its own',
				count && `${count} ${count === 1 ? 'install' : 'installs'} this week`
			].filter(Boolean);
			return notes.length > 0 ? { value, note: notes.join(', ') } : { value };
		});
}
