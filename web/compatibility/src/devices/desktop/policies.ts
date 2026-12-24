// Writes the policies of prefs.ts where each build of each browser reads them, per system: the
// policy folders on Linux, Managed Preferences on macOS, the registry on Windows, and Firefox's
// policies.json. They change the whole machine, so only provisioning on a CI runner writes them
// (provision.ts asks for `system`); the plan is pure, and tested on its own.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, posix, win32 } from 'node:path';
import { CHROMIUM_POLICIES, FIREFOX_POLICIES } from './prefs.ts';

export type System = 'linux' | 'darwin' | 'win32';

/** One step: a file to write, or a command to run. `root` steps run through sudo on Linux and macOS. */
export type Step =
	/** `when`: a folder that must exist for the file to be written (an application installed). */
	| { write: string; content: string; root: boolean; when?: string }
	| { run: string; args: string[]; root: boolean; optional?: boolean };

/** Every Chromium build's managed-policy folder on Linux; each reads only its own. */
export const LINUX_CHROMIUM_FOLDERS = [
	'/etc/opt/chrome',
	'/etc/opt/chrome_for_testing',
	'/etc/chromium',
	'/etc/opt/edge',
	'/etc/brave',
	'/etc/opera',
	'/etc/vivaldi'
];
/**
 * The macOS preference domains Chromium builds read their policies from: one whole file each,
 * `/Library/Managed Preferences/<domain>.plist`, owned by root (MAC_POLICY_FOLDER).
 */
const MAC_CHROMIUM_DOMAINS = [
	'com.google.Chrome',
	'com.google.chrome.for.testing',
	'com.microsoft.Edge'
];
/** The Windows registry keys Chrome and Edge read their policies from. */
const WINDOWS_CHROMIUM_KEYS = [
	'HKLM\\SOFTWARE\\Policies\\Google\\Chrome',
	'HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge'
];
/** Where macOS keeps the machine's managed preferences, which Chrome and Edge read as forced policies. */
export const MAC_POLICY_FOLDER = '/Library/Managed Preferences';

const xml = (text: string) =>
	text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A flat dictionary as an XML property list, each value with its own type. */
export function plist(values: Record<string, boolean | number | string>) {
	const entry = ([key, value]: [string, boolean | number | string]) => {
		const typed =
			typeof value === 'boolean'
				? `<${value}/>`
				: typeof value === 'number'
					? Number.isInteger(value)
						? `<integer>${value}</integer>`
						: `<real>${value}</real>`
					: `<string>${xml(value)}</string>`;
		return `\t<key>${xml(key)}</key>\n\t${typed}\n`;
	};
	return (
		'<?xml version="1.0" encoding="UTF-8"?>\n' +
		'<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n' +
		'<plist version="1.0">\n<dict>\n' +
		Object.entries(values).map(entry).join('') +
		'</dict>\n</plist>\n'
	);
}

/** Where the system's own Firefox reads policies.json. */
export const FIREFOX_POLICY_FILES: Record<System, string> = {
	linux: '/etc/firefox/policies/policies.json',
	darwin: '/Applications/Firefox.app/Contents/Resources/distribution/policies.json',
	win32: 'C:\\Program Files\\Mozilla Firefox\\distribution\\policies.json'
};

/**
 * The steps that put every policy in place on a system. `firefoxBinaries` are Firefox executables
 * unpacked by provisioning (old releases): each reads a policies.json in `distribution` beside it.
 */
export function policySteps(system: System, firefoxBinaries: string[] = []): Step[] {
	const chromium = JSON.stringify(CHROMIUM_POLICIES);
	const firefox = JSON.stringify(FIREFOX_POLICIES);
	const steps: Step[] = [];
	const path = system === 'win32' ? win32 : posix;
	if (system === 'linux')
		for (const folder of LINUX_CHROMIUM_FOLDERS)
			steps.push({ write: `${folder}/policies/managed/ci.json`, content: chromium, root: true });
	if (system === 'darwin') {
		// Whole files, written at once: `defaults write` into these domains followed by a restart of the
		// preference daemon never reached Chrome or Edge on GitHub's Macs ("the policies took effect"
		// failed on macOS 15 and 26, runs 50716138970 and 51100995406), while the same policies as files
		// read back on a rented Mac.
		const policies = plist(CHROMIUM_POLICIES);
		for (const domain of MAC_CHROMIUM_DOMAINS)
			steps.push({ write: `${MAC_POLICY_FOLDER}/${domain}.plist`, content: policies, root: true });
		// The preference daemon may hold a domain it read before: restarted, it reads the files again.
		steps.push({ run: 'killall', args: ['cfprefsd'], root: true, optional: true });
	}
	if (system === 'win32')
		for (const key of WINDOWS_CHROMIUM_KEYS)
			for (const [name, value] of Object.entries(CHROMIUM_POLICIES))
				steps.push({
					run: 'reg',
					args: ['add', key, '/v', name, '/t', 'REG_DWORD', '/d', String(Number(value)), '/f'],
					root: false
				});
	const file = FIREFOX_POLICY_FILES[system];
	steps.push({
		write: file,
		content: firefox,
		root: system !== 'win32',
		// macOS and Windows keep it inside the application's folder, there only when it is installed.
		...(system !== 'linux' && { when: path.dirname(path.dirname(file)) })
	});
	for (const binary of firefoxBinaries)
		steps.push({
			write: path.join(path.dirname(binary), 'distribution', 'policies.json'),
			content: firefox,
			root: false
		});
	return steps;
}

function run(command: string, args: string[], root: boolean, input?: string) {
	const [program, all] =
		root && process.platform !== 'win32' ? ['sudo', [command, ...args]] : [command, args];
	const done = spawnSync(program, all, { input, encoding: 'utf8' });
	if (done.error) throw done.error;
	if (done.status !== 0)
		throw Error(`${program} ${all.join(' ')} failed (${done.status}): ${done.stderr.trim()}`);
}

/** Carries the steps out, in order. */
export function writePolicies(steps: Step[]) {
	for (const step of steps) {
		if ('run' in step) {
			try {
				run(step.run, step.args, step.root);
			} catch (error) {
				if (!step.optional) throw error;
			}
			continue;
		}
		if (step.when && !existsSync(step.when)) continue;
		const folder = dirname(step.write);
		if (process.platform === 'win32') {
			run(
				'powershell',
				[
					'-NoProfile',
					'-Command',
					`New-Item -ItemType Directory -Force -Path '${folder}' | Out-Null`
				],
				false
			);
			run(
				'powershell',
				[
					'-NoProfile',
					'-Command',
					`[IO.File]::WriteAllText('${step.write}', [Console]::In.ReadToEnd())`
				],
				false,
				step.content
			);
		} else {
			run('mkdir', ['-p', folder], step.root);
			run('tee', [step.write], step.root, step.content);
		}
	}
}
