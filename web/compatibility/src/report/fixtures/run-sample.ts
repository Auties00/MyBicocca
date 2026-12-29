// Runs sample.ts with the reporter, as src/cli's child does for a configuration:
// node src/report/fixtures/run-sample.ts <results-folder>
import { fileURLToPath } from 'node:url';
import { run } from 'node:test';
import { begin } from '../../suite/context.ts';
import { install } from '../evidence.ts';
import { reporter } from '../reporter.ts';
import { fakeContext } from './fake.ts';

const c = fakeContext(process.argv[2]);
begin(c);
install(c, { chapters: false, groups: false });
const files = [fileURLToPath(new URL('./sample.ts', import.meta.url))];
for await (const line of run({ files, isolation: 'none' }).compose(reporter(c, { github: false, interval: 150 })))
	process.stdout.write(line as string);
