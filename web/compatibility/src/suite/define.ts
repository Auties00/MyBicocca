// A scenario as a definition, and which of a target's scenarios a job runs: nothing here starts a browser or
// registers a test. An area (suite/areas/) defines its scenarios for a configuration; context.ts runs them, and
// the list of what every target registers (scenarioList.ts) is made from the same definitions.
import type { TestContext } from 'node:test';
import type { Target } from '../config/schema.ts';
import type { Device, DeviceInfo } from '../devices/device.ts';
import type { Context, Running } from './job.ts';
import { callerLocation, type Location } from './locations.ts';

/**
 * What a scenario is given of its test: the notes the report shows. Not the test itself, whose `skip` lets the
 * scenario run on after it, and needs no reason: a scenario that cannot be tested ends by `skip` (context.ts).
 */
export type Notes = Pick<TestContext, 'diagnostic'>;

/** The parts of a device that only some have. */
type Part = { [K in keyof Device]-?: undefined extends Device[K] ? K : never }[keyof Device];

/** Why a scenario is skipped, in the words "chrome on Ubuntu 24.04 has no bars over the page". */
export const browserHere = (lacks: string) => (info: DeviceInfo) => `${info.browser} on ${info.system} ${lacks}`;

/** What a scenario needs of its device, each with why it is skipped where the device has none. */
export type Needs = { readonly [K in Part]?: string | ((info: DeviceInfo) => string) };

/** Each need with its reason: none left out, and none empty. */
export type Reasons<N extends Needs> = { readonly [K in keyof N]: N[K] extends '' | undefined ? never : N[K] };

/** The context of a scenario whose device has what it needs. */
export type With<N extends Needs> = Omit<Running, 'device'> & { device: Running['device'] & Required<Pick<Device, keyof N & Part>> };

export interface ScenarioOptions {
	/** Longer than DEFAULT_TIMEOUT. */
	timeout?: number;
	/** Asks about the job's own machine, not about the app: every part of a target runs it. */
	eachPart?: boolean;
	/**
	 * The targets where the scenario runs as the last of the target, after every other: one that can take
	 * the whole device with it there, so that a loss costs it alone. In parts, it is the last part's last;
	 * it counts as it ends.
	 */
	last?: (target: Target) => boolean;
}

export interface Definition extends ScenarioOptions {
	name: string;
	run: (t: Notes, c: Running) => Promise<void>;
	needs: Needs;
	/** Where it is written, for the report. */
	place?: Location;
	/** Starts the browser: runs in every job, whatever is chosen. */
	starts?: true;
}

/** The first thing the scenario needs and this device has not, as the reason it is skipped. */
export function lacking({ needs }: Pick<Definition, 'needs'>, device: Device): string | undefined {
	for (const [part, why] of Object.entries(needs)) if (!device[part as Part]) return typeof why === 'string' ? why : why(device.info);
	return undefined;
}

/**
 * Whether the `n`-th scenario (from 0, in the order the areas define them) is one of the part's: dealt
 * out in turn, so every part has some of each area (config/parts.ts). In the order they have in one job:
 * what a scenario needs to be the first for (network.ts) is so in its part as well.
 */
export const partHas = (n: number, part?: { index: number; of: number }) => !part || n % part.of === part.index - 1;

export interface Choice {
	/** The names MYBICOCCA_ONLY keeps; all without it. */
	only?: RegExp;
	/** The scenarios an earlier wave gave a verdict on: not run again, but dealt their turn, so that the others keep their part. */
	told?: ReadonlySet<string>;
}

/**
 * Of all a target defines, what this job runs, in its order: those chosen, dealt out to the target's parts, and the
 * ones that run last kept back to the end. A definition added at the end changes nothing for those before it, but
 * that it comes before the last ones.
 */
export function dealt(all: readonly Definition[], target: Target, { only, told }: Choice = {}): { inTurn: Definition[]; last: Definition[] } {
	const part = 'part' in target ? target.part : undefined;
	const mine = { inTurn: [] as Definition[], last: [] as Definition[] };
	let turn = 0;
	for (const one of all) {
		if (one.starts) {
			mine.inTurn.push(one);
			continue;
		}
		if (only && !only.test(one.name)) continue;
		// Kept back to run last: in the target's last part, and dealt no turn, so that every other scenario keeps its part.
		const last = one.last?.(target) ?? false;
		const here = one.eachPart || (last ? !part || part.index === part.of : partHas(turn++, part));
		if (here && !told?.has(one.name)) mine[last ? 'last' : 'inTurn'].push(one);
	}
	return mine;
}

/** What is being defined now, while an area's function runs. */
let defining: Definition[] | undefined;

/** The definitions `define` makes, in their order. */
export function definitionsOf(define: () => void): Definition[] {
	const before = defining;
	const made: Definition[] = (defining = []);
	try {
		define();
	} finally {
		defining = before;
	}
	return made;
}

/** Adds a definition to those being made; whether any are. */
export function defined(one: Definition): boolean {
	defining?.push(one);
	return !!defining;
}

/** By file: what the areas imported so far define, each for a configuration. */
const areas = new Map<string, Area[]>();
type Area = (c: Context) => void;

/** Keeps what an area's file defines. */
export function keepArea(define: Area) {
	const file = callerLocation()?.file ?? '';
	areas.set(file, [...(areas.get(file) ?? []), define]);
}

/** What the area in this file, imported before, defines for a configuration. */
export const areaIn = (file: string, c: Context): Definition[] => definitionsOf(() => areas.get(file)?.forEach((define) => define(c)));
