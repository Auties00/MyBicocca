// The iOS targets: each release's iPhones and iPads in one screen configuration each, Firefox for iOS
// and the in-app views, and the release below the oldest supported Safari.
import { ipadWithoutLayouts, type Listed, type Screen, type TargetOf } from './schema.ts';
import { inParts } from './parts.ts';
import { type Needs, seed } from './runners.ts';
import { lowest } from './support.ts';

const raw: Listed[] = [];

/** Content size categories as factors of the default: Large, Extra Extra Extra Large, Accessibility Medium. */
export const IOS_TEXT = [1, 23 / 17, 28 / 17] as const;
const major = (version: string) => parseInt(version);
/**
 * Whether a keyboard leaves its mark on the browser until it ends: an iPhone's Safari on 26.0. Once one was opened
 * and closed, Safari takes 24 px less of its window for visible, 68 with its bar at the top, and draws what is fixed
 * too high on a scrolled page (https://bugs.webkit.org/show_bug.cgi?id=297779). On the iPad with 26.0, and on 26.5
 * and 27.2, it was never seen.
 */
export const keepsKeyboardMark = (target: Pick<TargetOf<'ios'>, 'browser' | 'family' | 'version'>) =>
	target.browser === 'safari' && target.family === 'phone' && target.version === '26.0';

/** Whether version `a` comes before `b` (`15.4` before `15.5`, `9` before `15`). */
export const below = (a: string, b: string) => {
	const [x, y] = [a, b].map((v) => v.split('.').map(Number));
	for (let i = 0; i < Math.max(x.length, y.length); i++)
		if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
	return false;
};
// iOS 27 runtimes come with Xcode 27, whatever macOS is under it. Every older iOS runs with Xcode 26, on
// macOS 26: Apple's old runtime packages install up to Xcode 26.99.
// 18.6 and 26.5 are the newest simulator runtimes Apple publishes for iOS 18 and 26.
const iosNeeds = (version: string): Needs => (major(version) >= 27 ? { system: 'macos', xcode: 27 } : { system: 'macos', version: '26', xcode: 26 });

/**
 * Whether the map draws its graphics (WebGL) on the iOS simulators: never, on every target (the
 * owner's decision). The simulator's stand-in for the GPU (SimMetalHost, on the hosted Macs'
 * paravirtual GPU) aborts on the map's WebGL whatever the iOS version, taking Safari's GPU process
 * and the page with it: every map page of iOS 18.6 and 26.5 in CI run 51154186076, as of 15.5 and
 * 17.5 before, with crash reports in AppleParavirtGPUMetal; each page was given up after 15 minutes
 * and the restarts they cost ended the jobs. The map pages are still opened and checked on iOS: they
 * show what the app shows a browser without WebGL (suite/areas/pages.ts), and the report says that
 * iOS does not draw the map (the configuration's words, devices/ios/device.ts describe).
 * Android emulators and desktop browsers draw it.
 */
export const IOS_DRAWS_MAP = false;

/**
 * iOS versions whose targets run as several jobs, and how many: each job one part of the scenarios,
 * dealt out in turn (suite/context.ts), so none comes near its 340-minute limit (295 minutes of
 * scenarios are the most one part is given). Decided from the measured time: iOS 27.2 got through 439
 * of 764 scenarios in 300 minutes, and its passing scenarios take 3.1 times as long as on 15.5, whose
 * full run took 2.8 hours (about 8.7 hours here, CI runs 51411820906 and 51320866412). iOS 27.0, which
 * never got through, is taken to be as slow. iOS 18.6, 26.0 and 26.5 took 260 to 344 minutes with most
 * scenarios failing early (CI run 51320866412), and on 17.5 the ones that passed took twice as long as
 * on 15.5, where the iPad's 764 scenarios took 192 minutes (the suite has 830 by now). Each part starts
 * the simulator and the browser again: about 12 minutes of a Mac more, 30 on 27.2's first boot. An iPad's scenarios take
 * longer: of 26.0, 26.5 and 27.2 a job came to its limit with 27 to 127 left (run 52878852159: some 730, 800 and 850
 * minutes for all of an iPad's), so the iPads of these run in one part more. To
 * come down once the savings of the suite's own time are proven (owner's decision: 27.2 in 2 parts then).
 */
export const IOS_PARTS: Readonly<Record<string, Record<'phone' | 'tablet', number>>> = {
	'27.2': { phone: 3, tablet: 4 },
	'27.0': { phone: 3, tablet: 3 },
	'26.5': { phone: 2, tablet: 3 },
	'26.0': { phone: 2, tablet: 3 },
	'18.6': { phone: 2, tablet: 2 },
	'17.5': { phone: 2, tablet: 2 },
	'15.5': { phone: 2, tablet: 2 }
};

/**
 * The one screen of an iOS job. The bar position is the caller's, chosen per device so every version
 * has each position its system offers; theme, text size and an iPad's orientation come from the id's seed, so
 * none of them goes with another or with a model.
 */
/**
 * iPads turned whatever their seed. Since iPhones stay upright, the turned iOS screens were the iPads'
 * alone, all dark, none with the compact bar, and none on iOS 15.5 (the oldest supported Safari) or 26.5.
 * The two compact iPad Pros of 15.5 (dark) and 26.5 (light) are turned; each version's regular iPad
 * stays upright (owner's decision on phones, coordinator's on these two, 25 Dec 2026).
 */
const TURNED_IPADS: readonly string[] = ['ios-15.5-tablet-2', 'ios-26.5-tablet-2'];

function iosScreen(id: string, family: 'phone' | 'tablet', bars?: Screen['bars']): Screen {
	const k = seed(id);
	return {
		text: IOS_TEXT[(k >>> 2) % IOS_TEXT.length],
		dark: ((k >>> 1) & 1) === 1,
		// An iPhone stays upright: the app no longer turns on a phone (owner's decision, 25 Dec 2026).
		turned: family === 'tablet' && ((k & 1) === 1 || TURNED_IPADS.includes(id)),
		...(bars && { bars })
	};
}

function ios(
	target: Omit<Extract<Listed, { kind: 'ios' }>, 'needs' | 'id' | 'screen'>,
	name: string,
	bars?: Screen['bars']
) {
	const id = `ios-${target.version}-${target.family}-${name}`;
	raw.push(...inParts({ ...target, needs: iosNeeds(target.version), id, screen: iosScreen(id, target.family, bars) }, IOS_PARTS[target.version]?.[target.family] ?? 1));
}

/**
 * Releases left out of the matrix, and why. Owner's decision; a release listed here must not come
 * back in `IOS` before its entry is taken out (matrix.test.ts checks it).
 */
export const IOS_LEFT_OUT: Readonly<Record<string, string>> = {
	'16.4':
		"Xcode 26.6 (the macos-26 image's only Xcode) launches WebDriverAgent's test runner suspended on " +
		'the iOS 16.4 runtime and never resumes it ("The test runner hung before establishing ' +
		'connection", run 50965071702, every 16.4 job), and Appium\'s route around xcodebuild ' +
		'(usePreinstalledWDA) needs iOS 17 or later. To be tried again with a newer Xcode.'
};

/**
 * The last runtime of each major but 16 (IOS_LEFT_OUT), plus the first and latest of the current and
 * previous majors. Per
 * version: a compact, a regular and a large iPhone, a regular iPad and an iPad Pro. Device types are
 * those the runtime knows (a model newer than the runtime is refused).
 */
export const IOS: readonly {
	version: string;
	phones: readonly [compact: string, regular: string, large: string];
	tablets: readonly [regular: string, pro: string];
}[] = [
	{
		version: lowest.safari,
		phones: ['iPhone SE (3rd generation)', 'iPhone 13', 'iPhone 13 Pro Max'],
		tablets: ['iPad (9th generation)', 'iPad Pro (12.9-inch) (5th generation)']
	},
	{
		version: '17.5',
		phones: ['iPhone SE (3rd generation)', 'iPhone 15', 'iPhone 15 Pro Max'],
		tablets: ['iPad Air (5th generation)', 'iPad Pro (12.9-inch) (6th generation)']
	},
	{
		version: '18.6',
		phones: ['iPhone SE (3rd generation)', 'iPhone 16', 'iPhone 16 Pro Max'],
		tablets: ['iPad (10th generation)', 'iPad Pro 13-inch (M4)']
	},
	{
		version: '26.0',
		phones: ['iPhone 16e', 'iPhone 17', 'iPhone 17 Pro Max'],
		tablets: ['iPad (A16)', 'iPad Pro 13-inch (M4)']
	},
	{
		version: '26.5',
		phones: ['iPhone 17e', 'iPhone 17', 'iPhone 17 Pro Max'],
		tablets: ['iPad (A16)', 'iPad Pro 13-inch (M5)']
	},
	{
		version: '27.0',
		phones: ['iPhone 17e', 'iPhone 17', 'iPhone 18 Pro Max'],
		tablets: ['iPad (A16)', 'iPad Pro 13-inch (M5)']
	},
	{
		version: '27.2',
		phones: ['iPhone 17e', 'iPhone 17', 'iPhone 18 Pro Max'],
		tablets: ['iPad (A16)', 'iPad Pro 13-inch (M5)']
	}
];
/** The first iOS whose Safari passes app.html's gate (it has <dialog>): below it the app is turned away. */
export const IOS_GATE = '15.4';
/**
 * The newest iOS below the gate that Xcode still offers (no 15.3): the app must show its readable
 * "too old" notice there. Provisioning fetches this runtime as it does 15.5's.
 */
export const IOS_UNSUPPORTED = '15.2';
/** Past the gate but below the oldest supported Safari: allowed, not supported; the app must start there. */
export const IOS_ALLOWED = '15.4';

for (const { version, phones, tablets } of IOS) {
	// The tab bar: at the bottom on the compact iPhone, at the top on the large one, and compact
	// (from iOS 26) or at the bottom on the regular one; on the iPad, separate or compact, except on
	// iPadOS 26.0 to 26.3, which have no such setting: there the bar is left as Safari has it.
	phones.forEach((device, i) =>
		ios(
			{ kind: 'ios', version, family: 'phone', device },
			String(i + 1),
			i === 0 ? 'bottom' : i === 2 ? 'top' : major(version) >= 26 ? 'compact' : 'bottom'
		)
	);
	tablets.forEach((device, i) =>
		ios(
			{ kind: 'ios', version, family: 'tablet', device },
			String(i + 1),
			ipadWithoutLayouts(version) ? undefined : i === 0 ? 'top' : 'compact'
		)
	);
}
ios(
	{ kind: 'ios', version: IOS_UNSUPPORTED, family: 'phone', device: 'iPhone 13' },
	'unsupported',
	'bottom'
);
ios({ kind: 'ios', version: IOS_ALLOWED, family: 'phone', device: 'iPhone 13' }, 'allowed', 'bottom');
const newestIos = IOS[IOS.length - 1];
const previousIos = IOS.findLast((r) => major(r.version) < major(newestIos.version))!;
// Firefox for iOS, built on the runner: its toolbar at the bottom and at the top, and on the iPad.
ios(
	{
		kind: 'ios',
		browser: 'firefox',
		version: newestIos.version,
		family: 'phone',
		device: newestIos.phones[1]
	},
	'firefox',
	'bottom'
);
ios(
	{
		kind: 'ios',
		browser: 'firefox',
		version: previousIos.version,
		family: 'phone',
		device: previousIos.phones[2]
	},
	'firefox',
	'top'
);
ios(
	{
		kind: 'ios',
		browser: 'firefox',
		version: newestIos.version,
		family: 'tablet',
		device: newestIos.tablets[0]
	},
	'firefox',
	'top'
);
// The in-app views, with the oldest and the newest system. They have no bar of their own to move.
for (const browser of ['sfsafariviewcontroller', 'wkwebview'] as const)
	for (const release of [IOS[0], newestIos])
		ios(
			{
				kind: 'ios',
				browser,
				version: release.version,
				family: 'phone',
				device: release.phones[1]
			},
			browser
		);


/** The iOS targets, in the order written. */
export const iosTargets: readonly Listed[] = raw;
