// Back and Forward in a Firefox that refuses an event WebdriverIO waits for (firefoxHistory.ts): done only
// when the history moved and the page is there, as strict as WebdriverIO's own way.
import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runInNewContext } from 'node:vm';
import { FirefoxHistory, type FirefoxSession } from './firefoxHistory.ts';

const REFUSED = 'WebDriver Bidi command "session.subscribe" failed with error: invalid argument - browsingContext.historyUpdated is not a valid event name';

/** A document as the scripts see it: its window's events, its state. */
function page(readyState = 'complete') {
	const told: (() => void)[] = [];
	const window: Record<string, unknown> = {};
	const run = (script: string) =>
		runInNewContext(`(function () {${script}})()`, {
			window,
			document: { readyState: doc.readyState },
			addEventListener: (type: string, fn: () => void) => type === 'popstate' && told.push(fn)
		}) as unknown;
	const doc = { readyState, run, pop: () => told.splice(0).forEach((fn) => fn()) };
	return doc;
}

/** A session standing on `at`; `move` is what Firefox's own command does. */
function session(at: ReturnType<typeof page>, move: (to: (next: ReturnType<typeof page>) => void) => void, own = REFUSED) {
	const seen: string[] = [];
	let now = at;
	const wdio = (way: string) => async () => {
		seen.push(way);
		if (own) throw Error(own);
	};
	const s: FirefoxSession = {
		back: wdio('back'),
		forward: wdio('forward'),
		browsingContextTraverseHistory: async ({ context, delta }) => {
			seen.push(`${context} ${delta}`);
			move((next) => (now = next));
		},
		// Copied: an array of another realm is not deeply equal to one of this.
		executeScript: async (script) => {
			const value = now.run(script);
			return Array.isArray(value) ? [...value] : value;
		}
	};
	return { s, seen };
}

describe("Back in a Firefox that refuses WebdriverIO's events", () => {
	it('is done in the same document once it is told of the move', async () => {
		const at = page();
		const { s, seen } = session(at, () => setTimeout(at.pop, 60));
		await new FirefoxHistory().go(s, 'back', 'tab', 2000);
		assert.deepEqual(seen, ['back', 'tab -1']);
	});

	it('is done in another document once that one is there', async () => {
		const next = page('loading');
		const { s } = session(page(), (to) => to(next));
		setTimeout(() => (next.readyState = 'interactive'), 150);
		const start = Date.now();
		await new FirefoxHistory().go(s, 'back', 'tab', 2000);
		assert.ok(Date.now() - start >= 140, 'waited for it');
	});

	it('fails where nothing moved, and where the next page never comes', async () => {
		await assert.rejects(new FirefoxHistory().go(session(page(), () => {}).s, 'back', 'tab', 200), /^Error: Back did not arrive within 200 ms: the page did not move/);
		await assert.rejects(new FirefoxHistory().go(session(page(), (to) => to(page('loading'))).s, 'forward', 'tab', 200), /^Error: Forward did not arrive .* still loading/);
	});

	it('does not count a move told before', async () => {
		const at = page();
		const { s } = session(at, () => setTimeout(at.pop, 10));
		const history = new FirefoxHistory();
		await history.go(s, 'back', 'tab', 2000);
		await assert.rejects(history.go(session(at, () => {}).s, 'back', 'tab', 200), /the page did not move/);
	});

	it("passes on Firefox's own refusal of the move", async () => {
		const { s } = session(page(), () => {
			throw Error('no such history entry - History entry with delta -1 not found');
		});
		await assert.rejects(new FirefoxHistory().go(s, 'back', 'tab', 200), /no such history entry/);
	});

	it('asks for the events once, then no more', async () => {
		const at = page();
		const { s, seen } = session(at, () => setTimeout(at.pop, 10));
		const history = new FirefoxHistory();
		await history.go(s, 'back', 'tab', 2000);
		await history.go(s, 'forward', 'tab', 2000);
		assert.deepEqual(seen, ['back', 'tab -1', 'tab 1']);
	});

	it("leaves WebdriverIO's way alone where it works, and any other error as it is", async () => {
		const { s, seen } = session(page(), () => assert.fail('moved twice'), '');
		await new FirefoxHistory().go(s, 'back', 'tab', 200);
		assert.deepEqual(seen, ['back']);
		const timedOut = session(page(), () => assert.fail('moved twice'), 'History traversal timed out after 300000ms');
		await assert.rejects(new FirefoxHistory().go(timedOut.s, 'back', 'tab', 200), /timed out/);
	});
});
