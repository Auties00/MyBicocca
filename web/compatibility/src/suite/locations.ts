// Where each scenario is written, for its report entry. node:test places each test where `test()` is
// called, which is inside `scenario()` in context.ts, so `scenario()` calls `remember(name,
// callerLocation())` when it defines a test; the report then gives the scenario's own file and line,
// and leaves them out rather than pointing at context.ts.
import { fileURLToPath } from 'node:url';
import { getCallSites } from 'node:util';

export interface Location {
	file: string;
	line: number;
	column?: number;
}

/** The suite's own files, which a scenario's place is never in: the report skips them too. */
export const SUITE_INTERNALS: ReadonlySet<string> = new Set([
	fileURLToPath(new URL('./context.ts', import.meta.url)),
	fileURLToPath(new URL('./define.ts', import.meta.url)),
	fileURLToPath(import.meta.url)
]);

/** Whether a file node:test or a call site names is one of the suite's own. */
export const internal = (file: string) => SUITE_INTERNALS.has(file.startsWith('file://') ? fileURLToPath(file) : file);

const locations = new Map<string, Location[]>();

/** Records where a scenario is written. */
export function remember(name: string, location: Location | undefined) {
	if (location) locations.set(name, [...(locations.get(name) ?? []), location]);
}

/** The locations remembered, by scenario name, in the order the scenarios were defined. */
export const remembered = () => new Map([...locations].map(([name, list]) => [name, [...list]]));

/** The first place among the callers, nearest first, outside the suite's own files: where `scenario()` was called. */
export function callerLocation(callers = getCallSites()): Location | undefined {
	const caller = callers.find(({ scriptName: file }) => file && !file.startsWith('node:') && !internal(file));
	if (!caller) return undefined;
	const { scriptName: file, lineNumber: line, columnNumber: column } = caller;
	return { file: file.startsWith('file://') ? fileURLToPath(file) : file, line, column };
}
