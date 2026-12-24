// A test file for tests/scenario.test.ts: a context with a fake device and site, and scenarios that
// die, hang, skip or fail as the case (MYBICOCCA_FIXTURE_CASE) asks. What the fake device saw is
// appended to MYBICOCCA_FIXTURE_LOG, one line per event; the restarts left are in the results folder.
import { appendFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { targets } from '../../config/matrix.ts';
import { DeviceDied, Unsupported, type Device, type DeviceInfo } from '../../devices/device.ts';
import { lease } from '../../devices/desktop/lease.ts';
import type { Site } from '../../site/contract.ts';
import { begin, hooks, scenario, skip, start, undo, type Context } from '../context.ts';
import { messageOf } from '../../errors.ts';

const which = process.env.MYBICOCCA_FIXTURE_CASE ?? '';
const log = (line: string) => appendFileSync(process.env.MYBICOCCA_FIXTURE_LOG!, line + '\n');

const info: DeviceInfo = {
	platform: 'desktop',
	browser: 'chrome',
	browserVersion: '1',
	system: 'test',
	device: 'test',
	screen: 'test',
	touch: false
};

/** A browser that only remembers what was asked of it. */
class Fake {
	readonly info = info;
	dead = false;
	restarts = 0;
	open = async (url: string) => {
		if (this.dead) throw new DeviceDied('dead');
		log(`open ${url}`);
	};
	back = async () => {};
	forward = async () => {};
	reload = async () => {};
	call = (async (name: string) => {
		if (this.dead) throw new DeviceDied('dead');
		log(`call ${name}`);
		return true;
	}) as unknown as Device['call'];
	locate = async () => ({ x: 0, y: 0 });
	press = async () => {};
	fill = async () => {};
	swipe = async () => {};
	screenshot = async () => {
		if (which === 'evidence') throw Error('the screenshot broke');
		return Buffer.alloc(0);
	};
	reset = async () => log('reset');
	lease = () => lease(this as unknown as Device);
	alive = async () => !this.dead;
	restart = async () => {
		log('restart begins');
		await delay(400);
		this.dead = false;
		this.restarts++;
		log('restart ends');
	};
	reopen = async () => {};
	close = async () => log('close');
}

const fake = new Fake();
const errors: string[] = [];
const site = {
	errors,
	requests: [],
	worker: [],
	answers: 0,
	network: 'ok',
	fixture: 'normal',
	now: false,
	language: 'it',
	seedLanguage: false,
	blockStorage: false,
	noWebGL: false,
	noWindows: false,
	remoteBrowserDown: false,
	holding: 0,
	listenToWorker: () => () => [],
	prod: 1,
	demo: 2,
	url: (build: string, route: string) => `http://127.0.0.1/${build}/${route}`,
	reset: () => {
		errors.length = 0;
		log('site reset');
	},
	redeploy: async () => {},
	close: async () => {}
} as unknown as Site;

const results = mkdtempSync(join(tmpdir(), 'suite-fixture-'));
let launches = 0;
log(`results ${results}`);
const context: Context = {
	target: targets.find((t) => t.kind === 'desktop')!,
	site,
	results,
	restartsLeft: Number(process.env.MYBICOCCA_FIXTURE_RESTARTS ?? 3),
	unprevented: new Set(),
	launch: async () => {
		launches++;
		log(`launch ${launches}`);
		if (which === 'stopped') throw Error('no browser here');
		if (which === 'flaky-start' && launches === 1) throw Error('the socket closed at the session start');
		return fake as unknown as Device;
	}
};
hooks.start = async (name) => log(`hook start ${name}`);
hooks.finished = async (name) => log(`hook finished ${name}`);
hooks.failed =
	which === 'evidence'
		? async () => {
				throw Error('the evidence broke');
			}
		: async (name, error) => log(`hook failed ${name}: ${messageOf(error)}`);
begin(context);

start();

if (which === 'death' || which === 'budget') {
	scenario('dies', async (_t, c) => {
		await c.device.open('a');
		fake.dead = true;
		await c.device.open('b');
	});
	scenario('dies again', async (_t, c) => {
		log(`dies again starts after ${fake.restarts} restarts`);
		fake.dead = true;
		await c.device.call('url', []);
	});
	scenario('after', async (_t, c) => {
		log(`after starts after ${fake.restarts} restarts`);
		await c.device.open('c');
	});
}

if (which === 'alive') {
	scenario('fails and the browser is gone', async () => {
		fake.dead = true;
		throw Error('an ordinary failure');
	});
	scenario('after', async (_t, c) => {
		log(`after starts after ${fake.restarts} restarts`);
		await c.device.open('c');
	});
}

if (which === 'timeout') {
	scenario(
		'hangs',
		async (_t, c) => {
			const d = c.device;
			for (let i = 0; ; i++) {
				await delay(50);
				try {
					await d.open(`loop ${i}`);
				} catch (error) {
					log(`the hung scenario was stopped: ${(error as Error).name}`);
					return;
				}
			}
		},
		{ timeout: 300 }
	);
	scenario('after', async (_t, c) => {
		log(`after starts after ${fake.restarts} restarts`);
		await c.device.open('c');
	});
}

if (which === 'stopped') {
	scenario('never runs', async (_t, c) => {
		await c.device.open('x');
	});
}

if (which === 'flaky-start') {
	scenario('runs after the second start', async (_t, c) => {
		await c.device.open('x');
	});
}

if (which === 'evidence') {
	scenario('fails with its own error', async () => {
		throw Error('the real failure');
	});
}

if (which === 'exceptions') {
	scenario('the page threw', async () => {
		errors.push('TypeError: x is undefined');
	});
	scenario('clean', async () => {});
}

if (which === 'skip') {
	scenario('lacks something', async () => {
		skip('no hinge to fold');
	});
	scenario('skipped before', async () => {}, { skip: 'decided before the run' });
}

if (which === 'unsupported') {
	scenario('cannot be set', async () => {
		throw new Unsupported('Android cannot set forced colours');
	});
}

if (which === 'undo') {
	scenario('stores a preference', async () => {
		undo(async (d) => {
			await d.open('restore preference');
		});
	});
	scenario('stores one and dies', async (_t, c) => {
		undo(async (d) => {
			log(`undo after ${fake.restarts} restarts`);
			await d.open('restore after restart');
		});
		fake.dead = true;
		await c.device.open('x');
	});
	scenario('next', async () => {
		log('next starts');
	});
}

if (which === 'abandoned') {
	scenario(
		'given up, still writing',
		async (_t, c) => {
			await delay(500);
			// Long after it was given up: none of this may reach the next scenario's site or context.
			c.site.network = 'offline';
			c.active = fake as unknown as Device;
			try {
				await c.site.redeploy();
			} catch (error) {
				log(`redeploy refused: ${messageOf(error)}`);
			}
		},
		{ timeout: 200 }
	);
	scenario('the next sees its own site', async (_t, c) => {
		await delay(800);
		log(`next sees network ${c.site.network}, active ${c.active ? 'set' : 'unset'}`);
	});
}

if (which === 'only') {
	scenario('page alpha', async () => {});
	scenario('page beta', async () => {});
	scenario('layer gamma', async () => {});
}
