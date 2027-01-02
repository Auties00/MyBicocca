// The setup's commands: one that brings nothing is ended with all it started and run once more, and the second time
// the job is told that its machine is at fault. Real processes, with minutes made short.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { LONGEST, QUIET, SETUP_STOPPED, SetupStopped, progress, quietFor, steadily, steadilySync, talking } from './steadily.ts';

const dir = mkdtempSync(join(tmpdir(), 'steadily-'));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

/** A command of Node's own; `runs()` counts how often it was started, in a file. */
function command(name: string, body: string) {
	const count = join(dir, `${name}.count`);
	const file = join(dir, `${name}.mjs`);
	writeFileSync(file, `import { appendFileSync, readFileSync } from 'node:fs';\nimport { spawn } from 'node:child_process';\nappendFileSync(${JSON.stringify(count)}, 'x');\nconst run = readFileSync(${JSON.stringify(count)}, 'utf8').length;\n${body}`);
	return { args: [file], runs: () => (existsSync(count) ? readFileSync(count, 'utf8').length : 0) };
}
/** Long enough for a busy machine to start Node in, where no stop is wanted. */
const LONG = 20_000;
const options = (lines: string[] = [], quiet = 4000) => ({ quiet, pause: 0, log: (line: string) => void lines.push(line) });
const alive = (pid: number) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};

describe('a command that brings nothing', () => {
	test('is ended with what it started, then run once more', { timeout: 60_000 }, async () => {
		const pids = join(dir, 'pids');
		const { args, runs } = command('once', `if (run === 1) {
	const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' });
	appendFileSync(${JSON.stringify(pids)}, process.pid + ' ' + child.pid);
	console.log('Get:1 a package');
	setInterval(() => {}, 1000);
} else console.log('done');`);
		const lines: string[] = [];
		await steadily(process.execPath, args, options(lines));
		assert.equal(runs(), 2);
		assert.deepEqual(readFileSync(pids, 'utf8').split(' ').map(Number).filter(alive), [], 'both processes are gone');
		assert.match(lines.join('\n'), /::warning title=Setup::.*brought nothing for 4 s \(last: Get:1 a package\): it runs once more/);
		assert.equal(lines.at(-1), 'done');
	});

	test('twice ends the setup, with what it last did', { timeout: 60_000 }, async () => {
		const { args, runs } = command('twice', `console.log('Waiting for headers'); process.on('SIGTERM', () => { console.log('received signal 15'); setTimeout(process.exit, 200); }); setInterval(() => {}, 1000);`);
		await assert.rejects(steadily(process.execPath, args, options()), (error: Error) => {
			assert.ok(error instanceof SetupStopped);
			assert.match(error.message, new RegExp(`^${SETUP_STOPPED}: .*brought nothing for 4 s \\(last: Waiting for headers\\), then once more brought nothing`));
			return true;
		});
		assert.equal(runs(), 2);
	});

	test('although it speaks of its failures, or says the same again and again', { timeout: 60_000 }, async () => {
		const { args } = command('dead-mirror', `let n = 0;
setInterval(() => {
	n++;
	console.log('Ign:' + n + ' http://archive.ubuntu.com noble InRelease');
	console.log('dlstatus:1:12.5:Retrieving file 1 of 5 (' + n + 's remaining)');
}, 200);`);
		await assert.rejects(steadily(process.execPath, args, options()), SetupStopped);
	});
});

test('a slow command that goes on is let go on, past the limit', { timeout: 60_000 }, async () => {
	const { args, runs } = command('slow', `let n = 0;
const timer = setInterval(() => {
	process.stdout.write('dlstatus:1:' + ++n + ':Retrieving\\r');
	if (n === 30) { clearInterval(timer); console.log('done'); }
}, 300);`);
	const lines: string[] = [];
	await steadily(process.execPath, args, options(lines, 6000));
	assert.equal(runs(), 1);
	assert.deepEqual(lines, ['done'], 'and its telling is not in the log');
});

test('one that brings a little all the while is ended too, when it has taken too long', { timeout: 60_000 }, async () => {
	const { args, runs } = command('drops', `let n = run * 1000;
setInterval(() => console.log('Get:' + ++n + ' a package'), 100);`);
	await assert.rejects(steadily(process.execPath, args, { ...options([], LONG), longest: 4000 }), (error: Error) => error instanceof SetupStopped && /was not through after 4 s \(last: Get:1\d+ a package\), then once more was not through/.test(error.message));
	assert.equal(runs(), 2);
});

test('one that fails runs once more too, and its second failure is its own, not the machine’s', { timeout: 60_000 }, async () => {
	const once = command('fails-once', `if (run === 1) process.exit(100);`);
	await steadily(process.execPath, once.args, options([], LONG));
	assert.equal(once.runs(), 2);
	const always = command('fails', `console.log('E: Unable to locate package'); process.exitCode = 100;`);
	await assert.rejects(steadily(process.execPath, always.args, options([], LONG)), (error: Error) => !(error instanceof SetupStopped) && /ended with 100 \(last: E: Unable to locate package\), twice/.test(error.message));
	assert.equal(always.runs(), 2);
});

test('one that reaches no server is the machine’s', { timeout: 60_000 }, async () => {
	for (const [name, words] of [['apt', 'E: Failed to fetch http://archive.ubuntu.com/x.deb  Unable to connect'], ['npm', 'npm error network request to https://registry.npmjs.org/yaml failed, reason: ETIMEDOUT'], ['npm-404', 'npm error code E404'], ['npm-503', 'npm error code E503'], ['sdkmanager-cut', 'Failed to download package archive for system-images/android-36/google_apis/x86_64: closed'], ['sdkmanager', 'Failed to connect to remote repository']]) {
		const { args } = command(`no-network-${name}`, `console.error(${JSON.stringify(words)}); console.error('the end'); process.exitCode = 1;`);
		await assert.rejects(steadily(process.execPath, args, options([], LONG)), SetupStopped);
	}
});

test('the reason has npm’s code, not where its log is', { timeout: 60_000 }, async () => {
	const { args } = command('npm-words', `console.error('npm error code E404\\nnpm error 404 Not Found - GET https://registry.npmjs.org/x.tgz\\nnpm error 404\\nnpm error A complete log of this run can be found in: x.log'); process.exitCode = 1;`);
	await assert.rejects(steadily(process.execPath, args, options([], LONG)), /\(last: npm error code E404\), then once more ended with 1 \(last: npm error code E404\)$/);
});

test('npm’s own faults stay ours: a lockfile that does not fit, or a package that is not the one it names', { timeout: 60_000 }, async () => {
	for (const code of ['EUSAGE', 'EINTEGRITY']) {
		const { args } = command(`npm-${code}`, `console.error('npm error code ${code}'); process.exitCode = 1;`);
		await assert.rejects(steadily(process.execPath, args, options([], LONG)), (error: Error) => !(error instanceof SetupStopped));
	}
});

test('as a command: the reason goes to the job’s later steps, and its exit code says which kind it was', { timeout: 60_000 }, () => {
	const env = join(dir, 'github-env');
	const run = (args: string[], quiet = LONG) => spawnSync(process.execPath, [new URL('./steadily.ts', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'), process.execPath, ...args], { encoding: 'utf8', env: { ...process.env, GITHUB_ENV: env, MYBICOCCA_QUIET_MS: String(quiet) } });
	const stopped = run(command('cli-stands', `setInterval(() => {}, 1000);`).args, 1500);
	assert.equal(stopped.status, 75, stopped.stderr);
	assert.match(readFileSync(env, 'utf8'), new RegExp(`^MYBICOCCA_SETUP_STOPPED=${SETUP_STOPPED}: .*last: not a word.*\\n$`));
	rmSync(env);
	assert.equal(run(command('cli-fails', `process.exit(3);`).args).status, 1);
	assert.equal(existsSync(env), false, 'an ordinary failure is no fault of the machine');
	assert.equal(run(command('cli-passes', '').args).status, 0);
});

test('code that waits for its commands gets the same errors', { timeout: 60_000 }, () => {
	process.env.MYBICOCCA_QUIET_MS = '1500';
	const env = process.env.GITHUB_ENV;
	delete process.env.GITHUB_ENV;
	try {
		assert.throws(() => steadilySync(process.execPath, command('sync-stands', `setInterval(() => {}, 1000);`).args), SetupStopped);
		process.env.MYBICOCCA_QUIET_MS = String(LONG);
		assert.throws(() => steadilySync(process.execPath, command('sync-fails', `process.exit(3);`).args), (error: Error) => !(error instanceof SetupStopped) && /ended with 3/.test(error.message));
		steadilySync(process.execPath, command('sync-passes', '').args);
	} finally {
		delete process.env.MYBICOCCA_QUIET_MS;
		if (env !== undefined) process.env.GITHUB_ENV = env;
	}
});

test('one that never tells its progress has only the limit in all', () => {
	assert.deepEqual(['sudo', 'npm', 'docker', 'brew', 'winget', '/sdk/bin/sdkmanager'].map(quietFor), [QUIET, QUIET, QUIET, LONGEST, LONGEST, LONGEST]);
});

test('apt and npm are asked to tell their progress, and apt to wait for a lock', () => {
	assert.deepEqual(talking(['sudo', 'env', 'A=b', 'apt-get', 'install', '-y', 'xvfb']), ['sudo', 'env', 'A=b', 'apt-get', '-o', 'APT::Status-Fd=1', '-o', 'DPkg::Lock::Timeout=60', 'install', '-y', 'xvfb']);
	assert.deepEqual(talking(['npm', 'ci']), ['npm', '--loglevel=http', 'ci']);
	assert.deepEqual(talking(['docker', 'pull', 'x']), ['docker', 'pull', 'x']);
	assert.equal(progress('npm http fetch GET https://registry.npmjs.org/yaml attempt 1 failed with ETIMEDOUT'), '');
	assert.equal(progress('Err:5 http://archive.ubuntu.com noble InRelease'), '');
	assert.equal(progress('dlstatus:3:12.0417:Retrieving file 3 of 99'), progress('dlstatus:3:12.9800:Retrieving file 3 of 99'), 'a few bytes are no progress');
	assert.equal(progress('Get:5 http://archive.ubuntu.com noble InRelease'), 'Get:5 http://archive.ubuntu.com noble InRelease');
});

test('no job sets its machine up from the network in another way', () => {
	const root = new URL('../../../../.github/', import.meta.url);
	const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((file) => /\.ya?ml$/.test(file));
	assert.ok(files.length > 10, files.join(' '));
	const found = files.flatMap((file) =>
		readFileSync(new URL(file.replaceAll('\\', '/'), root), 'utf8')
			.split(/\r?\n/)
			.map((line, i) => ({ line: line.trim(), at: `${file}:${i + 1}` }))
			.filter(({ line }) => !line.startsWith('#') && /\b(npm (ci|install|i)|apt(-get)? (update|install)|sdkmanager"? +--|appium driver install|brew install|docker pull|pip3? install)\b/.test(line) && !/\bsteadily\b/.test(line))
	);
	assert.deepEqual(found, []);
});

test('what is installed has every package below it from a lockfile, and is not asked for by name', () => {
	const root = new URL('../../../../.github/', import.meta.url);
	const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((file) => /\.(ya?ml|sh)$/.test(file) && !file.includes('node_modules'));
	const byName = /\bnpx\s+(-\S+\s+)*(-y|--yes)\b|\bnpx\s+(-\S+\s+)*@?[\w/-]+@|\bnpm\s+(-\S+\s+)*(install|i|exec)\b(?!.*--package-lock-only)|\bappium\s+(driver|plugin)\s+install\b|\bpip3?\s+install\b/;
	const found = files.flatMap((file) =>
		readFileSync(new URL(file.replaceAll('\\', '/'), root), 'utf8')
			.split(/\r?\n/)
			.filter((line) => !line.trim().startsWith('#') && byName.test(line))
			.map((line) => `${file}: ${line.trim()}`)
	);
	assert.deepEqual(found, []);
	for (const words of ['npx --yes wrangler@4 r2', 'npx wrangler@4', 'npm install -g "appium@$APPIUM"', 'npm --loglevel=http i x', 'appium driver install uiautomator2']) assert.match(words, byName);
	for (const words of ['npx wrangler deploy', 'npm ci', 'npx tsc -p packages/data-api']) assert.doesNotMatch(words, byName);
});

test('every emulator’s system image is there before the action that starts it, which asks for it only once', () => {
	const root = new URL('../../../../.github/', import.meta.url);
	const read = (file: string) => readFileSync(new URL(file, root), 'utf8').replaceAll('\r\n', '\n');
	const fetched = /steadily\.ts \S*sdkmanager"? --install emulator .*("\$IMAGE"|"system-images;android-)/;
	assert.match(read('actions/android-host/action.yml'), fetched);
	let started = 0;
	for (const file of readdirSync(new URL('workflows/', root)))
		for (const job of read(`workflows/${file}`).split(/\n(?=  [\w-]+:\n)/)) {
			const starts = job.indexOf('uses: reactivecircus/android-emulator-runner@');
			if (starts < 0) continue;
			started++;
			const before = job.slice(0, starts);
			assert.ok(fetched.test(before) || /uses: \.\/\.github\/actions\/android-host\n        with:\n          system-image: \S/.test(before), file);
		}
	assert.ok(started >= 4, String(started));
});

test('every job sets up Node 24 before it runs a script of ours: from 23.6 to 24.2 Node does nothing with one, and says so to nobody', () => {
	const root = new URL('../../../../.github/', import.meta.url);
	const lines = (file: string) => readFileSync(new URL(file, root), 'utf8').split(/\r?\n/).map((line) => line.trim()).filter((line) => !line.startsWith('#'));
	let checked = 0;
	const walk = (file: string, job: string[], node = 0): number => {
		for (const line of job) {
			node = Number(/^node-version: ['"]?(\d+)/.exec(line)?.[1] ?? node);
			const action = /\buses: \.\/\.github\/(actions\/[\w-]+)/.exec(line)?.[1];
			if (action) node = walk(`${file} > ${action}`, lines(`${action}/action.yml`), node);
			if (!/(?:^|[^\w-])node \S+\.ts\b/.test(line)) continue;
			checked++;
			assert.ok(node >= 24, `${file}: ${node ? `Node ${node}` : 'whatever Node the machine has'} runs \`${line}\``);
		}
		return node;
	};
	for (const file of readdirSync(new URL('workflows/', root))) {
		const jobs = readFileSync(new URL(`workflows/${file}`, root), 'utf8').replaceAll('\r\n', '\n').split('\njobs:\n')[1] ?? '';
		for (const job of jobs.split(/\n(?=  [\w-]+:\n)/)) walk(file, job.split('\n').map((line) => line.trim()).filter((line) => !line.startsWith('#')));
	}
	assert.ok(checked > 40, `only ${checked} found`);
});
