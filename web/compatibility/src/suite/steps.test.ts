// How runSteps (src/suite/steps.ts) moves between the page and the tab it opens, with fake devices:
// the steps after `tab opened` go to the tab and the run's evidence pictures it, `tab page` comes back;
// a device with no `opened` is skipped (Unsupported) at that step and no earlier; one that finds no
// tab fails, saying so, and says the page is lost when the page went to the address itself (an in-app
// browser) unless the step names that address (`here`): then the steps go on in the page, which must
// come back. Also: a press waits out a control that turns busy before it, and a toast of the app's over
// it until it goes (one that stays fails the step), a message is held while its own button is pressed,
// and `gone` looks in the page;
// and a page is where it is to be at its width, by config/pages.ts' LANDS (`arrived`).
import '../jumpingClock.ts';
import assert from 'node:assert/strict';
import { beforeEach, describe, it, test } from 'node:test';
import { calendarFlows, flows } from '../config/scenarios.ts';
import type { Layer, Step, Target } from '../config/schema.ts';
import { TimedOut } from '../core/errors.ts';
import { pressedAgain } from '../devices/clicked.ts';
import { NotPressable, PressCovered, Unsupported, type Device } from '../devices/device.ts';
import { messageOf } from '../errors.ts';
import { begin, Skip, type Context } from './context.ts';
import type { AuditFinding } from '../page/findings.ts';
import type { Site } from '../site/contract.ts';
import { closeLayer, layersInTurn, videoHere } from './layers.ts';
import { arrived, cannotPlay, playerNotice, unlikeAnApp } from './visit.ts';
import { audit } from './check.ts';
import { eitherInReach, keyboardHidden, keyboardUp, onceFree, sought, steady, TOAST_WAIT } from './press.ts';
import { runSteps } from './steps.ts';
import { uncontrolled, workersNow } from './worker.ts';
import { until, untilSaying } from './wait.ts';

interface Fake {
	device: Device;
	/** Every press and fill, as `<name> <css>`. */
	log: string[];
	/** What seek answers, by CSS; `found` when absent. */
	seek: Record<string, string>;
	url: string;
	/** What toastOver answers, one reading after another; null once they run out. */
	toast: (string | null)[];
}

/** A device whose page holds every control asked for, at a fixed place, at `url`. */
function fake(name: string, url: string, extra: Partial<Device> = {}): Fake {
	const state: Fake = { log: [], seek: {}, url, toast: [], device: undefined as unknown as Device };
	const call = async (fn: string, args: unknown[]) => {
		switch (fn) {
			case 'seek':
				return state.seek[(args[0] as { css: string }).css] ?? 'found';
			case 'target':
				return { rect: { x: 10, y: 10, width: 100, height: 40 }, viewport: {} };
			case 'url':
				return state.url;
			case 'written':
				return null;
			case 'toastOver':
				return state.toast.shift() ?? null;
			default:
				throw Error(`${name}: no ${fn}`);
		}
	};
	state.device = {
		info: { browser: name, system: 'Test' },
		call,
		press: async (what: { css: string }) => void state.log.push(`${name} press ${what.css}`),
		fill: async (what: { css: string }) => void state.log.push(`${name} fill ${what.css}`),
		...extra
	} as unknown as Device;
	return state;
}

const press = (css: string): Step => ({ do: 'press', css });
const fill = (css: string): Step => ({ do: 'fill', css, value: 'x' });
const tab = (to: 'opened' | 'page'): Step => ({ do: 'tab', to });

let c: Context;
beforeEach(() => {
	c = { unprevented: new Set() } as unknown as Context;
	begin(c);
});

describe('tab steps', () => {
	it('carry on in the tab the page opened, picture it, and come back to the page', async () => {
		const opened = fake('tab', 'http://127.0.0.1/login/moodle-remote');
		const actives: (Device | undefined)[] = [];
		opened.device.press = async (what) => {
			actives.push(c.active);
			opened.log.push(`tab press ${what.css}`);
		};
		const page = fake('page', 'http://127.0.0.1/login', { opened: async () => opened.device });
		await runSteps(page.device, [press('#open'), tab('opened'), fill('#user'), press('#go'), tab('page'), press('#next')]);
		assert.deepEqual(page.log, ['page press #open', 'page press #next']);
		assert.deepEqual(opened.log, ['tab fill #user', 'tab press #go']);
		assert.deepEqual(actives, [opened.device], 'the evidence is taken from the tab while the steps are in it');
		assert.equal(c.active, undefined, 'and from the page again after');
	});

	it('skip a device that cannot follow a tab, at that step and no earlier', async () => {
		const page = fake('page', 'http://127.0.0.1/login');
		await assert.rejects(runSteps(page.device, [press('#open'), tab('opened'), press('#go')]), Unsupported);
		assert.deepEqual(page.log, ['page press #open']);
	});

	it('fail when no tab opened, and say the page is lost when it went to the address itself', async () => {
		const page = fake('page', 'http://127.0.0.1/login');
		page.device.opened = async () => {
			throw Error('The page opened no tab');
		};
		await assert.rejects(runSteps(page.device, [press('#open'), tab('opened')]), (error: Error) => {
			assert.doesNotMatch(error.message, /gone/);
			return /Step "tab opened": The page opened no tab/.test(error.message);
		});

		// An in-app browser that loads the sign-in in place of the page.
		page.device.press = async () => void (page.url = 'http://127.0.0.1/login/moodle-remote');
		await assert.rejects(
			runSteps(page.device, [press('#open'), tab('opened')]),
			/the page itself went to \/login\/moodle-remote \(it was at \/login\), so the page that opened it is gone/
		);
	});
});

describe('a tab step with a fallback in place', () => {
	const signIn: Step = { do: 'tab', to: 'opened', here: '^/login/moodle-remote$' };
	const back = (timeout = 1500): Step => ({ do: 'tab', to: 'page', timeout });
	const steps = [press('#open'), signIn, fill('#user'), press('#go'), back(), press('#next')];

	it('follows the tab where one opens', async () => {
		const opened = fake('tab', 'http://127.0.0.1/login/moodle-remote');
		const page = fake('page', 'http://127.0.0.1/login', { opened: async () => opened.device });
		await runSteps(page.device, steps);
		assert.deepEqual(page.log, ['page press #open', 'page press #next']);
		assert.deepEqual(opened.log, ['tab fill #user', 'tab press #go']);
	});

	/** A page that loads the sign-in in place of a tab, and comes back to the onboarding once signed in. */
	function inPlace(extra: Partial<Device> = {}, comesBack = true) {
		const page = fake('page', 'http://127.0.0.1/login?step=elearning', extra);
		page.device.press = async (what) => {
			page.log.push(`page press ${what.css}`);
			if (what.css === '#open') page.url = 'http://127.0.0.1/login/moodle-remote?state=s&return=%2Flogin';
			if (what.css === '#go' && comesBack) setTimeout(() => (page.url = 'http://127.0.0.1/login?step=elearning'), 200);
		};
		return page;
	}

	it('carries on in the page where it went to the sign-in itself, until it comes back', async () => {
		let asked = 0;
		const page = inPlace({
			opened: async () => {
				asked++;
				throw Error('The page opened no tab');
			}
		});
		await runSteps(page.device, steps);
		assert.deepEqual(page.log, ['page press #open', 'page fill #user', 'page press #go', 'page press #next']);
		assert.equal(asked, 0, 'no window looked for once the page is already there');
		assert.equal(c.active, undefined, 'the evidence stays the page');
	});

	it('takes the page in place on a device that cannot follow tabs at all', async () => {
		const page = inPlace();
		await runSteps(page.device, steps);
		assert.deepEqual(page.log.at(-1), 'page press #next');
	});

	it('fails when the page does not come back from the sign-in', async () => {
		const page = inPlace({}, false);
		await assert.rejects(
			runSteps(page.device, steps),
			/Step "tab page": Timed out after 2 s waiting for the page to come back to \/login from \^\/login\/moodle-remote\$/
		);
		assert.equal(page.log.includes('page press #next'), false);
	});

	it('fails when neither a tab opened nor the page went to the sign-in', async () => {
		const page = fake('page', 'http://127.0.0.1/login', {
			opened: async () => {
				throw Error('The page opened no tab');
			}
		});
		await assert.rejects(
			runSteps(page.device, steps),
			/Step "tab opened": The page opened no tab, and the page did not go to \^\/login\/moodle-remote\$ either/
		);
		assert.deepEqual(page.log, ['page press #open']);
	});

	it('fails when the page went somewhere else', async () => {
		const page = fake('page', 'http://127.0.0.1/login', {
			opened: async () => {
				throw Error('The page opened no tab');
			}
		});
		page.device.press = async () => void (page.url = 'http://127.0.0.1/calendar');
		await assert.rejects(runSteps(page.device, steps), /the page itself went to \/calendar \(it was at \/login\), so the page that opened it is gone/);
	});
});

describe('at, with what the address must lack', () => {
	it('waits until the path matches and the query no longer holds it, and fails if it stays', async () => {
		const page = fake('page', 'http://127.0.0.1/login?step=elearning&moodle_state=abc');
		setTimeout(() => (page.url = 'http://127.0.0.1/login?step=elearning'), 300);
		await runSteps(page.device, [{ do: 'at', path: '^/login$', lacks: 'moodle_state' }]);

		page.url = 'http://127.0.0.1/login?step=elearning#moodle_state=abc';
		await assert.rejects(
			runSteps(page.device, [{ do: 'at', path: '^/login$', lacks: 'moodle_state', timeout: 800 }]),
			/waiting for the address \^\/login\$ without moodle_state \(last: \/login\?step=elearning#moodle_state=abc\)/
		);
	});
});

describe('the on-screen keyboard', () => {
	/** A tablet whose keys come only once raised from the shortcut bar, if ever. */
	const tablet = (comes: boolean, minimized = true, takes = 0, later = 0) => {
		let up = false;
		const page = fake('page', 'http://127.0.0.1/', {
			keyboard: {
				shown: async () => up,
				hide: async () => {},
				raise: async () => {
					page.log.push('raise');
					if (later) setTimeout(() => (up = comes), later);
					else up = comes;
					return comes ? '"Show Keyboard"' : undefined;
				}
			}
		});
		const { press } = page.device;
		page.device.press = async (what) => {
			await press(what);
			if (takes) setTimeout(() => (up = true), takes);
			else up = !minimized;
		};
		return page;
	};

	it('is brought back from the shortcut bar, once the field was pressed and no keys came', async () => {
		const page = tablet(true);
		await keyboardUp(page.device, '#pin');
		assert.deepEqual(page.log, ['page press #pin', 'raise']);
		await keyboardUp(page.device, '#pin');
		assert.equal(page.log.length, 2, 'up already: nothing is pressed');
	});

	it('is left alone where a press brings it, and fails where it never comes', async () => {
		const plain = tablet(true, false);
		await keyboardUp(plain.device, '#pin');
		assert.deepEqual(plain.log, ['page press #pin']);
		const slow = tablet(true, false, 1000);
		await keyboardUp(slow.device, '#pin');
		assert.deepEqual(slow.log, ['page press #pin'], 'keys on their way: no button of the bar is pressed');
		const never = tablet(false);
		await assert.rejects(keyboardUp(never.device, '#pin', 4500), /waiting for the on-screen keyboard/);
		assert.ok(never.log.includes('raise'));
	});

	it('is waited for from the last press of the bar on, which is made once', async () => {
		const late = tablet(true, true, 0, 1500);
		await keyboardUp(late.device, '#pin', 3200);
		assert.deepEqual(late.log, ['page press #pin', 'raise']);
	});
});

describe('at, for a page that goes on by itself', () => {
	const goingOn = (passing?: true): Step[] => [press('#link'), { do: 'at', path: '^/login$', passing, timeout: 800 }, { do: 'at', path: '^/bookings$', timeout: 800 }];
	/** A page the press sends through `through`, the last of them where it stays; what was asked of its addresses. */
	const going = (through: string[]) => {
		const page = fake('page', 'http://127.0.0.1/library');
		const asked: string[] = [];
		let paths = ['/login', '/library'];
		const { call } = page.device;
		page.device.call = (async (fn: string, args: unknown[]) => {
			if (fn !== 'addresses') return (call as (fn: string, args: unknown[]) => Promise<unknown>)(fn, args);
			asked.push(args[0] as string);
			if (args[0] === 'keep') paths = [new URL(page.url).pathname];
			return paths;
		}) as unknown as Device['call'];
		page.device.press = async () => {
			paths.push(...through);
			page.url = `http://127.0.0.1${paths.at(-1)}`;
		};
		return { device: page.device, asked };
	};

	it('is met by an address already left when the press is over, kept from before the press until then', async () => {
		const page = going(['/login', '/bookings']);
		await runSteps(page.device, goingOn(true));
		assert.deepEqual(page.asked, ['keep', 'read', 'drop']);
	});

	it('fails when the page never stood there since the press, though it had before, or when it does not go on', async () => {
		await assert.rejects(runSteps(going(['/bookings']).device, goingOn(true)), /waiting for the page to stand at \^\/login\$ since the press/);
		await assert.rejects(runSteps(going(['/login']).device, goingOn(true)), /waiting for the address \^\/bookings\$/);
	});

	it('is refused without a press right before it', async () => {
		await assert.rejects(runSteps(going([]).device, goingOn(true).slice(1)), /Only a press before it/);
	});

	it('changes no other `at`: an address already left fails it, and the page is not asked for the ones before', async () => {
		const page = going(['/login', '/bookings']);
		await assert.rejects(runSteps(page.device, goingOn()), /waiting for the address \^\/login\$ \(last: \/bookings\)/);
		assert.deepEqual(page.asked, []);
	});

	it('is asked by one step of the flows alone, the page known to go on', () => {
		const passing = [...flows, ...calendarFlows].flatMap((flow) => flow.steps.map((step) => ({ flow: flow.name, step }))).filter(({ step }) => step.do === 'at' && step.passing);
		assert.deepEqual(passing.map(({ flow, step }) => [flow, step.do === 'at' && step.path]), [['library-unlinked', '^/services/library/login$']]);
	});
});

describe('presses', () => {
	it('wait out a control that turns busy between holding still and the press', async () => {
		const page = fake('page', 'http://127.0.0.1/');
		let tries = 0;
		page.device.press = async (what) => {
			if (tries++ === 0) throw new NotPressable(`${what.css}: busy`, 'busy');
			page.log.push(`press ${what.css}`);
		};
		await runSteps(page.device, [press('#go')]);
		assert.deepEqual(page.log, ['press #go']);
		assert.equal(tries, 2);
	});

	it('wait for a toast of the app\'s over the control to go, then press, and say so', async () => {
		const page = fake('page', 'http://127.0.0.1/');
		page.seek['#go'] = 'found';
		page.toast = ['Tag scollegato.', 'Tag scollegato.', 'Tag scollegato.'];
		const said: string[] = [];
		const log = console.log;
		console.log = (line: string) => void said.push(line);
		try {
			await runSteps(page.device, [press('#go')]);
		} finally {
			console.log = log;
		}
		assert.deepEqual(page.log, ['page press #go']);
		assert.equal(page.toast.length, 0, 'the press waited until no toast was over the control');
		assert.match(said.join('\n'), /#go was under a toast of the app's \("Tag scollegato\."\) at \/: pressed once it had gone/);
	});

	describe('a message a press brings', () => {
		const see = (css: string, text: string): Step => ({ do: 'see', css, text });
		/** A page whose message comes with the press of #go and is gone before the suite looks again, unless it is kept. */
		const passing = (says = 'Password cambiata') => {
			const page = fake('page', 'http://127.0.0.1/');
			const { call } = page.device as unknown as { call(fn: string, args: unknown[]): Promise<unknown> };
			const asked: string[] = [];
			let keeps: string | undefined;
			let there = false;
			page.device.press = async (what) => {
				page.log.push(`page press ${what.css}`);
				there = what.css === '#go' && keeps !== undefined && says.includes(keeps);
			};
			page.device.call = (async (fn: string, args: unknown[]) => {
				if (fn === 'keepToast') return void (asked.push(`keep ${args[0]}`), (keeps = args[0] as string));
				if (fn === 'letToastGo') return asked.push(`let go${args[0] ? ', its button next' : ''}`), there ? { said: says, ms: 6100 } : null;
				if (fn === 'holdToast') return says;
				if (fn === 'unseen') return '';
				if (fn === 'seek' && (args[0] as { css: string }).css === '.toaster .message') return there ? 'found' : 'missing';
				if (fn === 'seek' && (args[0] as { css: string }).css === 'dialog') return 'missing';
				return call(fn, args);
			}) as Device['call'];
			return { page, asked };
		};
		const quick = (step: Step): Step => ({ ...step, timeout: 500 }) as Step;

		it('is kept up from before the press until it is seen, past what must go first, and the report says so', async () => {
			const said: string[] = [];
			const log = console.log;
			console.log = (line: string) => void said.push(line);
			try {
				const { page, asked } = passing();
				await runSteps(page.device, [press('#go'), { do: 'gone', css: 'dialog' }, see('.toaster .message', 'Password cambiata'), see('main', 'x')]);
				assert.deepEqual(asked, ['keep Password cambiata', 'let go']);
				assert.match(said.join(), /"Password cambiata" was kept up by the focus from when it came until it was seen \(6100 ms\)/);
			} finally {
				console.log = log;
			}
		});

		it('stays for a press of its own button that comes next', async () => {
			const { page, asked } = passing();
			await runSteps(page.device, [press('#go'), see('.toaster .message', 'Password'), press('.toaster button')]);
			assert.deepEqual(asked, ['keep Password', 'let go, its button next']);
		});

		it('that never comes, or says something else, fails the step', async () => {
			const { page } = passing('Password non cambiata');
			await assert.rejects(runSteps(page.device, [press('#go'), quick(see('.toaster .message', 'Password cambiata'))]), /Step "see .toaster .message "Password cambiata"": Timed out/);
		});

		it('is asked for by no other press', async () => {
			const { page, asked } = passing();
			await runSteps(page.device, [press('#go'), see('main', 'x'), press('#next'), { do: 'gone', css: 'dialog' }]);
			assert.deepEqual(asked, []);
		});

		it('is what each flow that sees one looks for right after its press', () => {
			const all = flows.filter((flow) => flow.steps.some((step) => step.do === 'see' && step.css.startsWith('.toaster ')));
			assert.equal(all.length, 4);
			for (const { name, steps } of all) {
				const at = steps.findIndex((step) => step.do === 'see' && step.css.startsWith('.toaster '));
				const before = steps.slice(0, at).findLast((step) => step.do !== 'gone');
				assert.equal(before?.do, 'press', name);
			}
		});
	});

	it("hold one of the app's messages while its own button is found and pressed, and say so", async () => {
		const css = '.toaster button[aria-label=Ignora]';
		/** A slow machine: each answer takes 200 ms, and the message goes after 300 ms unless it is held. */
		const slow = (holds: boolean) => {
			const page = fake('page', 'http://127.0.0.1/');
			const { call } = page.device as unknown as { call(fn: string, args: unknown[]): Promise<unknown> };
			const end = Date.now() + 300;
			let held = false;
			const gone = () => !held && Date.now() > end;
			page.device.call = (async (fn: string, args: unknown[]) => {
				if (fn === 'holdToast') {
					held = holds;
					return held ? 'Calendario di Giulia aggiunto' : null;
				}
				await new Promise((done) => setTimeout(done, 200));
				if (fn === 'unseen') return '';
				return fn === 'seek' && gone() ? 'missing' : call(fn, args);
			}) as Device['call'];
			return page;
		};
		const said: string[] = [];
		const log = console.log;
		console.log = (line: string) => void said.push(line);
		const quick: Step = { do: 'press', css, timeout: 1500 };
		try {
			const page = slow(true);
			await runSteps(page.device, [quick]);
			assert.deepEqual(page.log, [`page press ${css}`]);
			assert.match(said.join('\n'), /message "Calendario di Giulia aggiunto" was held by the focus until .* was pressed/);
			said.length = 0;
			const passing = slow(false);
			await assert.rejects(runSteps(passing.device, [quick]), /to hold still.*not found/);
			assert.deepEqual(passing.log, []);
			assert.deepEqual(said, [], 'nothing is said of a message that was not held');
		} finally {
			console.log = log;
		}
	});

	it('fail, naming it, on a toast that stays over the control', { timeout: TOAST_WAIT + 15_000 }, async () => {
		const page = fake('page', 'http://127.0.0.1/');
		page.toast = Array<string>(1000).fill('Accedi di nuovo a Esse3');
		await assert.rejects(runSteps(page.device, [press('#go')]), /#go: under a toast of the app's that stayed 10 s: "Accedi di nuovo a Esse3"/);
		assert.deepEqual(page.log, [], 'and does not press it');
	});

	it('never press again a control whose click did not come: a press may book a seat', async () => {
		for (const said of [
			'#go: the browser cancelled the press (finger down on BUTTON "Go", up on nothing): no click',
			'#go: no click reached the page in 5 s after the finger was up, the page idle (finger down on BUTTON "Go", up on BUTTON "Go")',
			'#go: no click reached the page in 20 s after the press, the page busy (finger down on BUTTON "Go", up on BUTTON "Go")',
			'#go: the finger never reached the page in 20 s (finger down on nothing, up on nothing)'
		]) {
			const page = fake('page', 'http://127.0.0.1/');
			let presses = 0;
			page.device.press = async () => {
				presses++;
				throw Error(said);
			};
			await assert.rejects(runSteps(page.device, [press('#go')]), (error: Error) => error.message.includes(said));
			assert.equal(presses, 1, `pressed once: ${said}`);
		}
	});

	it('wait again for a control that went before the finger was down, and say so; the press is made once', async () => {
		const said: string[] = [];
		const log = console.log;
		console.log = (line: string) => void said.push(line);
		try {
			for (const gone of [Error('window.__ci.paint threw in the page: Nothing is marked: seek a control first'), new NotPressable('#go: nothing is marked', 'gone')]) {
				const page = fake('page', 'http://127.0.0.1/');
				const { press: pressed } = page.device;
				let presses = 0;
				page.device.press = async (what) => (presses++ ? pressed(what) : Promise.reject(gone));
				said.length = 0;
				await runSteps(page.device, [press('#go')]);
				assert.deepEqual(page.log, ['page press #go'], gone.message);
				assert.match(said.join('\n'), /#go went before it could be pressed: waited for again/);
			}
			// Busy twice, then disabled: each said once.
			const slow = fake('page', 'http://127.0.0.1/');
			const whys = ['busy', 'busy', 'disabled'] as const;
			let n = 0;
			slow.device.press = async () => {
				const why = whys[n++];
				if (why) throw new NotPressable('in other words', why);
			};
			said.length = 0;
			await runSteps(slow.device, [press('#go')]);
			assert.deepEqual(said, ['#go was busy before it could be pressed: waited for again', '#go was disabled before it could be pressed: waited for again']);
			// One that never comes back fails the step, within its time.
			const page = fake('page', 'http://127.0.0.1/');
			page.device.press = async () => {
				page.seek['#go'] = 'missing';
				throw Error('window.__ci.paint threw in the page: Nothing is marked: seek a control first');
			};
			await assert.rejects(runSteps(page.device, [{ do: 'press', css: '#go', timeout: 1200 }]), /to hold still/);
		} finally {
			console.log = log;
		}
	});

	it('go by why a press found nothing to press, whatever the words', async () => {
		/** How often the control is pressed for, where the first press fails so. */
		const presses = async (platform: string, error: () => Error) => {
			const page = fake('page', 'http://127.0.0.1/');
			Object.assign(page.device.info, { platform });
			let made = 0;
			page.device.press = async () => {
				if (!made++) throw error();
			};
			await runSteps(page.device, [press('#go')]).catch((thrown: unknown) => assert.match(messageOf(thrown), /in other words/));
			return made;
		};
		for (const platform of ['desktop', 'android', 'ios']) {
			for (const why of ['busy', 'disabled', 'missing', 'gone'] as const)
				for (const unseen of ['', 'inert']) assert.equal(await presses(platform, () => new NotPressable('in other words', why, unseen)), 2, `${platform}, ${why}, ${unseen || 'no reason'}`);
			// At once, as it always was: what lies over the control, and what iOS says of one it finds unmarked.
			assert.equal(await presses(platform, () => new PressCovered('in other words', 'div.bar')), 1, `${platform}, covered`);
			assert.equal(await presses(platform, () => Error('in other words: nothing marked')), 1, `${platform}, nothing marked`);
			assert.equal(await presses(platform, () => Error('in other words: busy')), 1, platform);
		}
	});

	it('give up in the step\'s time on a control the wait finds each time and the press never does', async () => {
		const page = fake('page', 'http://127.0.0.1/');
		let presses = 0;
		page.device.press = async () => {
			// Far more than the time allows: a press that is made again for ever ends here.
			if (++presses > 100) throw Error('pressed for ever');
			throw new NotPressable('#go: not pressable: inert', 'missing', 'inert');
		};
		const started = Date.now();
		await assert.rejects(runSteps(page.device, [{ do: 'press', css: '#go', timeout: 1200 }]), { message: 'Step "press #go": #go: not pressable: inert' });
		assert.ok(presses > 1, 'waited for again');
		// The least a last wait has is a second.
		assert.ok(Date.now() - started < 3000, `${Date.now() - started} ms`);
	});

	it('wait for none that went after a first tap had reached something else: that tap may have taken it away', async () => {
		const first = '#go: its click reached a "Altro", not the control; the page had moved 120 ms before the press';
		for (const why of ['gone', 'missing', 'busy'] as const) {
			const page = fake('page', 'http://127.0.0.1/');
			let presses = 0;
			page.device.press = () => pressedAgain(first, async () => (presses++, Promise.reject(new NotPressable('#go: in other words', why))));
			await assert.rejects(runSteps(page.device, [press('#go')]), (error: Error) => error.message.includes(`${first}; pressed once more: #go: in other words`));
			assert.equal(presses, 1, why);
		}
	});

	it('say a control is busy, not missing, when it stays busy', async () => {
		const page = fake('page', 'http://127.0.0.1/');
		page.seek['#go'] = 'busy';
		await assert.rejects(runSteps(page.device, [{ do: 'press', css: '#go', timeout: 1200 }]), /to hold still \(last: busy\)/);
	});
});

describe('a wait that runs out', () => {
	const asked = (answers: Record<string, unknown>) => {
		const calls: string[] = [];
		const call = async (name: string) => {
			calls.push(name);
			if (name in answers) return answers[name];
			throw Error(`not faked: ${name}`);
		};
		return { calls, d: { info: { browser: 'page', system: 'Test', platform: 'desktop' }, call } as unknown as Device };
	};

	it('says what was awaited and what was seen last, and keeps that as data', async () => {
		await assert.rejects(until(async () => 'missing', () => false, 'the menu', 500), (error) => error instanceof TimedOut && error.last === 'missing' && /^Timed out after 1 s waiting for the menu \(last: missing\)$/.test(error.message));
		await assert.rejects(until(async () => Promise.reject(Error('no page\nat all')), () => false, 'the menu', 500), (error) => error instanceof TimedOut && error.last === 'error: no page');
	});

	it('names what keeps a missing control from being found, and asks it of no other', async () => {
		const hidden = asked({ seek: 'missing', unseen: 'button#go: visibility hidden' });
		await assert.rejects(sought(hidden.d, { css: '#go' }, 500), /^Error: Timed out after 1 s waiting for #go \(last: missing\): button#go: visibility hidden$/);
		const busy = asked({ seek: 'busy', unseen: 'nothing to say' });
		await assert.rejects(sought(busy.d, { css: '#go' }, 500), /\(last: busy\)$/);
		assert.ok(!busy.calls.includes('unseen'));
	});

	it('says where the page stood, where that is asked for', async () => {
		const { d } = asked({ url: 'http://127.0.0.1/demo/map', layer: null, depth: 0, focusState: { active: null } });
		await assert.rejects(untilSaying(d, async () => false, (yes) => yes, 'the keyboard', 500), /^Error: Timed out after 1 s waiting for the keyboard \(last: false\) \[at \/demo\/map; layer none \(depth 0\); focus on nothing; keyboard none\]$/);
	});
});

describe('what a scenario asks of the device itself', () => {
	const busy = () => new NotPressable('in other words', 'busy');
	/** An act that throws each of `errors` in turn, then answers. */
	const saying = (...errors: Error[]) => {
		const asked = { times: 0 };
		return { asked, act: async () => (asked.times++, errors.length ? Promise.reject(errors.shift()!) : 'done') };
	};

	it('waits while the control is busy, and gives the answer', async () => {
		const { asked, act } = saying(busy(), busy());
		assert.equal(await onceFree(act), 'done');
		assert.equal(asked.times, 3);
	});

	it('fails at once on anything else, and in time on a control that stays busy', async () => {
		for (const other of [new NotPressable('#go: busy', 'disabled'), new NotPressable('#go: busy', 'missing'), new PressCovered('#go: busy', 'div.bar'), Error('#go: busy')]) {
			const { asked, act } = saying(other, other);
			await assert.rejects(onceFree(act), (error: Error) => error === other);
			assert.equal(asked.times, 1, other.name);
		}
		const started = Date.now();
		await assert.rejects(onceFree(() => Promise.reject(busy()), 400), /in other words/);
		assert.ok(Date.now() - started < 5000);
	});

	it("closes a layer whose close button is busy at first (a field's keyboard on its way out)", async () => {
		const page = fake('page', 'http://127.0.0.1/', { info: { browser: 'page', system: 'Test', touch: true } as unknown as Device['info'] });
		const { asked, act } = saying(busy());
		let depth = 1;
		page.device.press = async () => void (await act(), depth--);
		const call = page.device.call;
		page.device.call = (async (fn: string, args: unknown[], options?: unknown) => {
			if (fn === 'depth') return depth;
			if (fn === 'closer') return '[data-ci-closer]';
			return (call as (...a: unknown[]) => Promise<unknown>)(fn, args, options);
		}) as Device['call'];
		assert.equal(await closeLayer(page.device, { name: 'a sheet' } as Layer), undefined);
		assert.equal(asked.times, 2);
	});

	it("closes a layer with Escape: a second one only in Safari's field for a saved password", async () => {
		/** The layer closes with the `needed`th Escape; the presses it took. */
		const closing = async (browser: string, password: boolean, needed: number, layer: Partial<Layer> = {}) => {
			const page = fake('page', 'http://127.0.0.1/', { info: { browser, system: 'Test', touch: false } as unknown as Device['info'] });
			let presses = 0;
			page.device.key = async () => void presses++;
			const call = page.device.call;
			page.device.call = (async (fn: string, args: unknown[], options?: unknown) => {
				if (fn === 'depth') return presses < needed ? 1 : 0;
				if (fn === 'focusState') return { layer: 'dialog', inside: true, password };
				return (call as (...a: unknown[]) => Promise<unknown>)(fn, args, options);
			}) as Device['call'];
			await closeLayer(page.device, { name: 'a password', ...layer } as Layer);
			return presses;
		};
		assert.equal(await closing('safari', true, 1), 1);
		assert.equal(await closing('safari', true, 2), 2);
		assert.equal(await closing('chrome', false, 2, { fill: 'esami' } as unknown as Partial<Layer>), 2, 'the first empties a search box');
		await Promise.all(['safari', 'chrome'].map((browser) => assert.rejects(closing(browser, browser === 'chrome', 2), /a password to close \(Escape to close it\)/)));
	});

	it('a text waits for its field in the same way', async () => {
		const page = fake('page', 'http://127.0.0.1/');
		const { asked, act } = saying(busy());
		page.device.fill = async () => void (await act());
		await runSteps(page.device, [fill('#user')]);
		assert.equal(asked.times, 2);
	});
});

describe('gone', () => {
	it("looks in the page's own document, or in the frame the step names", async () => {
		const asked: unknown[] = [];
		const page = fake('page', 'http://127.0.0.1/');
		const call = page.device.call;
		page.device.call = (async (fn: string, args: unknown[], options?: unknown) => {
			if (fn === 'seek') {
				asked.push(args[0]);
				return 'missing';
			}
			return (call as (...a: unknown[]) => Promise<unknown>)(fn, args, options);
		}) as Device['call'];
		await runSteps(page.device, [
			{ do: 'gone', css: 'dialog[open]' },
			{ do: 'gone', css: '.error', frame: 'iframe' }
		]);
		assert.deepEqual(asked, [
			{ css: 'dialog[open]', within: 'page' },
			{ css: '.error', within: 'iframe' }
		]);
	});

	it('waits out a match that is busy or disabled: it is still shown', async () => {
		const page = fake('page', 'http://127.0.0.1/');
		const answers: string[] = ['busy', 'disabled', 'busy', 'missing'];
		const asked: string[] = [];
		const call = page.device.call;
		page.device.call = (async (fn: string, args: unknown[], options?: unknown) => {
			if (fn === 'seek') {
				const answer = answers.length > 1 ? answers.shift()! : answers[0];
				asked.push(answer);
				return answer;
			}
			return (call as (...a: unknown[]) => Promise<unknown>)(fn, args, options);
		}) as Device['call'];
		await runSteps(page.device, [{ do: 'gone', css: '.results button' }]);
		assert.deepEqual(asked, ['busy', 'disabled', 'busy', 'missing']);
	});

	it('fails while a match stays busy', async () => {
		const page = fake('page', 'http://127.0.0.1/');
		page.seek['.results button'] = 'busy';
		await assert.rejects(
			runSteps(page.device, [{ do: 'gone', css: '.results button', timeout: 1200 }]),
			/\.results button to go/
		);
	});
});

describe('arrived', () => {
	const site = { url: (_build: string, route: string) => 'http://127.0.0.1/' + route } as unknown as Site;
	/**
	 * A page `width` px wide at `urls`, one after the other as it is asked, the last kept; `pane`: the
	 * Profile shown in its pane over the calendar.
	 */
	const at = (width: number, ...urls: string[]) => shown(false, width, ...urls);
	const shown = (pane: boolean, width: number, ...urls: string[]) => browser(true, pane, width, ...urls);
	/** As `shown`, in a browser that knows container queries or not. */
	const browser = (queries: boolean, pane: boolean, width: number, ...urls: string[]) =>
		({
			info: { browser: 'page', system: 'Test' },
			call: async (fn: string, args: [{ css: string }]) => {
				if (fn === 'viewport') return { innerWidth: width };
				if (fn === 'supports') return queries;
				if (fn === 'url') return 'http://127.0.0.1' + (urls.length > 1 ? urls.shift()! : urls[0]);
				if (fn === 'seek') return pane && args[0].css === 'dialog[open] .profile' ? 'found' : 'missing';
				throw Error(`no ${fn}`);
			}
		}) as unknown as Device;

	it('takes a course beside the list from 1280 px only with the course open, waiting for it to go on', async () => {
		await arrived(at(1280, '/profile/exams/25001', '/profile/exams?course=25001'), site, 'profile/exams/25001');
		await assert.rejects(
			arrived(at(1280, '/profile/exams'), site, 'profile/exams/25001', { timeout: 400 }),
			/profile\/exams\?course=25001, where it goes on to at 1280 px wide \(last: \/profile\/exams\)/
		);
	});

	it('keeps a course at its own address where container queries are unknown, the list never beside it', async () => {
		await arrived(browser(false, false, 1280, '/profile/exams/25001'), site, 'profile/exams/25001');
		await assert.rejects(arrived(browser(false, false, 1280, '/profile/exams?course=25001'), site, 'profile/exams/25001'), /redirected to \/profile\/exams\?course=25001, not at \/profile\/exams\/25001$/);
	});

	it("keeps a course at its own address in the Profile's pane, kept open as the window widened", async () => {
		await arrived(shown(true, 1280, '/profile/exams/25001'), site, 'profile/exams/25001');
		await assert.rejects(arrived(shown(true, 1280, '/profile/exams?course=25001'), site, 'profile/exams/25001'), /redirected to \/profile\/exams\?course=25001, not at \/profile\/exams\/25001$/);
	});

	it('keeps a course a page of its own on a phone, and any other page at its own path', async () => {
		await arrived(at(390, '/profile/exams/25001'), site, 'profile/exams/25001');
		await assert.rejects(arrived(at(390, '/profile/exams?course=25001'), site, 'profile/exams/25001'), /redirected to \/profile\/exams\?course=25001/);
		await assert.rejects(arrived(at(1280, '/calendar'), site, 'profile/exams'), /redirected to \/calendar, not at \/profile\/exams$/);
		await arrived(at(1280, '/profile/exams?view=credits'), site, 'profile/exams?view=credits');
	});

	it('lets a page its layout sends on by its own measure be at either address in between', async () => {
		await arrived(at(1024, '/settings'), site, 'settings');
		await arrived(at(1024, '/settings/appearance'), site, 'settings');
		await assert.rejects(arrived(at(820, '/settings/appearance'), site, 'settings'), /redirected/);
	});
});

describe('steady', () => {
	const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
	const device = (rect: () => { x: number; y: number }, slow = 0) =>
		({
			call: async (fn: string) => {
				await after(slow);
				if (fn === 'seek') return 'found';
				if (fn === 'target') return { rect: { ...rect(), width: 100, height: 40 }, viewport: {} };
				throw Error(`no ${fn}`);
			}
		}) as unknown as Device;

	it('takes a control that holds still between two readings', async () => {
		await steady(device(() => ({ x: 10, y: 10 })), { css: '#go' }, 2000);
	});

	it('names the movement of one that never holds still', async () => {
		let y = 0;
		await assert.rejects(steady(device(() => ({ x: 10, y: (y += 5) })), { css: '#go' }, 600), /to hold still \(last: moving \(10,\d+,100,40 to 10,\d+,100,40\)\); \d+ readings/);
	});

	it('says the page was too slow to answer when there was no second reading, never that the control moved', async () => {
		const error = await steady(device(() => ({ x: 10, y: 10 }), 400), { css: '#go' }, 300).then(
			() => assert.fail('a single reading passed'),
			(e: Error) => e
		);
		assert.match(error.message, /to hold still: the page took \d+ s to answer, too slow for a second reading \(first reading \(10,10,100,40\)\)$/);
		assert.doesNotMatch(error.message, /moving/);
	});
});

describe('uncontrolled', () => {
	it('hears a worker that speaks although the list of notes is full', async () => {
		const notes = Array.from({ length: 200 }, (_, i) => `note ${i}`);
		let heard: string[] = [];
		const site = { worker: notes, listenToWorker: () => ((heard = []), () => heard) } as unknown as Site;
		const device = {
			info: { browser: 'webview' },
			call: async () => {
				notes.shift();
				notes.push('v1 install');
				heard.push('v1 install');
				return false;
			}
		} as unknown as Device;
		await assert.rejects(uncontrolled(device, site, 'it has none'), /should run none \(it has none\): v1 install/);
	});
});

describe('eitherInReach', () => {
	// The sheet's foot button, or its title where a menu lies over the button (calendar-menu-beside).
	const step = { css: 'dialog[open] footer button', text: 'Segui un corso di studi', instead: { css: 'dialog[open] h2', text: 'Calendari' } };
	const device = (reached: string[]) =>
		({
			call: async (fn: string, args: unknown[]) => {
				if (fn === 'seek') return 'found';
				if (fn === 'target') return { rect: { x: 16, y: 483, width: 288, height: 75 }, viewport: {} };
				if (fn === 'inReach') return reached.includes(args[0] as string);
				throw Error(`no ${fn}`);
			}
		}) as unknown as Device;
	it('presses the foot button where it is free, also with the title free or under the menu (Android at 200 %)', async () => {
		assert.equal((await eitherInReach(device(['dialog[open] footer button']), step)).css, step.css);
		assert.equal((await eitherInReach(device(['dialog[open] footer button', 'dialog[open] h2']), step)).css, step.css);
	});
	it('presses the title where the menu lies over the button (iPhone SE)', async () => {
		assert.deepEqual(await eitherInReach(device(['dialog[open] h2']), step), step.instead);
	});
	it('fails where neither is in reach, naming both', async () => {
		await assert.rejects(eitherInReach(device([]), step), /Neither .*Segui un corso di studi.* nor .*Calendari.* is in reach/);
	});
	it('is the press itself for a step with nothing to take instead', async () => {
		assert.deepEqual(await eitherInReach(device([]), { css: '#go' }), { css: '#go', text: undefined });
	});
});

describe('a desktop Firefox that cannot play the lessons', () => {
	const route = 'elearning/5101/video/510131';
	/** One whose player gave up and which decodes no clip, where `plays` is what it says of itself. */
	const device = (plays: boolean, browser = 'firefox', platform = 'desktop') => {
		const says: Record<string, unknown> = {
			playsVideo: plays,
			playerFailed: { text: 'Impossibile caricare il video.', code: 3, message: '' },
			decodesClip: { decoded: false, code: 3, message: '', events: [] },
			audit: []
		};
		return {
			info: { browser, browserVersion: '115.0.3', platform, system: 'Ubuntu 24.04.5 LTS' },
			open: async () => {},
			call: async (fn: string) => says[fn] ?? true
		} as unknown as Device;
	};
	const site = { url: () => 'services' } as unknown as Site;
	const failure = (error: Error) => !(error instanceof Skip) && /Firefox 115\.0\.3 on Ubuntu 24\.04\.5 LTS must play the lessons/.test(error.message);

	it('fails where it says so, and on the notice of the lesson\'s page', async () => {
		assert.equal(await cannotPlay(device(true)), undefined);
		await assert.rejects(cannotPlay(device(false)), failure);
		await assert.rejects(playerNotice(device(false), route), failure);
	});
	it('fails where it says that it plays them and decodes none', async () => {
		await assert.rejects(videoHere(device(true), site, route, Error('the button: missing')), (error: Error) => failure(error) && /the button: missing/.test(error.message));
	});
	it('gives the reason of a release named in the matrix on this system, and of no other release or system', async () => {
		const why = 'Firefox before 120 plays no video with the FFmpeg of Ubuntu 24.04';
		assert.equal(await cannotPlay(device(false), [{ version: 115, system: 'Ubuntu 24.04', why }]), why);
		for (const other of [{ version: 119, system: 'Ubuntu 24.04' }, { version: 115, system: 'Ubuntu 22.04' }, { version: 115, system: 'Ubuntu 2' }, { version: 115, system: 'Windows Server 2025' }])
			await assert.rejects(cannotPlay(device(false), [{ ...other, why }]), failure);
	});
	it('costs "reduced motion: layers" the lesson\'s layer alone: what the others find is kept', async () => {
		const layer = (name: string, needs?: 'video') => ({ name, route: name, open: [], needs }) as unknown as Layer;
		const all = [layer('menu'), layer('player-menu', 'video'), layer('sheet')];
		const unopened = { url: () => { throw Error('no page'); } } as unknown as Site;
		const target = { kind: 'desktop', browser: 'firefox', runner: 'ubuntu-24.04' } as unknown as Target;
		const failed = await layersInTurn({ diagnostic: () => {} }, device(false), target, unopened, all, undefined).then(() => '', messageOf);
		const problems = failed.split(' || ');
		assert.equal(problems.length, 3, failed);
		assert.match(problems[0]!, /^menu: .*no page/);
		assert.match(problems[1]!, /^player-menu: Firefox 115/);
		assert.match(problems[2]!, /^sheet: .*no page/);
	});
	it('is alone in it: another browser, and Firefox on a phone, is skipped as before', async () => {
		for (const other of [device(false, 'chrome'), device(false, 'firefox', 'android')]) {
			assert.equal(await cannotPlay(other), 'This browser cannot play the lessons');
			await assert.rejects(videoHere(other, site, route, Error('the button: missing')), Skip);
		}
	});
});

describe('playerNotice', () => {
	const device = (notice: boolean, plays: boolean, browser = 'chrome') =>
		({
			info: { browser, platform: 'desktop' },
			call: async (fn: string) => (fn === 'exists' ? notice : fn === 'playsVideo' ? plays : Promise.reject(Error(`no ${fn}`)))
		}) as unknown as Device;
	const route = 'elearning/5101/video/510131';
	it('lets the notice through, as no error of the page, where the browser cannot play the lessons (Chrome 91, Opera for Linux)', async () => {
		assert.equal(await playerNotice(device(true, false), route), '.stage > .overlay.error');
		assert.equal(await playerNotice(device(true, true, 'opera'), route), '.stage > .overlay.error');
	});
	it('fails on the notice where the browser plays the lessons', async () => {
		await assert.rejects(playerNotice(device(true, true), route), /failure notice, though this browser plays the lessons/);
	});
	it('has nothing to let through where the player has its bar', async () => {
		assert.equal(await playerNotice(device(false, false), route), undefined);
	});
});

describe('unlikeAnApp', () => {
	const tab = { height: 148, controls: ['Address', 'Share'] };
	const bare = { height: 62, controls: [] };
	it('takes an app without bars that says it is one, by its display mode or as a Home Screen page', () => {
		assert.deepEqual(unlikeAnApp({ standalone: true, homeScreen: false }, { height: 33 }, { height: 87 }), []);
		assert.deepEqual(unlikeAnApp({ standalone: false, homeScreen: true }, bare, tab), []);
	});
	it('fails a normal tab, by the page, and by its controls or its height', () => {
		assert.equal(unlikeAnApp({ standalone: false, homeScreen: false }, tab, tab).length, 2);
		assert.equal(unlikeAnApp({ standalone: false, homeScreen: false }, { height: 87 }, { height: 87 }).length, 2);
	});
	it('fails bars around a page that says it is an app', () => {
		assert.match(unlikeAnApp({ standalone: true, homeScreen: true }, { height: 62, controls: ['Address'] }, tab).join(), /controls.*Address/);
		assert.match(unlikeAnApp({ standalone: true, homeScreen: false }, { height: 87 }, { height: 87 }).join(), /87 high around it, 87 around a tab/);
	});
	it('fails a look that sees no control around a tab either', () => {
		assert.match(unlikeAnApp({ standalone: false, homeScreen: true }, bare, bare).join(), /says nothing/);
	});
	it('fails a page without bars that does not know it is an app, and one no window shows (headless)', () => {
		assert.match(unlikeAnApp({ standalone: false, homeScreen: false }, bare, tab).join(), /not standalone/);
		assert.match(unlikeAnApp({ standalone: false, homeScreen: false }).join(), /not standalone/);
	});
});

test('the on-screen keyboard is put away where one is up, and nothing is done elsewhere', async () => {
	const keyboard = (up: boolean) => {
		const did = { hidden: 0 };
		return { did, d: { keyboard: { shown: async () => up, hide: async () => void did.hidden++ } } as unknown as Device };
	};
	const up = keyboard(true);
	assert.equal(await keyboardHidden(up.d), true);
	assert.equal(up.did.hidden, 1);
	const down = keyboard(false);
	assert.equal(await keyboardHidden(down.d), false);
	assert.equal(down.did.hidden, 0);
	assert.equal(await keyboardHidden({} as Device), false);
});

describe('what became of the service worker', () => {
	const answering = (answer: () => unknown) => ({ call: async () => answer() }) as unknown as Device;

	it('is told in the words of a failure, and given as data', async () => {
		const states = [{ installing: null, waiting: 'installed', active: 'activated' }];
		const now = await workersNow(answering(() => ({ controlled: true, states, error: '', cached: { app: 3 } })));
		assert.deepEqual(now, { states, told: '{"controlled":true,"states":["installing:- waiting:installed active:activated"],"error":"","cached":{"app":3}}' });
		assert.deepEqual(await workersNow(answering(() => ({ error: 'no service worker in this browser' }))), { states: [], told: '{"error":"no service worker in this browser"}' });
		assert.deepEqual(await workersNow(answering(() => { throw Error('no answer'); })), { states: [], told: '"no answer"' });
	});
});

describe('the layout audit', () => {
	const page = (lines: AuditFinding[]) => ({ info: { platform: 'desktop' }, call: async () => lines }) as unknown as Device;
	const thin: AuditFinding = { rule: 'narrow-strip', at: 'button.card "Analisi"', width: 7 };
	const zoomed: AuditFinding = { rule: 'desktop-site-zoomed', away: 134, laid: 980, scale: 1, shown: 846, asked: 1 };
	const wrong: AuditFinding = { rule: 'covered', at: 'button "Uno"', by: 'div.bar' };

	it('passes a page whose narrow controls are reached by their strips, and a desktop site zoomed to a field', async () => {
		await audit(page([thin, zoomed]), 'the week');
	});

	it('names the problems when it fails, and what the screen showed of the page then', async () => {
		const said = 'Covered: button "Uno" by div.bar';
		const visual = { offsetLeft: 0, offsetTop: 0, width: 402, height: 215.6, scale: 1 };
		const seen = { info: { platform: 'desktop' }, call: async (name: string) => (name === 'viewport' ? { innerWidth: 402, innerHeight: 651, visual } : [thin, wrong]) } as unknown as Device;
		await assert.rejects(audit(seen, 'the week', '.none'), { message: `the week: ${said} [the visible part 402x216 of the window 402x651]` });
		// A keyboard that really is up is said.
		const typing = { ...seen, keyboard: { shown: async () => true } } as unknown as Device;
		await assert.rejects(audit(typing, 'the week', '.none'), { message: `the week: ${said} [the visible part 402x216 of the window 402x651, the keyboard up]` });
		// A page that does not say: the problems alone.
		const silent = { info: { platform: 'desktop' }, call: async (name: string) => (name === 'viewport' ? Promise.reject(Error('gone')) : [wrong]) } as unknown as Device;
		await assert.rejects(audit(silent, 'the week'), { message: `the week: ${said}` });
	});

	it('folds the bars of a page and of a dialog, not under an open menu, whose list the swipe would scroll, nor over a lowered sheet, which it would raise', async () => {
		const folds = async (top: 'dialog' | 'popover' | null, lowered = false) => {
			let swipes = 0;
			const bars = { fold: async () => !!++swipes };
			const call = async (name: string) => (name === 'layer' ? top : name === 'exists' ? lowered : []);
			await audit({ info: { platform: 'ios' }, bars, call } as unknown as Device, 'the calendars');
			return swipes;
		};
		assert.deepEqual([await folds(null), await folds('dialog'), await folds('popover')], [1, 1, 0]);
		// A dialog over the map: the finger lands on it, not on the sheet below.
		assert.deepEqual([await folds(null, true), await folds('dialog', true)], [0, 1]);
	});
});
