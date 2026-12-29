// What the page answers a call of the suite with, an error in its own words above all.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { POLL, START } from './scripts.ts';

/** A page whose errors have a stack as Safari's (no words in it) or as Chromium's (its words first). */
function page(stack: (error: Error) => string) {
	const failure = () => {
		const error = Error('Nothing is marked: seek a control first');
		error.stack = stack(error);
		return error;
	};
	const window = vm.createContext({
		__ci: {
			throws: () => {
				throw failure();
			},
			rejects: () => Promise.reject(failure()),
			says: () => Promise.reject('a word alone')
		}
	}) as Record<string, unknown>;
	window.window = window;
	return (source: string, ...args: unknown[]) => (vm.runInContext(`(function () {${source}\n})`, window) as (...a: unknown[]) => { error?: string }).apply(window, args);
}

test("a page's error comes with its own words, once, whatever its stack holds", async () => {
	const stacks: [(error: Error) => string, string][] = [
		[() => 'paint@http://127.0.0.1/:2892:30', 'Error: Nothing is marked: seek a control first\npaint@http://127.0.0.1/:2892:30'],
		[(e) => `${e}\n    at paint (http://127.0.0.1/:2892:30)`, 'Error: Nothing is marked: seek a control first\n    at paint (http://127.0.0.1/:2892:30)']
	];
	for (const [stack, wanted] of stacks) {
		const run = page(stack);
		assert.equal(run(START, 'c1', 'throws', []).error, wanted);
		run(START, 'c2', 'rejects', []);
		run(START, 'c3', 'says', []);
		await new Promise(setImmediate);
		assert.equal(run(POLL, 'c2').error, wanted);
		assert.equal(run(POLL, 'c3').error, 'a word alone');
	}
});
