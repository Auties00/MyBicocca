import {
	apart,
	audienceOf,
	expressionFor,
	isVersionName,
	within,
	type Audience
} from './audience.ts';
import { isRecord } from './schema.ts';
import { SourceError } from './source.ts';

/*
 * The part of Firebase's Remote Config that is about the announcement. A phone gets the value of the
 * first condition in the list that is true for it and has one, or else the default. Whatever isn't
 * changed here has to go back as it came, so these change the template itself.
 */

/** Where the Android app looks for its announcement (AdminMessageRepositoryImpl.kt). */
const PARAMETER = 'admin_announcement';
/** What nobody reads any more is kept in a group with this name, and may change its order. */
const ARCHIVE = 'archived';
/** Looking again wouldn't help, unlike with a 409. */
export const REFUSED = 422;

export type Rec = Record<string, unknown>;
export const record = (v: unknown): Rec => (isRecord(v) ? v : {});
export const records = (v: unknown) => (Array.isArray(v) ? v.filter(isRecord) : []);

interface Condition {
	name: string;
	expression: string;
	/** Null if it finds phones in a way that only Firebase's own page knows. */
	to: Exclude<Audience, 'everyone'> | null;
}

function conditionsIn(template: Rec, apps: readonly string[]): Condition[] {
	return records(template.conditions).map(({ name, expression }) => {
		const written = String(expression ?? '');
		return { name: String(name), expression: written, to: audienceOf(written, apps) };
	});
}

function groupsIn(template: Rec): { name: string; parameters: Rec }[] {
	const groups = Object.entries(record(template.parameterGroups));
	return [
		{ name: '', parameters: record(template.parameters) },
		...groups.map(([name, group]) => ({ name, parameters: record(record(group).parameters) }))
	];
}

/** The announcement's own parameter, whichever group it is in. */
function parameterIn(template: Rec): Rec | null {
	const found = groupsIn(template).find(({ parameters }) => isRecord(parameters[PARAMETER]));
	return found ? record(found.parameters[PARAMETER]) : null;
}

const valuesOf = (parameter: Rec | null) => record(parameter?.conditionalValues);

/** Neither a text nor nothing at all: an experiment, a rollout or whatever else picks what is shown. */
const isPicked = (value: unknown) =>
	Object.keys(record(value)).some((key) => !['value', 'useInAppDefault'].includes(key));

/** What some phones get, and by which condition. */
export interface Aim {
	to: Audience | null;
	condition: Pick<Condition, 'name' | 'expression'> | null;
	/** The parameter's value as Firebase keeps it. */
	value: unknown;
	picked: boolean;
	/** The condition before it that finds all of its phones, so that none of them gets this. */
	behind: string | null;
}

/** Everything the announcement's parameter holds: for everyone first, then in the order that counts. */
export function aimsIn(template: Rec, apps: readonly string[]): [everyone: Aim, ...others: Aim[]] {
	const parameter = parameterIn(template);
	const values = valuesOf(parameter);
	const everyone = parameter?.defaultValue;
	const others: Aim[] = [];
	for (const { name, expression, to } of conditionsIn(template, apps)) {
		if (!Object.hasOwn(values, name)) continue;
		// A second condition for the same phones is never reached.
		if (to && others.some((one) => one.to === to)) continue;
		const before = to && others.find((one) => one.to && within(to, one.to));
		others.push({
			to,
			condition: { name, expression },
			value: values[name],
			picked: isPicked(values[name]),
			behind: before ? before.condition!.name : null
		});
	}
	const all = { condition: null, behind: null };
	return [{ to: 'everyone', value: everyone, picked: isPicked(everyone), ...all }, ...others];
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Lets an audience have `value` instead of what they had. */
export function aim(template: Rec, apps: readonly string[], to: Audience, value: string): void {
	let parameter = parameterIn(template);
	if (!parameter) {
		parameter = { defaultValue: { useInAppDefault: true }, valueType: 'JSON' };
		template.parameters = { ...record(template.parameters), [PARAMETER]: parameter };
	}
	if (to === 'everyone') {
		parameter.defaultValue = { value };
		return;
	}
	if (apps.length === 0) throw new SourceError('no Android app of Firebase is chosen yet', 501);
	const known = conditionsIn(template, apps).filter((c) => c.to === to);
	const name = known[0]?.name ?? addCondition(template, to, apps[0]);
	const values = { ...valuesOf(parameter) };
	// Others for the same phones would come back once this one is stopped.
	for (const other of known.slice(1)) delete values[other.name];
	values[name] = { value };
	parameter.conditionalValues = values;
	letVersionsWin(template, apps, to);
}

/** Takes away what an audience has, so they get the one for everyone again. False if they had none. */
export function unaim(
	template: Rec,
	apps: readonly string[],
	to: Exclude<Audience, 'everyone'>
): boolean {
	const parameter = parameterIn(template);
	const values = { ...valuesOf(parameter) };
	const theirs = conditionsIn(template, apps).filter(
		(c) => c.to === to && Object.hasOwn(values, c.name)
	);
	if (!parameter || theirs.length === 0) return false;
	for (const { name } of theirs) delete values[name];
	if (Object.keys(values).length > 0) parameter.conditionalValues = values;
	else delete parameter.conditionalValues;
	return true;
}

/** A new condition changes nothing for any other setting, so it can be wherever this one needs it. */
function addCondition(template: Rec, to: Exclude<Audience, 'everyone'>, app: string): string {
	const all = Array.isArray(template.conditions) ? (template.conditions as unknown[]) : [];
	const taken = records(all).map((c) => c.name);
	const wanted = to === 'nightly' ? 'Nightly' : to === 'release' ? 'Release' : `Version ${to}`;
	let name = wanted;
	for (let n = 2; taken.includes(name); n++) name = `${wanted} (${n})`;
	const condition = { name, expression: expressionFor(to, app) };
	template.conditions = isVersionName(to) ? [condition, ...all] : [...all, condition];
	return name;
}

/**
 * One version is more exact than all nightlies or releases, so its condition has to come before
 * theirs. Moves it only if one of these is in its way here, and refuses if that would change what
 * another setting gives to someone.
 */
function letVersionsWin(template: Rec, apps: readonly string[], changed: Audience): void {
	const values = valuesOf(parameterIn(template));
	for (;;) {
		const all = conditionsIn(template, apps);
		const used = all.filter((c) => Object.hasOwn(values, c.name));
		const hides = (first: Condition, later: Condition) =>
			!!first.to && !!later.to && within(later.to, first.to);
		const [first, later] =
			used
				.flatMap((a, i) => used.slice(i + 1).map((b) => [a, b] as const))
				.find(([a, b]) => hides(a, b) && [a.to, b.to].includes(changed as never)) ?? [];
		if (!first || !later) return;
		const [to, from] = [all.indexOf(first), all.indexOf(later)];
		// Someone may have added a condition for the same version above, as asked below.
		const twin = all.slice(0, to).find((c) => c.to === later.to);
		if (twin) {
			if (!Object.hasOwn(values, twin.name)) values[twin.name] = values[later.name];
			delete values[later.name];
			continue;
		}
		const harmed = harmedBy(template, later, all.slice(to, from));
		if (harmed)
			throw new SourceError(
				`the condition “${later.name}” has to come before “${first.name}”, and that would change ` +
					`what the setting “${harmed}” gives to some phones. In Firebase, add another condition ` +
					`for version ${later.to} above “${first.name}”, then try again`,
				REFUSED
			);
		const list = [...(template.conditions as unknown[])];
		list.splice(to, 0, ...list.splice(from, 1));
		template.conditions = list;
	}
}

/** The setting that would give some phones something else if `moved` came before `passed`. */
function harmedBy(template: Rec, moved: Condition, passed: readonly Condition[]): string | null {
	for (const { name: group, parameters } of groupsIn(template)) {
		if (group.trim().toLowerCase() === ARCHIVE) continue;
		for (const [name, parameter] of Object.entries(parameters)) {
			const values = valuesOf(record(parameter));
			if (name === PARAMETER || !Object.hasOwn(values, moved.name)) continue;
			const differs = passed.some(
				(c) =>
					Object.hasOwn(values, c.name) &&
					!same(values[c.name], values[moved.name]) &&
					!(c.to && moved.to && apart(c.to, moved.to))
			);
			if (differs) return name;
		}
	}
	return null;
}
