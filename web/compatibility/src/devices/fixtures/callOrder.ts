// The order of a device's calls against the one kept beside its test (`device.calls.test.ts` of a platform).
import { AssertionError } from 'node:assert';
import type { TestContext } from 'node:test';

/**
 * The log with what was asked again and again written once: up to three calls repeated five times or more are a wait,
 * whose number of looks is the machine's.
 */
function waitsOnce(log: readonly string[]): string[] {
	const out: string[] = [];
	for (let at = 0; at < log.length; ) {
		const size = [1, 2, 3].find((n) => {
			const block = log.slice(at, at + n).join('\n');
			return [1, 2, 3, 4].every((times) => log.slice(at + times * n, at + (times + 1) * n).join('\n') === block);
		});
		if (!size) {
			out.push(log[at++]!);
			continue;
		}
		const block = log.slice(at, at + size);
		out.push(...block, '(again and again)');
		while (log.slice(at, at + size).join('\n') === block.join('\n')) at += size;
	}
	return out;
}

/** Holds the order against the kept one. Where it differs, says from which call on: Node's own words cut a text as long as this. */
export function sameOrder(t: TestContext, log: readonly string[]): void {
	try {
		t.assert.snapshot(waitsOnce(log));
	} catch (error) {
		if (!(error instanceof AssertionError) || typeof error.actual !== 'string' || typeof error.expected !== 'string') throw error;
		const [now, kept] = [error.actual, error.expected].map((text) => text.split('\n'));
		let at = 0;
		while (now![at] === kept![at]) at++;
		const step = now!.slice(0, at).findLast((line) => line.includes('"-- ')) ?? 'the start';
		const from = (lines: string[]) => lines.slice(Math.max(0, at - 2), at + 6).join('\n');
		throw Error(`The calls differ from the kept ones after ${step.trim()}\n--- now\n${from(now!)}\n--- kept\n${from(kept!)}`, { cause: 'see the head of this test for writing them anew' });
	}
}
