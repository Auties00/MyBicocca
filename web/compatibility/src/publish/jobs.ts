// What a job is, for the comment and the HTML report: the platform it is listed under, its labels,
// whether it holds the gate, and the problems its failures add up to.
import { whole } from '../config/parts.ts';
import { provider } from '../config/runners.ts';
import type { Target } from '../config/schema.ts';
import type { DeviceExtra } from '../report/contract.ts';
import type { Kind } from '../report/kind.ts';
import { browserLabel, readable, targetSystem } from '../report/names.ts';
import { holds } from './gate.ts';
import { type Configuration, type JobResult, type Scenario, isFailure } from './load.ts';

const PLATFORMS: [string, (t: Target) => boolean][] = [
	['Windows', (t) => t.kind === 'desktop' && provider.system(t.runner) === 'windows'],
	['macOS', (t) => t.kind === 'desktop' && provider.system(t.runner) === 'macos'],
	['Linux', (t) => t.kind === 'desktop'],
	['Older browsers', (t) => t.kind === 'old'],
	['Other browsers', (t) => t.kind === 'other'],
	['iPhone', (t) => t.kind === 'ios' && t.family === 'phone'],
	['iPad', (t) => t.kind === 'ios' && t.family === 'tablet'],
	['Android phones', (t) => t.kind === 'android' && t.family === 'phone'],
	['Android tablets', (t) => t.kind === 'android' && t.family === 'tablet'],
	['Android foldables', (t) => t.kind === 'android' && t.family === 'foldable'],
	['Every width', (t) => t.kind === 'sweep']
];
/** The platforms in the order they are listed. */
export const ORDER = [...PLATFORMS.map(([name]) => name), 'Android', 'Other'];

/** The platform a job's table is under; from its device when the matrix did not say. */
export function platform(job: JobResult) {
	if (job.target) return PLATFORMS.find(([, test]) => test(job.target!))?.[0] ?? 'Other';
	const d = job.configurations.find((c) => c.device)?.device;
	if (!d) return 'Other';
	// Without a target, the device's own name tells an iPad from an iPhone.
	if (d.platform === 'ios') return /ipad/i.test(d.device) ? 'iPad' : 'iPhone';
	if (d.platform === 'android') return 'Android';
	return /windows/i.test(d.system) ? 'Windows' : /mac/i.test(d.system) ? 'macOS' : 'Linux';
}

/** Whether a job that did not pass holds the gate: not report only, not quarantined. */
export function blocks(job: JobResult, today: string) {
	if (job.status === 'passed') return false;
	if (!job.target) return true;
	return !job.target.reportOnly && !holds(job.target, today);
}

export function tags(job: JobResult, today: string) {
	const out: string[] = [];
	if (job.target?.reportOnly) out.push('report only');
	if (job.target && holds(job.target, today)) out.push(`quarantined until ${job.target.quarantine!.expires}`);
	return out;
}

/** How many targets the jobs are of, by how they ended: one not finished in a part is not finished, one failed in a part failed. */
export function tally(jobs: readonly JobResult[]) {
	const byTarget = Map.groupBy(jobs, whole);
	const some = (own: readonly JobResult[], ...statuses: JobResult['status'][]) => own.some((j) => statuses.includes(j.status));
	const count = { all: byTarget.size, failed: 0, unfinished: 0, passed: 0 };
	for (const own of byTarget.values()) count[some(own, 'failed', 'broken') ? 'failed' : some(own, 'cancelled', 'not run') ? 'unfinished' : 'passed']++;
	return count;
}

/** Which of its target's parts a job is, to tell them apart. */
const partOf = (t: Target) => (t.part ? `, part ${t.part.index} of ${t.part.of}` : '');

/** A job by what it runs on, when its configurations are not known one by one. */
export function jobLabel(job: JobResult) {
	return job.target ? targetLabel(job.target) + partOf(job.target) : job.id;
}

function targetLabel(t: Target) {
	// One job per configuration of an emulator (`<emulator>-<n>`, config/android.ts): the number tells them apart.
	if (t.kind === 'android') return `${targetSystem(t)} ${t.family} (${t.device})${/-\d$/.test(whole(t)) ? `, configuration ${whole(t).slice(-1)}` : ''}`;
	if (t.kind === 'ios') return `${t.device}, iOS ${t.version}`;
	if (t.kind === 'sweep') return `${provider.systemName(t.runner)}, pages ${t.shard + 1} of ${t.count}`;
	return provider.systemName(t.runner);
}

export function jobBrowser(job: JobResult) {
	const d = job.configurations.find((c) => c.device)?.device;
	if (d) return browserLabel(d.browser, d.browserVersion) + (d.basedOn ? ` (${d.basedOn})` : '');
	const t = job.target;
	if (!t) return '';
	return browserLabel(t.browser, t.kind === 'old' ? String(t.old) : t.kind === 'android' ? t.browserVersion : undefined);
}

export function deviceLabel(job: JobResult, d: DeviceExtra) {
	const part = job.target ? partOf(job.target) : '';
	if (d.platform === 'desktop') return job.target?.kind === 'sweep' ? jobLabel(job) : d.system + part;
	return [d.device, d.system, d.screen].filter(Boolean).join(' · ') + part;
}

interface Place {
	job: JobResult;
	configuration: Configuration;
	scenario: Scenario;
}

export interface Problem {
	check: string;
	message: string;
	kinds: Set<Kind>;
	places: Place[];
}

export const KIND_ORDER: Kind[] = ['product', 'unknown', 'infrastructure'];

/** The same check failing the same way in several places is one problem; the product's come first. */
export function problems(jobs: JobResult[]): Problem[] {
	const groups = new Map<string, Problem>();
	for (const job of jobs)
		for (const configuration of job.configurations)
			for (const scenario of configuration.scenarios.filter(isFailure)) {
				const check = scenario.test.name.replace(/ (\d+x\d+|\d+(\.\d+)?%?)$/, '');
				const message = readable(scenario.test.message) || 'failed';
				const key = check + '\n' + message.replace(/\d+(\.\d+)?/g, '#').slice(0, 160);
				const group = groups.get(key) ?? { check, message, kinds: new Set<Kind>(), places: [] };
				group.kinds.add(scenario.extra.kind ?? 'unknown');
				group.places.push({ job, configuration, scenario });
				groups.set(key, group);
			}
	const rank = (p: Problem) => Math.min(...[...p.kinds].map((k) => KIND_ORDER.indexOf(k)));
	return [...groups.values()].sort((a, b) => rank(a) - rank(b) || b.places.length - a.places.length);
}
