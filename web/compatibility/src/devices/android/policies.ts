// Chrome's and Edge's offers to translate, save passwords, fill addresses, sign in and so on have no
// flag in every version (Chrome 138 removed the `Translate` feature), but obey enterprise policies,
// which Android hands to apps through a device owner: Google's sample one, TestDPC, pinned in pins.ts.
// The policies outlive clearing the app's data and rebooting. `chrome://policy` shows whether they
// took effect (Device.inspect, checked once per run by the suite).
import type { Emulator } from './adb.ts';
import { fetchPinned } from './download.ts';
import { TESTDPC } from './pins.ts';

const RECEIVER = 'com.afwsamples.testdpc/.DeviceAdminReceiver';

/** The policies Chrome and Edge get through the device owner. TestDPC hands every value over as a string. */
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

/** The shell command that hands the policies to a package. */
export function restrictionsCommand(pkg: string, policies: Readonly<Record<string, string>> = CHROMIUM_POLICIES) {
	return [
		'dumpsys',
		'activity',
		'service',
		'com.afwsamples.testdpc',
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

/** Installs TestDPC as the device owner (once per emulator) and hands the policies to the packages. */
export async function applyPolicies(emulator: Emulator, packages: string[], cache: string) {
	const owner = await emulator.sh(['dpm', 'list-owners']).catch(() => '');
	if (!owner.includes('com.afwsamples.testdpc')) {
		await emulator.install([await fetchPinned(TESTDPC, cache)]);
		// Fails once any account exists on the device: the images come without one.
		await emulator.retry('Making TestDPC the device owner', () => emulator.sh(['dpm', 'set-device-owner', RECEIVER]));
	}
	for (const pkg of packages) {
		await emulator.retry(`Handing ${pkg} its policies`, () => emulator.sh(restrictionsCommand(pkg)));
		// With one package TestDPC prints its own restrictions: the package is named twice.
		const held = await emulator.sh(['dumpsys', 'activity', 'service', 'com.afwsamples.testdpc', 'get-app-restrictions', pkg, pkg]);
		const missing = missingPolicies(held);
		if (missing.length) throw Error(`${pkg} does not hold the policies ${missing.join(', ')}:\n${held}`);
	}
}
