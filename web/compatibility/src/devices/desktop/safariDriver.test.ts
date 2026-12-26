// Safari's Back and Forward, which safaridriver carries out without answering, and its "unknown error"
// on a press that navigated: done only when the page is elsewhere afterwards (safariDriver.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { movedFrom, safariHistory, unanswered, type HistorySession } from './safariDriver.ts';

/** A stand-in session: `back` moves the page and then never answers, as safaridriver does on pushState entries. */
function session(options: { moves: boolean; answers?: boolean; error?: string }) {
	let url = 'http://127.0.0.1/elearning/5102';
	let pageLoad = 60_000;
	const limits: number[] = [];
	const s: HistorySession = {
		getUrl: async () => url,
		getTimeouts: async () => ({ pageLoad }),
		setTimeout: async ({ pageLoad: to }) => void (limits.push(to), (pageLoad = to)),
		back: async () => {
			if (options.moves) url = 'http://127.0.0.1/calendar?view=week';
			if (options.answers) return;
			await new Promise((resolve) => setTimeout(resolve, 20));
			throw Error(options.error ?? 'WebDriverError: timeout when running "/session/1/back" with method "POST"');
		},
		forward: async () => {
			throw Error('not used');
		}
	};
	return { s, limits, pageLoad: () => pageLoad };
}

describe('safaridriver', () => {
	it('takes a Back it did not answer as done when the page moved, and says so', async () => {
		const { s, limits, pageLoad } = session({ moves: true });
		const note = await safariHistory(s, 'back', 50, 200);
		assert.match(note!, /^Back: safaridriver did not answer within 50 ms; the page went from .*elearning\/5102 to .*calendar/);
		assert.deepEqual(limits, [50, 60_000], 'its own limit, then the session\u2019s put back');
		assert.equal(pageLoad(), 60_000);
	});

	it('fails a Back that did not move the page', async () => {
		const { s, pageLoad } = session({ moves: false });
		await assert.rejects(safariHistory(s, 'back', 50, 200), /^Error: Back did not move the page: it is still at .*elearning\/5102/);
		assert.equal(pageLoad(), 60_000);
	});

	it('passes on any other error, and needs no note when the driver answers', async () => {
		await assert.rejects(safariHistory(session({ moves: true, error: 'no such window' }).s, 'back', 50, 200), /no such window/);
		assert.equal(await safariHistory(session({ moves: true, answers: true }).s, 'back', 50, 200), undefined);
	});

	it('reads where the page went, or that it stayed', async () => {
		let n = 0;
		assert.equal(await movedFrom(async () => (++n > 2 ? 'b' : 'a'), 'a', 1000, 1), 'b');
		assert.equal(await movedFrom(async () => 'a', 'a', 20, 5), undefined);
		assert.ok(unanswered(Error('WebDriverError: unknown error when running "/actions" with method "POST"')));
		assert.ok(!unanswered(Error('no such element')));
	});
});
