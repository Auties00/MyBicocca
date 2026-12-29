// What ends a configuration's remaining scenarios when one failure of the browser's side repeats
// (suite/context.ts `noteCascade`), said the same way in each "Not run" failure and in the report.

/** Why a scenario after an ended cascade is not run: failed, named, with the cause. */
export function cascadeEnded(cascade: { count: number; first: string; ended?: string; said: string }): string {
	return `Not run: the same failure of the browser's side failed ${cascade.count} scenarios in a row, from "${cascade.first}" to "${cascade.ended}", the last after a restart for it: ${cascade.said}`;
}
