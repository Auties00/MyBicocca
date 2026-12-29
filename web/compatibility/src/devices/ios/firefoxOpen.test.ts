import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickContext } from './popups.ts';
import { ASKS, firefoxOwn, openFirstPage, WAIT_MS, type Opening } from './firefoxOpen.ts';

/** A device whose page comes at `pageAt` ms (never when undefined); a look refuses after `refuseMs`, or waits its whole time. */
function fake(pageAt: number | undefined, look: 'refuses' | 'waits', refuseMs = 300, keepMs = 180_000) {
	let now = 0;
	const asks: number[] = [];
	const kept: string[] = [];
	const log: string[] = [];
	const o: Opening = {
		look: async (ms) => {
			if (pageAt !== undefined && now + (look === 'waits' ? ms : refuseMs) >= pageAt) {
				now = Math.max(now, pageAt);
				return true;
			}
			if (look === 'waits') {
				now += ms;
				return false;
			}
			now += refuseMs;
			throw Error("2 pages could be the browser's");
		},
		askAgain: async (n) => {
			asks.push(now);
			now += 700;
			return `way ${n}`;
		},
		keep: async (label) => {
			now += keepMs;
			kept.push(label);
			return `kept ${label}`;
		},
		now: () => now,
		sleep: async (ms) => {
			now += ms;
		},
		log: (line) => log.push(line)
	};
	return { o, asks, kept, log, at: () => now };
}

test('quick refusals with the page there after 20 s: it starts, by the first send', async () => {
	const f = fake(20_000, 'refuses');
	assert.equal(await openFirstPage(f.o), 'the address sent with simctl openurl');
	assert.deepEqual(f.asks, []);
	assert.deepEqual(f.kept, ['first']);
});

test('quick refusals and no page: asked again twice, about 30 s apart, and given up after 90 s of waiting', async () => {
	const f = fake(undefined, 'refuses');
	await assert.rejects(openFirstPage(f.o), /opened no page asked for in 9\d s, asked 3 times/);
	assert.equal(f.asks.length, ASKS - 1);
	assert.ok(f.asks[1] - f.asks[0] >= 30_000, String(f.asks));
	assert.deepEqual(f.kept, ['first', 'end']);
});

test('slow looks: still three asks, whatever the evidence takes', async () => {
	for (const keepMs of [0, 60_000, 180_000]) {
		const f = fake(undefined, 'waits', 300, keepMs);
		await assert.rejects(openFirstPage(f.o), /asked 3 times/);
		assert.equal(f.asks.length, 2, `evidence of ${keepMs} ms`);
	}
});

test('the page after the second ask: opened by that way, and said so', async () => {
	const f = fake(45_000, 'waits');
	assert.equal(await openFirstPage(f.o), 'way 1');
	assert.match(f.log.at(-1)!, /opened the page asked for by way 1, .* after 2 asks/);
});

test('it gives up only after 3 asks and 90 s waited', () => {
	assert.equal(ASKS, 3);
	assert.equal(WAIT_MS, 90_000);
});

test("Firefox's own pages, as iOS 27.2 listed them, are never the test's; ours still is, and a missing one still fails", () => {
	const listed = [
		{ id: 'WEBVIEW_1.1', url: 'translations://app/TranslationsEngine.html' },
		{ id: 'WEBVIEW_1.2', url: 'internal://local/about/home?uuidkey=151EC87E-5A4B-4F45-AB9A-6DE4539F0DA4#panel=0' }
	];
	assert.ok(listed.every((c) => firefoxOwn(c.url)));
	const own = listed.filter((c) => !firefoxOwn(c.url));
	// Only Firefox's own: not there yet, not refused.
	assert.equal(pickContext(own, 'http://127.0.0.1:4000/__ci/blank'), undefined);
	const ours = { id: 'WEBVIEW_1.3', url: 'http://127.0.0.1:4000/__ci/blank' };
	assert.equal(pickContext([...listed, ours].filter((c) => !firefoxOwn(c.url)), ours.url), ours);
	assert.ok(!firefoxOwn(ours.url) && !firefoxOwn('about:blank') && !firefoxOwn(undefined));
	// Two of ours at once are still refused: the device never guesses.
	assert.throws(() => pickContext([ours, { id: 'WEBVIEW_1.4', url: 'http://127.0.0.1:4000/other' }], 'http://127.0.0.1:4000/third'));
});

test('a second ask that cannot be made counts as one, and the page after 60 s still opens', async () => {
	let now = 0;
	const kept: string[] = [];
	const log: string[] = [];
	const how = await openFirstPage({
		look: async (ms) => {
			if (now + ms >= 60_000) {
				now = Math.max(now, 60_000);
				return true;
			}
			now += ms;
			return false;
		},
		askAgain: async () => {
			throw Error('Firefox shows no address field');
		},
		keep: async (label) => {
			kept.push(label);
			return label;
		},
		now: () => now,
		sleep: async (ms) => {
			now += ms;
		},
		log: (line) => log.push(line)
	});
	assert.match(how, /openurl/);
	assert.ok(log.some((line) => /by no way \(Firefox shows no address field\)/.test(line)), log.join('\n'));
});

test("only Firefox's home and translations are its own: its other internal pages (load errors) are not", () => {
	assert.ok(firefoxOwn('internal://local/about/home?uuidkey=1#panel=0'));
	assert.ok(firefoxOwn('translations://app/TranslationsEngine.html'));
	assert.ok(!firefoxOwn('internal://local/errorpage?url=http%3A%2F%2F127.0.0.1'));
	assert.ok(!firefoxOwn('internal://local/sessionrestore?history=1'));
});

test("iOS's prompt standing right after the first send: kept, then accepted at once, and the page opens without a second ask", async () => {
	const f = fake(500, 'refuses');
	let accepted = false;
	f.o.promptShown = async () => 'Open in “Fennec (runner)”?';
	f.o.acceptPrompt = async () => {
		accepted = true;
		return 'iOS\'s prompt "Open in “Fennec (runner)”?", accepted';
	};
	const how = await openFirstPage(f.o);
	assert.ok(accepted);
	assert.match(how, /openurl and iOS's prompt/);
	assert.deepEqual(f.asks, []);
	assert.deepEqual(f.kept, ['first']);
});
