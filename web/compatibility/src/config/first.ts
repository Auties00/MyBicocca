// The devices a run starts first, for its first answers, on machines kept for them (FIRST_SHARE); all the others start
// right behind them, or once the runs before have theirs through (plan.ts, web-app.yml). Chosen by what finds the app's faults: the current Chrome, Firefox, Edge and Safari, the
// oldest Chrome and Firefox supported, every width in Chrome and Firefox, the current Android phone and iPhone, and
// the devices that found faults no other did. Only the order is set here: every run has all targets.
import { whole } from './parts.ts';
import type { Machines } from './runners.ts';
import type { Target } from './schema.ts';

/** Targets by their whole id, and width sweeps by their browser (`widths-chrome`, all its shards). */
export const FIRST: readonly string[] = [
	'ubuntu-24.04-chrome',
	'ubuntu-24.04-firefox',
	'windows-2025-msedge',
	'macos-15-safari',
	'chrome-91',
	'firefox-115',
	'widths-chrome',
	'widths-firefox',
	'android-37.0-phone-chrome-1',
	'ios-27.2-phone-2',
	// A tooltip over its own button, and the calendar's day view that stopped when the iPad was turned.
	'ios-18.6-tablet-2',
	'ios-26.0-tablet-1',
	// Firefox on Android: dialogs off the screen, a time bar too low, a word broken, a page that ends too early.
	'android-35-tablet-firefox-1',
	'android-30-tablet-firefox-2',
	'android-36-foldable-firefox-1',
	'android-32-phone-firefox-1',
	'android-29-phone-firefox-3'
];

/** The machines of the share that only these get: a run whose others wait for another run has its first answers all the same. */
export const FIRST_SHARE: Machines = { macos: 8, others: 10 };

/** The name a target is listed by in FIRST. */
export const listedAs = (target: Pick<Target, 'id' | 'kind' | 'part'>) => (target.kind === 'sweep' ? whole(target).replace(/-\d+$/, '') : whole(target));

export const isFirst = (target: Pick<Target, 'id' | 'kind' | 'part'>) => FIRST.includes(listedAs(target));
