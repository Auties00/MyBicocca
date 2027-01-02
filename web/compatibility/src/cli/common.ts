// What src/cli/run.ts and src/cli/screen.ts share: the target by id, its screen configurations, and where
// each one's results go.
import { join, resolve } from 'node:path';
import { targets } from '../config/matrix.ts';
import { CheckedTarget, type Screen, type Target } from '../config/schema.ts';
import { whole } from '../config/parts.ts';

/** Targets the process tests add (MYBICOCCA_TEST_TARGETS), checked as the matrix's are. */
function testTargets(): Target[] {
	const json = process.env.MYBICOCCA_TEST_TARGETS;
	return json ? (JSON.parse(json) as unknown[]).map((t) => CheckedTarget.parse(t)) : [];
}

/** A target by its id: one of its jobs where it runs in parts (`<id>-part1`), or all of it by its own name. */
export function findTarget(id: string | undefined): Target {
	if (!id) throw Error('Name a target: node src/cli/run.ts <target-id> (the ids are in src/config/matrix.ts, ios.ts and android.ts)');
	const all = [...targets, ...testTargets()];
	const target = all.find((t) => t.id === id);
	const part = target ? undefined : all.find((t) => whole(t) === id);
	if (part) return { ...part, id, part: undefined };
	if (!target) {
		const near = targets.filter((t) => t.id.includes(id) || id.includes(t.id)).map((t) => t.id);
		throw Error(`No target is named ${id}${near.length ? `; did you mean ${near.slice(0, 8).join(', ')}?` : ''}`);
	}
	return target;
}

/** How many screen configurations the target runs, each in its own process. */
export const configurations = (target: Target) => (target.kind === 'android' ? target.screens.length : 1);

/** The screen configuration a process runs; absent on desktops. */
export function screenOf(target: Target, index: number): Screen | undefined {
	if (target.kind === 'android') {
		const screen = target.screens[index];
		if (!screen) throw Error(`${target.id} has ${target.screens.length} screen configurations, not ${index + 1}`);
		return screen;
	}
	if (index !== 0) throw Error(`${target.id} has one configuration, not ${index + 1}`);
	return target.kind === 'ios' ? target.screen : undefined;
}

/** A configuration's results: `<root>/<target>`, or `<root>/<target>/screen-<n>` on Android. */
export function resultsFor(root: string, target: Target, index: number) {
	return target.kind === 'android' ? join(resolve(root), target.id, `screen-${index + 1}`) : join(resolve(root), target.id);
}
