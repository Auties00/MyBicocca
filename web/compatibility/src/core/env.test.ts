import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { parseJson, readEnv } from './env.ts';
import { BadInput } from './errors.ts';

const Schema = z.object({ SLOT: z.coerce.number().int().optional(), NAME: z.string().default('results') });

test('an empty variable is an unset one', () => assert.deepEqual(readEnv(Schema, { SLOT: '', NAME: '' }), { NAME: 'results' }));
test('a wrong one is named, before anything starts', () =>
	assert.throws(() => readEnv(Schema, { SLOT: 'two' }), (error) => error instanceof BadInput && /SLOT/.test(error.message)));
test('JSON is checked and said by name', () => {
	assert.deepEqual(parseJson('{"SLOT":"2"}', Schema, 'x'), { SLOT: 2, NAME: 'results' });
	assert.throws(() => parseJson('{', Schema, 'The lock file'), /The lock file is no JSON/);
	assert.throws(() => parseJson('{"NAME":1}', Schema, 'The lock file'), /The lock file is not as it should be:[^]*NAME/);
});
