import { setTimeout as delay } from 'node:timers/promises';
import { auditPage } from './audit.js';
import { seek } from './page.js';

export const TARGET = '[data-ci-target]';

export async function until(test, what, timeout = 20000) {
	const end = Date.now() + timeout;
	let last;
	do {
		last = await test();
		if (last === true) return;
		await delay(120);
	} while (Date.now() < end);
	throw Error('Timed out waiting for ' + what + (last ? ', ' + last : ''));
}

const describe = (step) =>
	[step.do, step.css ?? step.path ?? step.key, step.text && '"' + step.text + '"', step.value]
		.filter(Boolean)
		.join(' ');

export async function runSteps(driver, steps) {
	for (const step of steps) {
		const what = describe(step);
		const find = (wanted) =>
			until(
				async () => {
					const state = await driver.evaluate(seek, { css: step.css, text: step.text });
					return state === wanted || state;
				},
				what,
				step.timeout
			);
		try {
			if (step.do === 'press' || step.do === 'fill') {
				// A control drawn anew between finding and pressing it (a player becoming ready) takes
				// its mark with it, a banner that slides in late can come over it, and a layout still
				// settling can move it between marking and pressing: find it again, up to twice. Finding scrolls a covered control clear, so what stays covered still fails.
				for (let turn = 1; ; turn++) {
					await find('found');
					try {
						if (step.do === 'press') await driver.tap(TARGET, what);
						else await driver.type(TARGET, step.value);
						break;
					} catch (error) {
						if (
							turn === 3 ||
							!/Missing \[data-ci-target\]|data-ci-target\]" because element wasn't found|"violation":"Control covered|Target moved before tap/.test(
								error.message
							)
						)
							throw error;
					}
				}
			} else if (step.do === 'see') await find('found');
			else if (step.do === 'gone') await find('missing');
			else if (step.do === 'key') await driver.key(step.key);
			else if (step.do === 'at')
				await until(async () => new RegExp(step.path).test(await driver.path()), what);
			else throw Error('Unknown step ' + step.do);
		} catch (error) {
			throw Error('Step "' + what + '": ' + error.message, { cause: error });
		}
	}
}

/**
 * Fails with every problem the audit found, not only the first. A layout answers a resize over some
 * frames, many of them on a loaded machine: only what is still wrong after a while is wrong.
 */
export async function audit(driver, where, scope) {
	let problems;
	for (const end = Date.now() + (driver.patience ?? 4000); ; await delay(400)) {
		problems = await driver.evaluate(auditPage, scope);
		if (!problems.length) return;
		if (Date.now() > end) break;
	}
	throw Error(where + ': ' + problems.join(' | '));
}
