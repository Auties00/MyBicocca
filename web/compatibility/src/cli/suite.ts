// The one file a configuration's process gives node:test's `run()` (src/cli/screen.ts): it imports the
// target's areas of the suite, in order, so every scenario is registered once, into one module graph
// with the context, the hooks and the reporter. One entry rather than a list of files: node:test adds a
// placeholder test named after each file that registers nothing (an area with nothing for this target,
// or everything filtered out by MYBICOCCA_ONLY), which would be a bogus "passed" entry in the report.
//
// With `isolation: 'none'`, node:test ends a run only when the process's event loop drains
// (`beforeExit`), which a live browser, its driver and the site never let happen. Once every scenario
// has run (the root's `after` hook), this file asks node:test to end the run now, by emitting the
// `beforeExit` its harness listens for: the harness still waits for every test before it ends the
// reporter's stream. screen.ts then closes the browser and the site.
import { after } from 'node:test';
import { pathToFileURL } from 'node:url';
import { context, registerLast } from '../suite/context.ts';
import { Env } from '../config/env.ts';
import { suiteFiles } from '../suite/files.ts';

// The process tests run files of their own (MYBICOCCA_TEST_SUITE); a configuration, its target's areas.
const only = Env.parse(process.env).MYBICOCCA_TEST_SUITE;
for (const file of only ? only.split(';') : suiteFiles(context().target)) await import(pathToFileURL(file).href);
registerLast();

after(() => {
	setImmediate(() => process.emit('beforeExit', 0));
});
