import { mkdirSync, writeFileSync } from 'node:fs';

/** Where a run leaves its files. Runs side by side on one machine each need their own. */
export const RESULTS = process.env.RESULTS ?? 'results';

export type Status = 'passed' | 'failed' | 'skipped';

/** One check, as `report.json` keeps it. `at` and `ms` are milliseconds. */
export interface Scenario {
	name: string;
	at: number;
	status: Status;
	error?: string;
	ms?: number;
}

/** What a run says about the device and browser it ran on. */
export interface Details {
	browser?: string;
	device?: string;
	version?: string;
	screen?: string;
	browserVersion?: string;
	/** Why the browser died, when it did. */
	died?: string;
}

/** The whole of `report.json`. */
export interface ReportData extends Details {
	target: string;
	started: number;
	ended?: number;
	scenarios: Scenario[];
	notes?: string[];
}

/**
 * Runs scenarios one after the other and keeps every failure: a broken page must not hide what is
 * wrong on the next one. Its `report.json` is what the pull request's table is made from.
 */
export class Report {
	declare data: ReportData;
	constructor(target: string, details: Details = {}) {
		this.data = { target, ...details, started: Date.now(), scenarios: [] };
		mkdirSync(RESULTS, { recursive: true });
		this.save();
	}
	save() {
		writeFileSync(RESULTS + '/report.json', JSON.stringify(this.data, null, '\t'));
	}
	/** `onfail` collects evidence; it must not hide the failure by failing itself. */
	async scenario(
		name: string,
		run: () => Promise<unknown>,
		onfail?: (name: string, error: Error) => unknown
	): Promise<boolean> {
		const started = Date.now();
		const entry: Scenario = { name, at: started - this.data.started, status: 'passed' };
		this.data.scenarios.push(entry);
		console.log('Scenario', name);
		try {
			const skipped = await run();
			if (typeof skipped === 'string') Object.assign(entry, { status: 'skipped', error: skipped });
		} catch (error) {
			Object.assign(entry, { status: 'failed', error: (error as Error).message });
			console.error('FAILED', name, (error as Error).message);
			try {
				await onfail?.(name, error as Error);
			} catch (e) {
				console.error('No evidence for', name, (e as Error).message);
			}
		}
		entry.ms = Date.now() - started;
		this.save();
		return entry.status !== 'failed';
	}
	/** Something for a person to judge, which fails nothing. */
	note(text: string) {
		(this.data.notes ??= []).push(text);
	}
	get failures() {
		return this.data.scenarios.filter((s) => s.status === 'failed');
	}
	finish() {
		this.data.ended = Date.now();
		this.save();
		const count = (status: Status) => this.data.scenarios.filter((s) => s.status === status).length;
		console.log(
			`${count('passed')} passed, ${count('failed')} failed, ${count('skipped')} skipped`
		);
		for (const { name, error } of this.failures) console.error('FAILED', name + ':', error);
		if (this.failures.length) process.exitCode = 1;
	}
}
