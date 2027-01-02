// What a simulator that does not boot is at: the boot's own status, its processes, what its log last said. Each asked for 40 s at most.
import { spawnSync } from 'node:child_process';
const udid = process.argv[2];
const ask = (what, program, args, ms = 40_000) => {
	const begun = Date.now();
	const r = spawnSync(program, args, { encoding: 'utf8', timeout: ms, killSignal: 'SIGKILL', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] });
	console.log(`DEAD ${what} (${Math.round((Date.now() - begun) / 1000)} s, ${r.signal ?? r.status})`);
	return `${r.stdout ?? ''}${r.stderr ?? ''}`;
};
const say = (text, n = 40) => console.log(text.split('\n').filter((l) => l.trim()).slice(-n).map((l) => `DEAD   ${l.slice(0, 260)}`).join('\n'));
say(ask('load', 'sysctl', ['-n', 'vm.loadavg', 'kern.memorystatus_vm_pressure_level']));
// Through a terminal of its own, or its words stay in a buffer.
say(ask('bootstatus', 'script', ['-q', '/dev/null', 'xcrun', 'simctl', 'bootstatus', udid, '-d'], 25_000));
say(ask('the list', 'xcrun', ['simctl', 'list', 'devices', 'booted']), 6);
const ps = ask('processes', 'ps', ['-axo', 'pid,ppid,stat,etime,pcpu,rss,command']);
const own = ps.split('\n').filter((l) => /simruntime|CoreSimulator|launchd_sim|update_dyld/.test(l));
console.log(`DEAD   ${own.length} processes of the simulator`);
say(own.sort((a, b) => Number(b.trim().split(/\s+/)[4]) - Number(a.trim().split(/\s+/)[4])).slice(0, 14).map((l) => l.replace(/\/Library\/Developer\/CoreSimulator\/Volumes\/\S*?RuntimeRoot/, 'RR')).join('\n'));
say(ask('CoreSimulator log', 'bash', ['-c', 'tail -25 ~/Library/Logs/CoreSimulator/CoreSimulator.log']), 25);
say(ask('the system log', 'log', ['show', '--last', '90s', '--style', 'compact', '--predicate', 'process == "launchd_sim" OR process == "com.apple.CoreSimulator.CoreSimulatorService" OR process == "SpringBoard" OR process == "datamigrator" OR process == "backboardd"']), 40);
