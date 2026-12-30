// Builds the in-app test app (a WebView activity and a Custom Tabs launcher) with the runner's
// Android SDK and the Gradle wrapper next to it (Gradle 9.3.1, its download checked by hash; the
// wrapper is the repository's app's own, copied). Built on the runner
// rather than kept as a binary: the sources are the whole app, and a debug build is debuggable, which
// is what lets chromedriver reach the WebView. CI builds it once for all jobs (web-app.yml) and puts it
// where it would be built; provisioning (provision.ts) builds it when it is not there.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const here = dirname(fileURLToPath(import.meta.url));
const TEST_APK = join(here, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');

/** The test app's APK, built once per runner. */
export async function testApp(): Promise<string> {
	if (existsSync(TEST_APK)) return TEST_APK;
	// Through sh: a checkout on Windows may not keep the wrapper's executable bit.
	const windows = process.platform === 'win32';
	const [file, first] = windows ? [join(here, 'gradlew.bat'), []] : ['sh', [join(here, 'gradlew')]];
	await promisify(execFile)(file, [...first, '--no-daemon', '--console=plain', '-p', here, 'assembleDebug'], {
		cwd: here,
		shell: windows,
		timeout: 20 * 60_000,
		killSignal: 'SIGKILL',
		maxBuffer: 64 * 1024 * 1024
	}).catch((error: Error & { stdout?: string; stderr?: string }) => {
		throw Error(`Building the test app failed: ${error.message}\n${error.stdout ?? ''}\n${error.stderr ?? ''}`);
	});
	if (!existsSync(TEST_APK)) throw Error('Gradle built no ' + TEST_APK);
	return TEST_APK;
}
