// What a pull request's checks are doing now, from GitHub's public API: the check runs (the jobs of
// every workflow) of its newest commit, asked for in one go. page.js asks while the checks go; this
// reads the answer, and says when to ask again: every request counts against the 60 an hour GitHub
// gives a visitor without a key, and several people may share one address (a university's). Loaded
// before page.js (index.html); src/publish/publish.test.ts tests it.
'use strict';

(() => {
	/** The groups of the compatibility matrix, whose jobs are `<group> / <target>` (src/config/groups.ts). */
	const GROUPS = ['Android 9 to 13', 'Android 14 to 17', 'Linux', 'Older browsers', 'Windows', 'iOS and macOS'];

	/** The parts of a pull request's checks, by their jobs' names, in the order the page shows them. */
	const PARTS = [
		{ id: 'web-checks', section: 'Web app', label: 'Checks and build', jobs: (n) => n === 'Check, test & build' },
		{ id: 'web-preview', section: 'Web app', label: 'Previews', jobs: (n) => n === 'Deploy & verify PR previews' },
		{ id: 'devices', section: 'Web app', label: 'Devices', jobs: (n) => targetOf(n) !== undefined },
		{ id: 'report', section: 'Web app', label: 'Report', jobs: (n) => n === 'Publish the compatibility report' },
		{ id: 'android-tests', section: 'Android app', label: 'Tests', jobs: (n) => n === 'Unit tests' || n.startsWith('Instrumented UI tests') },
		{ id: 'apks', section: 'Android app', label: 'APKs', jobs: (n) => n === 'Upload & publish PR APKs' },
		{ id: 'landing', section: 'Landing page', label: 'Build and preview', jobs: (n) => n === 'Check & build' || n === 'Upload & verify PR preview' }
	];

	/** The target a job ran, by its name (`Linux / ubuntu-24.04-chrome`); undefined for other jobs. */
	function targetOf(name) {
		const group = GROUPS.find((g) => typeof name === 'string' && name.startsWith(`${g} / `));
		return group && name.slice(group.length + 3);
	}

	/** A check run's state in the page's words. */
	function jobState(run) {
		if (!run) return 'waiting';
		if (run.status === 'completed') return run.conclusion === 'success' ? 'passed' : run.conclusion === 'skipped' || run.conclusion === 'neutral' ? 'skipped' : 'failed';
		return run.status === 'in_progress' ? 'running' : 'waiting';
	}

	/** Several states as one: any failed, else any running, else any waiting, else passed (or all skipped). */
	function joined(states) {
		if (!states.length) return 'waiting';
		for (const s of ['failed', 'running', 'waiting']) if (states.includes(s)) return s;
		return states.every((s) => s === 'skipped') ? 'skipped' : 'passed';
	}

	/** Minutes a run took, or has been running, by `now`. */
	function minutes(run, now) {
		const start = Date.parse(run?.started_at ?? '');
		if (!Number.isFinite(start)) return undefined;
		const end = run.status === 'completed' ? Date.parse(run.completed_at ?? '') : now;
		return Number.isFinite(end) ? Math.max(0, Math.round((end - start) / 60000)) : undefined;
	}

	/**
	 * The parts and the devices: `runs` the commit's check runs, `devices` the run's devices from its
	 * report ({id, label}), those not started yet included.
	 */
	function summarize(runs, devices = [], now = Date.now()) {
		// The newest check run of each name: a job run again is a new one.
		const latest = new Map();
		for (const r of runs) if (!latest.has(r.name) || latest.get(r.name).id < r.id) latest.set(r.name, r);
		const all = [...latest.values()];
		const parts = [];
		let deviceList = [];
		for (const part of PARTS) {
			const own = all.filter((r) => part.jobs(r.name));
			if (part.id === 'devices') {
				const byTarget = new Map(own.map((r) => [targetOf(r.name), r]));
				// The report's devices, when it names them: a job of the matrix it does not hold is not counted.
				const ids = devices.length ? devices.map((d) => d.id) : [...byTarget.keys()];
				const label = new Map(devices.map((d) => [d.id, d.label]));
				deviceList = ids.map((id) => ({ id, label: label.get(id) ?? id, state: jobState(byTarget.get(id)), url: byTarget.get(id)?.html_url, minutes: minutes(byTarget.get(id), now) }));
				if (!deviceList.length) continue;
			} else if (!own.length) continue;
			const states = part.id === 'devices' ? deviceList.map((d) => d.state) : own.map(jobState);
			const state = joined(states);
			const url = (own.find((r) => jobState(r) === state) ?? own[0])?.html_url;
			const took = own.map((r) => minutes(r, now)).filter((m) => m !== undefined);
			parts.push({ id: part.id, section: part.section, label: part.label, state, url, minutes: took.length ? Math.max(...took) : undefined });
		}
		const count = (s) => deviceList.filter((d) => d.state === s).length;
		const done = count('passed') + count('failed') + count('skipped');
		return {
			parts,
			devices: { total: deviceList.length, done, passed: count('passed'), failed: count('failed'), running: count('running'), waiting: count('waiting'), list: deviceList },
			done: all.length > 0 && all.every((r) => r.status === 'completed')
		};
	}

	/** At most this often, and only while a tab is in sight (page.js). */
	const EVERY = 150_000;
	/** Requests left for the others behind the same address. */
	const SPARE = 15;

	/**
	 * When to ask again, in ms from `now`: after EVERY at the soonest, stretched so that what is left of
	 * the hour's requests (`remaining`, until `reset` in ms) lasts at `perPoll` requests a time with SPARE
	 * left; when that cannot be, at the reset.
	 */
	function nextPoll({ remaining, reset, perPoll, now }) {
		if (!Number.isFinite(remaining) || !Number.isFinite(reset)) return EVERY;
		const left = remaining - SPARE;
		const per = Math.max(1, perPoll);
		if (left < per) return Math.max(EVERY, reset - now + 5000);
		return Math.max(EVERY, Math.ceil((reset - now) / Math.floor(left / per)));
	}

	/**
	 * After an ask: when to ask again (ms from `now`) and why, when it did not go well. `outcome` is
	 * `answered`, `limited` (GitHub's hourly limit for the address used up: asked again at its reset,
	 * that wait never stretched further), `unreachable` (no network, or GitHub not there) or `refused`
	 * (any other answer).
	 */
	function afterAsk({ outcome, remaining, reset, perPoll, now }) {
		if (outcome === 'answered') return { wait: nextPoll({ remaining, reset, perPoll, now }) };
		if (outcome === 'limited') return { wait: Number.isFinite(reset) ? Math.max(EVERY, reset - now + 5000) : 2 * EVERY, why: 'limited' };
		return { wait: 2 * EVERY, why: outcome === 'unreachable' ? 'unreachable' : 'refused' };
	}

	/** The words for an ask that did not go well, with the time of the next. */
	const WHY = {
		limited: "GitHub's hourly limit for this address is used up: the checks are asked for again at",
		unreachable: 'GitHub could not be reached: asked again at',
		refused: 'GitHub did not answer: asked again at'
	};

	globalThis.ReportProgress = Object.freeze({ GROUPS, PARTS: PARTS.map(({ id, section, label }) => ({ id, section, label })), targetOf, jobState, summarize, nextPoll, afterAsk, WHY, EVERY, SPARE });
})();
