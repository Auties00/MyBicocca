import assert from 'node:assert/strict';
import { test } from 'node:test';
import { siteNote } from './siteAsked.ts';

test('the note says the site asked for, and both where the scenario changed it', () => {
	assert.equal(siteNote(true, true), 'Asked for the desktop site');
	assert.equal(siteNote(false, false), 'Asked for the mobile site');
	assert.equal(siteNote(true, false), 'Asked for the desktop site at the start, the mobile site at the end');
	assert.equal(siteNote(false, null), 'Asked for the mobile site (not read at the end)');
	assert.equal(siteNote(null, true), 'Asked for the desktop site at the end (not read at the start)');
	assert.equal(siteNote(null, null), 'The site asked for could not be read');
});
