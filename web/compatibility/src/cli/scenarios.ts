// The scenarios every target registers, against the list in the repository (suite/scenarioList.ts):
//   node src/cli/scenarios.ts            says what is lost and what is new; exit 1 for either
//   node src/cli/scenarios.ts --write    writes the list anew
import { parseArgs } from 'node:util';
import { differences, kept, registered, write } from '../suite/scenarioList.ts';

const { values } = parseArgs({ options: { write: { type: 'boolean', default: false } } });
const now = await registered();
const { lost, added } = differences(await kept(), now);
for (const line of lost) console.log(`lost  ${line}`);
for (const line of added) console.log(`new   ${line}`);
console.log(`${lost.length} lost, ${added.length} new`);
if (values.write) await write(now);
else if (lost.length || added.length) process.exitCode = 1;
