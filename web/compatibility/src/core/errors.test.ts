import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { BadInput, causes, find, firstLine, MachineError, machineWork, messageOf, sideOf, SuiteError, TimedOut } from './errors.ts';

class Died extends MachineError {
	override readonly code = 'device-died';
}

describe('an error and its causes', () => {
	const root = new Died('gone');
	const outer = Error('the press failed', { cause: Error('no answer', { cause: root }) });

	test('are given from the outside in', () => assert.deepEqual([...causes(outer)].map((e) => e.message), ['the press failed', 'no answer', 'gone']));
	test('are found by class at any depth', () => {
		let deep: Error = root;
		for (let i = 0; i < 20; i++) deep = Error(`${i}`, { cause: deep });
		assert.equal(find(deep, Died), root);
		assert.equal(find(deep, MachineError), root);
		assert.equal(find(outer, BadInput), undefined);
	});
	test('end where they lead back to themselves', () => {
		const a = Error('a');
		a.cause = Error('b', { cause: a });
		assert.deepEqual([...causes(a)].map((e) => e.message), ['a', 'b']);
	});
	test('are none for what is no error', () => assert.deepEqual([...causes('text')], []));
});

test('an error is named by its class, in its stack too, and has a code for programs', () => {
	const error: SuiteError = new TimedOut('Starting the browser', 12_340);
	assert.deepEqual([error.name, error.code], ['TimedOut', 'timed-out']);
	assert.match(error.stack!, /^TimedOut: Starting/);
	assert.equal(String(error), 'TimedOut: Starting the browser took longer than 12.3 s');
	const waited = new TimedOut('the menu', 2000, { says: 'Timed out after 2 s waiting for the menu (last: missing)', last: 'missing', cause: error });
	assert.deepEqual([waited.message, waited.last, waited.cause], ['Timed out after 2 s waiting for the menu (last: missing)', 'missing', error]);
});

test('anything thrown has words', () => {
	assert.equal(messageOf({ toString: () => 'an object' }), 'an object');
	assert.equal(firstLine(Error('one\ntwo')), 'one');
	assert.equal(firstLine('x'.repeat(400)).length, 300);
});

describe('whose a failure is', () => {
	test("the machine's: from the machinery and with a known sign, wherever in the causes each is", () => {
		assert.equal(sideOf(new MachineError('adb: device offline')), 'infrastructure');
		assert.equal(sideOf(Error('The step failed', { cause: new MachineError('invalid session id') })), 'infrastructure');
		assert.equal(sideOf(new Died('no answer', { cause: Error('socket hang up') })), 'infrastructure');
	});
	test("the product's: a check's words alone, and what the device layer says of the page", () => {
		assert.equal(sideOf(Error('connect ECONNREFUSED 127.0.0.1:9')), 'product');
		assert.equal(sideOf(new MachineError('button "Accedi" cannot be scrolled into view')), 'product');
	});
	test('unknown: died, out of time or cancelled without a known sign', () => {
		assert.equal(sideOf(new Died('session deleted because of page crash'), { died: true }), 'unknown');
		assert.equal(sideOf(Error('late'), { timedOut: true }), 'unknown');
		assert.equal(sideOf(Error('cancelled'), { cancelled: true }), 'unknown');
	});
	test("the machine's too for a library's own error out of a call into a device, and only then", async () => {
		const lost = Error('connect ECONNREFUSED 127.0.0.1:9');
		assert.equal(sideOf(lost), 'product');
		await assert.rejects(machineWork(() => Promise.reject(lost)), (error) => error === lost);
		assert.equal(sideOf(Error('The step failed', { cause: lost })), 'infrastructure');
		const atOnce = Error('invalid session id');
		assert.throws(() => machineWork(() => { throw atOnce; }), (error) => error === atOnce);
		assert.equal(sideOf(atOnce), 'infrastructure');
		assert.deepEqual(machineWork(() => ['a note']), ['a note'], 'what gives its answer at once still does');
	});
	test('the same whatever file throws it', () => {
		const error = new MachineError('adb: device offline');
		error.stack = 'MachineError: adb: device offline\n    at anywhere (/elsewhere/file.ts:1:1)';
		assert.equal(sideOf(error), 'infrastructure');
	});
});
