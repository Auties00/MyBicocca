import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Abandoned, lease } from '../../core/lease.ts';
import { PageCalls } from './calls.ts';
import type { Engine } from './capabilities.ts';

type Handler = (event: Record<string, unknown>) => void;

/** A BiDi session whose calls never answer: the test says what the browser does meanwhile. */
function bidi() {
	const handlers = new Map<string, Handler[]>();
	let sent = () => {};
	const session = {
		isBidi: true,
		sessionSubscribe: async () => ({}),
		on(event: string, handler: Handler) {
			handlers.set(event, [...(handlers.get(event) ?? []), handler]);
		},
		scriptGetRealms: async () => ({ realms: [{ realm: 'realm-1', type: 'window' }] }),
		scriptCallFunction: () => (sent(), new Promise(() => {}))
	};
	const emit = (event: string, payload: Record<string, unknown>) => {
		for (const handler of handlers.get(event) ?? []) handler(payload);
	};
	// The browser's events come from the network: after the call has started waiting on them.
	const called = new Promise<void>((resolve) => (sent = resolve)).then(
		() => new Promise<void>((resolve) => setTimeout(resolve, 0))
	);
	return { session, emit, called };
}

const page = (engine: Engine, session: object) => {
	const s = session as WebdriverIO.Browser;
	return {
		engine,
		handle: 'context-1',
		live: () => s,
		on: async () => s,
		devtools: async () => {
			throw Error('no DevTools here');
		},
		alive: async () => true
	};
};

describe('a call that leaves its document', () => {
	it('is answered by the window starting for its address after the call (Firefox)', async () => {
		const calls = new PageCalls();
		const { session, emit, called } = bidi();
		await calls.follow(session as unknown as WebdriverIO.Browser);
		const going = calls.call(page('firefox', session), 'go', ['http://127.0.0.1/login'], {});
		await called;
		emit('browsingContext.navigationStarted', { context: 'context-1', url: 'http://127.0.0.1/login' });
		emit('script.realmDestroyed', { realm: 'realm-1' });
		assert.equal(await going, undefined);
	});

	it('fails when the window went elsewhere, or only its realm ended', async () => {
		for (const ending of [
			(emit: (event: string, payload: Record<string, unknown>) => void) =>
				emit('browsingContext.navigationStarted', { context: 'context-1', url: 'http://127.0.0.1/other' }),
			(emit: (event: string, payload: Record<string, unknown>) => void) =>
				emit('script.realmDestroyed', { realm: 'realm-1' })
		]) {
			const calls = new PageCalls();
			const { session, emit, called } = bidi();
			await calls.follow(session as unknown as WebdriverIO.Browser);
			const going = calls.call(page('firefox', session), 'go', ['http://127.0.0.1/login'], {});
			await called;
			ending(emit);
			await assert.rejects(going, /The document unloaded during window\.__ci\.go/);
		}
	});

	it('is answered by the navigation event that comes a moment after the realm ended', async () => {
		const calls = new PageCalls();
		const { session, emit, called } = bidi();
		await calls.follow(session as unknown as WebdriverIO.Browser);
		const going = calls.call(page('firefox', session), 'go', ['http://127.0.0.1/login'], {});
		await called;
		emit('script.realmDestroyed', { realm: 'realm-1' });
		await new Promise((resolve) => setTimeout(resolve, 300));
		emit('browsingContext.navigationStarted', { context: 'context-1', url: 'http://127.0.0.1/login' });
		assert.equal(await going, undefined);
	});

	it('never takes a relative address for its answer', async () => {
		const calls = new PageCalls();
		const { session, emit, called } = bidi();
		await calls.follow(session as unknown as WebdriverIO.Browser);
		const going = calls.call(page('firefox', session), 'go', ['/login'], {});
		await called;
		emit('browsingContext.navigationStarted', { context: 'context-1', url: 'http://127.0.0.1/login' });
		await assert.rejects(going, /The document unloaded during window\.__ci\.go/);
	});

	it('fails when a navigation to its address had started before the call', async () => {
		const calls = new PageCalls();
		const { session, emit, called } = bidi();
		await calls.follow(session as unknown as WebdriverIO.Browser);
		emit('browsingContext.navigationStarted', { context: 'context-1', url: 'http://127.0.0.1/login' });
		const going = calls.call(page('firefox', session), 'go', ['http://127.0.0.1/login'], {});
		await called;
		emit('script.realmDestroyed', { realm: 'realm-1' });
		await assert.rejects(going, /The document unloaded during window\.__ci\.go/);
	});

	it('is no answer for any other call', async () => {
		const calls = new PageCalls();
		const { session, emit, called } = bidi();
		await calls.follow(session as unknown as WebdriverIO.Browser);
		const asking = calls.call(page('firefox', session), 'url', [], {});
		await called;
		emit('browsingContext.navigationStarted', { context: 'context-1', url: 'http://127.0.0.1/login' });
		await assert.rejects(asking, /The document unloaded during window\.__ci\.url/);
	});

	it('on a classic driver, is answered by its job’s document going once the job started', async () => {
		const classic = (at: string, answers: unknown[]) => ({
			isBidi: false,
			setTimeouts: async () => {},
			executeScript: async () => answers.shift(),
			getUrl: async () => at
		});
		const login = 'http://127.0.0.1/login';
		const moved = () => [{ started: true, origin: 'doc-1' }, { moved: true }];
		const go = (session: object) => new PageCalls().call(page('safari', session), 'go', [login], {});
		assert.equal(await go(classic(login, moved())), undefined);
		// Gone, but not to its address: another navigation's.
		await assert.rejects(go(classic('http://127.0.0.1/other', moved())), /The document unloaded during window\.__ci\.go/);
		// A document that was not the one asked for before the job started is no answer.
		await assert.rejects(go(classic(login, [{ moved: true }])), /The document unloaded during window\.__ci\.go/);
	});

	it('in Safari, is answered too where the driver finds no window as the job\u2019s document goes', async () => {
		const login = 'http://127.0.0.1/login';
		const asked = (engine: Engine, name: string, at: string, said = 'no such window') => {
			let asks = 0;
			const session = {
				isBidi: false,
				setTimeouts: async () => {},
				executeScript: async () => {
					if (asks++) throw Error(`WebDriverError: ${said} when running "execute/sync"`);
					return { started: true, origin: 'doc-1' };
				},
				getUrl: async () => at
			};
			return new PageCalls().call(page(engine, session), name, [login], {});
		};
		assert.equal(await asked('safari', 'go', login), undefined);
		await assert.rejects(asked('safari', 'go', 'http://127.0.0.1/other'), /The document unloaded during window\.__ci\.go/);
		// A window that is closed, any other error, call and browser fail as they did.
		await assert.rejects(asked('safari', 'go', login, 'no such window: target window already closed'), /already closed/);
		await assert.rejects(asked('safari', 'go', login, 'javascript error: boom'), /boom/);
		await assert.rejects(asked('safari', 'url', login), /no such window/);
		await assert.rejects(asked('firefox', 'go', login), /no such window/);
	});
});

it('a page call is given 30 s, or the time asked for, and a page that does not keep to it 30 s more', async () => {
	for (const [options, limit] of [[{}, 30_000], [{ timeout: 2000 }, 2000]] as const) {
		const given: number[] = [];
		const executeScript = async (_script: string, args: unknown[]) => {
			if (args.length < 4) return { pending: true };
			given.push(args[2] as number);
			return { started: true, origin: 'doc-1' };
		};
		const session = { isBidi: false, setTimeouts: async () => {}, executeScript, getUrl: async () => '' };
		const began = Date.now();
		await assert.rejects(new PageCalls().call(page('safari', session), 'url', [], options), new RegExp(`url did not answer in ${limit} ms`));
		const took = Date.now() - began;
		assert.ok(given.length === 1 && given[0]! > limit - 1000 && given[0]! <= limit, String(given));
		assert.ok(took >= limit + 30_000 && took < limit + 35_000, `${took} ms`);
	}
});

it('a page call of a scenario given up ends as given up, not as a page that gave no answer', async () => {
	const calls = new PageCalls();
	let asked!: () => void;
	const waits = new Promise<void>((resolve) => (asked = resolve));
	const executeScript = async (_script: string, args: unknown[]) => (args.length < 4 ? (asked(), { pending: true }) : { started: true, origin: 'doc-1' });
	const session = { isBidi: false, setTimeouts: async () => {}, executeScript, getUrl: async () => '' };
	const { view, abandon } = lease({ call: () => calls.call(page('safari', session), 'url', [], {}) });
	const going = assert.rejects(view.call(), Abandoned);
	await waits;
	abandon('This scenario timed out: its device was abandoned');
	await going;
});

describe('a classic driver that answers null, its document going away under the script', () => {
	const started = { started: true, origin: 'doc-1' };
	const url = (answers: unknown[], options = {}) => {
		const session = { isBidi: false, setTimeouts: async () => {}, executeScript: async () => answers.shift(), getUrl: async () => '' };
		return new PageCalls().call(page('firefox', session), 'url', [], options);
	};

	it('is asked again: the job answers, or is gone with its document', async () => {
		assert.equal(await url([started, null, { value: '/login' }]), '/login');
		await assert.rejects(url([started, null, { moved: true }]), /The document unloaded during window\.__ci\.url/);
	});

	it('starts the call again in the next document only where it may', async () => {
		assert.equal(await url([null, started, { value: '/login' }], { again: true }), '/login');
		await assert.rejects(url([null]), /The document unloaded during window\.__ci\.url/);
	});
});
