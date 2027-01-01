// The weekly pin job's two commands (.github/workflows/web-compatibility-pins.yml), run from
// web/compatibility:
//
//   node src/cli/pins.ts check
//     Every pinned download still resolves, without downloading it: a HEAD, or a GET of its first
//     byte where HEAD is refused. Where it costs a small file, what is pinned is compared with what
//     the publisher declares: the size (iOS runtimes, Edge packages), the SHA-256 (Firefox's
//     SHA256SUMS, Microsoft's package index, Opera's .sha256sum, Gradle's .sha256, the hash APKMirror
//     shows on the page) or the digest (Docker images, asked of the registry). The hash of a whole
//     download is checked where it is used, by provisioning. Exits 1 listing every broken pin.
//
//   node src/cli/pins.ts refresh [--report <file>] [--durations <file>]
//     Updates what is safe to update unattended, then reports what needs a person:
//     - the StatCounter snapshot (config/statcounter.json), once a newer month is complete, from the
//       CSV behind the page's "Download Data" button, with each browser's stable major at the end
//       of that month (Chromium's schedule, Mozilla's product details, Microsoft's package pool);
//     - desktop releases.lock.json, through lock.ts --matrix: every old release the matrix asks for
//       (after the new snapshot), and the chromedriver of every Chromium milestone Brave, Vivaldi
//       and Opera may be on;
//     - Android and iOS pins are never changed here (APKMirror pages, Firefox tags, an Appium
//       release are chosen by a person): a newer release is reported as "newer available".
//     - with `--durations <file>`, the measured durations main's last web-app.yml run uploaded (the
//       `durations` artifact, which the workflow downloads), written to config/durations.json once
//       checked against the `Durations` schema and only when newer than what is there; no file
//       there (no artifact) is a note.
//     Exits 1 when an update that was due failed; a release that could not be looked up is a note.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { readLock } from '../config/releases.ts';
import { allPins, GECKODRIVER } from '../devices/android/pins.ts';
import { VIRTUAL_DISPLAY } from '../devices/desktop/pins.ts';
import { PACKAGES, PINS as IOS_PINS } from '../devices/ios/versions.ts';
import { checkPins, formatResults } from '../pins/check.ts';
import { collectPins, type Sources } from '../pins/collect.ts';
import { realNet } from '../pins/net.ts';
import { formatRefresh, refresh } from '../pins/refresh.ts';

const GRADLE_WRAPPER = new URL('../devices/android/apps/gradle/wrapper/gradle-wrapper.properties', import.meta.url);

/** Every place that holds pins, read: the jobs of pins/ know no device. */
export const readSources = (): Sources => ({
	lock: readLock(),
	windows: VIRTUAL_DISPLAY,
	android: allPins(),
	geckodrivers: GECKODRIVER,
	ios: PACKAGES,
	gradle: readFileSync(GRADLE_WRAPPER, 'utf8')
});

function summary(markdown: string) {
	if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown + '\n');
}

if (import.meta.main) {
	const { positionals, values } = parseArgs({
		allowPositionals: true,
		options: { report: { type: 'string' }, durations: { type: 'string' } }
	});
	const [command] = positionals;
	if (command === 'check') {
		const results = await checkPins(collectPins(readSources()));
		const text = formatResults(results);
		console.log(text);
		summary(`## Pinned downloads\n\n${text}`);
		if (values.report) writeFileSync(values.report, text + '\n');
		process.exitCode = results.some((r) => !r.ok) ? 1 : 0;
	} else if (command === 'refresh') {
		const report = await refresh({ firefoxIos: IOS_PINS.firefox, gradle: readFileSync(GRADLE_WRAPPER, 'utf8') }, realNet, new Date(), values.durations ? { durations: values.durations } : {});
		const text = formatRefresh(report);
		console.log(text);
		summary(text);
		if (values.report) writeFileSync(values.report, text + '\n');
		process.exitCode = report.failed.length ? 1 : 0;
	} else {
		console.error('Usage: node src/cli/pins.ts check | refresh [--report <file>] [--durations <file>]');
		process.exitCode = 2;
	}
}
