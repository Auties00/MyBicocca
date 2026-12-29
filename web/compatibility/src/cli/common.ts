// What src/cli/run.ts and src/cli/screen.ts share: the target by id, its screen configurations, where
// each one's results go, and which of the suite's files it runs.
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { targets } from '../config/matrix.ts';
import { CheckedTarget, type Screen, type Target } from '../config/schema.ts';
import { lowest } from '../config/support.ts';
import { below } from '../config/ios.ts';
import { imageChromeBelow } from '../config/android.ts';
import { whole } from '../config/parts.ts';

/** Targets the process tests add (MYBICOCCA_TEST_TARGETS), checked as the matrix's are. */
function testTargets(): Target[] {
	const json = process.env.MYBICOCCA_TEST_TARGETS;
	return json ? (JSON.parse(json) as unknown[]).map((t) => CheckedTarget.parse(t)) : [];
}

/** A target by its id: one of its jobs where it runs in parts (`<id>-part1`), or all of it by its own name. */
export function findTarget(id: string | undefined): Target {
	if (!id) throw Error('Name a target: node src/cli/run.ts <target-id> (the ids are in src/config/matrix.ts, ios.ts and android.ts)');
	// The job's own target as its run's matrix gave it (web-compatibility-group.yml): the small set splits and
	// filters some (config/selection.ts) as the full matrix does not.
	const given = process.env.MYBICOCCA_JOB_TARGET;
	if (given) {
		const job = CheckedTarget.parse(JSON.parse(given));
		if (job.id === id) return job;
	}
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

const suite = (name: string) => fileURLToPath(new URL(`../suite/areas/${name}.ts`, import.meta.url));

/** Every area, in the order a configuration runs them. The popup safety net comes last. */
export const AREAS = [
	'start',
	// Before any page of the app loads: the interrupted network needs code no worker has cached yet.
	'network',
	'pages',
	'layers',
	'flows',
	'dialogs',
	'keyboard',
	'obscured',
	'turning',
	'bars',
	'text',
	'windows',
	'desktop-site',
	'media',
	'storage',
	'time',
	'states',
	'axe',
	'shift',
	'paint',
	'pictures',
	'performance',
	'print',
	'app',
	'english',
	'warm',
	'hover',
	'translate',
	'popups'
] as const;

/**
 * The suite's files a target runs: the width sweep alone for sweep targets; the "unsupported" page
 * alone below the oldest supported Safari, and for an Android image's own Chrome below the oldest
 * supported Chrome (config/android.ts `imageChromeBelow`); every other area elsewhere.
 */
export function suiteFiles(target: Target): string[] {
	if (target.kind === 'sweep') return ['start', 'sweep', 'popups'].map(suite);
	if ((target.kind === 'ios' && below(target.version, lowest.safari)) || imageChromeBelow(target))
		return ['start', 'unsupported', 'popups'].map(suite);
	return AREAS.map(suite);
}
