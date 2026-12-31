// Probe, not part of the suite: what Chrome on the emulator lists and holds, every few seconds, beside the
// suite: each change of its DevTools targets, a word from each page that stays, its processes and memory.
import { execFile, spawn } from 'node:child_process';
import { appendFileSync, createWriteStream, mkdirSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
const DIR = process.env.PROBE_DIR ?? '.';
mkdirSync(DIR, { recursive: true });
const note = (line) => appendFileSync(`${DIR}/watch.txt`, `${new Date().toISOString().slice(11, 19)} ${line}\n`);
const run = promisify(execFile);
const S = ['-s', process.env.ANDROID_SERIAL ?? 'emulator-5554'];
const adb = async (...a) => (await run('adb', [...S, ...a], { timeout: 30_000, maxBuffer: 1 << 28 }).catch((e) => ({ stdout: `(${String(e.message).split('\n')[0]})` }))).stdout;
const PKG = process.env.PROBE_PKG ?? 'com.android.chrome';
const SOCKET = process.env.PROBE_SOCKET ?? 'chrome_devtools_remote';
const PORT = 9555;
const get = async (path) => (await fetch(`http://127.0.0.1:${PORT}${path}`, { signal: AbortSignal.timeout(8000) })).json();
const ask = (url, method, params = {}, ms = 6000) =>
	new Promise((done) => {
		let ws;
		const end = (word) => { clearTimeout(timer); try { ws?.close(); } catch {} done(word); };
		const timer = setTimeout(() => end(`no answer in ${ms} ms`), ms);
		try {
			ws = new WebSocket(url);
			ws.onopen = () => ws.send(JSON.stringify({ id: 1, method, params }));
			ws.onmessage = (m) => { const a = JSON.parse(m.data); if (a.id === 1) end(JSON.stringify(a.result ?? a.error).slice(0, 700)); };
			ws.onerror = (e) => end(`socket error ${e.message ?? ''}`);
		} catch (e) { end(`socket: ${e.message}`); }
	});
const log = spawn('adb', [...S, 'logcat', '-v', 'time', '-b', 'main,system,events,crash'], { stdio: ['ignore', 'pipe', 'ignore'] });
log.stdout.pipe(createWriteStream(`${DIR}/logcat.txt`));
let before = '';
const since = new Map();
const asked = new Set();
const silent = [];
for (let round = 0; ; round++) {
	if (round % 15 === 0) await adb('forward', `tcp:${PORT}`, `localabstract:${SOCKET}`);
	const list = await get('/json/list').catch((e) => String(e.message ?? e));
	const now = typeof list === 'string' ? list : list.map((t) => `${t.type} ${t.id.slice(0, 8)} ${t.url.slice(0, 90)}${t.attached === false ? '' : ''} «${(t.title ?? '').slice(0, 30)}» ${String(t.description ?? '').replace(/\s+/g, '').slice(0, 160)}`).sort().join('\n         ');
	if (now !== before) note(`targets:\n         ${now}`);
	before = now;
	if (typeof list !== 'string') {
		const pages = list.filter((t) => t.type === 'page');
		for (const id of since.keys()) if (!pages.some((t) => t.id === id)) since.delete(id);
		for (const t of pages) {
			if (!since.has(t.id)) since.set(t.id, Date.now());
			if (pages.length > 1 && Date.now() - since.get(t.id) > 15_000 && !asked.has(t.id)) {
				asked.add(t.id);
				note(`asked ${t.id.slice(0, 8)}: ${await ask(t.webSocketDebuggerUrl, 'Runtime.evaluate', { expression: 'JSON.stringify([location.href,document.visibilityState,document.readyState,innerWidth,innerHeight,performance.now(),history.length])' })}`);
				note(`its info: ${await ask(t.webSocketDebuggerUrl, 'Target.getTargetInfo')}`);
				await adb('shell', 'screencap -p /data/local/tmp/p.png');
				await adb('pull', '/data/local/tmp/p.png', `${DIR}/pages-${asked.size}.png`);
				note(`every target: ${await ask((await get('/json/version')).webSocketDebuggerUrl, 'Target.getTargets')}`);
			}
		}
	}
	// Every page asked for its word each minute; ten minutes after the first that gives none, the suite is ended.
	if (round % 15 === 7 && typeof list !== 'string')
		for (const t of list.filter((t) => t.type === 'page' && Date.now() - (since.get(t.id) ?? Date.now()) > 15_000)) {
			const word = await ask(t.webSocketDebuggerUrl, 'Runtime.evaluate', { expression: '1' }, 20_000);
			if (/no answer|socket/.test(word)) {
				note(`${t.id.slice(0, 8)} ${t.url} says: ${word}`);
				silent.push(Date.now());
				if (silent.length === 2) {
					note(`top:\n${await adb('shell', 'dumpsys activity top | head -150')}`);
					note(`browser: ${await ask((await get('/json/version').catch(() => ({}))).webSocketDebuggerUrl, 'Target.getTargets')}`);
					note(`memory:\n${await adb('shell', `dumpsys meminfo ${PKG} | head -60`)}`);
					note(`trace:\n${await adb('shell', `cmd activity trace-ipc stop 2>&1 | head -3; dumpsys activity processes ${PKG} | head -80`)}`);
				}
			}
		}
	if (process.env.PROBE_END === '1' && silent.length > 1 && Date.now() - silent[0] > 480_000) {
		note('ending the suite');
		await run('pkill', ['-f', 'src/cli/(run|screen).ts']).catch(() => {});
		break;
	}
	if (round % 8 === 0) {
		const ps = await adb('shell', `ps -A -o PID,RSS,THCNT,NAME | grep -i ${PKG}; cat /proc/meminfo | head -3; cat /proc/loadavg`);
		note(`processes:\n${ps.trim()}`);
	}
	if (round % 60 === 0) note(`tabs:\n${(await adb('shell', `dumpsys activity activities | grep -iE "Hist |topResumed|Task\\{" | head -20`)).trim()}`);
	await delay(4000);
}
