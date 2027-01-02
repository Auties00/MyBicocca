// A clock for unit tests whose waiting is our own code's: with nothing else left to run, it goes on to the next
// timer at once. The waits keep their order and their lengths as the tests see them (`Date.now()`,
// `performance.now()`), and take no time: `import '../jumpingClock.ts'`, before any other import.
//
// While a file is read or written, or a program or a connection is open, it goes at the pace of a real clock, so
// that no time limit passes before the answer. Node does not tell of what it does beside us in zlib (so pngjs
// without `sync`) and crypto (scrypt, `crypto.subtle`), and a chain of `setImmediate` is not seen either: a limit of
// ours around one of these passes at once. A test of such a limit keeps the real clock, as does one that measures
// time, or starts programs or servers for most of its own. node:test's own limit for a test is always real.
import FakeTimers from '@sinonjs/fake-timers';
import { syncBuiltinESMExports } from 'node:module';
import { after } from 'node:test';

const { setImmediate: turn, performance: real } = globalThis;
const realNow = real.now.bind(real);
const open = () => process.getActiveResourcesInfo().filter((name) => /^(FSReq|CloseReq|Process|TCP|Pipe|Worker|MessagePort)/.test(name)).length;
/** What was open before any test: this process's own output. */
const own = open();

const clock = FakeTimers.install({
	now: Date.now(),
	// `setImmediate` stays Node's: work that only waits its turn needs no clock.
	toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'],
	shouldClearNativeTimers: true
});
// For `import { setTimeout } from 'node:timers/promises'`, in modules loaded before this one too.
syncBuiltinESMExports();

let done = false;
// Going on from turn to turn keeps the process alive: ended once the file's tests are.
after(() => {
	done = true;
	clock.uninstall();
});

void (async () => {
	for (let last = realNow(); !done; ) {
		await new Promise(turn);
		const now = realNow();
		const passed = now - last;
		last = now;
		if (done) return;
		if (open() > own) await clock.tickAsync(passed);
		else if (clock.countTimers()) {
			const before = clock.now;
			await clock.nextAsync();
			// Node's shortest wait is 1 ms, one of 0 too: a loop that polls every 0 ms until a time has passed must end.
			if (clock.now === before) await clock.tickAsync(1);
		}
	}
})();
