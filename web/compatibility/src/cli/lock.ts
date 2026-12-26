// Pins older desktop releases in releases.lock.json (src/pins/lock.ts), each `browser:major` asked
// for, and with `--matrix` every old release the matrix asks for that is not pinned yet. The weekly
// pins job runs it in a process of its own (src/pins/refresh.ts).
//
//   node src/cli/lock.ts chrome:91 firefox:115 msedge:109 chromedriver:138 ... [--matrix]
import { parseArgs } from 'node:util';
import type { OldBrowser } from '../config/support.ts';
import { readLock, type Lock } from '../devices/desktop/releases.ts';
import { chromedriver, pin, write } from '../pins/lock.ts';

const { positionals, values } = parseArgs({
	allowPositionals: true,
	options: { matrix: { type: 'boolean' } }
});
const lock: Lock = readLock();
const linux = (lock.linux ??= {});
const specs = [...positionals];
if (values.matrix) {
	const { targets } = await import('../config/matrix.ts');
	for (const t of targets)
		if (t.kind === 'old' && !linux[t.browser as OldBrowser]?.[t.old])
			specs.push(`${t.browser}:${t.old}`);
}
for (const spec of specs) {
	const [key, major] = spec.split(':') as [OldBrowser | 'chromedriver', string];
	if (
		!['chrome', 'firefox', 'msedge', 'chromedriver'].includes(key) ||
		!/^\d+$/.test(major ?? '')
	)
		throw Error(`Not browser:major: ${spec}`);
	const release =
		key === 'chromedriver'
			? ((linux.chromedriver ??= {})[major] = await chromedriver(Number(major)))
			: ((linux[key] ??= {})[major] = await pin(key, Number(major)));
	console.log(`${key} ${major}: ${release.version}`);
	// Written after each, so that a failure keeps what was pinned before it.
	write(lock);
}
write(lock);
