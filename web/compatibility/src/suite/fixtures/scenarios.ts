// A test file for tests/scenario.test.ts: a context with a fake device and site, and scenarios that
// die, hang, skip or fail as the case (MYBICOCCA_FIXTURE_CASE) asks. What the fake device saw is
// appended to MYBICOCCA_FIXTURE_LOG, one line per event; the restarts left are in the results folder.
import { appendFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { Known } from '../../config/known.ts';
import { targets } from '../../config/matrix.ts';
import { whole } from '../../config/parts.ts';
import { DeviceDied, DeviceFault, Unsupported, type Device, type DeviceInfo } from '../../devices/device.ts';
import { noAnswer, onAndroid as androidLease, onDesktop as lease } from '../../devices/fixtures/platforms.ts';
import type { ScenarioEvent } from '../../contracts/outcome.ts';
import type { AuditFinding } from '../../page/findings.ts';
import type { Site } from '../../site/contract.ts';
import { begin, endAsSkipped, hooks, scenario, skip, start, undo, type Context } from '../context.ts';
import { messageOf } from '../../errors.ts';
import { browserHere } from '../define.ts';
import { inTurn, NoneAfter } from '../inTurn.ts';
import { afreshIfStuck } from '../keyboardStuck.ts';
import { Problems } from '../problems.ts';
import { SafariShift } from '../safariShift.ts';
import { audit } from '../check.ts';
import { eitherInReach } from '../press.ts';

const which = process.env.MYBICOCCA_FIXTURE_CASE ?? '';
const log = (line: string) => appendFileSync(process.env.MYBICOCCA_FIXTURE_LOG!, line + '\n');

const info: DeviceInfo = {
	platform: 'desktop',
	browser: which.startsWith('deletion') ? 'firefox' : 'chrome',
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
	tries = 0;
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
		if (which.startsWith('deletion') && name === 'forget' && this.restarts === 0) throw Error('window.__ci.forget did not answer in 30000 ms');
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
	/** What it did of its own and nobody has asked for yet, as the Android device keeps it: one buffer for all its leases. */
	acted: string[] = [];
	actionNotes = () => this.acted.splice(0);
	happened: ScenarioEvent[] = [];
	events = () => this.happened.splice(0);
	lease = () => (which === 'events' ? androidLease : lease)(this as unknown as Device);
	alive = async () => !this.dead;
	restart = async () => {
		log('restart begins');
		await delay(400);
		if (which === 'restart-fails' || which.startsWith('lost') || (which === 'restart-fails-once' && this.tries++ === 0)) {
			log('restart fails');
			throw Error('the restart broke');
		}
		this.dead = false;
		this.restarts++;
		log('restart ends');
	};
	reopen = async () => {};
	covered = which === 'covered' ? "The screen does not show the browser's page" : undefined;
	notShown = () => {
		const why = this.covered;
		this.covered = undefined;
		return why;
	};
	close = async () => log('close');
}

const fake = new Fake();
const errors: string[] = [];
const sourceless: { entry: string; at: number }[] = [];
const site = {
	errors,
	sourceless,
	left: [],
	requests: [],
	worker: [],
	answers: 0,
	network: 'ok',
	fixture: 'normal',
	now: false,
	language: 'it',
	blockStorage: false,
	noWebGL: false,
	noWindows: false,
	remoteBrowserDown: false,
	holding: 0,
	listenToWorker: () => () => [],
	prod: 1,
	demo: 2,
	versions: { prod: '1000', demo: '2000' },
	url: (build: string, route: string) => `http://127.0.0.1/${build}/${route}`,
	reset: () => {
		errors.length = 0;
		sourceless.length = 0;
		log('site reset');
	},
	redeploy: async () => {},
	close: async () => {}
} as unknown as Site;

/** Known reds of the fixture's own target. */
const known: Known[] = ['known fails', 'known fails otherwise', 'known found, then another failure', 'known found, then no end', 'known found by a check', 'known passes', 'known, and the page threw', 'finds, then forgets'].map((scenario) => ({
	target: whole(targets.find((t) => t.kind === 'desktop' && !t.part)!),
	scenario,
	says: '^the marks are not drawn',
	reason: 'a reason',
	run: '52456123524',
	added: '2026-12-29',
	until: '9999-12-31'
}));
if (which === 'known' || which === 'deletion-found') process.env.MYBICOCCA_KNOWN ??= '1';

const results = mkdtempSync(join(tmpdir(), 'suite-fixture-'));
let launches = 0;
log(`results ${results}`);
const context: Context = {
	// A target of the kind the case asks for, in one part: every scenario is the job's.
	target: {
		...targets.find((t) => t.kind === (process.env.MYBICOCCA_FIXTURE_KIND ?? 'desktop') && !t.part)!
	},
	...(which === 'known' || which === 'deletion-found' ? { known } : {}),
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
process.on('exit', () => log(`told ${JSON.stringify([...(context.tells ?? [])])}`));

start();

if (which === 'death' || which === 'budget' || which === 'restart-fails-once') {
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

if (which === 'deletion') {
	for (const name of ['forgets', 'forgets again'])
		scenario(name, async (_t, c) => {
			await c.device.call('forget', []);
		});
}

if (which === 'deletion-found') {
	scenario('finds, then forgets', async (_t, c) => {
		new Problems().add('the marks are not drawn');
		await c.device.call('forget', []);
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

if (which === 'covered') {
	scenario('runs all the same', async (_t, c) => {
		await c.device.open('x');
	});
	scenario('restarted under a window', async () => {
		fake.covered = 'Covered after the restart';
	});
	scenario('fails by itself there', async () => {
		fake.covered = 'Covered again';
		throw Error('the press did not land');
	});
	scenario('skips there', async () => {
		fake.covered = 'Covered, then skipped';
		skip('no hinge to fold');
	});
	scenario('after', async () => {});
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
	scenario('needs something', async () => log('went on'), { needs: { posture: browserHere('has no hinge') } });
}

if (which === 'skipped at its end') {
	scenario('nothing else is wrong', async () => {
		endAsSkipped('a known limit');
		log('went on');
	});
	scenario('explained by the plain page', async () => {
		const visual = { offsetLeft: 0, offsetTop: 0, width: 390, height: 715, scale: 1 };
		const phone = {
			open: async () => {},
			keyboard: { shown: async () => false },
			call: async (name: string) =>
				name === 'windowShown' ? { width: 390, inner: 739, shown: 715, top: -24 } : { innerWidth: 390, innerHeight: 739, visual }
		} as unknown as Device;
		const shift = new SafariShift(phone, { url: () => 'plain' });
		if ((await shift.keep('the page', [{ rule: 'adrift', at: 'nav.tabbar', bareToo: true }])).length || (await shift.judge()).length) throw Error('not explained');
	});
	scenario('a step fails after it', async () => {
		endAsSkipped('a known limit');
		throw Error('the step after');
	});
	scenario('the page threw too', async () => {
		errors.push('TypeError: x is undefined');
		endAsSkipped('a known limit');
	});
}

if (which === 'unsupported') {
	scenario('cannot be set', async () => {
		throw new Unsupported('Android cannot set forced colours');
	});
}

// Safari left at the keyboard's height, with a sheet of the system's over the page.
if (which === 'stuck') {
	let shown = 216;
	let sheet: string[] = [];
	Object.assign(fake, {
		info: { platform: 'ios', browser: 'safari' },
		keyboard: { shown: async () => false },
		popups: { answer: async () => [], windows: async () => sheet },
		call: async (name: string) =>
			name === 'windowShown' ? { width: 402, inner: 651, shown, top: null } : { innerWidth: 402, innerHeight: 651, visual: { offsetLeft: 0, offsetTop: 0, width: 402, height: shown, scale: 1 }, scrollX: 0, scrollY: 0 },
		reopen: async () => {
			log('Safari afresh');
			shown = 651;
			sheet = [];
		}
	});
	hooks.failed = async (name) => log(`evidence of ${name}: ${shown} px shown`);
	const safari = { kind: 'ios', browser: 'safari' } as Context['target'];
	for (const [name, left, fails] of [
		['fails, stuck', [], true],
		['leaves a sheet, stuck', ['Never Forget a Password Again'], false],
		['passes, stuck', [], false]
	] as const)
		scenario(name, async (t) => {
			shown = 216;
			sheet = [...left];
			undo(async (device, real) => void (await afreshIfStuck(safari, device, real, (line) => t.diagnostic(line))));
			if (fails) throw Error('the app is left');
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

// Several flows in one scenario: one fails, one cannot be done here, one passes, one is still at it when the time runs out.
/** A page that holds every control asked for, still and in reach, one of them by a narrow strip. */
const pressable = {
	info: { platform: 'desktop' },
	call: async (name: string) => {
		if (name === 'audit') return [{ rule: 'narrow-strip', at: 'button.card "Analisi"', width: 7 }] satisfies AuditFinding[];
		return name === 'seek' ? 'found' : name === 'inReach' ? true : { rect: { x: 1, y: 1, width: 9, height: 9 } };
	}
} as unknown as Device;

if (which === 'in-turn' || which === 'in-turn-hangs')
	scenario(
		'flows in turn',
		async (t, c) => {
			const flows = ['fails', 'not here', 'passes', which === 'in-turn' ? 'hides' : 'hangs', 'last'].map((name) => ({ name }));
			await inTurn(t, flows, async ({ name }) => {
				await c.device.open(name);
				if (name === 'fails') throw Error('no button "Continua"');
				if (name === 'not here') skip('no camera');
				// What a step says of itself goes to the job's log and to the scenario's report.
				if (name === 'passes') {
					await eitherInReach(pressable, { css: '#go', instead: { css: '#other' } });
					await audit(pressable, 'the week');
				}
				if (name === 'hides') throw new NoneAfter('a tab in front; not judged: hides, last');
				// As a step that waits: over once the browser no longer answers it.
				while (name === 'hangs') await delay(50, await c.device.call('url', []));
			});
		},
		{ timeout: which === 'in-turn' ? 5000 : 700 }
	);

if (which === 'only') {
	scenario('page alpha', async () => {});
	scenario('page beta', async () => {});
	scenario('layer gamma', async () => {});
}

/** An error thrown in the device layer: its stack says where (report/kind.ts `fromMachinery`). */
const fromDevices = (error: Error) => {
	error.stack = `${error.name}: ${error.message}\n    at mark (/repo/web/compatibility/src/devices/ios/device.ts:830:10)`;
	return error;
};
/** A failure the device side declares its own (devices/device.ts `DeviceFault`), thrown there. */
const deviceSide = (message: string) => fromDevices(new DeviceFault(message));

if (which === 'cascade' || which === 'restart-fails')
	for (let n = 1; n <= 8; n++)
		scenario(`menu ${n}`, async (_t, c) => {
			await c.device.open(`menu ${n}`);
			throw deviceSide(`Safari's page menu shows no Page Zoom; it shows Button "Page ${n}", ${n * 3} items`);
		});

if (which === 'app-checks')
	for (let n = 1; n <= 10; n++)
		scenario(`page ${n}`, async () => {
			throw Error(`Horizontal page overflow ${1100 + n} > 1024 at p.meta "2026/27 ${n}"`);
		});

if (which === 'alternating')
	for (let n = 1; n <= 10; n++)
		scenario(`step ${n}`, async () => {
			throw deviceSide(n % 2 ? "Safari's page menu is not on the screen" : 'The multitasking control is not at the top middle');
		});

// Thrown in the device layer, about the page, unmarked: they never end a run.
if (which === 'page-findings')
	for (let n = 1; n <= 10; n++)
		scenario(`finding ${n}`, async () => {
			throw fromDevices(
				Error(n % 2 ? `a.back "Forum di discussione": Cannot be scrolled into view (at 0,${n} 120x40)` : `seek did not answer within ${n + 59} s`)
			);
		});

// A lost session, as the driver says it in the device layer: the device side's own.
if (which === 'session-lost')
	for (let n = 1; n <= 8; n++)
		scenario(`session ${n}`, async (_t, c) => {
			await c.device.open(`session ${n}`);
			throw fromDevices(Error(`invalid session id: session ${n} deleted`));
		});

// An iOS simulator that stood still, as the touch's bound says it (devices/ios/touchBound.ts), the browser
// gone with it: the scenario gave no verdict and runs once more after the restart, within its limits.
const stood = () => {
	fake.dead = true;
	return fromDevices(noAnswer('mobile: dragFromToWithVelocity', 60_000, { silent: true }));
};
/** How many times each scenario was begun. */
const attempts = new Map<string, number>();
const attempt = (name: string) => {
	const n = (attempts.get(name) ?? 0) + 1;
	attempts.set(name, n);
	log(`${name}: attempt ${n} after ${fake.restarts} restarts`);
	return n;
};

if (which === 'still') {
	scenario('stands still once', async () => {
		if (attempt('stands still once') === 1) throw stood();
	});
	scenario('after', async () => {
		attempt('after');
	});
}

if (which === 'still-twice')
	scenario('stands still twice', async () => {
		attempt('stands still twice');
		throw stood();
	});

if (which === 'still-budget')
	for (let n = 1; n <= 4; n++)
		scenario(`stands still ${n}`, async () => {
			if (attempt(`stands still ${n}`) === 1) throw stood();
		});

if (which === 'still-red')
	scenario('red the second time', async () => {
		if (attempt('red the second time') === 1) throw stood();
		throw Error('Horizontal page overflow 1100 > 1024 at p.meta');
	});

// The browser or WebDriverAgent hung while the simulator answered its own screenshot: a failure, never run again.
if (which === 'still-browser')
	scenario('the browser hung', async () => {
		attempt('the browser hung');
		fake.dead = true;
		throw fromDevices(noAnswer('mobile: tap', 60_000, { answered: 400 }));
	});

// Whether the simulator stood still could not be told: a failure too.
if (which === 'still-unclear')
	scenario('could not be told', async () => {
		attempt('could not be told');
		fake.dead = true;
		throw fromDevices(noAnswer('mobile: tap', 60_000, { unclear: 'simctl: no such device' }));
	});

// A page that hangs is over its time: given up, never run again.
if (which === 'still-slow')
	scenario(
		'a page that hangs',
		async () => {
			attempt('a page that hangs');
			await delay(5000);
		},
		{ timeout: 300 }
	);

// Words alone are no stall: a page's message that says it is an ordinary failure.
if (which === 'still-words')
	scenario('says it stood still', async () => {
		attempt('says it stood still');
		throw Error('ran again: the simulator stood still for 80 s (the page wrote this)');
	});

// Known reds: failing as known, failing otherwise, passing, failing as known while the page threw, and the same words
// in a scenario no entry names.
if (which === 'known') {
	scenario('known fails', async () => {
		throw Error('the marks are not drawn: 1 of 3');
	});
	scenario('known fails otherwise', async () => {
		throw Error('another failure');
	});
	// The known failure found by a check: known where nothing else ended the scenario, and only there.
	const finds = () => {
		const problems = new Problems();
		problems.add('the marks are not drawn: 1 of 3');
		return problems;
	};
	scenario('known found by a check', async () => finds().judge());
	scenario('known found, then another failure', async () => {
		finds();
		throw Error('the dialog did not open');
	});
	scenario('known found, then no end', async () => {
		finds();
		await delay(5000);
	}, { timeout: 300 });
	scenario('known passes', async () => {});
	scenario('known, and the page threw', async () => {
		errors.push('TypeError: the app threw meanwhile');
		throw Error('the marks are not drawn: 1 of 3');
	});
	scenario('in no entry', async () => {
		throw Error('the marks are not drawn: 1 of 3');
	});
}

// What a scenario's checks found (problems.ts), and what may end it meanwhile.
const checks = (problems: Problems, d: Device) => ({
	finds: (what: string) => problems.of(async () => Promise.reject(Error(what))),
	opens: (what: string) => problems.of(() => d.open(what))
});
if (which === 'found') {
	hooks.failed = async (name, error) => log(`hook failed ${name}: ${(error as Error).name}: ${messageOf(error)}`);
	scenario('told at its end', async (_t, c) => {
		const problems = new Problems();
		await checks(problems, c.device).finds('the first page overflows');
		await checks(problems, c.device).opens('the second page');
		await checks(problems, c.device).finds('the third page overflows');
		problems.judge();
	});
	scenario('forgets to tell', async (_t, c) => {
		await checks(new Problems(), c.device).finds('the first page overflows');
	});
	scenario('dies in a check', async (_t, c) => {
		const problems = new Problems();
		await checks(problems, c.device).finds('the first page overflows');
		fake.dead = true;
		await checks(problems, c.device).opens('the second page');
		await checks(problems, c.device).opens('the third page');
		problems.judge();
	});
	scenario('fails between its checks', async (_t, c) => {
		await checks(new Problems(' | '), c.device).finds('the first page overflows');
		throw Error('the dialog did not open');
	});
	scenario('skips in a check', async () => {
		await new Problems().of(async () => skip('no hinge to fold'));
	});
	scenario('skips after a finding', async (_t, c) => {
		await checks(new Problems(), c.device).finds('the first page overflows');
		skip('no hinge to fold');
	});
	scenario(
		'hangs after a finding',
		async (_t, c) => {
			const problems = new Problems();
			await checks(problems, c.device).finds('the first page overflows');
			while (await problems.of(() => c.device.call('url', []))) await delay(20);
			log('the hung check went on as if it had failed');
		},
		{ timeout: 300 }
	);
}

if (which === 'lost' || which === 'lost-found') {
	scenario('loses the browser', async (_t, c) => {
		const problems = new Problems();
		if (which === 'lost-found') problems.add('the first page overflows');
		fake.dead = true;
		await checks(problems, c.device).opens('the second page');
	});
	scenario('after', async () => {});
	process.on('exit', () => log(`left: ${[...(context.left ?? [])].join(', ')}`));
}

// What the device did again is the scenario's it did it in, also of one given up, and never the next one's.
if (which === 'events') {
	process.on('unhandledRejection', (error) => log(`nobody took: ${messageOf(error)}`));
	const again = (why: 'moved' | 'menu') => {
		fake.acted.push(`${why}: pressed once more`);
		fake.happened.push({ event: 'pressed-again', why });
	};
	scenario('presses again', async () => again('moved'));
	scenario(
		'presses again and hangs',
		async () => {
			again('menu');
			undo(async () => again('moved'));
			await delay(1500);
		},
		{ timeout: 300 }
	);
	scenario('presses once', async () => delay(1500));
}

if (which === 'found-still') {
	scenario('stands still in a check', async () => {
		await new Problems().of(async () => {
			if (attempt('stands still in a check') === 1) throw stood();
		});
	});
	scenario('stands still after a finding', async () => {
		const problems = new Problems();
		if (attempt('stands still after a finding') > 1) return;
		problems.add('the first page overflows');
		await problems.of(async () => Promise.reject(stood()));
	});
}
