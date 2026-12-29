import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { demoTexts, fromTheDemo } from './demoTexts.ts';

describe('the demo\u2019s own texts', () => {
	it('hold its data, read from its files: Esse3\u2019s, Moodle\u2019s, the canteen\u2019s and what a template says', async () => {
		const known = await demoTexts();
		assert.ok(known.length > 500, `${known.length} texts`);
		for (const text of ['rimborso imposta di bollo versata due volte', 'contributo onnicomprensivo', 'gentili studenti', 'crackers'])
			assert.ok(
				known.some((one) => one.includes(text)),
				text
			);
	});

	it('are found in a page whatever its case, breaks and marks, and none in what the interface says', async () => {
		const known = await demoTexts();
		assert.ok(fromTheDemo(['3', 'CONTRIBUTO\n Onnicomprensivo'], known).includes('contributo onnicomprensivo'));
		assert.deepEqual(fromTheDemo(['Rimborsi', 'Annulla', 'Riprova', 'Nessun rimborso'], known), []);
		assert.deepEqual(fromTheDemo([], known), []);
	});

	it('are not found where the student\u2019s careers, name and address stand over a request that failed', async () => {
		const known = await demoTexts();
		const failed = ['Informatica', 'L', 'Matematica', 'Fisica', 'Marco Rossi', 'm.rossi99@campus.unimib.it', 'Riprova', 'Non riusciamo a caricare gli esami'];
		assert.deepEqual(fromTheDemo(failed, known), []);
		assert.ok(fromTheDemo([...failed, 'Laboratorio di Programmazione Web'], known).length > 0);
	});
});
