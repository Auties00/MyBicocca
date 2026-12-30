// What a pull request's checks are doing now, from GitHub's public API: the check runs (the jobs of
// every workflow) of its newest commit, asked for in one go, told apart by the parts of checks.json. page.js asks while the checks go; this
// reads the answer, and says when to ask again: every request counts against the 60 an hour GitHub
// gives a visitor without a key, and several people may share one address (a university's). Loaded
// before page.js (index.html); src/publish/publish.test.ts tests it.
'use strict';

(() => {
	/** The groups of the compatibility matrix, whose jobs are `<group> / <target>` (src/config/groups.ts). */
	const GROUPS = ['Android 9 to 13', 'Android 14 to 17', 'Linux', 'Older browsers', 'Windows', 'iOS and macOS'];

	/** The target a job ran, by its name (`Linux / ubuntu-24.04-chrome`); undefined for other jobs. */
	function targetOf(name) {
		const group = GROUPS.find((g) => typeof name === 'string' && name.startsWith(`${g} / `));
		return group && name.slice(group.length + 3);
	}

	/** A check run's state in the page's words; a job stopped by a person or by a newer push is cancelled, not failed. */
	function jobState(run) {
		if (!run) return 'waiting';
		if (run.status === 'completed')
			return run.conclusion === 'success' ? 'passed' : run.conclusion === 'skipped' || run.conclusion === 'neutral' ? 'skipped' : run.conclusion === 'cancelled' ? 'cancelled' : 'failed';
		return run.status === 'in_progress' ? 'running' : 'waiting';
	}

	/** The chip each state is under. A part skipped (its workflow did not need it this time) is not run, never failed. */
	const CHIPS = { failed: 'failed', broken: 'failed', running: 'running', waiting: 'waiting', passed: 'passed', 'not run': 'not-run', cancelled: 'not-run', skipped: 'not-run' };

	/** The chip of a device in that state: one whose failure fails nothing (`exempt`) is counted apart when it did not pass. */
	function chipOf(device, state = device.state) {
		const chip = CHIPS[state];
		return device.exempt && (chip === 'failed' || chip === 'not-run') ? 'exempt' : chip;
	}

	/** What keeps the page from "All passed": how many of the devices failed, and how many did not run. The gate's own answer (src/publish/agree.test.ts). */
	function standing(devices, stateOf = (d) => d.state) {
		const chips = devices.map((d) => chipOf(d, stateOf(d)));
		return { failed: chips.filter((c) => c === 'failed').length, notRun: chips.filter((c) => c === 'not-run').length };
	}

	/** Several states as one: any failed, else any running, waiting or cancelled, else passed (or all skipped). */
	function joined(states) {
		if (!states.length) return 'waiting';
		for (const s of ['failed', 'running', 'waiting', 'cancelled', 'not run']) if (states.includes(s)) return s;
		return states.every((s) => s === 'skipped') ? 'skipped' : 'passed';
	}

	/** Minutes a run took, or has been running, by `now`. */
	function minutes(run, now) {
		const start = Date.parse(run?.started_at ?? '');
		if (!Number.isFinite(start)) return undefined;
		const end = run.status === 'completed' ? Date.parse(run.completed_at ?? '') : now;
		return Number.isFinite(end) ? Math.max(0, Math.round((end - start) / 60000)) : undefined;
	}

	/** Whether a check run is one of a part's jobs (checks.json): by name, or a device of the matrix. */
	// A job of a called workflow is named `<caller> / <its job>` ("Prototypes / opera"): it is the caller's.
	const ofPart = (part, run) => (part.devices ? targetOf(run.name) !== undefined : (part.jobs ?? []).some((job) => run.name === job || (typeof run.name === 'string' && run.name.startsWith(`${job} / `))));

	/**
	 * The sections and their parts, and the devices: `runs` the jobs of the commit's runs, `registry` the
	 * page's checks.json, `devices` the run's devices from its report ({id, label}), those not started
	 * yet included. A part none of whose jobs ran is left out once its workflow has ended: the pull
 * request does not need it.
	 */
	function summarize(runs, registry, devices = [], now = Date.now(), flow = undefined) {
		// The newest check run of each name: a job run again is a new one. One skipped does not take the place
		// of one that ran: after a pull request is closed, a run of the same commit only cleans up.
		const skipped = (r) => r.status === 'completed' && (r.conclusion === 'skipped' || r.conclusion === 'neutral');
		const latest = new Map();
		for (const r of runs) {
			const had = latest.get(r.name);
			if (!had || (had.id < r.id && !(skipped(r) && !skipped(had))) || (skipped(had) && !skipped(r))) latest.set(r.name, r);
		}
		const all = [...latest.values()];
		// Once every workflow run of the commit has ended (`flow.ended`, from GitHub's list of runs), what
		// still has no job will get none: not run, no longer waiting. A job lists only once those it needs
		// have ended, so a moment with every listed job done is no end; without `flow`, the jobs alone tell.
		const ended = flow ? flow.ended === true : all.length > 0 && all.every((r) => r.status === 'completed');
		/** Whether a section's workflow still goes: by its run, when the runs are known; else by its jobs. */
		const workflowGoes = (section) => (flow?.going ? flow.going.has(section.workflow) : undefined);
		// The devices: the report's, when it names them (a job of the matrix it does not hold is not
		// counted), each with its job, or waiting for one.
		const byTarget = new Map(all.filter((r) => targetOf(r.name) !== undefined).map((r) => [targetOf(r.name), r]));
		const ids = devices.length ? devices.map((d) => d.id) : [...byTarget.keys()];
		const label = new Map(devices.map((d) => [d.id, d.label]));
		const deviceList = ids.map((id) => ({ id, label: label.get(id) ?? id, state: byTarget.has(id) || !ended ? jobState(byTarget.get(id)) : 'not run', url: byTarget.get(id)?.html_url, minutes: minutes(byTarget.get(id), now) }));
		const jobless = ended ? 0 : deviceList.filter((d) => !byTarget.has(d.id)).length;
		const sections = [];
		for (const section of registry?.sections ?? []) {
			const parts = [];
			// The workflow's jobs so far: while one goes, or a device waits for its job, a part whose jobs
			// GitHub has not started yet (they wait for others) is waiting, so that its row and its
			// preview's tile are there from the start.
			const going = workflowGoes(section) ?? (all.some((r) => r.status !== 'completed' && section.parts.some((p) => ofPart(p, r))) || (section.parts.some((p) => p.devices) && jobless > 0));
			for (const part of section.parts) {
				const own = all.filter((r) => ofPart(part, r));
				if (!part.devices && !own.length && going) {
					parts.push({ id: part.id, label: part.label, state: 'waiting', runs: [] });
					continue;
				}
				if (part.devices ? !deviceList.length : !own.length) continue;
				const states = part.devices ? deviceList.map((d) => d.state) : own.map(jobState);
				const state = joined(states);
				const url = (own.find((r) => jobState(r) === state) ?? own[0])?.html_url;
				const took = own.map((r) => minutes(r, now)).filter((m) => m !== undefined);
				// When its newest job started: results handed in before that are of an earlier run of it (page.js).
				const starts = own.map((r) => Date.parse(r.started_at ?? '')).filter(Number.isFinite);
				parts.push({
					id: part.id,
					label: part.label,
					state,
					url,
					runs: own.filter((r) => jobState(r) === 'failed').map((r) => r.id),
					minutes: took.length ? Math.max(...took) : undefined,
					...(starts.length ? { started: Math.max(...starts) } : {}),
					ended: own.every((r) => r.status === 'completed')
				});
			}
			if (parts.length) sections.push({ id: section.id, label: section.label, parts });
		}
		const count = (s) => deviceList.filter((d) => d.state === s).length;
		const done = count('passed') + count('failed') + count('skipped') + count('cancelled') + count('not run');
		// Every job of the parts, of every workflow (the registry holds each a pull request runs; the
		// page's own, its link and the results handed in, are none of them).
		const jobs = all.filter((r) => (registry?.sections ?? []).some((s) => s.parts.some((p) => ofPart(p, r))));
		return {
			sections,
			devices: { total: deviceList.length, done, passed: count('passed'), failed: count('failed'), running: count('running'), waiting: count('waiting'), list: deviceList },
			// A device of the report still waiting for its job is a job not done.
			jobs: { total: jobs.length + jobless, done: jobs.filter((r) => r.status === 'completed').length },
			done: ended
		};
	}

	/**
	 * A round's plan, from GitHub's list of the commit's workflow runs (`runs`): the pull request's runs and
	 * those started for it (workflow_dispatch), each with its jobs as last seen (`before`), and the runs
	 * whose jobs to ask for (`ask`): each run just ended, once; of those going, all at the first look,
	 * then `perRound`, the open sections' (`open`, workflow files) first, then the one asked for longest
	 * ago. A run just ended whose parts have all handed in their results (`told`) is asked for nothing,
	 * and its jobs as last seen, perhaps still going, are dropped: the results stand for them.
	 */
	function planRound({ runs, sha, before = [], told = () => false, open = new Set(), first = false, perRound = 2 }) {
		const had = new Map(before.map((f) => [f.id, f]));
		const flows = [];
		for (const w of Array.isArray(runs) ? runs : []) {
			if (!w || (w.event !== 'pull_request' && w.event !== 'workflow_dispatch') || w.head_sha !== sha) continue;
			const old = had.get(w.id);
			const mark = `${w.run_attempt}|${w.updated_at}`;
			// What was seen of its jobs carries over only within the same attempt: a run started again has new
			// jobs (other ids), and its pages are asked whole; an ended run keeps its jobs until asked again.
			const same = old?.run_attempt === w.run_attempt;
			flows.push({
				id: w.id,
				path: typeof w.path === 'string' ? w.path.split('@')[0].split('/').pop() : '',
				status: w.status,
				conclusion: w.conclusion,
				updated_at: w.updated_at,
				run_attempt: w.run_attempt,
				jobs: same || w.status === 'completed' ? (old?.jobs ?? []) : [],
				open: same ? old?.open : undefined,
				pages: old?.pages,
				asked: old?.asked ?? 0,
				final: old?.final === mark && w.status === 'completed' ? old.final : undefined
			});
		}
		for (const f of flows)
			if (f.status === 'completed' && !f.final && told(f)) {
				f.final = `${f.run_attempt}|${f.updated_at}`;
				f.jobs = [];
			}
		const ended = flows.filter((f) => f.status === 'completed' && !f.final);
		const going = flows.filter((f) => f.status !== 'completed').sort((x, y) => Number(open.has(y.path)) - Number(open.has(x.path)) || x.asked - y.asked);
		return { flows, ask: [...ended, ...going.slice(0, first ? going.length : perRound)] };
	}

	/**
	 * A part's row from what is known of it: GitHub's word (`live`, from summarize) and its results handed in
	 * (`handed`). Before GitHub's first answer the rows are a guess (`guess`): what a part handed in stands
	 * instead. Results are the run's only once its jobs have ended, as they ended, and handed in after its
	 * newest job started: else they are an earlier run's (a job run again), and left out.
	 */
	function partNow({ live, handed, guess = false }) {
		const now = guess && handed ? undefined : live;
		const result = handed && (!now || (now.ended && now.state === handed.state && !(now.started !== undefined && handed.at < now.started))) ? handed : undefined;
		return { now, result };
	}

	/**
	 * Everything the page reads beside it, all read before any of it is used: `get(url, required)` gives a
	 * file's JSON, undefined for one not there (404, or no JSON), and throws for any other failure (no
	 * network, R2 not answering), so that a read that fails half way leaves the page as it was. `wanted` is
	 * the run chosen (?run=), `followed` the pull request's head as GitHub last said it, `runFolder` the
	 * guard of a run's folder (guard.js).
	 */
	async function readBeside({ here, get, wanted, followed, runFolder }) {
		// The pull request's page holds latest.json, naming the newest run's folder; a run's own page does not.
		const latest = await get(new URL('latest.json', here));
		const runsFile = await get(new URL('runs.json', here));
		const runs = Array.isArray(runsFile?.runs) ? runsFile.runs.filter((r) => runFolder(r.folder)) : [];
		const chosen = runs.find((r) => `${r.run}/${r.attempt}` === wanted);
		const folder = chosen?.folder ?? latest?.folder;
		// Only a run of this bucket: never another host, nor another pull request's folder.
		if (folder !== undefined && !runFolder(folder)) throw Error('not a run folder');
		const base = folder ? new URL(folder, here) : here;
		const report = folder || !latest ? await get(new URL('report.json', base), !!folder) : undefined;
		if (report !== undefined && report?.version !== 1) throw Error('unknown version');
		// The pull request's newest commit, written as soon as it is pushed (pr-page.yml).
		const headFile = chosen ? undefined : await get(new URL('links/head.json', here));
		let head = headFile && /^[0-9a-f]{40}$/.test(headFile.sha ?? '') ? headFile : undefined;
		// A report begun after the head written beside the page is of a newer commit (the screenshot bot's push,
		// which writes no head): that commit is the newest, until GitHub names the pull request's head.
		if (head && report && report.sha !== head.sha && typeof report.started === 'number' && typeof head.at === 'number' && report.started > head.at) head = { ...head, sha: report.sha };
		// The pull request's head as GitHub last said it is newer than what was written beside the page.
		if (followed && head) head = { ...head, sha: followed };
		const links = {};
		for (const name of ['web', 'android', 'landing', 'android-screenshots', 'web-screenshots']) {
			const found = await get(new URL(`links/${name}.json`, here));
			if (!found) continue;
			// A notice is of its own commit only; the previews and APKs of an earlier one are still the
			// newest there are (a commit of the screenshot bot builds none), so they stay, with their commit.
			// Older than the commit the page shows (the newest pushed, else the report's): only then is its commit said.
			const shown = head?.sha ?? report?.sha;
			const same = !found.sha || !shown || found.sha === shown;
			if (same || !name.endsWith('-screenshots')) links[name] = { ...found, older: !same };
		}
		// The QR codes of the previews' addresses, made when the page was written (src/publish/page/qr.ts);
		// page.js names those handed in since by their address's hash.
		const qrFile = await get(new URL('qr.json', here));
		// The parts of a pull request's checks (checks.json); without it nothing can be counted.
		const registry = await get(new URL('checks.json', here));
		const whole = registry?.version === 1 && Array.isArray(registry.sections) && registry.sections.length > 0;
		return {
			here,
			runs,
			base,
			report,
			head,
			links,
			qr: qrFile && typeof qrFile === 'object' ? { ...qrFile } : {},
			// A pull request's page follows its newest commit (latest.json, or the newest commit written beside
			// it, even before a run names a folder); a run's own page, or an older run chosen, is that run alone.
			pr: !!latest || !!head,
			chosen: !!chosen,
			registry: whole ? registry : { sections: [] },
			registryMissing: !whole
		};
	}

	/**
	 * Of a run seen before and still going, the pages of its jobs to ask for again: those that held a job not
	 * ended (`open`), and its last one (`pages`), where new jobs come (GitHub lists a run's jobs by id, a
	 * hundred a page). A page all of whose jobs had ended is not asked again until the run ends.
	 */
	function pagesToAsk(open = [], pages = 1) {
		return [...new Set([...open, Math.max(1, pages)])].sort((x, y) => x - y);
	}

	/** The pages of a planned run's jobs to ask for: all (undefined) of a run ended or not seen in this attempt, else pagesToAsk. */
	const jobPages = (f) => (f.status === 'completed' || !f.open ? undefined : pagesToAsk(f.open, f.pages));

	/** At most this often, and only while a tab is in sight (page.js). */
	const EVERY = 150_000;
	/** Requests left for the others behind the same address. */
	const SPARE = 15;
	/** GitHub's requests an hour for a visitor without a sign-in. */
	const HOURLY = 60;

	/**
	 * When to ask again, in ms from `now`: after EVERY at the soonest; never so often that one open tab,
	 * at `perPoll` requests a round (every answer counts for a visitor without a sign-in, an unchanged
	 * 304 too), uses more than the hour's requests but SPARE; and stretched so that what GitHub says is
	 * left of them (`remaining`, until `reset` in ms: another tab or a colleague behind the same address
	 * counted too) lasts with SPARE left; when that cannot be, at the reset.
	 */
	function nextPoll({ remaining, reset, perPoll, now }) {
		const per = Math.max(1, perPoll);
		// Any hour holds one round more than the hour over the wait: (hour / wait + 1) rounds stay in the budget.
		const steady = Math.max(EVERY, Math.ceil((per * 3600_000) / Math.max(1, HOURLY - SPARE - per)));
		if (!Number.isFinite(remaining) || !Number.isFinite(reset)) return steady;
		const left = remaining - SPARE;
		if (left < per) return Math.max(steady, reset - now + 5000);
		return Math.max(steady, Math.ceil((reset - now) / Math.floor(left / per)));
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

	globalThis.ReportProgress = Object.freeze({ GROUPS, CHIPS, targetOf, jobState, chipOf, standing, joined, summarize, nextPoll, afterAsk, planRound, pagesToAsk, jobPages, partNow, readBeside, WHY, EVERY, SPARE, HOURLY });
})();
