// What the simulators' dyld shared caches are at: `look` says it, `update` also waits until they are built (10 min at most).
import { spawnSync } from 'node:child_process';
const [what = 'look', when = ''] = process.argv.slice(2);
const ask = (program, args, ms = 60_000) => {
	const begun = Date.now();
	const r = spawnSync(program, args, { encoding: 'utf8', timeout: ms, killSignal: 'SIGKILL', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] });
	return { text: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim(), took: Math.round((Date.now() - begun) / 1000), end: r.signal ?? r.status };
};
const say = (title, { text, took, end }, n = 25) => console.log([`CACHE ${when} ${title} (${took} s, ${end})`, ...text.split('\n').filter((l) => l.trim()).slice(0, n).map((l) => `CACHE   ${l.slice(0, 240)}`)].join('\n'));
if (what === 'help') {
	say('help', ask('xcrun', ['simctl', 'runtime', 'dyld_shared_cache', '--help']), 40);
	say('help of update', ask('xcrun', ['simctl', 'runtime', 'dyld_shared_cache', 'update', '--help']), 40);
	say('the folders', ask('bash', ['-c', 'ls -la /Library/Developer/CoreSimulator/Caches/dyld ~/Library/Developer/CoreSimulator/Caches/dyld /Library/Developer/CoreSimulator/Caches/dyld/*/* 2>&1']), 40);
}
const ps = ask('ps', ['-axo', 'pid,etime,pcpu,rss,command']);
ps.text = ps.text.split('\n').filter((l) => /dyld|simruntime.*scan|runtime.*verif|syspolicyd|XprotectService|simdiskimaged|CoreSimulatorService/i.test(l) && !/cache\.mjs/.test(l)).join('\n');
say('builders', ps, 15);
const list = ask('xcrun', ['simctl', 'runtime', 'list', '-j']);
list.text = list.text.split('\n').filter((l) => /version|state|build|cache|sign/i.test(l)).join('\n');
say('runtimes', list, 60);
if (what === 'update') say('UPDATE', ask('xcrun', ['simctl', 'runtime', 'dyld_shared_cache', 'update', '--all'], 600_000), 20);
