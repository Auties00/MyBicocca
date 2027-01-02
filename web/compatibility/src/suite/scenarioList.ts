// The scenarios every target registers, in their order, kept in the repository (scenarios.json) and compared on
// every run (scenarioList.test.ts; that node:test is given them, registered.test.ts): a change that loses a scenario on one device, or a device, is seen in the pull
// request and not in what a later release no longer tests. The list says what is registered; a scenario that skips
// itself while it runs is on it all the same.
//
// What is lost, or runs in another order, fails: what runs after what decides what a lost browser takes with it. What
// is new does not, so that a page added to the app needs nothing here; it is said, for the list to be written again
// (`npm run scenarios -- --write`), as after a scenario is taken out or renamed on purpose.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { targets } from '../config/matrix.ts';
import { whole } from '../config/parts.ts';
import type { Context } from './job.ts';
import { areaIn, dealt } from './define.ts';
import { suiteFiles } from './files.ts';

const LIST = new URL('./scenarios.json', import.meta.url);

/** By target id (each job, and each target run in parts whole as well): the names it registers, in their order. */
export type Listed = Record<string, string[]>;

/** The file: every name once, and the targets that register the same names in one entry. */
const Packed = z.object({
	names: z.array(z.string()),
	groups: z.array(z.object({ targets: z.array(z.string()), scenarios: z.array(z.int().nonnegative()) }))
});
type Packed = z.infer<typeof Packed>;

export function pack(listed: Listed): Packed {
	const names = [...new Set(Object.values(listed).flat())].sort();
	const at = new Map(names.map((name, i) => [name, i]));
	const same = new Map<string, string[]>();
	for (const id of Object.keys(listed).sort()) {
		const scenarios = JSON.stringify(listed[id].map((name) => at.get(name)));
		same.set(scenarios, [...(same.get(scenarios) ?? []), id]);
	}
	return { names, groups: [...same].map(([scenarios, targets]) => ({ targets, scenarios: JSON.parse(scenarios) as number[] })) };
}

export const unpack = ({ names, groups }: Packed): Listed =>
	Object.fromEntries(groups.flatMap(({ targets, scenarios }) => targets.map((id) => [id, scenarios.map((i) => names[i])])));

/** What this tree registers: every target's areas defined for it, and its jobs' scenarios dealt out. Nothing is run. */
export async function registered(): Promise<Listed> {
	const listed: Listed = {};
	// Each job, and each target run in parts as one.
	for (const target of [...targets, ...targets.filter((one) => one.part?.index === 1).map((one) => ({ ...one, id: whole(one), part: undefined }))]) {
		const files = suiteFiles(target);
		// An area is loaded once, and defines its scenarios anew for every target.
		for (const file of files) await import(pathToFileURL(file).href);
		const screen = target.kind === 'android' ? target.screens[0] : target.kind === 'ios' ? target.screen : undefined;
		const context = { target, screen } as Context;
		const { inTurn, last } = dealt(files.flatMap((file) => areaIn(file, context)), target);
		listed[target.id] = [...inTurn, ...last].map((one) => one.name);
	}
	return listed;
}

export const kept = async (): Promise<Listed> => unpack(Packed.parse(JSON.parse(await readFile(LIST, 'utf8'))));

/** Writes the list, a name and an entry to a line, so that a change to it can be read. */
export async function write(listed: Listed) {
	const { names, groups } = pack(listed);
	const lines = (all: readonly unknown[]) => `[\n${all.map((one) => JSON.stringify(one)).join(',\n')}\n]`;
	await writeFile(LIST, `{\n"names": ${lines(names)},\n"groups": ${lines(groups)}\n}\n`);
}

/** What the second list lacks of the first, or has in another order (`lost`), and what it has besides (`added`). */
export function differences(before: Listed, now: Listed): { lost: string[]; added: string[] } {
	const lost: string[] = [];
	const added: string[] = [];
	const same = (id: string) => JSON.stringify(before[id]) === JSON.stringify(now[id]);
	for (const id of new Set([...Object.keys(before), ...Object.keys(now)])) {
		const [a, b] = [before[id] as string[] | undefined, now[id] as string[] | undefined];
		if (!b) lost.push(`${id}: the whole target`);
		else if (!a) added.push(`${id}: the whole target`);
		else if (!same(id)) {
			// One scenario more moves every later one to another part. Then only the whole target is compared; that its
			// parts hold it between them is parts.test.ts's.
			const target = whole({ id });
			if (target !== id && !same(target)) continue;
			const [had, has] = [new Set(a), new Set(b)];
			lost.push(...a.filter((name) => !has.has(name)).map((name) => `${id}: "${name}"`));
			added.push(...b.filter((name) => !had.has(name)).map((name) => `${id}: "${name}"`));
			const [was, is] = [a.filter((name) => has.has(name)), b.filter((name) => had.has(name))];
			const moved = was.findIndex((name, i) => name !== is[i]);
			if (moved >= 0) lost.push(`${id}: the order, from "${was[moved]}" on`);
			else if (is.length !== was.length) lost.push(`${id}: "${is[was.length]}" stands twice`);
		}
	}
	return { lost, added };
}
