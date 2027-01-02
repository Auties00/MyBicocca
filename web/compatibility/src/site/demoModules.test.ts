// The demo's modules in one bundle (demoModules.ts): a small demo of its own, with what Node alone
// cannot load, and one that does not build or load, which must be named. On a machine that is not in Rome.
process.env.TZ = 'Asia/Tokyo';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fixtureModules, loadDemo } from './demoModules.ts';

const demo = mkdtempSync(join(tmpdir(), 'demo-'));
after(() => rmSync(demo, { recursive: true, force: true }));
const FILES: Record<string, string> = {
	'state.ts': 'export const state = { count: 0 };',
	'fixtures/esse3/exams.ts': `import { state } from '../../state.ts';
class Exam { constructor(readonly name: string) {} }
export const add = () => ++state.count;
export const routes = [new Exam('Basi di Dati')];`,
	'fixtures/esse3/exams.test.ts': "throw Error('a test is no module of the demo');",
	'fixtures/esse3/auth.ts': "throw Error('the sign-in is the stand-in\\u2019s own');",
	'fixtures/planning/rooms.ts': `import { RelayHeader } from '@mybicocca/relay/protocol';
import { getLocale } from '#lib/paraglide/runtime.js';
import { state } from '../../state.ts';
export const told = () => [typeof RelayHeader, getLocale(), state.count];`,
	'dates.ts': 'export const due = new Date(2026, 11, 30, 23, 59);',
	'fixtures/broken/syntax.ts': 'export const routes = [;',
	'fixtures/broken/lost.ts': "import { gone } from './gone.ts';\nexport const routes = [gone];",
	'fixtures/broken/throws.ts': "export const routes = [];\nthrow Error('no data');"
};
for (const [path, text] of Object.entries(FILES)) {
	mkdirSync(dirname(join(demo, path)), { recursive: true });
	writeFileSync(join(demo, path), text);
}

describe('the demo\u2019s modules', () => {
	it('are a service\u2019s files, without its tests and its sign-in', () => {
		assert.deepEqual(fixtureModules(['esse3', 'planning'], demo), ['fixtures/esse3/exams.ts', 'fixtures/planning/rooms.ts']);
	});

	it('load with what Node cannot strip, the workspace\u2019s packages and the app\u2019s language, one state for all', async () => {
		const loaded = await loadDemo(fixtureModules(['esse3', 'planning'], demo), demo);
		const exams = loaded.get('fixtures/esse3/exams.ts') as { routes: { name: string }[]; add(): number };
		const rooms = loaded.get('fixtures/planning/rooms.ts') as { told(): unknown };
		assert.equal(exams.routes[0].name, 'Basi di Dati');
		exams.add();
		assert.deepEqual(rooms.told(), ['object', 'it', 1]);
	});

	it('have their dates in Rome', async () => {
		const { due } = (await loadDemo(['dates.ts'], demo)).get('dates.ts') as { due: Date };
		assert.equal(due.toISOString(), '2026-12-30T22:59:00.000Z');
	});

	it('stop with the name of each that does not build', async () => {
		await assert.rejects(loadDemo(['fixtures/broken/syntax.ts', 'fixtures/broken/lost.ts'], demo), (error: Error) => {
			assert.match(error.message, /do not build: .*broken\/syntax\.ts:1: /);
			assert.match(error.message, /broken\/lost\.ts:1: Could not resolve "\.\/gone\.ts"/);
			return true;
		});
	});

	it('stop with the name of each that does not load', async () => {
		await assert.rejects(loadDemo(['state.ts', 'fixtures/broken/throws.ts'], demo), /do not load: fixtures\/broken\/throws\.ts: .*no data/);
	});
});
