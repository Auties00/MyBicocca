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
		passedNote(500, before),
		'Back went past the page that left itself 500 ms after its start, to /elearning: skipped by the browser, or replaced by the next page'
	);
});

test('the address left to is never taken for the page or for the one before it', () => {
	assert.equal(landing(`${site}/__ci/blank?left=500`, left, before), 'elsewhere');
});

test('one try that went back is enough; none fails, naming what each try did', () => {
	assert.equal(noneWentBack([{ after: 60, landing: 'passed' }, { after: 500, landing: 'page' }]), undefined);
	assert.equal(
		noneWentBack([
			{ after: 60, landing: 'passed' },
			{ after: 1500, landing: 'elsewhere' }
		]),
		'No try went back to the page left: 60 ms: went past it; 1500 ms: landed elsewhere'
	);
	assert.ok(noneWentBack([{ after: 60, landing: 'passed' }]));
});
