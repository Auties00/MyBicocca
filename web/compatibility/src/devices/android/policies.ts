// Chrome's offers to translate, save passwords, fill addresses, sign in and so on have no flag in
// every version (Chrome 138 removed the `Translate` feature), but obey enterprise policies, which
// Android hands to apps through a device owner: Google's sample one, TestDPC, pinned in pins.ts.
// The policies outlive clearing the app's data and rebooting. `chrome://policy` shows whether they
// took effect (Device.inspect, checked once per run by the suite).
import { setTimeout as delay } from 'node:timers/promises';
import type { Emulator } from './adb.ts';
import { fetchPinned } from './download.ts';
import { TESTDPC } from './pins.ts';

const RECEIVER = 'com.afwsamples.testdpc/.DeviceAdminReceiver';

/** The policies Chrome gets through the device owner. TestDPC hands every value over as a string. */
export const CHROMIUM_POLICIES: Readonly<Record<string, string>> = {
	TranslateEnabled: 'false',
	PasswordManagerEnabled: 'false',
	PasswordLeakDetectionEnabled: 'false',
	AutofillAddressEnabled: 'false',
	AutofillCreditCardEnabled: 'false',
	BrowserSignin: '0',
	NTPContentSuggestionsEnabled: 'false',
	PrivacySandboxPromptEnabled: 'false'
};

/** The preference of Chrome's that each of those policies sets (its policy to preference map). */
export const POLICY_PREFS: Readonly<Record<string, string>> = {
	TranslateEnabled: 'translate.enabled',
	PasswordManagerEnabled: 'credentials_enable_service',
	PasswordLeakDetectionEnabled: 'profile.password_manager_leak_detection',
	AutofillAddressEnabled: 'autofill.profile_enabled',
	AutofillCreditCardEnabled: 'autofill.credit_card_enabled',
	BrowserSignin: 'signin.allowed',
	NTPContentSuggestionsEnabled: 'ntp_snippets.enable',
	PrivacySandboxPromptEnabled: 'privacy_sandbox.m1.prompt_suppressed'
};

/**
 * Which policies Chrome does not apply, from the text of chrome://prefs-internals, its own list of its
 * preferences: one a policy sets is "managed" there. For Chrome 138 on Android 9, whose chrome://policy
 * does not open.
 */
export function policiesNotApplied(text: string, policies: Readonly<Record<string, string>> = POLICY_PREFS): string[] {
	const prefs = JSON.parse(text) as Record<string, unknown>;
	return Object.entries(policies)
		.filter(([, path]) => {
			let at: unknown = prefs;
			for (const part of path.split('.')) at = (at as Record<string, unknown> | undefined)?.[part];
			const { metadata } = (at ?? {}) as { metadata?: unknown };
			return !(Array.isArray(metadata) && metadata.includes('managed'));
		})
		.map(([policy]) => policy);
}

/**
 * The TestDPC command that hands the policies to a package: its arguments only, since `testDpc`
 * sends them through `dumpsys activity service com.afwsamples.testdpc` (sent twice, TestDPC took the
 * second `dumpsys` for its command: CI run 50856409011).
 */
export function restrictionsCommand(pkg: string, policies: Readonly<Record<string, string>> = CHROMIUM_POLICIES) {
	return [
		'set-app-restrictions',
		pkg,
		...Object.entries(policies).map(([key, value]) => `${key}=${value}`)
	];
}

/**
 * Which policies a package does not hold as asked, from TestDPC's `get-app-restrictions` output.
 * Empty when all took.
 */
export function missingPolicies(output: string, policies: Readonly<Record<string, string>> = CHROMIUM_POLICIES): string[] {
	return Object.entries(policies)
		.filter(([key, value]) => !new RegExp(`\\b${key}\\b\\W+${value}\\b`).test(output))
		.map(([key]) => key);
}

/**
 * Whether a TestDPC dump reached its DeviceAdminService. `dumpsys activity service` only dumps a
 * service whose process runs: Android binds the device owner's DeviceAdminService some time after
 * `dpm set-device-owner` (and after each boot), and until then the dump is the service record with
 * `pid=(not running)` and the command never reaches TestDPC, with exit status 0.
 */
export function reachedTestDpc(output: string): boolean {
	return /^SERVICE com\.afwsamples\.testdpc\/\S+ \S+ pid=\d+/m.test(output);
}

/** Whether TestDPC answered `set-app-restrictions` for the package with its success line. */
export function restrictionsSet(output: string, pkg: string, count = Object.keys(CHROMIUM_POLICIES).length): boolean {
	return new RegExp(`^\\s*Set ${count} app restrictions for ${pkg.replace(/\./g, '\\.')}\\s*$`, 'm').test(output);
}

/**
 * A TestDPC shell command, run through its DeviceAdminService once that service's process runs.
 * Android binds the service on its own after `set-device-owner`: on API 28–30 before the next adb
 * command, on API 31+ later (CI run 50828125237: `pid=(not running)` on every Chrome job from API 31,
 * so `set-app-restrictions` never reached TestDPC). Asked again every 2 s; after 30 s TestDPC is
 * launched once to bring its process up, and home is pressed again.
 */
async function testDpc(emulator: Emulator, args: string[], timeout = 120_000): Promise<string> {
	const start = Date.now();
	let nudged = false;
	for (;;) {
		const output = await emulator.sh(['dumpsys', 'activity', 'service', 'com.afwsamples.testdpc', ...args]);
		if (reachedTestDpc(output)) return output;
		if (Date.now() - start > timeout)
			throw Error(`TestDPC's DeviceAdminService did not start within ${timeout / 1000} s, so \`${args.join(' ')}\` did not reach it:\n${output}`);
		if (!nudged && Date.now() - start > 30_000) {
			nudged = true;
			await emulator.sh(['monkey', '-p', 'com.afwsamples.testdpc', '-c', 'android.intent.category.LAUNCHER', '1']).catch(() => '');
			await delay(3000);
			await emulator.sh(['am', 'start', '-W', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.HOME']).catch(() => '');
		}
		await delay(2000);
	}
}

/**
 * Whether TestDPC is the device owner already: from `dpm list-owners` (Android 10 on), or the device
 * policy service's dump, since Android 9's `dpm` has no `list-owners` ("unknown command") and a second
 * provisioning there was refused ("device owner is already set").
 */
async function testDpcOwns(emulator: Emulator): Promise<boolean> {
	const listed = await emulator.sh(['dpm', 'list-owners']).catch(() => '');
	if (listed.includes('com.afwsamples.testdpc')) return true;
	return ownerIn(await emulator.sh(['dumpsys', 'device_policy']).catch(() => ''));
}

/** Whether a `dumpsys device_policy` names TestDPC as the device owner. */
export function ownerIn(dump: string): boolean {
	return /Device Owner:[^\n]*\n\s*admin=ComponentInfo\{com\.afwsamples\.testdpc\//.test(dump);
}

/** Installs TestDPC as the device owner (once per emulator) and hands the policies to the packages. */
export async function applyPolicies(emulator: Emulator, packages: string[], cache: string) {
	if (!(await testDpcOwns(emulator))) {
		await emulator.install([await fetchPinned(TESTDPC, cache)]);
		// Fails once any account exists on the device: the images come without one.
		await emulator.retry('Making TestDPC the device owner', () => emulator.sh(['dpm', 'set-device-owner', RECEIVER]));
	}
	for (const pkg of packages) {
		await emulator.retry(`Handing ${pkg} its policies`, async () => {
			const answer = await testDpc(emulator, restrictionsCommand(pkg));
			if (!restrictionsSet(answer, pkg)) throw Error(`TestDPC did not set them:\n${answer}`);
		});
		// With one package TestDPC prints its own restrictions: the package is named twice.
		const held = await testDpc(emulator, ['get-app-restrictions', pkg, pkg]);
		const missing = missingPolicies(held);
		if (missing.length) throw Error(`${pkg} does not hold the policies ${missing.join(', ')}:\n${held}`);
	}
}
