// A pull request's checks page: no framework, nothing from elsewhere but GitHub's public API. It reads
// the run's report.json (src/publish/page/model.ts) and, when a device is opened, that device's own
// file; while the checks go, it asks GitHub for the pull request's head, its commit's workflow runs and
// their jobs, and reads what the workflows hand in (progress.js). Everything it shows from the files
// and from GitHub is put on screen as text; links go only to the run's own files,
// to GitHub, or to the previews named in links/*.json (https only, guard.js). What is chosen (search,
// state, device) lives in the address after #, so that a view can be sent to someone.
'use strict';

(() => {
	const doc = document;
	const main = doc.getElementById('main');
	// The mark of the top bar is the app's icon, written beside the page (icons.mjs): if it cannot be had,
	// the bar shows no broken picture, only the name.
	const mark = doc.querySelector('.mark');
	const noMark = () => {
		if (mark) mark.hidden = true;
	};
	if (mark?.complete && !mark.naturalWidth) noMark();
	else mark?.addEventListener('error', noMark);

	/** An element with its attributes and children; text is always text. */
	function h(tag, attrs, ...children) {
		const el = doc.createElement(tag);
		for (const [key, value] of Object.entries(attrs || {})) {
			if (value === undefined || value === null || value === false) continue;
			if (key === 'class') el.className = value;
			else if (key === 'text') el.textContent = String(value);
			else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
			else if (key === 'href' || key === 'src') {
				const url = value instanceof URL ? value.href : value;
				if (url) el.setAttribute(key, url);
			} else el.setAttribute(key, value === true ? '' : String(value));
		}
		for (const child of children.flat(Infinity)) if (child !== undefined && child !== null && child !== false) el.append(typeof child === 'string' || typeof child === 'number' ? String(child) : child);
		return el;
	}
	const svg = (path) => {
		const s = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
		s.setAttribute('viewBox', '0 0 24 24');
		s.setAttribute('aria-hidden', 'true');
		const p = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
		p.setAttribute('d', path);
		s.append(p);
		return s;
	};
	const ICONS = {
		play: 'M8 5v14l11-7z',
		phone: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2',
		globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18',
		android: 'M7 10h10v8a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1zM7 9a5 5 0 0 1 10 0zM9.5 6.5 8 4.5M14.5 6.5 16 4.5M4.5 11v5M19.5 11v5',
		page: 'M4 5h16v14H4zM4 9h16M8 13h8M8 16h5'
	};

	// The guards of every address taken from the files (guard.js).
	const guard = window.ReportGuard;
	const runFile = (path) => guard.runFile(path, state.base);
	const outside = guard.outside;

	// ---- The address ---------------------------------------------------------------------------
	const KEYS = ['q', 'state', 'device', 'part', 'checks'];
	function readView() {
		const p = new URLSearchParams(location.hash.slice(1));
		const view = {};
		for (const k of KEYS) if (p.get(k)) view[k] = p.get(k);
		return view;
	}
	function writeView(change) {
		const view = { ...readView(), ...change };
		const p = new URLSearchParams();
		for (const k of KEYS) if (view[k]) p.set(k, view[k]);
		const hash = p.toString();
		history.replaceState(null, '', hash ? '#' + hash : location.pathname + location.search);
		render();
	}

	// ---- Data ----------------------------------------------------------------------------------
	const state = { base: new URL('./', location.href), here: new URL('./', location.href), pr: false, chosen: false, report: undefined, runs: [], links: {}, head: undefined, qr: {}, details: new Map(), timer: 0, open: new Map(), registry: undefined, results: {}, resultsOf: undefined, notes: new Map() };

	async function json(url) {
		const answer = await fetch(url, { cache: 'no-store' });
		if (!answer.ok) throw Error(`${answer.status}`);
		return answer.json();
	}
	const quietly = (url) => json(url).catch(() => undefined);
	/**
	 * A file beside the page that may not be there: a 404 is "not there", and so is one that is no JSON
	 * (cut off); any other failure (no network, R2 not answering) throws, so that what the page has is
	 * kept rather than taken for missing.
	 */
	async function maybe(url) {
		const answer = await fetch(url, { cache: 'no-store' });
		if (answer.status === 404) return undefined;
		if (!answer.ok) throw Error(`${answer.status}`);
		return answer.json().catch(() => undefined);
	}

	/**
	 * Reads everything the page shows from R2, and only then puts it in place: a read that fails half way
	 * (no network, a file R2 does not give) leaves the page as it was.
	 */
	async function load() {
		// Read first, put in place only once all is read (progress.readBeside).
		const read = await progress.readBeside({ here: new URL('./', location.href), get: (url, required) => (required ? json(url) : maybe(url)), wanted: new URLSearchParams(location.search).get('run'), followed: live.followed, runFolder: guard.runFolder });
		const { here, report, head, links, qr } = read;
		const { web, android, landing } = links;
		for (const url of [web?.live, web?.demo, android?.demo?.url, android?.dev?.url, landing?.url])
			if (typeof url === 'string' && url.startsWith('https://') && !qr[url] && globalThis.crypto?.subtle)
				try {
					const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url)));
					qr[url] = `qr/${[...hash.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('')}.svg`;
				} catch {
					// no code then: the tile keeps its place for it
				}
		if (!report && !Object.keys(links).length && !head) throw Error('nothing yet');
		// All read: put in place at once.
		Object.assign(state, read);
		await loadResults(here, state.head?.sha ?? report?.sha);
		const icon = doc.getElementById('icon');
		if (icon) icon.dataset.base = here.href;
		clearTimeout(state.timer);
		if (state.registryMissing) state.timer = setTimeout(() => load().then(render, () => undefined), 60_000);
		else if (report?.state === 'running' && !ended(report)) state.timer = setTimeout(() => load().then(render, () => undefined), 120_000);
		watch();
	}

	/**
	 * The workflows' results of a commit (results/<sha>/<part>.json, written by .github/actions/pr-page),
	 * asked for again while its checks go: without GitHub's word yet, every part; then each part whose
	 * jobs have ended and that has none yet, or only of an earlier run of its job.
	 */
	async function loadResults(here, sha) {
		if (!sha || !/^[0-9a-f]{40}$/.test(sha)) return;
		if (state.resultsOf !== sha) {
			state.results = {};
			state.resultsOf = sha;
		}
		const summary = live.sha === sha ? liveSummary() : undefined;
		const now = new Map((summary?.sections ?? []).flatMap((s) => s.parts.map((p) => [p.id, p])));
		const parts = state.registry.sections.flatMap((s) => s.parts).filter((p) => !p.devices && /^[a-z][a-z0-9-]*$/.test(p.id));
		const wanted = parts.filter((p) => {
			const have = state.results[p.id];
			const job = now.get(p.id);
			if (!summary) return !have;
			return !!job && job.ended && (!have || (job.started !== undefined && have.at < job.started));
		});
		const found = await Promise.all(wanted.map((p) => quietly(new URL(`results/${sha}/${p.id}.json`, here))));
		wanted.forEach((p, i) => {
			const result = resultOf(found[i], sha);
			if (result) state.results[p.id] = result;
		});
	}

	/** A results file as the page reads it, its shape checked once, here: what is not of that shape is left out. */
	function resultOf(x, sha) {
		if (!x || typeof x !== 'object' || x.version !== 1 || x.sha !== sha) return undefined;
		const count = (n) => (Number.isInteger(n) && n >= 0 && n <= 10_000_000 ? n : undefined);
		const text = (t) => (typeof t === 'string' ? t : '');
		const failures = (Array.isArray(x.failures) ? x.failures : [])
			.filter((f) => f && typeof f === 'object' && typeof f.cause === 'string' && count(f.count) !== undefined)
			.map((f) => ({ cause: f.cause, count: f.count, tests: (Array.isArray(f.tests) ? f.tests : []).filter((t) => t && typeof t.name === 'string').map((t) => ({ name: t.name, where: text(t.where) })) }));
		return {
			state: ['passed', 'failed', 'skipped', 'cancelled'].includes(x.state) ? x.state : 'failed',
			at: Number.isFinite(x.at) ? x.at : 0,
			...(typeof x.run === 'string' ? { run: x.run } : {}),
			...(count(x.tests) !== undefined ? { tests: x.tests } : {}),
			...(count(x.failed) !== undefined ? { failed: x.failed } : {}),
			failures,
			moreCauses: count(x.moreCauses) ?? 0
		};
	}

	// ---- Words ---------------------------------------------------------------------------------
	const plural = (n, one, many = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
	const ago = (ms) => {
		const min = Math.round((Date.now() - ms) / 60000);
		if (min < 1) return 'just now';
		if (min < 60) return `${min} min ago`;
		const hours = Math.round(min / 60);
		if (hours < 36) return `${hours} h ago`;
		return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
	};
	const clock = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
	/** A run still "running" a day after it started was cancelled, or its report job did not run. */
	// So is one whose commit's checks have all ended on GitHub while the report still says "running".
	const ended = (r) => r.state === 'running' && ((!!r.started && Date.now() - r.started > 24 * 3600_000) || (live.sha === r.sha && live.data?.ended === true));
	const STATE_WORD = { passed: 'Passed', failed: 'Failed', broken: 'Stopped', running: 'Running', waiting: 'Waiting', 'not run': 'Not run', cancelled: 'Cancelled', skipped: 'Skipped' };
	const PSTATE = { new: 'New', again: 'Seen before', flaky: 'Flaky', known: 'Known' };
	const CHECK_WORD = { passed: 'passed', failed: 'failed', known: 'known red', skipped: 'skipped', unchosen: 'not in the small set', 'not run': 'not run' };
	/** The device list's order of states, and the filter each belongs to. */
	const RANK = { failed: 0, broken: 0, running: 1, waiting: 2, passed: 3, 'not run': 4, cancelled: 4, skipped: 4 };
	// A part skipped (its workflow did not need it this time) is not run, never failed.
	const FILTER = { failed: 'failed', broken: 'failed', running: 'running', waiting: 'waiting', passed: 'passed', 'not run': 'not-run', cancelled: 'not-run', skipped: 'not-run' };
	const FILTERS = [
		['', 'All'],
		['failed', 'Failed'],
		['running', 'Running'],
		['waiting', 'Waiting'],
		['passed', 'Passed'],
		['not-run', 'Not run'],
		['known', 'Known'],
		['not-in-run', 'Not in this run']
	];
	/** The problems that are the run's to fix: not the known reds, nor the devices on which nothing ran. */
	const open = (r) => r.problems.filter((p) => p.state !== 'known' && p.state !== 'not run').length + r.moreProblems;

	// ---- The checks as they go, from GitHub's public API ----------------------------------------
	const progress = window.ReportProgress;
	const live = { sha: undefined, followed: undefined, repo: undefined, data: undefined, why: undefined, timer: 0, due: 0, done: false };

	/**
	 * The commit whose checks the page follows: on a pull request's page, its newest, until every check
	 * run of every workflow has ended (the web app's report may be done while Android still goes). An
	 * older run chosen, or a run's own page, follows nothing.
	 */
	function liveSha() {
		if (!state.pr || state.chosen) return undefined;
		return live.followed ?? state.head?.sha ?? state.report?.sha;
	}
	function liveRepo() {
		const repo = state.report?.repository ?? state.head?.repository;
		return typeof repo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(repo) ? repo : undefined;
	}
	/** Starts, keeps or stops asking GitHub, as the commit and the tab say. */
	function watch() {
		const sha = liveSha();
		const repo = liveRepo();
		if (!sha || !repo) {
			clearTimeout(live.timer);
			live.sha = undefined;
			return;
		}
		if (live.sha !== sha) {
			live.sha = sha;
			live.repo = repo;
			live.done = false;
			live.data = remembered(sha);
			live.due = 0;
		}
		if (!live.done && Date.now() >= live.due) poll();
	}
	const memoryKey = (sha) => `checks-${sha}`;
	function remembered(sha) {
		try {
			const saved = JSON.parse(sessionStorage.getItem(memoryKey(sha)) ?? 'null');
			return saved && saved.sha === sha && typeof saved.at === 'number' && Array.isArray(saved.runs) && Array.isArray(saved.flows) ? saved : undefined;
		} catch {
			return undefined;
		}
	}
	/**
	 * One request to GitHub's public API; what went wrong told apart (refused, the hourly limit,
	 * unreachable). Every answer counts against a visitor's hourly requests, an unchanged one too (a
	 * 304 is free only for a signed-in request): the wait comes from what GitHub says is left
	 * (x-ratelimit-remaining and -reset), which also counts another tab, or a colleague behind the same
	 * address.
	 */
	async function ask(path, limit) {
		let answer;
		try {
			answer = await fetch(`https://api.github.com/${path}`, { cache: 'no-store', headers: { accept: 'application/vnd.github+json' }, referrerPolicy: 'no-referrer', credentials: 'omit' });
		} catch {
			throw Object.assign(Error('unreachable'), { outcome: 'unreachable' });
		}
		limit.counted = (limit.counted ?? 0) + 1;
		const remaining = Number(answer.headers.get('x-ratelimit-remaining'));
		if (Number.isFinite(remaining)) Object.assign(limit, { remaining, reset: Number(answer.headers.get('x-ratelimit-reset')) * 1000 });
		if (!answer.ok) throw Object.assign(Error(`GitHub answered ${answer.status}`), { outcome: (answer.status === 403 || answer.status === 429) && limit.remaining === 0 ? 'limited' : 'refused' });
		return answer.json();
	}

	/** Of the runs still going, at most this many have their jobs asked for in a round. */
	const JOBS_A_ROUND = 2;

	/**
	 * One round. The pull request's newest commit (its head, which the screenshot bot's push moves too);
	 * that commit's workflow runs, in one request, for the end; and jobs: of a run that has just ended,
	 * once (as they ended), and of the runs still going, a few a round (JOBS_A_ROUND): those whose section
	 * is open first, then the one asked for longest ago. A run's time does not move when one of its jobs
	 * ends, so a run going has its jobs asked for again in its turn. Whether everything has ended comes
	 * from the runs alone: GitHub lists a job only once those it needs have ended. Without a run listed
	 * (GitHub deletes old ones), what was handed in, the report and the results, is the truth; without
	 * those, nothing has ended. Once more a round after all have ended, the page asks again.
	 */
	async function poll() {
		clearTimeout(live.timer);
		if (doc.visibilityState !== 'visible') return; // asked again when the tab is in sight
		const { repo } = live;
		const limit = {};
		let outcome = 'answered';
		try {
			const pr = state.report?.pr ?? state.head?.pr;
			if (Number.isInteger(pr)) {
				const head = (await ask(`repos/${repo}/pulls/${pr}`, limit))?.head?.sha;
				if (typeof head === 'string' && /^[0-9a-f]{40}$/.test(head) && head !== live.sha) follow(head);
			}
			const sha = live.sha;
			const body = await ask(`repos/${repo}/actions/runs?head_sha=${sha}&per_page=100`, limit);
			// The pull request's runs, and those started for it by hand or by the screenshot bot (workflow_dispatch).
			const before = live.data?.sha === sha ? live.data : undefined;
			// A run that has ended and whose parts have all handed in their results (the web app's, its report
			// too) needs no jobs asked for: what it handed in is the truth, and costs no GitHub request.
			const told = (f) => {
				const section = state.registry.sections.find((x) => x.workflow === f.path);
				if (!section) return false;
				return section.parts.every((part) => (part.devices ? state.report?.sha === sha && state.report.state === 'done' : !!state.results[part.id]));
			};
			const open = new Set(state.registry.sections.filter((x) => state.open.get(`section:${x.id}`) === true).map((x) => x.workflow));
			const { flows, ask: wanted } = progress.planRound({ runs: body.workflow_runs, sha, before: before?.flows, told, open, first: !before, perRound: JOBS_A_ROUND });
			// The runs' jobs asked for side by side (each run's pages one after the other): the first look
			// asks for several runs, and should not take their sum of waits.
			// Of a run still going and seen before, only its pages that held a job not ended, and its last
			// page (new jobs come last: GitHub lists a run's jobs by id), a hundred jobs a page; a run just ended,
			// or seen for the first time, all its pages.
			await Promise.all(
				wanted.map(async (f) => {
					const kept = new Map((f.jobs ?? []).map((j) => [j.id, j]));
					const pages = progress.jobPages(f);
					const whole = !pages;
					const got = new Map();
					let page = whole ? 1 : pages[0];
					let count = 0;
					for (let i = 0; page && page <= 10; i++) {
						const list = (await ask(`repos/${repo}/actions/runs/${f.id}/jobs?per_page=100&page=${page}`, limit))?.jobs;
						const jobs = Array.isArray(list) ? list : [];
						for (const { id, name, status, conclusion, html_url, started_at, completed_at } of jobs) got.set(id, { id, name, status, conclusion, html_url, started_at, completed_at, page });
						count = Math.max(count, jobs.length === 100 ? page + 1 : page);
						// All pages one after the other; or the next of those to ask, and past the last one as long as it is full.
						page = whole ? (jobs.length === 100 ? page + 1 : 0) : (pages[i + 1] ?? (jobs.length === 100 && page >= f.pages ? page + 1 : 0));
					}
					const jobs = whole ? [...got.values()] : [...kept.values()].map((j) => got.get(j.id) ?? j).concat([...got.values()].filter((j) => !kept.has(j.id)));
					f.jobs = jobs.sort((x, y) => x.id - y.id);
					f.pages = whole ? count : Math.max(f.pages ?? 1, count);
					f.open = [...new Set(f.jobs.filter((j) => j.status !== 'completed').map((j) => j.page ?? 1))];
					f.asked = Date.now();
					if (f.status === 'completed') f.final = `${f.run_attempt}|${f.updated_at}`;
				})
			);
			// What the workflows handed in since: each part whose jobs have ended.
			await loadResults(state.here, sha);
			const r = state.report;
			const handedIn = (!!r && r.sha === sha && r.state === 'done') || Object.keys(state.results).length > 0;
			const ended = flows.length > 0 ? flows.every((f) => f.status === 'completed' && f.final) : handedIn;
			const mark = flows.map((f) => `${f.id}|${f.status}|${f.run_attempt}|${f.final ?? ''}`).sort().join(',');
			live.data = { sha, runs: flows.flatMap((f) => f.jobs), flows, ended, listed: flows.length > 0, going: [...new Set(flows.filter((f) => f.status !== 'completed').map((f) => f.path))], at: Date.now(), mark };
			try {
				sessionStorage.setItem(memoryKey(sha), JSON.stringify(live.data));
			} catch {
				// too much to keep: the next answer comes all the same
			}
			// The end: every run ended, and the same a round later (a run started again, a late workflow, shows by then).
			if (ended && before?.ended && before.mark === mark) {
				live.done = true;
				setTimeout(() => load().then(render, () => undefined), 30_000);
			}
		} catch (error) {
			outcome = error?.outcome ?? 'refused';
		}
		// Paced by what the next round will ask (the head, the runs, the jobs of at most JOBS_A_ROUND runs
		// going), not by a first look's many: GitHub's remaining count still holds every answer, this tab's
		// first look and other tabs' too.
		// A run's jobs come a hundred a page: a full set's web run, about 480 jobs, asks five.
		const pages = (live.data?.flows ?? []).filter((f) => f.status !== 'completed').map((f) => (f.open ? progress.pagesToAsk(f.open, f.pages).length : Math.max(1, Math.ceil((f.jobs?.length ?? 0) / 100))));
		const nextRound = 2 + (pages.length ? pages.sort((x, y) => y - x).slice(0, JOBS_A_ROUND).reduce((n, k) => n + k, 0) : JOBS_A_ROUND);
		const next = progress.afterAsk({ outcome, ...limit, perPoll: nextRound, now: Date.now() });
		live.why = next.why;
		const wait = next.wait;
		live.due = Date.now() + wait;
		if (!live.done) live.timer = setTimeout(poll, wait);
		render();
		// What the workflows write beside the page comes in while the checks go: the run's report (latest.json,
		// once the devices start), the previews' links and codes, the newest commit. It is R2's to give, not
		// GitHub's, so it is read again each round.
		load().then(render, () => undefined);
	}
	/** The pull request's head has moved (a push, the screenshot bot's commit): follow the new commit. */
	function follow(sha) {
		live.followed = sha;
		live.sha = sha;
		live.done = false;
		live.data = remembered(sha);
		if (state.head) state.head = { ...state.head, sha };
		else state.head = { sha, pr: state.report?.pr, repository: live.repo };
	}
	// Asked again when the tab comes into sight and the wait is over; when the network comes back
	// after GitHub could not be reached, at once.
	const again = (now = false) => {
		if (doc.visibilityState !== 'visible' || !live.sha) return;
		// After the end, a tab that comes back into sight a while later looks once more: a job may have run again.
		if (live.done && live.data && Date.now() - live.data.at > 5 * 60_000) live.done = false;
		if (!live.done && (now || Date.now() >= live.due)) poll();
	};
	doc.addEventListener('visibilitychange', () => again());
	window.addEventListener('online', () => again(live.why === 'unreachable'));
	/** The run's devices for the commit whose checks go, as progress.js takes them. */
	const deviceIds = (r) => (r && r.sha === live.sha ? r.devices.map((d) => ({ id: d.id, label: d.short || d.label })) : []);
	/** What GitHub last said of the commit's checks. */
	// Before GitHub's first answer, every part of checks.json waits (its preview's tile "Being built"), so
	// that the page has its rows at once; the answers fill them in, and leave out what this pull request
	// does not run.
	// Not once GitHub has refused or could not be reached: then nothing is guessed, and what was handed in
	// stands alone. The guess is marked (`guess`): a part with results handed in is taken from them.
	const liveSummary = () =>
		live.data
			? progress.summarize(live.data.runs, state.registry, deviceIds(state.report), Date.now(), { ended: live.data.ended === true, going: new Set(live.data.going ?? []) })
			: live.sha && !live.why
				? { ...progress.summarize([], state.registry, deviceIds(state.report), Date.now(), { ended: false, going: new Set(state.registry.sections.map((x) => x.workflow)) }), guess: true }
				: undefined;
	/** The devices' states as GitHub last said them, for the report of the commit whose checks go. */
	function liveDevices(r) {
		if (!live.data || !r || r.sha !== live.sha) return undefined;
		return new Map(liveSummary().devices.list.map((d) => [d.id, d]));
	}

	/**
	 * Every section of checks.json the pull request has, with its parts: as GitHub says while the checks
	 * go, else as the workflows handed them in; each part with what its results say.
	 */
	function checkSections() {
		const summary = liveSummary();
		const known = new Map((summary?.sections ?? []).flatMap((s) => s.parts.map((p) => [p.id, p])));
		const out = [];
		for (const section of state.registry.sections) {
			const parts = [];
			for (const part of section.parts) {
				// The devices are the report's table; without a report yet, a row of what GitHub says of them.
				if (part.devices) {
					const now = known.get(part.id);
					if (!state.report && now) {
						const d = summary.devices;
						parts.push({ id: part.id, section: section.label, label: part.label, state: now.state, minutes: now.minutes, url: now.url, runs: now.runs, result: { tests: d.total, failed: d.failed } });
					}
					continue;
				}
				const { now, result } = progress.partNow({ live: known.get(part.id), handed: state.results[part.id], guess: summary?.guess === true });
				// A part none of whose jobs ran, nor handed anything in, is not needed by the pull request.
				if (!now && !result) continue;
				parts.push({ id: part.id, section: section.label, label: part.label, summary: part.summary === true, state: now?.state ?? result.state, minutes: now?.minutes, url: now?.url ?? result?.run, runs: now?.runs ?? [], result });
			}
			const r = state.report;
			const devices = section.parts.some((p) => p.devices) && r ? r : undefined;
			// Right after a push, the report is the commit's before until this one's devices start: said so, and not counted.
			const older = devices && state.head && r.sha !== state.head.sha ? r.sha : undefined;
			// A part that sums up the others (the gate) is a problem of its own only where nothing else failed.
			const others = parts.some((p) => !p.summary && p.state === 'failed') || (devices && !older && (open(r) > 0 || r.totals.devices.failed + r.totals.devices.broken > 0));
			for (const p of parts) if (p.summary) p.unexplained = (p.state === 'failed' || p.state === 'cancelled') && !others;
			if (parts.length || devices) out.push({ id: section.id, label: section.label, parts, devices, older });
		}
		return out;
	}
	/** The report whose devices count: the commit's own, not the one before's. */
	const countedDevices = (sections) => sections.find((s) => s.devices && !s.older)?.devices;
	/** Whether a part is one of the rows the chips count. */
	const counted = (p) => !p.summary || p.unexplained;

	/** The checks of the newest commit as GitHub last said them: how many jobs are done, and when it was asked. */
	function progressView(sections) {
		const sha = live.sha;
		if (!sha || live.done) return undefined;
		const data = live.data;
		const summary = liveSummary();
		// Only while something goes, or GitHub has not answered yet: once every workflow run has ended, nothing to follow.
		if (data?.ended) return undefined;
		// The rows the chips count, so that the bar and the chips always agree: done is every row not
		// running or waiting.
		const rows = rowStates(sections);
		const j = { total: rows.length, done: rows.filter((k) => k !== 'running' && k !== 'waiting').length };
		// The devices' count only from GitHub's word, not from the guess before it.
		const d = summary?.guess ? undefined : summary?.devices;
		const bar = j.total
			? [
					h('div', { class: 'progress-head' }, h('b', { text: `${j.done} of ${j.total} done` }), d?.total ? h('span', { class: 'hint', text: `devices: ${d.done} of ${d.total}` }) : undefined),
					h(
						'div',
						{ class: 'progress-bar', role: 'img', 'aria-label': `${j.done} of ${j.total} done` },
						// Widths through the style object, which the page's CSP allows (a style attribute it would not).
						[
							['passed', j.done],
							['waiting', j.total - j.done]
						].map(([cls, n]) => {
							if (!n) return undefined;
							const bit = h('span', { class: cls });
							bit.style.flexGrow = String(n);
							return bit;
						})
					)
				]
			: undefined;
		const said = live.why ? `${data ? `As it was at ${clock(data.at)}. ` : ''}${progress.WHY[live.why]} ${clock(live.due)}` : !data ? 'Asking GitHub…' : `Last updated at ${clock(data.at)}`;
		const web = summary?.sections.find((s) => s.id === 'web');
		return h(
			'section',
			{ class: 'progress', 'aria-labelledby': 'progress-title' },
			h('h2', { id: 'progress-title', class: 'sr', text: 'The checks as they go' }),
			h('p', { class: 'hint updated', role: 'status', text: said }),
			!j.total ? h('p', { class: 'hint', text: 'No check has started yet.' }) : bar,
			web && !d?.total ? h('p', { class: 'hint', text: 'Devices start once the web checks pass.' }) : undefined,
			web ? h('p', { class: 'hint', text: 'Problems, pictures and films of the devices come with the report, at the end.' }) : undefined
		);
	}

	// ---- Page ----------------------------------------------------------------------------------

	/**
	 * How the whole stands, in a few words: for the tab's title and icon and the page's hidden heading;
	 * and a line on the page only where nothing else shows it (a run that ended without its report, one
	 * last written while it went, nothing yet).
	 */
	function overall(r, sections) {
		if (state.registryMissing) return { cls: 'running', title: 'Checks not loaded', line: 'The list of checks could not be loaded: it is asked for again in a minute.' };
		const failed = failedRows(r, sections);
		// While the commit's workflow runs go, or before GitHub has said whether they do, nothing is final.
		if (live.sha && !live.data?.ended) {
			if (!live.data && live.why) return { cls: 'running', title: live.why === 'limited' ? 'GitHub’s hourly limit used up' : 'GitHub not reached' };
			return { cls: 'running', title: failed ? `${failed} failed · running` : 'Running' };
		}
		const parts = sections.flatMap((s) => s.parts);
		if (!r && !parts.length) return { cls: 'running', title: 'Nothing has run yet', line: 'Nothing has run yet.' };
		if (r && ended(r) && !countedDevices(sections)?.devices.some((d) => d.state === 'passed' || d.state === 'failed'))
			return { cls: 'failed', title: 'Ended without a report', line: 'Cancelled or stopped before its devices were tested: see the run on GitHub.' };
		if (r && ended(r)) return { cls: 'failed', title: failed ? `${failed} failed · ended early` : 'Ended early', line: 'Cancelled or stopped before its report: see the run on GitHub.' };
		if (r?.state === 'running' && !live.sha) return { cls: 'running', title: 'Still running', line: 'This run had not ended when it was last written.' };
		if (failed) return { cls: 'failed', title: `${failed} failed` };
		const d = countedDevices(sections)?.totals.devices;
		const notRun = (d ? d['not run'] + d.cancelled : 0) + parts.filter((p) => counted(p) && p.state === 'cancelled').length;
		if (notRun) return { cls: 'failed', title: `${notRun} not run` };
		// "All passed" only of something counted: with nothing at all, nothing has run yet.
		if (!parts.some(counted) && !countedDevices(sections)?.devices.length) return { cls: 'running', title: 'Nothing has run yet', line: 'Nothing has run yet.' };
		return { cls: 'passed', title: 'All passed' };
	}

	/** Each row the chips count, by its chip: the parts, a summing-up one only where it is the one that failed, and the devices that ran. */
	function rowStates(sections) {
		const dev = countedDevices(sections);
		const stateOf = dev ? deviceState(dev) : () => 'passed';
		return [...sections.flatMap((s) => s.parts.filter(counted).map((p) => FILTER[p.state] ?? 'failed')), ...(dev ? dev.devices.map((d) => FILTER[stateOf(d)]) : [])];
	}

	/** How many parts and devices failed, as the chip "Failed" counts them. */
	function failedRows(r, sections) {
		const dev = countedDevices(sections);
		const stateOf = dev ? deviceState(dev) : () => 'passed';
		return sections.flatMap((s) => s.parts).filter((p) => counted(p) && FILTER[p.state] === 'failed').length + (dev ? dev.devices.filter((d) => FILTER[stateOf(d)] === 'failed').length : 0);
	}

	function render() {
		const r = state.report;
		const view = readView();
		// The control that has the focus, by its key, to give it back once everything is drawn anew.
		const active = doc.activeElement;
		const focused = active && main.contains(active) ? active.dataset.key : undefined;
		const sections = checkSections();
		const v = overall(r, sections);
		const pr = r?.pr ?? state.head?.pr;
		// One name for the page and the bot's link to it (LINK_TEXT, src/publish/github.ts).
		doc.title = `${v.title} · ${pr !== undefined ? `#${pr} · ` : ''}CI Checks & Builds`;
		const icon = doc.getElementById('icon');
		if (icon) icon.href = new URL(`icon-${v.cls}.svg`, icon.dataset.base || location.href).href;
		const sha = live.sha ?? r?.sha ?? state.head?.sha;
		// The time of what is shown: the newer push's, or the report's.
		const time = live.sha && !live.data?.ended ? undefined : state.head && state.head.sha !== r?.sha ? state.head.at : (r?.published ?? r?.started ?? state.head?.at);
		doc.getElementById('where').textContent = [pr !== undefined ? `#${pr}` : r?.selection === 'all' ? 'Full set' : 'Run', sha ? sha.slice(0, 7) : '', typeof time === 'number' ? ago(time) : ''].filter(Boolean).join(' · ');
		const runLink = doc.getElementById('run-link');
		const runUrl = r?.run?.url && outside(r.run.url, true);
		runLink.hidden = !runUrl;
		if (runUrl) runLink.href = runUrl.href;
		renderRuns();
		doc.getElementById('loading')?.remove();

		const heading = h('h1', { class: 'sr', id: 'verdict-title', text: `${v.title}${pr !== undefined ? ` · pull request #${pr}` : ''}` });
		const line = v.line ? h('p', { class: `state-line ${v.cls}`, role: 'status', text: v.line }) : undefined;
		const blocks = [heading, line, previews(sections), ...notices(), progressView(sections)];
		if (sections.length) blocks.push(checksView(sections, view));
		if (r?.notes?.length) blocks.push(h('footer', {}, h('ul', {}, r.notes.map((n) => h('li', { text: n })))));
		main.replaceChildren(...blocks.filter(Boolean));
		if (focused) focusKey(focused);
		// The side sheet drawn anew only when what it shows has changed: a poll leaves a reader where they are.
		const sig = view.device && r ? `device:${view.device}:${r.published ?? ''}:${view.checks ?? ''}:${liveDevices(r)?.get(view.device)?.state ?? ''}` : view.part ? `part:${view.part}:${JSON.stringify(sections.flatMap((s) => s.parts).find((p) => p.id === view.part) ?? null, (k, x) => (k === 'minutes' ? undefined : x))}` : '';
		if (sig && sig === sheetSig && !sheet.hidden) return;
		sheetSig = sig;
		if (view.device && r) openDevice(view.device);
		else if (view.part) openPart(view.part, sections);
		else closeSheet();
	}

	/** Gives the focus to the control of that key, the one in sight where the table and the cards both have it. */
	function focusKey(key) {
		const all = [...main.querySelectorAll(`[data-key="${CSS.escape(key)}"]`)];
		const el = all.find((x) => x.offsetParent !== null) ?? all[0];
		if (!el) return false;
		el.focus();
		if (el.type === 'search') el.setSelectionRange(el.value.length, el.value.length);
		return true;
	}

	function renderRuns() {
		const box = doc.getElementById('runs-box');
		const select = doc.getElementById('runs');
		if (state.runs.length < 2 || !state.report) {
			box.hidden = true;
			return;
		}
		box.hidden = false;
		const current = state.report.run ? `${state.report.run.id}/${state.report.run.attempt}` : '';
		select.replaceChildren(
			...state.runs.map((run, i) =>
				h('option', { value: `${run.run}/${run.attempt}`, selected: `${run.run}/${run.attempt}` === current }, `${i === 0 ? 'Newest · ' : ''}${(run.sha || '').slice(0, 7)} · ${run.started ? ago(run.started) : ''}${run.state === 'running' ? ' · running' : run.failed ? ` · ${run.failed} failed` : ''}`)
			)
		);
		select.onchange = () => {
			const url = new URL(location.href);
			url.search = select.selectedIndex === 0 ? '' : `?run=${encodeURIComponent(select.value)}`;
			url.hash = '';
			location.assign(url);
		};
	}

	/** The previews of the pull request: a tile each, ready, being built, failed, or not shown when not built at all. */
	function previews(sections) {
		// The parts as the rows show them: GitHub's word, else what was handed in, else the guess before the first answer.
		const parts = new Map(sections.flatMap((s) => s.parts.map((p) => [p.id, p])));
		const { web, android, landing } = state.links;
		const commit = (link) => (link?.older && typeof link.sha === 'string' ? ` · ${link.sha.slice(0, 7)}` : '');
		const tiles = [
			{ name: 'Web app', icon: ICONS.globe, link: web, url: web?.live, line: 'Real sign-in', part: 'web-preview' },
			{ name: 'Web demo', icon: ICONS.play, link: web, url: web?.demo, line: 'Made-up data', part: 'web-preview' },
			{ name: 'Android demo', icon: ICONS.android, link: android, url: android?.demo?.url, line: ['Made-up data', size(android?.demo?.size)].filter(Boolean).join(' · '), part: 'apks' },
			{ name: 'Android dev', icon: ICONS.android, link: android, url: android?.dev?.url, line: ['Real sign-in', size(android?.dev?.size)].filter(Boolean).join(' · '), part: 'apks' },
			{ name: 'Landing page', icon: ICONS.page, link: landing, url: landing?.url, line: 'The public site', part: 'landing' }
		];
		const shown = tiles
			.map((t) => {
				const url = t.url && outside(t.url);
				const part = parts.get(t.part);
				if (url && !(part && (part.state === 'running' || part.state === 'waiting') && t.link?.older)) {
					const qr = state.qr[t.url] ?? state.qr[url.href];
					const none = () => h('span', { class: 'qr none', 'aria-hidden': 'true' });
					const code =
						typeof qr === 'string' && /^qr\/[0-9a-f]{16}\.svg$/.test(qr)
							? h('img', { class: 'qr', src: new URL(qr, new URL('./', location.href)), alt: `QR code: ${t.name} on a phone`, width: '76', height: '76', onerror: (e) => e.target.replaceWith(none()) })
							: undefined;
					// The code's place is kept when there is none, so that a tile keeps its size.
					// What it is, then its size and its commit, each on a line of its own in every tile.
					const [what, ...more] = (t.line + commit(t.link)).split(' · ');
					return h(
						'a',
						{ class: 'tile', href: url, rel: 'noopener', 'data-key': `tile:${t.name}` },
						h('span', { class: 'tile-icon' }, svg(t.icon)),
						h('span', { class: 'tile-words' }, h('b', { text: t.name }), h('span', { text: what }), more.map((m) => h('span', { class: 'tile-size', text: m }))),
						code ?? none()
					);
				}
				if (!part) return undefined;
				if (part.state === 'failed') {
					const job = part.url && outside(part.url, true);
					return h('div', { class: 'tile failed' }, h('span', { class: 'tile-icon' }, svg(t.icon)), h('span', { class: 'tile-words' }, h('b', { text: t.name }), job ? h('a', { href: job, rel: 'noopener', text: 'Failed: see the job' }) : h('span', { text: 'Failed' })));
				}
				// Built, its link not read yet (it is read again each round, while the checks go): the tile stays, so
				// that tiles do not come and go. Once everything has ended, a link that never came shows no tile.
				if (part.state === 'running' || part.state === 'waiting' || (part.state === 'passed' && live.sha && !live.data?.ended))
					return h('div', { class: 'tile building', 'aria-disabled': 'true' }, h('span', { class: 'tile-icon' }, svg(t.icon)), h('span', { class: 'tile-words' }, h('b', { text: t.name }), h('span', { text: part.state === 'passed' ? 'Being published' : 'Being built' })));
				return undefined;
			})
			.filter(Boolean);
		return shown.length ? h('section', { class: 'tiles', 'aria-label': 'Previews' }, shown) : undefined;
	}

	/** `31MiB` as `31 MB`. */
	function size(text) {
		const m = typeof text === 'string' ? /^([\d.]+)\s*([KMG])i?B$/i.exec(text.trim()) : null;
		return m ? `${m[1]} ${m[2].toUpperCase()}B` : text;
	}

	/** What the author has to do, from the pull request's notices (links/*-screenshots.json). */
	function notices() {
		const repo = state.report?.repository ?? liveRepo();
		const KINDS = {
			'android-screenshots': ['Android', 'android/tools/screenshots/'],
			'web-screenshots': ['Web', 'web/apps/consumer/tools/screenshots/']
		};
		const HOW = 'Update Screenshots takes them once the pull request is out of draft, or now if you run it on this branch.';
		const out = [];
		for (const [name, [what, folder]] of Object.entries(KINDS)) {
			const missing = state.links[name]?.missing;
			if (!Array.isArray(missing) || !missing.length) continue;
			const names = missing.map(String);
			const url = repo && outside(`https://github.com/${repo}/actions/workflows/screenshots.yml`, true);
			// One row: how many, their names, the button; the rest when it is opened, and in the button's tooltip.
			const key = `notice:${name}`;
			const unfolded = state.open.get(key) === true;
			const toggle = () => {
				state.open.set(key, !unfolded);
				render();
			};
			out.push(
				h(
					'div',
					{ class: `note warn notice${unfolded ? ' open' : ''}`, role: 'note' },
					h(
						'button',
						{ class: 'notice-toggle', type: 'button', 'data-key': key, 'aria-expanded': String(unfolded), onclick: toggle },
						h('b', { text: `${plural(names.length, `${what} screenshot`)} missing` }),
						h('span', { class: 'notice-names', text: names.slice(0, 3).join(', ') + (names.length > 3 ? ` and ${names.length - 3} more` : '') })
					),
					url ? h('a', { class: 'button', href: url, rel: 'noopener', title: HOW }, 'Update Screenshots') : undefined,
					unfolded ? h('p', { class: 'notice-more', text: `Not yet in ${folder}: ${names.join(', ')}. ${HOW}` }) : undefined
				)
			);
		}
		return out;
	}

	// ---- Devices -------------------------------------------------------------------------------
	/** Every section of the checks: its parts as rows, the web app's with its devices; one search and state over all. */
	function checksView(sections, view) {
		const r = state.report;
		const dev = countedDevices(sections);
		const stateOf = dev ? deviceState(dev) : () => 'passed';
		// What the chips count: each part and each device that ran once; a part that sums up the others only
		// where it is the one that failed; the devices not in this run and the known reds apart, never in "All".
		const rows = rowStates(sections);
		const left = dev ? leftOutOf(dev) : [];
		const known = dev ? dev.devices.filter((d) => (d.counts?.known ?? 0) > 0).length : 0;
		const count = (key) => (key === 'not-in-run' ? left.length : key === 'known' ? known : rows.filter((k) => k === key).length);
		const search = h('input', { type: 'search', placeholder: 'Search checks and devices', 'aria-label': 'Search checks and devices', 'data-key': 'search', value: view.q || '' });
		search.addEventListener('input', debounce(() => writeView({ q: search.value }), 250));
		const filters = h(
			'div',
			{ class: 'filters' },
			h('label', { class: 'search' }, search),
			h(
				'div',
				{ class: 'chips', role: 'group', 'aria-label': 'Show' },
				FILTERS.filter(([key]) => !key || count(key) || view.state === key).map(([key, word]) =>
					h('button', { class: 'chip', 'data-key': `chip:${key}`, 'aria-pressed': String((view.state || '') === key), onclick: () => writeView({ state: key }) }, word, h('span', { class: 'n', text: key ? count(key) : rows.length }))
				)
			)
		);
		const filtering = !!(view.q || view.state);
		// Of what the chosen chip counts: the devices not in this run only with their own chip.
		const found = dev ? deviceRows(dev, view) : { ran: [], left: [] };
		const shownCount = sections.reduce((n, s) => n + s.parts.filter((p) => counted(p) && shown(view, `${s.label} ${p.label}`, FILTER[p.state])).length, 0) + found.ran.length + (view.state === 'not-in-run' ? found.left.length : 0);
		const ofAll = view.state === 'not-in-run' ? left.length : view.state === 'known' ? known : rows.length;
		return h(
			'section',
			{ class: 'checks-view', 'aria-labelledby': 'checks-title' },
			h('h2', { id: 'checks-title', class: 'sr', text: 'Checks' }),
			filters,
			// Said only while it says something: with a search or a state chosen.
			filtering
				? h('p', { class: 'hint', role: 'status', text: `${shownCount} of ${ofAll} shown${view.q && !view.state && found.left.length ? `, and ${found.left.length} not in this run` : ''}` })
				: undefined,
			[...sections].sort((a, b) => sectionRank(a, stateOf) - sectionRank(b, stateOf)).map((section) => sectionView(section, view, stateOf, filtering))
		);
	}
	/** Sections with something failing first, then running, waiting, passed. */
	function sectionRank(section, stateOf) {
		const states = [...section.parts.filter(counted).map((p) => p.state), ...(section.devices && !section.older ? section.devices.devices.map(stateOf) : [])];
		return Math.min(...states.map((s) => RANK[s] ?? 5), 5);
	}

	/** One section: a line of its own that folds, its parts as rows, and for the web app its devices. */
	function sectionView(section, view, stateOf, filtering) {
		// Worst first; a part that sums up the others last, and only while no state is chosen.
		const parts = section.parts
			.filter((p) => (p.summary && !p.unexplained ? !view.state && shown(view, `${section.label} ${p.label}`, undefined) : shown(view, `${section.label} ${p.label}`, FILTER[p.state])))
			.sort((a, b) => Number(!!a.summary) - Number(!!b.summary) || (RANK[a.state] ?? 5) - (RANK[b.state] ?? 5));
		// The devices' table, one element, or none when the search or the filter leaves no device.
		const devices = section.devices ? [devicesOf(section.devices, view, stateOf)].flat() : [];
		if (!parts.length && !devices.length) return undefined;
		// The commit before's devices, right after a push: shown as they were, said so, and not counted.
		const older = section.older && devices.length ? h('p', { class: 'hint older', text: `These are the devices of the commit before, ${section.older.slice(0, 7)}: this commit's have not started yet.` }) : undefined;
		const all = [...section.parts.filter(counted).map((p) => p.state), ...(section.devices && !section.older ? section.devices.devices.map(stateOf) : [])];
		const n = (key) => all.filter((s) => FILTER[s] === key).length;
		// What the chips count, for this section alone.
		const words = [n('failed') && `${n('failed')} failed`, n('running') && `${n('running')} running`, n('waiting') && `${n('waiting')} waiting`, n('passed') && `${n('passed')} passed`, n('not-run') && `${n('not-run')} not run`].filter(Boolean).join(' · ');
		// A section with something to look at is open; one all green is one line, until opened.
		const key = `section:${section.id}`;
		const unfolded = state.open.get(key) ?? (filtering || all.some((s) => FILTER[s] !== 'passed' && s !== 'skipped'));
		const toggle = () => {
			state.open.set(key, !unfolded);
			render();
		};
		return h(
			'section',
			{ class: `ci-section${unfolded ? ' open' : ''}`, 'aria-label': section.label },
			h('button', { class: 'section-toggle', type: 'button', 'data-key': key, 'aria-expanded': String(unfolded), onclick: toggle }, h('span', { class: 'section-name', text: section.label }), h('span', { class: 'hint', text: words })),
			unfolded && parts.length ? h('ul', { class: 'part-rows' }, parts.map((p) => partRow(p))) : undefined,
			unfolded ? older : undefined,
			unfolded ? devices : undefined
		);
	}
	function devicesOf(r, view) {
		return devices(r, view);
	}

	/** A part of a section: its name, state and time; opened, what failed. */
	function partRow(p) {
		const failed = p.result?.failed;
		return h(
			'li',
			{},
			h(
				'button',
				{ class: `part-row ${p.state}`, type: 'button', 'data-key': `part:${p.id}`, onclick: () => writeView({ part: p.id }) },
				h('span', { class: 'part-dot', 'aria-hidden': 'true' }),
				h('span', { class: 'part-name', text: p.label }),
				h('span', {
					class: `state-text ${p.state}`,
					text: [STATE_WORD[p.state], failed ? (p.result.tests !== undefined ? `${failed} of ${p.result.tests} ${p.id === 'devices' ? 'devices' : 'tests'}` : `${failed} failed`) : '', p.minutes !== undefined ? `${p.minutes} min` : ''].filter(Boolean).join(' · ')
				})
			)
		);
	}

	/** The platforms in the order they are listed, when their worst state is the same. */
	const PLATFORMS = ['Windows', 'macOS', 'Linux', 'iPhone', 'iPad', 'Android phones', 'Android tablets', 'Android foldables'];
	const platformRank = (p) => (PLATFORMS.includes(p) ? PLATFORMS.indexOf(p) : PLATFORMS.length);

	/** A device's state: GitHub's while its run goes, else the report's. */
	function deviceState(r) {
		const going = liveDevices(r);
		// The commit before's report, right after a push: what had not ended was stopped by it, and nothing follows it.
		const older = r.state === 'running' && state.head && r.sha !== state.head.sha;
		return (d) => {
			const now = going?.get(d.id);
			// While the run goes, as GitHub says; after its report, a device whose job runs again, too.
			// "Waiting" only for a device GitHub lists a job of: without one, the report's word stands.
			if (now && (r.state === 'running' ? now.state !== 'waiting' || now.url || r.sha === live.sha && !live.data?.ended : now.state === 'running' || (now.state === 'waiting' && now.url))) return now.state;
			if (older && (d.state === 'running' || d.state === 'waiting')) return 'cancelled';
			return d.state;
		};
	}
	/** Whether a row (a device, a part) is shown with the search and the state chosen. */
	const shown = (view, words, stateKey) => (!view.state || stateKey === view.state) && (!view.q || words.toLowerCase().includes(view.q.toLowerCase()));

	/**
	 * The devices that are not in this run, as rows of the table: those a small set leaves to the full
	 * set (`r.unchosen`), and those checked by hand elsewhere (`r.byHand`, with why), each with its
	 * readable name and its platform.
	 */
	function leftOutOf(r) {
		const of = (list, left) =>
			(Array.isArray(list) ? list : [])
				.filter((d) => d && typeof d.id === 'string' && typeof d.label === 'string')
				.map((d) => ({ id: d.id, label: d.label, what: typeof d.what === 'string' ? d.what : '', system: typeof d.system === 'string' && d.system ? d.system : 'Other', why: typeof d.why === 'string' ? d.why : '', left }));
		return [...of(r.unchosen, 'full set'), ...of(r.byHand, 'by hand')];
	}
	const LEFT_WORD = { 'full set': 'Full set', 'by hand': 'Checked by hand' };

	/**
	 * The devices the search and the chip leave: those that ran, and those not in this run. "Known" is
	 * the devices with a known red; "Not in this run" only the others; no chip, the devices that ran,
	 * and of the others those a search finds.
	 */
	function deviceRows(r, view) {
		const stateOf = deviceState(r);
		const q = (view.q || '').toLowerCase();
		const finds = (d) => !q || `${d.label} ${d.what ?? ''} ${d.system} ${d.id}`.toLowerCase().includes(q);
		const ran =
			view.state === 'not-in-run'
				? []
				: r.devices.filter((d) => finds(d) && (view.state === 'known' ? (d.counts?.known ?? 0) > 0 : !view.state || FILTER[stateOf(d)] === view.state));
		const left = !view.state || view.state === 'not-in-run' ? leftOutOf(r).filter(finds) : [];
		return { ran, left, stateOf };
	}

	function devices(r, view) {
		const going = liveDevices(r);
		const { ran, left, stateOf } = deviceRows(r, view);
		const q = (view.q || '').toLowerCase();
		const wanted = view.state || '';
		if (!ran.length && !left.length) return [];
		// The devices not in this run are shown in place: with "Not in this run" chosen or a search, all
		// those found; else behind one last row of their group, "+ N in the full set".
		const leftOpen = (platform) => wanted === 'not-in-run' || !!q || state.open.get(`left:${platform}`) === true;
		const groups = new Map();
		const group = (name) => groups.get(name) ?? groups.set(name, { ran: [], left: [] }).get(name);
		for (const d of ran) group(d.system || 'Other').ran.push(d);
		for (const d of left) group(d.system).left.push(d);
		const worst = (ds) => (ds.length ? Math.min(...ds.map((d) => RANK[stateOf(d)] ?? 5)) : 6);
		const ordered = [...groups].sort((a, b) => worst(a[1].ran) - worst(b[1].ran) || platformRank(a[0]) - platformRank(b[0]) || a[0].localeCompare(b[0]));
		const areas = r.areas;
		const cellOf = (d, a) => {
			const c = d.areas[a.id];
			if (!c) return stateOf(d) === 'running' || stateOf(d) === 'waiting' ? { cls: 'running', text: '…', label: STATE_WORD[stateOf(d)].toLowerCase() } : { cls: 'none', text: '–', label: 'nothing to check here' };
			if (c[1]) return { cls: 'failed', text: String(c[1]), label: `${c[1]} failed` };
			if (c[2] && !c[0]) return { cls: 'notrun', text: '○', label: `${c[2]} not run` };
			return { cls: 'passed', text: '✓', label: `${c[0]} passed` };
		};
		const stateText = (d) => {
			if (d.left) return h('span', { class: 'state-text left', text: LEFT_WORD[d.left] });
			const s = stateOf(d);
			const minutes = going?.get(d.id)?.minutes ?? d.minutes;
			return h('span', { class: `state-text ${s.replace(' ', '')}`, text: [STATE_WORD[s], d.counts.failed ? String(d.counts.failed) : '', minutes ? `${minutes} min` : ''].filter(Boolean).join(' · ') });
		};
		const sorted = (ds) => [...ds].sort((a, b) => (RANK[stateOf(a)] ?? 5) - (RANK[stateOf(b)] ?? 5) || a.label.localeCompare(b.label, 'en', { numeric: true }));
		const byName = (ds) => [...ds].sort((a, b) => a.left.localeCompare(b.left) || a.label.localeCompare(b.label, 'en', { numeric: true }));
		const leftWords = (ds) => {
			const kinds = new Set(ds.map((d) => d.left));
			return kinds.size > 1 ? 'not in this run' : kinds.has('by hand') ? 'checked by hand' : 'in the full set';
		};
		const groupsShown = ordered.map(([platform, g]) => {
			const n = (s) => g.ran.filter((d) => FILTER[stateOf(d)] === s).length;
			const words = [
				n('failed') && `${n('failed')} failed`,
				n('running') && `${n('running')} running`,
				n('waiting') && `${n('waiting')} waiting`,
				n('passed') && `${n('passed')} passed`,
				n('not-run') && `${n('not-run')} not run`,
				!g.ran.length && g.left.length && `${g.left.length} ${leftWords(g.left)}`
			]
				.filter(Boolean)
				.join(' · ');
			// A group with something to look at is open; one all green, or with nothing that ran, is one line, until
			// opened. With "Not in this run" chosen, hundreds of rows: every group closed, each opened on its own,
			// and with a search those with a hit open.
			const only = wanted === 'not-in-run';
			const key = only ? `not-in-run:${platform}` : platform;
			const open = state.open.get(key) ?? (only ? !!q : !!(q || wanted) || g.ran.some((d) => FILTER[stateOf(d)] !== 'passed'));
			const toggle = () => {
				state.open.set(key, !open);
				render();
			};
			const head = (tag) => h(tag, { class: 'group-toggle', type: 'button', 'data-key': `group:${platform}`, 'aria-expanded': String(open), onclick: toggle }, h('span', { class: 'group-name', text: platform }), h('span', { class: 'hint', text: words }));
			// A group of which nothing ran shows its devices once opened, without a second press.
			const shownLeft = leftOpen(platform) || (!g.ran.length && state.open.get(`left:${platform}`) !== false);
			const forced = wanted === 'not-in-run' || !!q;
			const more =
				g.left.length && !forced
					? (tag) =>
							h(
								tag,
								{
									class: 'left-toggle',
									type: 'button',
									'data-key': `left:${platform}`,
									'aria-expanded': String(shownLeft),
									onclick: () => {
										state.open.set(`left:${platform}`, !shownLeft);
										render();
									}
								},
								shownLeft ? `Hide the ${g.left.length} ${leftWords(g.left)}` : `+ ${g.left.length} ${leftWords(g.left)}`
							)
					: undefined;
			return { platform, rows: [...sorted(g.ran), ...(shownLeft ? byName(g.left) : [])], open, head, more };
		});
		const nameCell = (d) => h('button', { class: 'row-button', 'data-key': `device:${d.id}`, onclick: () => writeView({ device: d.id }) }, h('span', { class: 'name', text: d.label }), d.what ? h('span', { class: 'what', text: d.what }) : undefined);
		// One table for every platform: the areas named once, at the top, in the same columns for all.
		const table = h(
			'div',
			{ class: 'matrix-box' },
			h(
				'table',
				{ class: 'matrix' },
				h('caption', { class: 'sr', text: 'Devices by platform and area. A number is how many checks failed; a dash, nothing to check there; an empty row, a device not in this run.' }),
				h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: 'Device' }), areas.map((a) => h('th', { scope: 'col', text: a.label })), h('th', { scope: 'col', text: 'State' }))),
				groupsShown.map((g) =>
					h(
						'tbody',
						{ class: 'group' },
						h('tr', { class: 'group-row' }, h('th', { colspan: String(areas.length + 2), scope: 'rowgroup' }, g.head('button'))),
						g.open
							? [
									...g.rows.map((d) =>
										h(
											'tr',
											{ class: d.left ? 'left-row' : undefined },
											h('th', { scope: 'row' }, nameCell(d)),
											areas.map((a) => {
												if (d.left) return h('td', {});
												const c = cellOf(d, a);
												return h('td', {}, h('span', { class: `cell ${c.cls}`, role: 'img', 'aria-label': `${a.label}: ${c.label}` }, c.text));
											}),
											h('td', { class: 'total' }, stateText(d))
										)
									),
									g.more ? h('tr', { class: 'left-more' }, h('td', { colspan: String(areas.length + 2) }, g.more('button'))) : undefined
								]
							: []
					)
				)
			)
		);
		const cards = h(
			'div',
			{ class: 'device-list' },
			groupsShown.map((g) => [
				g.head('button'),
				g.open
					? [
							...g.rows.map((d) =>
								h(
									'button',
									{ class: `device-card${d.left ? ' left-row' : ''}`, 'data-key': `device:${d.id}`, onclick: () => writeView({ device: d.id }) },
									h('span', { class: 'name', text: d.label }),
									stateText(d),
									d.what ? h('span', { class: 'what', text: d.what }) : undefined,
									d.left ? undefined : h('span', { class: 'bar', 'aria-hidden': 'true' }, areas.map((a) => h('span', { class: cellOf(d, a).cls, title: a.label })))
								)
							),
							g.more ? g.more('button') : undefined
						]
					: []
			])
		);
		return h(
			'div',
			{ class: 'devices' },
			h('h3', { class: 'devices-title', text: 'Devices' }),
			table,
			cards,
			h('div', { class: 'legend' }, h('span', {}, h('i', { class: 'cell passed' }), 'passed'), h('span', {}, h('i', { class: 'cell failed' }), 'failed, with how many'), h('span', {}, h('i', { class: 'cell notrun' }), 'not run'), h('span', {}, '– nothing to check there'))
		);
	}

	function debounce(fn, ms) {
		let t = 0;
		return () => {
			clearTimeout(t);
			t = setTimeout(fn, ms);
		};
	}

	// ---- One device ----------------------------------------------------------------------------
	const sheet = doc.getElementById('sheet');
	const scrim = doc.getElementById('scrim');
	/** The key of the control that opened the sheet, to give the focus back to once it closes. */
	let opener;
	let openId;
	let sheetSig = '';
	/** Shows the sheet; the focus goes to Close only when it is not in the sheet already. */
	function showSheet(id, title) {
		// The control the sheet was first opened from; going on to another device in it keeps that one.
		if (sheet.hidden) opener = doc.activeElement?.dataset?.key;
		openId = id;
		doc.getElementById('sheet-title').textContent = title;
		sheet.hidden = false;
		scrim.hidden = false;
		doc.body.style.overflow = 'hidden';
	}
	/** Fills the sheet, where the reader was in it kept. */
	function fillSheet(body, children) {
		const top = body.scrollTop;
		body.replaceChildren(...children.flat(Infinity).filter(Boolean));
		body.scrollTop = top;
		if (!sheet.contains(doc.activeElement)) doc.getElementById('sheet-close').focus();
	}
	async function openDevice(id) {
		const r = state.report;
		const d = r.devices.find((x) => x.id === id);
		const body = doc.getElementById('sheet-body');
		// A device not in this run: in the full set, or checked by hand elsewhere, and why.
		const left = d ? undefined : leftOutOf(r).find((x) => x.id === id);
		if (left) {
			showSheet(id, left.label);
			fillSheet(body, [
				h('div', { class: 'sheet-intro' }, h('p', { class: 'hint', text: [left.what, LEFT_WORD[left.left]].filter(Boolean).join(' · ') })),
				h('p', { text: left.left === 'by hand' ? left.why || 'Checked by hand, not in this run.' : 'Not in this run: it runs in the full set, started by hand before a release.' })
			]);
			return;
		}
		if (!d) return;
		showSheet(id, d.label);
		const job = d.job && outside(d.job, true);
		const head = h(
			'div',
			{ class: 'sheet-intro' },
			h('p', { class: 'hint' }, [d.what, STATE_WORD[d.state], d.why, d.minutes ? `${d.minutes} min` : '', ...d.tags, d.id].filter(Boolean).join(' · ')),
			job ? h('p', {}, h('a', { href: job, rel: 'noopener', text: 'Job on GitHub' })) : undefined
		);
		let detail = state.details.get(d.file);
		if (!detail) {
			body.replaceChildren(head, h('p', { class: 'loading', role: 'status', text: 'Loading the checks…' }));
			try {
				detail = await json(runFile(d.file));
				state.details.set(d.file, detail);
			} catch {
				if (openId === id) body.replaceChildren(head, h('p', { class: 'note warn', text: 'The checks of this device could not be loaded.' }));
				return;
			}
			if (openId !== id) return;
		}
		const view = readView();
		const byId = new Map(r.problems.map((p) => [p.id, p]));
		const names = new Map(r.devices.map((x) => [x.id, x.short || x.label]));
		// Its problems, as the list of all problems told them: new, seen before, flaky, known apart.
		const found = detail.configurations.flatMap((c) => c.checks.filter((k) => k.state === 'failed' || k.state === 'known').map((k) => ({ k, c, p: k.problem ? byId.get(k.problem) : undefined })));
		const kinds = ['new', 'again', 'flaky', 'known'].map((kind) => [kind, found.filter(({ k, p }) => (p?.state ?? (k.state === 'known' ? 'known' : 'new')) === kind)]).filter(([, list]) => list.length);
		const problems = kinds.map(([kind, list]) =>
			h(
				'section',
				{ class: 'device-problems' },
				h('h3', {}, PSTATE[kind], h('span', { class: 'n', text: list.length })),
				h('ul', { class: 'checks' }, list.map(({ k, c, p }) => problemRow(k, c, p, d.id, names, detail.configurations.length > 1)))
			)
		);
		const notRun = detail.configurations.reduce((n, c) => n + c.checks.filter((k) => k.state === 'not run').length, 0);
		const all = view.checks === 'all';
		const blocks = all
			? detail.configurations.map((c) => {
					const film = c.film && runFile(c.film);
					return [h('div', { class: 'config-head' }, h('h3', { text: c.label }), film ? h('a', { href: film, text: 'Film' }) : undefined), c.problem ? h('p', { class: 'note warn', text: c.problem }) : undefined, c.checks.length ? h('ul', { class: 'checks' }, c.checks.map(checkRow)) : h('p', { class: 'hint', text: 'No check here.' })];
				})
			: [];
		const files = detail.files.map(runFile).filter(Boolean);
		const raw = files.length ? h('p', { class: 'hint' }, 'Raw results: ', files.map((f, i) => [i ? ', ' : '', h('a', { href: f, text: decodeURIComponent(f.pathname.split('/').slice(-2).join('/')) })])) : undefined;
		const toggle = h('button', { class: 'chip', 'aria-pressed': String(all), onclick: () => writeView({ checks: all ? '' : 'all' }) }, all ? 'Hide the other checks' : 'All checks');
		fillSheet(body, [
			head,
			problems.length ? problems : h('p', { class: 'hint', text: d.state === 'running' ? 'Nothing failed so far.' : 'Nothing failed here.' }),
			notRun ? h('p', { class: 'hint', text: `${plural(notRun, 'check')} not run.` }) : undefined,
			h('div', { class: 'check-filter' }, toggle),
			...blocks,
			raw
		]);
	}

	/** A part of another workflow, opened: what failed, as its results say, grouped by cause; else GitHub's notes on the job. */
	async function openPart(id, sections) {
		const p = sections.flatMap((s) => s.parts).find((x) => x.id === id);
		if (!p) return;
		showSheet(`part:${id}`, `${p.section} · ${p.label}`);
		const body = doc.getElementById('sheet-body');
		const job = p.url && outside(p.url, true);
		const r = p.result;
		const head = h(
			'div',
			{ class: 'sheet-intro' },
			h('p', { class: 'hint' }, [STATE_WORD[p.state], r?.tests ? `${r.tests.toLocaleString('en')} tests${r.failed ? `, ${r.failed} failed` : ''}` : '', p.minutes !== undefined ? `${p.minutes} min` : ''].filter(Boolean).join(' · ')),
			job ? h('p', {}, h('a', { href: job, rel: 'noopener', text: 'Job on GitHub' })) : undefined
		);
		const causes = Array.isArray(r?.failures) ? r.failures : [];
		const list = causes.length
			? h(
					'ul',
					{ class: 'checks' },
					causes.map((c) =>
						h(
							'li',
							{ class: 'check problem-row' },
							h('span', { class: 'icon failed', role: 'img', 'aria-label': 'failed' }),
							h('span', { class: 'name', text: c.count > 1 ? `${plural(c.count, 'test')} failed with` : (c.tests?.[0]?.name ?? 'A test failed') }),
							h('span', { class: 'time', text: '' }),
							h(
								'div',
								{ class: 'detail' },
								message(String(c.cause ?? '')),
								testsOf(c)
							)
						)
					)
				)
			: undefined;
		const more = r?.moreCauses ? h('p', { class: 'hint', text: `${plural(r.moreCauses, 'other cause')}: see the job.` }) : undefined;
		const none = p.state === 'failed' && !causes.length ? await annotationsOf(p) : undefined;
		if (openId !== `part:${id}`) return;
		fillSheet(body, [
			head,
			list,
			more,
			none,
			p.summary ? h('p', { class: 'hint', text: p.unexplained ? 'Failed, though no part above did: see the job.' : 'Passes when every part above passes.' }) : undefined,
			p.state !== 'failed' && !causes.length && !p.summary ? h('p', { class: 'hint', text: p.state === 'passed' ? 'Everything passed.' : `${STATE_WORD[p.state] ?? p.state}.` }) : undefined
		]);
	}

	/**
	 * A cause's failed tests, by class: a line for each class (its short name, the package in its
	 * tooltip) with its tests under it. The first few, and the rest a press away; those the results did
	 * not name (past 500 a cause) counted.
	 */
	function testsOf(c) {
		const FEW = 5;
		const tests = Array.isArray(c.tests) ? c.tests.filter((t) => t && typeof t.name === 'string') : [];
		const list = h('div', { class: 'tests' });
		const draw = (all) => {
			const classes = new Map();
			for (const t of all ? tests : tests.slice(0, FEW)) {
				const where = typeof t.where === 'string' ? t.where : '';
				classes.set(where, [...(classes.get(where) ?? []), t.name]);
			}
			list.replaceChildren(
				...[...classes].map(([where, names]) =>
					h('div', { class: 'test-class' }, where ? h('b', { text: where.split('.').pop(), title: where }) : undefined, h('ul', {}, names.map((n) => h('li', { text: n }))))
				)
			);
		};
		draw(false);
		const unnamed = Math.max(0, (Number(c.count) || 0) - tests.length);
		const hidden = tests.length - Math.min(FEW, tests.length);
		if (!hidden) return [list, unnamed ? h('p', { class: 'hint', text: `and ${plural(unnamed, 'more test')}: see the job` }) : undefined];
		const more = h('button', { class: 'link-button', type: 'button', 'aria-expanded': 'false' }, `and ${hidden + unnamed} more`);
		const rest = unnamed ? h('p', { class: 'hint', hidden: true, text: `and ${plural(unnamed, 'more test')} not named here: see the job` }) : undefined;
		more.addEventListener('click', () => {
			const all = more.getAttribute('aria-expanded') !== 'true';
			draw(all);
			more.setAttribute('aria-expanded', String(all));
			more.textContent = all ? 'Show fewer' : `and ${hidden + unnamed} more`;
			if (rest) rest.hidden = !all;
		});
		return [list, rest, more];
	}

	/** GitHub's notes on a failed job (its annotations: the error lines a step printed), asked for once, only when the part is opened. */
	const notesAsked = new Map();
	async function annotationsOf(p) {
		const repo = liveRepo();
		const runs = (p.runs ?? []).filter((n) => Number.isInteger(n)).slice(0, 2);
		// With a count of failed tests but no causes, say that, not that nothing was handed in.
		const fallback = h('p', { class: 'hint', text: p.result?.failed ? `${plural(p.result.failed, 'test')} failed; which, the results do not say. What failed is in the job on GitHub.` : 'No test results were handed in. What failed is in the job on GitHub.' });
		if (!repo || !runs.length) return fallback;
		const notes = [];
		for (const id of runs) {
			if (!notesAsked.has(id))
				notesAsked.set(
					id,
					fetch(`https://api.github.com/repos/${repo}/check-runs/${id}/annotations?per_page=20`, { cache: 'no-store', headers: { accept: 'application/vnd.github+json' }, referrerPolicy: 'no-referrer', credentials: 'omit' })
						.then((a) => (a.ok ? a.json() : []))
						.catch(() => [])
				);
			const found = await notesAsked.get(id);
			for (const a of Array.isArray(found) ? found : []) if (a && a.annotation_level === 'failure') notes.push(a);
		}
		// Of what the steps said, the last meaningful: "exited with code 1" says nothing more than the state.
		const meaningful = notes.filter((a) => !/^Process completed with exit code \d+\.?$/.test(String(a.message ?? '').trim()));
		if (!meaningful.length) return fallback;
		return h(
			'ul',
			{ class: 'checks' },
			meaningful.slice(-10).map((a) =>
				h(
					'li',
					{ class: 'check problem-row' },
					h('span', { class: 'icon failed', role: 'img', 'aria-label': 'failed' }),
					h('span', { class: 'name', text: a.title || (a.path && a.path !== '.github' ? `${a.path}${a.start_line ? `:${a.start_line}` : ''}` : 'Error') }),
					h('span', { class: 'time', text: '' }),
					h('div', { class: 'detail' }, message(String(a.message ?? '')))
				)
			)
		);
	}

	/** Links to a check's files, in a word each: Picture · Film · Page · Data. */
	function fileLinks(k) {
		const pic = k.picture && runFile(k.picture);
		const film = k.film && runFile(k.film);
		if (film) film.hash = `t=${k.at || 0}`;
		const links = [];
		if (pic) links.push(h('a', { href: pic, text: 'Picture' }));
		if (film) links.push(h('a', { href: film, text: 'Film' }));
		const WORD = { png: 'Picture', jpg: 'Picture', mp4: film ? '' : 'Film', webm: film ? '' : 'Film', html: 'Page', json: 'Data', txt: 'Log', log: 'Log', vtt: '' };
		const said = new Set(links.map((a) => a.textContent));
		for (const f of k.files || []) {
			const u = runFile(f);
			const ext = f.split('.').pop().toLowerCase();
			const word = ext in WORD ? WORD[ext] : f.split('/').pop();
			if (u && word && !said.has(word)) {
				said.add(word);
				links.push(h('a', { href: u, text: word, title: f.split('/').pop() }));
			}
		}
		return links.length ? h('div', { class: 'links' }, links.flatMap((a, i) => (i ? [h('span', { 'aria-hidden': 'true', text: '·' }), a] : [a]))) : undefined;
	}

	/** A problem of the device: what it is, what it said, its picture and film, and the other devices it is on. */
	function problemRow(k, c, p, self, names, manyConfigurations) {
		const pic = k.picture && runFile(k.picture);
		const others = p ? [...new Set(p.places.map((at) => at.device))].filter((id) => id !== self) : [];
		const more = p ? Math.max(0, p.devices - 1 - others.length) : 0;
		return h(
			'li',
			{ class: 'check problem-row' },
			h('span', { class: `icon ${k.state}`, role: 'img', 'aria-label': CHECK_WORD[k.state] }),
			h('span', { class: 'name', text: k.name }),
			h('span', { class: 'time', text: typeof k.ms === 'number' ? (k.ms >= 60000 ? `${Math.round(k.ms / 60000)} min` : `${(k.ms / 1000).toFixed(1)} s`) : '' }),
			h(
				'div',
				{ class: 'detail' },
				manyConfigurations || p?.known ? h('div', { class: 'hint', text: [manyConfigurations ? c.label : '', p?.known ? `Known: ${p.known.reason} · until ${p.known.until}` : ''].filter(Boolean).join(' · ') }) : undefined,
				k.message ? message(k.message) : undefined,
				pic ? picture(pic, k.name) : undefined,
				fileLinks(k),
				others.length || more
					? h('div', { class: 'also' }, `Also on ${plural(others.length + more, 'other device')}: `, others.map((id, i) => [i ? ' ' : '', h('button', { class: 'device-chip', onclick: () => writeView({ device: id }) }, names.get(id) ?? id)]), more ? ` and ${more} more` : '')
					: undefined
			)
		);
	}

	/** What a check said, in one block: the first lines, and the rest a press away. */
	function message(text) {
		const LIMIT = 600;
		const block = h('p', { class: 'message', text: text.length > LIMIT ? `${text.slice(0, LIMIT).trimEnd()}…` : text });
		if (text.length <= LIMIT) return block;
		const more = h('button', { class: 'link-button', type: 'button', 'aria-expanded': 'false' }, 'Show all');
		more.addEventListener('click', () => {
			const all = more.getAttribute('aria-expanded') !== 'true';
			block.textContent = all ? text : `${text.slice(0, LIMIT).trimEnd()}…`;
			more.setAttribute('aria-expanded', String(all));
			more.textContent = all ? 'Show less' : 'Show all';
		});
		return [block, more];
	}

	/** A check's picture; one that is all one colour says so instead, for it looks like a broken page. */
	function picture(src, name) {
		const img = h('img', { src, alt: `Picture of ${name}`, loading: 'lazy' });
		const link = h('a', { href: src }, img);
		img.addEventListener('load', () => {
			if (!plain(img)) return;
			link.replaceWith(h('p', { class: 'hint empty-picture', text: 'The page was empty at that moment.' }));
		});
		return link;
	}
	/** Whether a picture is (nearly) all one colour, read from a small copy of it. */
	function plain(img) {
		try {
			const canvas = doc.createElement('canvas');
			canvas.width = 24;
			canvas.height = 24;
			const g = canvas.getContext('2d', { willReadFrequently: true });
			g.drawImage(img, 0, 0, 24, 24);
			const data = g.getImageData(0, 0, 24, 24).data;
			let min = 255;
			let max = 0;
			for (let i = 0; i < data.length; i += 4) {
				const v = (data[i] + data[i + 1] + data[i + 2]) / 3;
				min = Math.min(min, v);
				max = Math.max(max, v);
			}
			return max - min < 8;
		} catch {
			return false;
		}
	}

	function checkRow(k) {
		const pic = k.picture && runFile(k.picture);
		const extra = [];
		if (k.message) extra.push(message(k.message));
		if (k.notes?.length) extra.push(h('div', { text: k.notes.join(' · ') }));
		if (pic) extra.push(picture(pic, k.name));
		const links = fileLinks(k);
		if (links) extra.push(links);
		return h(
			'li',
			{ class: 'check' },
			h('span', { class: `icon ${k.state.replace(' ', '')}`, role: 'img', 'aria-label': CHECK_WORD[k.state] }),
			h('span', { class: 'name', text: k.name }),
			h('span', { class: 'time', text: typeof k.ms === 'number' ? (k.ms >= 60000 ? `${Math.round(k.ms / 60000)} min` : `${(k.ms / 1000).toFixed(1)} s`) : '' }),
			extra.length ? h('div', { class: 'detail' }, extra) : undefined
		);
	}
	function closeSheet() {
		if (sheet.hidden) return;
		sheet.hidden = true;
		scrim.hidden = true;
		doc.body.style.overflow = '';
		openId = undefined;
		sheetSig = '';
		// Back to the control that opened it, drawn anew since by its key.
		if (opener) focusKey(opener);
		opener = undefined;
	}
	doc.getElementById('sheet-close').addEventListener('click', () => writeView({ device: '', part: '', checks: '' }));
	scrim.addEventListener('click', () => writeView({ device: '', part: '', checks: '' }));
	doc.addEventListener('keydown', (e) => {
		if (e.key === 'Escape' && !sheet.hidden) writeView({ device: '', part: '', checks: '' });
		if (e.key === 'Tab' && !sheet.hidden) {
			const focusable = [...sheet.querySelectorAll('a[href], button:not([disabled]), select, input, summary')];
			if (!focusable.length) return;
			const [first, last] = [focusable[0], focusable[focusable.length - 1]];
			if (e.shiftKey && doc.activeElement === first) {
				last.focus();
				e.preventDefault();
			} else if (!e.shiftKey && doc.activeElement === last) {
				first.focus();
				e.preventDefault();
			}
		}
	});

	// ---- Light and dark --------------------------------------------------------------------------
	const root = doc.documentElement;
	const saved = (() => {
		try {
			return localStorage.getItem('theme');
		} catch {
			return null;
		}
	})();
	if (saved === 'light' || saved === 'dark') root.dataset.theme = saved;
	doc.getElementById('theme').addEventListener('click', () => {
		const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
		root.dataset.theme = dark ? 'light' : 'dark';
		try {
			localStorage.setItem('theme', root.dataset.theme);
		} catch {
			// a page without storage keeps the choice until it is closed
		}
	});

	window.addEventListener('hashchange', render);
	// The first look tries again by itself: after a few seconds, then each minute, until it can read what
	// is beside the page (a file R2 did not give once, a network not there yet).
	const first = (wait) =>
		load().then(render, () => {
			main.replaceChildren(h('p', { class: 'loading', role: 'alert', text: 'The results could not be loaded yet: the page tries again by itself.' }));
			setTimeout(() => first(60_000), wait);
		});
	first(5_000);
})();
