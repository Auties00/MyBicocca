// The suite's areas, and which of them a target runs.
import { fileURLToPath } from 'node:url';
import { imageChromeBelow } from '../config/android.ts';
import { below } from '../config/ios.ts';
import type { Target } from '../config/schema.ts';
import { lowest } from '../config/support.ts';

const suite = (name: string) => fileURLToPath(new URL(`./areas/${name}.ts`, import.meta.url));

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
