import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { TimedOut } from './errors.ts';
import { CommandFailed, run, serve } from './process.ts';

const node = (script: string) => [process.execPath, ['-e', script]] as const;
const alive = (pid: number) => {
	try {
		return process.kill(pid, 0);
	} catch {
		return false;
	}
};

describe('run', () => {
	test('gives what the program said', async () => {
		const ran = await run(...node('process.stdout.write("out"); process.stderr.write("err")'), { limit: 20_000 });
		assert.deepEqual(ran, { stdout: 'out', stderr: 'err', code: 0 });
	});
	test('a long one is shown as it goes, and given too', async () => {
		const inner = `import { run } from ${JSON.stringify(new URL('./process.ts', import.meta.url).href)};
			const { stdout, stderr } = await run(process.execPath, ['-e', 'console.log("built"); console.error("warned")'], { limit: 20_000, shown: true });
			console.log('given', stdout, stderr);`;
		const { stdout, stderr } = await run(process.execPath, ['--input-type=module', '-e', inner], { limit: 30_000 });
		assert.deepEqual([stdout.split('\n'), stderr], [['built', 'given built warned'], 'warned']);
	});
	test('hands it its input, and an end of input where there is none', async () => {
		const echo = node('let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => console.log("[" + s + "]"))');
		assert.equal((await run(...echo, { limit: 20_000, input: 'in' })).stdout, '[in]');
		assert.equal((await run(...echo, { limit: 20_000 })).stdout, '[]');
	});
	test('a failure says the command, its code and its last words', () =>
		assert.rejects(run(...node('console.error("why"); process.exit(3)'), { limit: 20_000 }), (error) => {
			assert.ok(error instanceof CommandFailed);
			assert.equal(error.exitCode, 3);
			assert.equal(error.timedOut, false);
			assert.match(error.message, /ended with 3: why$/);
			return true;
		}));
	test('a code that is an answer is none', async () =>
		assert.equal((await run(...node('process.exit(1)'), { limit: 20_000, accept: [1] })).code, 1));
	// Windows' own shell says it there, in the system's language.
	test('a program that is not there', () =>
		assert.rejects(run('no-such-program-here', [], { limit: 5000 }), (error) => error instanceof CommandFailed && (process.platform === 'win32' || /did not start \(ENOENT\)/.test(error.message))));
	test('one that takes too long is ended, and the code it ends with is no answer', async () => {
		const start = Date.now();
		await assert.rejects(run(...node('process.on("SIGTERM", () => process.exit(1)); setInterval(() => {}, 1000)'), { limit: 1500, accept: [1] }), (error) => error instanceof CommandFailed && error.timedOut);
		assert.ok(Date.now() - start < 15_000);
	});
	test('ended from outside, it says why', async () => {
		const stop = new AbortController();
		const running = run(...node('setInterval(() => {}, 1000)'), { limit: 20_000, signal: stop.signal });
		setTimeout(() => stop.abort(RangeError('stopped')), 200);
		await assert.rejects(running, RangeError);
	});
	test('the event loop goes on meanwhile', async () => {
		let ticks = 0;
		const timer = setInterval(() => ticks++, 5);
		await run(...node('setTimeout(() => {}, 300)'), { limit: 20_000 });
		clearInterval(timer);
		assert.ok(ticks > 10, `${ticks}`);
	});
});

describe('serve', () => {
	const ready = (said: string) => said.includes('ready');
	test('gives the program once it is ready, and ends it when it is disposed of', async () => {
		let pid: number;
		{
			await using served = await serve(...node('setTimeout(() => console.log("ready"), 100); setInterval(() => {}, 1000)'), { ready, limit: 20_000 });
			pid = served.pid;
			assert.ok(alive(pid));
			assert.match(served.said(), /ready/);
		}
		assert.equal(alive(pid), false);
	});
	test('one that ends before it is ready fails with its words', () =>
		assert.rejects(serve(...node('console.error("port taken"); process.exit(1)'), { ready, limit: 20_000 }), /ended before it was ready: port taken/));
	// Its time passes when the test says so, once the program runs: how long one takes to start is the machine's.
	test('one that is never ready is ended', async (t) => {
		t.mock.timers.enable({ apis: ['setTimeout'] });
		const { promise: said, resolve } = Promise.withResolvers<string>();
		const ready = (all: string) => (all.includes('\n') && resolve(all), false);
		const ended = assert.rejects(serve(...node('console.log(process.pid); setInterval(() => {}, 1000)'), { ready, limit: 2000 }), TimedOut);
		const pid = Number(await Promise.race([said, ended]));
		assert.ok(pid > 0 && alive(pid));
		// Left running, it would hold this file's process open.
		t.after(() => alive(pid) && process.kill(pid));
		t.mock.timers.tick(2000);
		await ended;
		assert.equal(alive(pid), false);
	});
});
