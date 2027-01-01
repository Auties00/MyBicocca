// The list every change is held against (scenarioList.ts) is made from the definitions, and so is what a job runs. That
// node:test is really given all of them, in that order, only node:test can say: asked here for a job of each kind.
import assert from 'node:assert/strict';
import { run, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { imageChromeBelow } from '../config/android.ts';
import { targets } from '../config/matrix.ts';
import { registered } from './scenarioList.ts';

const FIXTURE = fileURLToPath(new URL('./fixtures/registers.ts', import.meta.url));

/** The scenarios node:test reports for a job, in its order. */
async function reported(id: string) {
	const saved = { ...process.env };
	process.env.MYBICOCCA_FIXTURE_TARGET = id;
	for (const name of ['NODE_TEST_CONTEXT', 'MYBICOCCA_ONLY', 'MYBICOCCA_TEST_SUITE', 'MYBICOCCA_DEADLINE']) delete process.env[name];
	const names: string[] = [];
	try {
		for await (const event of run({ files: [FIXTURE], isolation: 'process' })) {
			if (event.type !== 'test:pass' && event.type !== 'test:fail') continue;
			const { name, nesting } = event.data;
			if (nesting === 0 && name !== FIXTURE) names.push(name);
		}
	} finally {
		process.env = saved;
	}
	return names;
}

test('a job of each kind gives node:test what the list says, in its order', async () => {
	const jobs = [
		targets.find((t) => t.kind === 'desktop' && !t.part),
		// What runs last does so in the last part (`ScenarioOptions.last`).
		targets.find((t) => t.kind === 'android' && t.api === '28' && t.browser === 'chrome' && t.part?.index === t.part?.of && !imageChromeBelow(t)),
		targets.find((t) => t.kind === 'android' && t.part?.index === 1),
		targets.find((t) => t.kind === 'ios' && t.part?.index === 2),
		targets.find((t) => t.kind === 'android' && imageChromeBelow(t)),
		targets.find((t) => t.kind === 'sweep')
	];
	const list = await registered();
	for (const job of jobs) {
		assert.ok(job);
		assert.deepEqual(await reported(job.id), list[job.id], job.id);
	}
});
