// What reactivecircus/android-emulator-runner is asked for, per target, so every job's emulator is
// started the same way: the target's system image (cached by the workflow), its device profile (the
// foldables' real hinge profiles included), and a cold boot each time.
//
// In the workflow, a step before the runner writes these as outputs and the runner reads them:
//   node src/devices/android/emulator.ts '<target JSON>'   →   $GITHUB_OUTPUT (and the target, as
//   MYBICOCCA_TARGET, to $GITHUB_ENV for android-host's cache of pinned files)
// and the runner's `script:` then runs the job (`node src/cli/run.ts <target-id>`), which provisions
// through provision.ts. Locally, with no emulator attached, `boot` starts one with the same settings.
import { type ChildProcess, spawn } from 'node:child_process';
import { openSync } from 'node:fs';
import { appendFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { CheckedTarget } from '../../config/schema.ts';
import type { AndroidTarget } from './browsers.ts';

/**
 * The emulator's own options. No window, audio or boot animation; software rendering (the hosted
 * runners have no GPU); no back camera; and no snapshot, loaded or saved, so each boot is cold and
 * the same.
 */
const EMULATOR_OPTIONS = '-no-window -gpu swiftshader_indirect -noaudio -no-boot-anim -camera-back none -no-snapshot';

interface RunnerInputs {
	'api-level': string;
	target: 'google_apis' | 'google_apis_playstore';
	arch: 'x86_64';
	profile: string;
	cores: string;
	'ram-size': string;
	/** Recent images leave too little room to stage a large APK without it. */
	'disk-size': string;
	'avd-name': string;
	'emulator-options': string;
	/** Off: the animator scale stays (browsers read 0 as reduced motion); provisioning sets the rest. */
	'disable-animations': 'false';
	'disable-spellchecker': 'true';
	'emulator-boot-timeout': string;
}

export function runnerInputs(target: AndroidTarget): RunnerInputs {
	return {
		'api-level': target.api,
		target: target.image === 'playstore' ? 'google_apis_playstore' : 'google_apis',
		arch: 'x86_64',
		profile: target.device,
		cores: '4',
		'ram-size': '4096M',
		'disk-size': '8192M',
		'avd-name': 'ci',
		'emulator-options': EMULATOR_OPTIONS,
		'disable-animations': 'false',
		'disable-spellchecker': 'true',
		'emulator-boot-timeout': '900'
	};
}

/**
 * The SDK packages besides the system image: the emulator, adb, and build-tools for aapt2, which
 * reads a downloaded Chrome's or WebView's manifest (provision.ts).
 */
const SDK_PACKAGES = ['emulator', 'platform-tools', 'build-tools;36.0.0'] as const;

/** The SDK package of the target's system image, as sdkmanager names it (and the workflow caches it). */
export function systemImage(target: AndroidTarget): string {
	return `system-images;android-${target.api};${runnerInputs(target).target};x86_64`;
}

/** Parses a target given as JSON, as the matrix carries it. */
export function parseTarget(json: string): AndroidTarget {
	const target = CheckedTarget.parse(JSON.parse(json));
	if (target.kind !== 'android') throw Error(`${target.id} is not an Android target`);
	return target;
}

/**
 * Starts an emulator here as the runner would, for reproducing a job locally. Needs ANDROID_HOME with
 * cmdline-tools; leaves the emulator running.
 */
export async function boot(target: AndroidTarget): Promise<void> {
	const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
	if (!sdk) throw Error('Set ANDROID_HOME to boot an emulator locally');
	const inputs = runnerInputs(target);
	const windows = process.platform === 'win32';
	// On Windows both tools are batch files, which only a shell runs, and which split an argument at
	// its semicolons (every package's name has some) unless it is quoted.
	const tool = (name: string, args: string[]) =>
		spawn(
			windows ? `"${join(sdk, 'cmdline-tools', 'latest', 'bin', name)}.bat"` : join(sdk, 'cmdline-tools', 'latest', 'bin', name),
			windows ? args.map((a) => `"${a}"`) : args,
			{ stdio: ['pipe', 'inherit', 'inherit'], shell: windows, timeout: 30 * 60_000, killSignal: 'SIGKILL' }
		);
	const ended = (name: string, child: ChildProcess) =>
		new Promise<void>((done, fail) => {
			child.on('error', fail);
			child.on('exit', (code) => (code === 0 ? done() : fail(Error(`${name} exited with ${code}`))));
		});
	const install = tool('sdkmanager', [...SDK_PACKAGES, systemImage(target)]);
	install.stdin?.end();
	await ended('sdkmanager', install);
	const create = tool('avdmanager', [
		'create', 'avd', '--force', '--name', inputs['avd-name'], '--package', systemImage(target), '--device', inputs.profile
	]);
	create.stdin?.end('no\n');
	await ended('avdmanager', create);
	// The data partition as the workflow's emulator action sets it: the emulator's own option refuses
	// more than 2047 MB.
	const avds = process.env.ANDROID_AVD_HOME ?? join(homedir(), '.android', 'avd');
	await appendFile(join(avds, `${inputs['avd-name']}.avd`, 'config.ini'), `disk.dataPartition.size=${inputs['disk-size']}\n`);
	const log = join(tmpdir(), 'mybicocca-emulator.log');
	console.log(`The emulator's log: ${log}`);
	const output = openSync(log, 'w');
	const emulator = spawn(
		join(sdk, 'emulator', 'emulator'),
		[
			'-avd', inputs['avd-name'],
			'-cores', inputs.cores,
			'-memory', inputs['ram-size'].replace(/M$/, ''),
			...inputs['emulator-options'].split(' ')
		],
		{ detached: true, stdio: ['ignore', output, output], windowsHide: true }
	);
	emulator.unref();
}

if (import.meta.main) {
	const target = parseTarget(process.argv[2] ?? process.env.MYBICOCCA_TARGET ?? '');
	const inputs = { ...runnerInputs(target), 'system-image': systemImage(target) };
	const lines = Object.entries(inputs).map(([k, v]) => `${k}=${v}`).join('\n') + '\n';
	if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, lines);
	else process.stdout.write(lines);
	// The target, for the job's later steps: android-host caches its pinned files by hash (download.ts).
	if (process.env.GITHUB_ENV) await appendFile(process.env.GITHUB_ENV, `MYBICOCCA_TARGET=${JSON.stringify(target)}\n`);
}
