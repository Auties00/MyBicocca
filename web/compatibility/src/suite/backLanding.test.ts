import assert from 'node:assert/strict';
import { test } from 'node:test';
import { astray, landing } from './backLanding.ts';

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

test('Back on the address before the page went past it (CI run 51780356296)', () => {
	assert.equal(landing(before, left, before), 'passed');
});

test('the address left to is never taken for the page or for the one before it', () => {
	assert.equal(landing(`${site}/__ci/blank?left=500`, left, before), 'elsewhere');
});

test('a try that did not come back to the page says how it was left, and where Back went', () => {
	assert.equal(astray({ by: 'press', after: 900 }, 'page', left), undefined);
	assert.equal(astray({ by: 'itself', after: 60 }, 'page', left), undefined);
	assert.equal(
		astray({ by: 'press', after: 900 }, 'passed', before),
		`Back did not come to the page left by a press after 900 ms: it went past it (skipped by the browser, or replaced by the next page), on ${before}`
	);
	assert.equal(
		astray({ by: 'itself', after: 60 }, 'elsewhere', 'about:blank'),
		'Back did not come to the page that left itself after 60 ms: it landed elsewhere, on about:blank'
	);
});
