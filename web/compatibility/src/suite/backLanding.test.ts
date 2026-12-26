import assert from 'node:assert/strict';
import { test } from 'node:test';
import { landing, noneWentBack, passedNote } from './backLanding.ts';

const site = 'http://127.0.0.1:4000';
const left = `${site}/services?left=500`;
const before = `${site}/elearning`;

test('Back on the page left, by its own address, counts', () => {
	assert.equal(landing(left, left, before), 'page');
});

test('an older page of the same path is not the page left: Back that passed over several entries is not counted', () => {
	assert.equal(landing(`${site}/services`, left, before), 'elsewhere');
	assert.equal(landing(`${site}/services?left=60`, left, before), 'elsewhere');
});

test('Back on the address before the page went past it, and the note says both causes (CI run 51780356296)', () => {
	assert.equal(landing(before, left, before), 'passed');
	assert.equal(
		passedNote({ by: 'itself', after: 500 }, before),
		'Back went past the page that left itself after 500 ms, to /elearning: skipped by the browser, or replaced by the next page'
	);
});

test('the address left to is never taken for the page or for the one before it', () => {
	assert.equal(landing(`${site}/__ci/blank?left=500`, left, before), 'elsewhere');
});

test('one pressed try that went back is enough; none fails, naming what each try did', () => {
	assert.equal(noneWentBack([{ by: 'itself', after: 60, landing: 'passed' }, { by: 'press', after: 900, landing: 'page' }]), undefined);
	assert.equal(
		noneWentBack([
			{ by: 'itself', after: 60, landing: 'page' },
			{ by: 'press', after: 900, landing: 'passed' },
			{ by: 'press', after: 1500, landing: 'elsewhere' }
		]),
		'No try went back to a page left by a press: that left itself after 60 ms: went back to it; ' +
			'left by a press after 900 ms: went past it; left by a press after 1500 ms: landed elsewhere'
	);
	assert.ok(noneWentBack([]), 'a scenario that tried nothing never passes');
});
