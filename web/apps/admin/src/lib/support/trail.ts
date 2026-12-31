import type { Step } from '@mybicocca/lab-server/protocol';
import { duration, journeyName, outcomeText, screenName, serviceName } from '#lib/app/words.ts';

/** What to leave out of a trail. */
export type Depth = 'story' | 'problems' | 'all';

const FINE = ['ok', 'cancelled', undefined];
/** They only say something if they fail: there are many for everything someone does. */
const BEHIND = ['request', 'data_load', 'screen_content', 'session_renew'];

export const isProblem = ({ type, name, about }: Step) =>
	name === 'uncaught_error' ||
	name === 'handled_error' ||
	(type === 'journey' && !FINE.includes(about.outcome));

export function atDepth(steps: readonly Step[], depth: Depth): Step[] {
	if (depth === 'all') return [...steps];
	const problems = steps.filter(isProblem);
	if (depth === 'problems') return problems;
	return steps.filter(
		(s) => problems.includes(s) || (s.type !== 'vital' && !BEHIND.includes(s.name))
	);
}

const VITALS: Record<string, string> = {
	lcp: 'Biggest part of the page shown',
	inp: 'Slowest answer to a touch',
	cls: 'How much the page jumped',
	fcp: 'First part of the page shown',
	ttfb: 'First answer of the web server'
};

/** What an entry of the usage data says: what it was, and how it went. */
export function describe({ type, name, value, about }: Step): { what: string; how: string } {
	const { screen, service, outcome, feature, source, error_name: error } = about;
	const on = screen ? `on ${screenName(screen)}` : '';
	const at = service && service !== 'none' ? serviceName(service) : '';
	if (type === 'vital')
		return {
			what: VITALS[name] ?? name,
			how: name === 'cls' ? value.toFixed(2) : duration(value)
		};
	if (name === 'screen_view') return { what: `Opened ${screenName(screen ?? '')}`, how: '' };
	if (name === 'handled_error')
		return {
			what: at ? `Error at ${at}` : 'Error',
			how: [outcomeText(outcome ?? 'unknown'), on].filter(Boolean).join(', ')
		};
	if (name === 'uncaught_error') return { what: `The page broke: ${error}`, how: on };
	const what =
		name === 'request'
			? `Request to ${at || 'a server'}`
			: name === 'data_load'
				? `Loaded ${feature}`
				: name === 'screen_content'
					? `Filled ${screenName(screen ?? '')}`
					: name === 'session_renew' && at
						? `Renewing the sign-in to ${at}`
						: journeyName(name);
	const from = { cache: 'from what was saved', memory: 'from memory' }[source] ?? '';
	const how =
		outcome === 'ok' || outcome === undefined
			? `${duration(value)}${from && ` ${from}`}`
			: `${outcomeText(outcome)}, after ${duration(value)}`;
	return { what, how };
}

/** Steps that arrived in the same minute. */
export interface Batch {
	atMs: number;
	steps: Step[];
}

const minute = (ms: number) => Math.floor(ms / 60_000);

export function batches(steps: readonly Step[]): Batch[] {
	const all: Batch[] = [];
	for (const step of steps) {
		const last = all.at(-1);
		if (last && minute(last.atMs) === minute(step.atMs)) last.steps.push(step);
		else all.push({ atMs: step.atMs, steps: [step] });
	}
	return all;
}
