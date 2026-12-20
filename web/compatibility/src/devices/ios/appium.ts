// One Appium server per screen process, on a free loopback port, logging to the results.
import { spawn, type ChildProcess } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { until } from './shell.ts';

async function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = createServer();
		server.unref();
		server.on('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const address = server.address();
			server.close(() => (typeof address === 'object' && address ? resolve(address.port) : reject(Error('No free port'))));
		});
	});
}

export class Appium {
	private child?: ChildProcess;
	port = 0;

	private readonly log: string;

	constructor(log: string) {
		this.log = log;
	}

	get url() {
		return `http://127.0.0.1:${this.port}`;
	}

	async running() {
		if (!this.child || this.child.exitCode !== null) return false;
		return fetch(`${this.url}/status`, { signal: AbortSignal.timeout(5000) }).then(
			(answer) => answer.ok,
			() => false
		);
	}

	async start() {
		if (await this.running()) return;
		await this.stop();
		this.port = await freePort();
		const log = createWriteStream(this.log, { flags: 'a' });
		const child = spawn('appium', ['--address', '127.0.0.1', '--port', String(this.port), '--log-no-colors', '--log-timestamp'], {
			stdio: ['ignore', 'pipe', 'pipe']
		});
		child.stdout?.pipe(log);
		child.stderr?.pipe(log);
		let failed: Error | undefined;
		child.on('error', (error) => (failed = error));
		// Not left behind when this process ends.
		const kill = () => child.kill('SIGKILL');
		process.once('exit', kill);
		child.once('exit', () => {
			process.off('exit', kill);
			log.end();
		});
		this.child = child;
		await until('the Appium server', 120000, async () => {
			if (failed) throw Error(`Appium did not start: ${failed.message}`);
			if (child.exitCode !== null) throw Error(`Appium ended with ${child.exitCode}; see ${this.log}`);
			return this.running();
		});
	}

	async stop() {
		const child = this.child;
		this.child = undefined;
		if (!child || child.exitCode !== null) return;
		child.kill('SIGTERM');
		await Promise.race([new Promise((done) => child.once('exit', done)), delay(10000)]);
		if (child.exitCode === null) child.kill('SIGKILL');
	}
}
