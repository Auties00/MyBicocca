// The pinned tool versions the workflow needs in its cache keys and install commands, and the machine Firefox
// for iOS is built on, so they are
// written once, in TypeScript, where the weekly pins job moves them.
//
//   node src/cli/versions.ts   →   $GITHUB_OUTPUT (and stdout)
//
// The workflow runs it before any `npm ci`, so everything it imports must load without dependencies
// (type-only imports are fine: Node strips them).
import { appendFileSync } from 'node:fs';
import { UIAUTOMATOR2 } from '../config/pins.ts';
import { provider } from '../config/runners.ts';
import { PINS } from '../devices/ios/versions.ts';

/** One `name=value` line per pin, as $GITHUB_OUTPUT takes them. */
export function versionLines(): string {
	const versions = {
		appium: PINS.appium,
		uiautomator2: UIAUTOMATOR2,
		xcuitest: PINS.xcuitest,
		'firefox-tag': PINS.firefox,
		'firefox-xcode': PINS.firefoxXcode,
		// The machine that builds it, by its Xcode (`/Applications/Xcode_27.1.app`).
		'firefox-runner': provider.runsOn({ system: 'macos', xcode: Number(/Xcode_(\d+)/.exec(PINS.firefoxXcode)?.[1]) })
	};
	return Object.entries(versions)
		.map(([name, value]) => `${name}=${value}\n`)
		.join('');
}

if (import.meta.main) {
	const lines = versionLines();
	process.stdout.write(lines);
	if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines);
}
