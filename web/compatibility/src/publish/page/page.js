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
	const svg = (path, cls) => {
		const s = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
		s.setAttribute('viewBox', '0 0 24 24');
		s.setAttribute('aria-hidden', 'true');
		if (cls) s.setAttribute('class', cls);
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
		page: 'M4 5h16v14H4zM4 9h16M8 13h8M8 16h5',
		check: 'M5 12.5l4.5 4.5L19 7.5',
		x: 'M7 7l10 10M17 7 7 17',
		clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7.5V12l3 2',
		dash: 'M7 12h10',
		spin: 'M12 3a9 9 0 1 1-9 9',
		down: 'M6 9l6 6 6-6',
		open: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
		download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
		older: 'M3 12a9 9 0 1 0 2.6-6.4L3 8M3 3v5h5M12 8v4l2.5 2.5',
		search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
		qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2'
	};
	/** A state as a small round sign, beside the word that says it. */
	const STATE_ICON = { passed: ICONS.check, failed: ICONS.x, broken: ICONS.x, running: ICONS.spin, waiting: ICONS.clock, 'not run': ICONS.dash, cancelled: ICONS.dash, skipped: ICONS.dash };
	const sign = (s) => h('span', { class: `si ${String(s).replace(' ', '')}`, 'aria-hidden': 'true' }, svg(STATE_ICON[s] ?? ICONS.dash));

	// The guards of every address taken from the files (guard.js).
	const guard = window.ReportGuard;
	const runFile = (path) => guard.runFile(path, state.base);
	const outside = guard.outside;

	// ---- The address ---------------------------------------------------------------------------
	const KEYS = ['q', 'state', 'device', 'part', 'checks', 'tab'];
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
					// no code then: the build shows none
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
	// `interrupted`: cut short by the job's stop; counted as not run, never passed nor failed.
	const CHECK_WORD = { passed: 'passed', failed: 'failed', known: 'known red', skipped: 'skipped', interrupted: 'interrupted', 'not run': 'not run' };
	/** The device list's order of states. */
	const RANK = { failed: 0, broken: 0, running: 1, waiting: 2, passed: 3, 'not run': 4, cancelled: 4, skipped: 4 };
	const FILTERS = [
		['', 'All'],
		['failed', 'Failed'],
		['running', 'Running'],
		['waiting', 'Waiting'],
		['passed', 'Passed'],
		['not-run', 'Not run'],
		['known', 'Known'],
		['exempt', 'Not counted']
	];

	// ---- The checks as they go, from GitHub's public API ----------------------------------------
	const progress = window.ReportProgress;
	const { CHIPS: FILTER, chipOf } = progress;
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
		// A run's jobs come a hundred a page: the web app's run, about 480 jobs, asks five.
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
		if (live.sha && live.sha !== sha) state.pushed = sha;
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
	// A device not run again (reused) has no job in this run: GitHub has nothing to say of it.
	const deviceIds = (r) => (r && r.sha === live.sha ? r.devices.filter((d) => !d.reused).map((d) => ({ id: d.id, label: d.short || d.label })) : []);
	/** What GitHub last said of the commit's checks. */
	// Before GitHub's first answer, every part of checks.json waits (its preview "Being built"), so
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
			const others = parts.some((p) => !p.summary && p.state === 'failed') || (devices && !older && r.totals.devices.failed + r.totals.devices.broken > 0);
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
		const running = rows.filter((k) => k === 'running').length;
		// The devices' count only from GitHub's word, not from the guess before it.
		const d = summary?.guess ? undefined : summary?.devices;
		// One bar, its parts by state, in the order they end in: passed, failed, not run, then what goes
		// (the waiting part the bar's own ground).
		const meter = j.total
			? h(
					'div',
					{ class: 'meter', role: 'img', 'aria-label': `${j.done} of ${j.total} done${running ? `, ${running} running` : ''}` },
					// Widths through the style object, which the page's CSP allows (a style attribute it would not).
					['passed', 'failed', 'not-run', 'running', 'waiting'].map((cls) => {
						const n = rows.filter((k) => k === cls).length;
						if (!n) return undefined;
						const bit = h('span', { class: cls });
						bit.style.flexGrow = String(n);
						return bit;
					})
				)
			: undefined;
		const said = live.why ? `${data ? `As it was at ${clock(data.at)}. ` : ''}${progress.WHY[live.why]} ${clock(live.due)}` : !data ? 'Asking GitHub…' : `Updated ${clock(data.at)}`;
		// The bar on the top bar's lower edge; the words small, in the row of the filters.
		return {
			meter,
			text: h(
				'p',
				{ class: 'progress-text', role: 'status' },
				j.total || !live.why ? h('span', { class: 'done' }, j.total ? `${j.done} of ${j.total} done` : 'No check has started yet', running ? ` · ${running} running` : '') : undefined,
				h('span', { class: live.why ? 'why' : 'when', text: said })
			)
		};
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
		if (!r && !parts.length) return { cls: 'running', title: 'Nothing has run yet' };
		// Ended early: the title says so, the run on GitHub beside it in the head.
		if (r && ended(r) && !countedDevices(sections)?.devices.some((d) => d.state === 'passed' || d.state === 'failed')) return { cls: 'failed', title: 'Ended without a report', run: true };
		if (r && ended(r)) return { cls: 'failed', title: failed ? `${failed} failed · ended early` : 'Ended early', run: true };
		if (r?.state === 'running' && !live.sha) return { cls: 'running', title: 'Still running', line: 'This run had not ended when it was last written.' };
		if (failed) return { cls: 'failed', title: `${failed} failed` };
		const notRun = standingOf(sections).notRun + parts.filter((p) => counted(p) && p.state === 'cancelled').length;
		if (notRun) return { cls: 'failed', title: `${notRun} not run` };
		// "All passed" only of something counted: with nothing at all, nothing has run yet.
		if (!parts.some(counted) && !countedDevices(sections)?.devices.length) return { cls: 'running', title: 'Nothing has run yet' };
		return { cls: 'passed', title: 'All passed' };
	}

	/** The run on GitHub, from the report. */
	const runUrl = () => (state.report?.run?.url ? outside(state.report.run.url, true) : undefined);
	/**
	 * The top bar beside the name: the pull request, the commit (a push seen while the page is open said
	 * so) and, quietly, when; on its lower edge, while the checks go, how far they are. How the whole stands
	 * is in the tab's title and icon, the chips, and the page's heading for screen readers.
	 */
	function topBar(v, pr, sha, time, meter) {
		const pushed = state.pushed && state.pushed === sha;
		doc.getElementById('where').replaceChildren(
			...[
				pr !== undefined ? h('span', { class: 'where-pr', text: `#${pr}` }) : undefined,
				sha ? h('code', { class: 'where-sha', text: sha.slice(0, 7) }) : undefined,
				typeof time === 'number' ? h('span', { class: 'where-time', text: ago(time) }) : undefined,
				pushed ? h('span', { class: 'new-commit', text: 'New commit' }) : undefined
			].filter(Boolean)
		);
		const bar = doc.getElementById('top-meter');
		bar.replaceChildren(...(meter ? [meter] : []));
		bar.hidden = !meter;
		return h('h1', { class: 'sr', id: 'verdict-title', text: `${v.title}${pr !== undefined ? ` · pull request #${pr}` : ''}` });
	}

	/** Each row the chips count, by its chip: the parts, a summing-up one only where it is the one that failed, and the devices that ran. */
	function rowStates(sections) {
		const dev = countedDevices(sections);
		const stateOf = dev ? deviceState(dev) : () => 'passed';
		return [...sections.flatMap((s) => s.parts.filter(counted).map((p) => FILTER[p.state] ?? 'failed')), ...(dev ? dev.devices.map((d) => chipOf(d, stateOf(d))) : [])];
	}

	/** How many parts and devices failed, as the chip "Failed" counts them. */
	function failedRows(r, sections) {
		return sections.flatMap((s) => s.parts).filter((p) => counted(p) && FILTER[p.state] === 'failed').length + standingOf(sections).failed;
	}
	/** How many of the counted devices failed or did not run. */
	function standingOf(sections) {
		const dev = countedDevices(sections);
		return progress.standing(dev?.devices ?? [], dev && deviceState(dev));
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
		const runLink = doc.getElementById('run-link');
		runLink.hidden = !runUrl();
		if (runUrl()) runLink.href = runUrl().href;
		renderRuns();
		doc.getElementById('loading')?.remove();

		const going = progressView(sections);
		const blocks = [topBar(v, pr, sha, time, going?.meter), v.line ? h('p', { class: 'state-line', role: 'status', text: v.line }) : undefined, ...notices()];
		if (sections.length) blocks.push(...checksView(sections, view, going?.text));
		// Nothing to show yet but why: GitHub not reached, its limit used up, nothing asked yet.
		else if (going) blocks.push(h('div', { class: 'empty' }, going.text));
		if (r?.notes?.length) blocks.push(h('footer', {}, h('ul', {}, r.notes.map((n) => h('li', { text: n })))));
		// Where the reader was in the devices' table and in the line of chips, kept over the redraw.
		const kept = ['.matrix-box', '.chips'].map((sel) => {
			const el = main.querySelector(sel);
			return el ? [sel, el.scrollTop, el.scrollLeft] : undefined;
		});
		// The page's own place too: WebKit lets it fall to the top while main is empty for a moment.
		const y = window.scrollY;
		main.replaceChildren(...blocks.filter(Boolean));
		if (window.scrollY !== y) window.scrollTo(0, y);
		for (const [sel, top, left] of kept.filter(Boolean)) {
			const el = main.querySelector(sel);
			if (el) Object.assign(el, { scrollTop: top, scrollLeft: left });
		}
		if (focused) focusKey(focused);
		// The chip just chosen in sight, where the line scrolls.
		if (focused?.startsWith('chip:')) main.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		// The side sheet drawn anew only when what it shows has changed: a poll leaves a reader where they are.
		const sig = view.device && r ? `device:${view.device}:${r.published ?? ''}:${view.checks ?? ''}:${liveDevices(r)?.get(view.device)?.state ?? ''}` : view.part ? `part:${view.part}:${JSON.stringify(sections.flatMap((s) => s.parts).find((p) => p.id === view.part) ?? null, (k, x) => (k === 'minutes' ? undefined : x))}` : '';
		if (sig && sig === sheetSig && !sheet.hidden) return;
		sheetSig = sig;
		if (view.device && r) openDevice(view.device);
		else if (view.part) openPart(view.part, sections);
		else closeSheet();
	}

	/** Gives the focus to the control of that key, the one in sight where the table and the cards both have it. */
	function focusKey(key, scroll = false) {
		const all = [...main.querySelectorAll(`[data-key="${CSS.escape(key)}"]`)];
		const el = all.find((x) => x.offsetParent !== null) ?? all[0];
		if (!el) return false;
		// Without scrolling: a redraw gives the focus back where the reader is, it does not take them to it.
		el.focus({ preventScroll: true });
		// Unless asked: after a sheet beside the page closes, its row (the page laid out anew) brought back into sight.
		if (scroll) el.scrollIntoView({ block: 'nearest' });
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

	/** What each step makes, by the step's id: the previews, the APKs, the landing page. */
	const BUILDS = {
		'web-preview': [
			{ name: 'Web app', icon: ICONS.globe, link: 'web', url: (l) => l?.live, line: 'Real sign-in', verb: 'Open' },
			{ name: 'Web demo', icon: ICONS.play, link: 'web', url: (l) => l?.demo, line: 'Made-up data', verb: 'Open' }
		],
		apks: [
			{ name: 'Android demo', icon: ICONS.android, link: 'android', url: (l) => l?.demo?.url, size: (l) => l?.demo?.size, line: 'Made-up data', verb: 'Download' },
			{ name: 'Android dev', icon: ICONS.android, link: 'android', url: (l) => l?.dev?.url, size: (l) => l?.dev?.size, line: 'Real sign-in', verb: 'Download' }
		],
		landing: [{ name: 'Landing page', icon: ICONS.page, link: 'landing', url: (l) => l?.url, line: 'The public site', verb: 'Open' }]
	};

	/**
	 * What a step makes, in the step: ready to open; built from an earlier commit than the one shown,
	 * still to be opened but marked so, with what its new build is doing; not there yet, being built or
	 * published; failed, with its job. A build never made and nothing going shows nothing.
	 */
	function buildsOf(part) {
		const list = BUILDS[part.id];
		if (!list) return undefined;
		const going = live.sha && !live.data?.ended;
		// The commit the page shows: the newest pushed, else the report's.
		const shownSha = state.head?.sha ?? state.report?.sha;
		const job = part.url && outside(part.url, true);
		const cards = list
			.map((t) => {
				const link = state.links[t.link];
				const url = t.url(link) && outside(t.url(link));
				const card = (cls, ...children) => h('div', { class: `build ${cls}`.trim() }, h('div', { class: 'build-in' }, h('span', { class: 'build-icon', 'aria-hidden': 'true' }, svg(t.icon)), ...children));
				if (url) {
					const older = typeof link.sha === 'string' && !!shownSha && link.sha !== shownSha;
					// The new build's state, where this one is older: going, failed, or done and not here yet.
					const next = !older
						? undefined
						: part.state === 'running' || part.state === 'waiting'
							? h('span', { class: 'running', text: 'New one being built' })
							: part.state === 'failed'
								? h('span', { class: 'failed' }, 'New build failed', job ? [' · ', h('a', { href: job, rel: 'noopener', text: 'See the job' })] : undefined)
								: part.state === 'passed' && going
									? h('span', { class: 'running', text: 'New one being published' })
									: undefined;
					const qr = state.qr[t.url(link)] ?? state.qr[url.href];
					const qrUrl = typeof qr === 'string' && /^qr\/[0-9a-f]{16}\.svg$/.test(qr) ? new URL(qr, new URL('./', location.href)) : undefined;
					const key = `qr:${t.name}`;
					const big = state.open.get(key) === true;
					return card(
						older ? 'older' : '',
						// The same card, older or not: the tag of the commit it was built from beside its name, what the new
						// build does as its small line; the new one in its place moves nothing.
						h(
							'span',
							{ class: 'build-main' },
							h('span', { class: 'build-name' }, t.name, older ? h('span', { class: 'tag older', title: `Built from ${link.sha}` }, svg(ICONS.older), `From ${link.sha.slice(0, 7)}`) : undefined),
							h('span', { class: 'build-line' }, next ?? h('span', { text: [t.line, size(t.size?.(link))].filter(Boolean).join(' · ') }))
						),
						h(
							'span',
							{ class: 'build-action' },
							qrUrl
								? h(
										'button',
										{ class: 'icon-button qr-toggle', type: 'button', 'data-key': key, 'aria-expanded': String(big), 'aria-label': `QR code: ${t.name} on a phone`, onclick: () => (state.open.set(key, !big), render()) },
										svg(ICONS.qr)
									)
								: undefined,
							h('a', { class: 'button', href: url, rel: 'noopener', 'data-key': `build:${t.name}`, 'aria-label': `${t.verb} ${t.name}${older ? `, from the earlier commit ${link.sha.slice(0, 7)}` : ''}` }, svg(t.verb === 'Download' ? ICONS.download : ICONS.open), t.verb)
						),
						qrUrl ? h('img', { class: 'qr', src: qrUrl, alt: `QR code: ${t.name} on a phone`, width: '72', height: '72', onerror: (e) => e.target.remove() }) : undefined,
						qrUrl && big ? h('img', { class: 'qr-big', src: qrUrl, alt: `QR code: ${t.name} on a phone`, width: '168', height: '168' }) : undefined
					);
				}
				if (part.state === 'failed')
					return card('failed', h('span', { class: 'build-main' }, h('span', { class: 'build-name', text: t.name }), h('span', { class: 'build-line' }, 'Build failed', job ? [' · ', h('a', { href: job, rel: 'noopener', text: 'See the job' })] : undefined)));
				// Built, its link not read yet (it is read again each round, while the checks go): the card stays, so
				// that cards do not come and go. Once everything has ended, a link that never came shows none.
				if (part.state === 'running' || part.state === 'waiting' || (part.state === 'passed' && live.sha && !live.data?.ended))
					return card(
						'building',
						h('span', { class: 'build-main' }, h('span', { class: 'build-name', text: t.name }), h('span', { class: 'build-line' }, part.state === 'waiting' ? 'Not started yet' : part.state === 'passed' ? 'Being published' : 'Being built'))
					);
				return undefined;
			})
			.filter(Boolean);
		return cards.length ? h('div', { class: 'builds', role: 'group', 'aria-label': `What ${part.label} makes` }, cards) : undefined;
	}

	/** `31MiB` as `31 MB`. */
	function size(text) {
		const m = typeof text === 'string' ? /^([\d.]+)\s*([KMG])i?B$/i.exec(text.trim()) : null;
		return m ? `${m[1]}\u00a0${m[2].toUpperCase()}B` : text;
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
					{ class: `banner${unfolded ? ' open' : ''}`, role: 'note' },
					h(
						'button',
						{ class: 'banner-toggle', type: 'button', 'data-key': key, 'aria-expanded': String(unfolded), onclick: toggle },
						h('b', { text: `${plural(names.length, `${what} screenshot`)} missing` }),
						h('span', { class: 'banner-names', text: names.slice(0, 3).join(', ') + (names.length > 3 ? ` and ${names.length - 3} more` : '') }),
						svg(ICONS.down)
					),
					url ? h('a', { class: 'button', href: url, rel: 'noopener', title: HOW }, 'Update Screenshots') : undefined,
					unfolded ? h('p', { class: 'banner-more', text: `Not yet in ${folder}: ${names.join(', ')}. ${HOW}` }) : undefined
				)
			);
		}
		return out;
	}

	// ---- Devices -------------------------------------------------------------------------------
	/** Every section of the checks: its parts as rows, the web app's with its devices; one search and state over all. */
	function checksView(sections, view, progressText) {
		const dev = countedDevices(sections);
		const stateOf = dev ? deviceState(dev) : () => 'passed';
		// What the chips count: each part and each device that ran once; a part that sums up the others only
		// where it is the one that failed; the known reds apart, never in "All"; a device checked by hand in none.
		const rows = rowStates(sections);
		const known = dev ? dev.devices.filter((d) => (d.counts?.known ?? 0) > 0).length : 0;
		const count = (key) => (key === 'known' ? known : rows.filter((k) => k === key).length);
		const search = h('input', { type: 'search', placeholder: 'Search checks and devices', 'aria-label': 'Search checks and devices', 'data-key': 'search', value: view.q || '' });
		search.addEventListener('input', debounce(() => writeView({ q: search.value }), 250));
		// The chips only where they choose something: with more than one state among the rows.
		const kinds = FILTERS.filter(([key]) => key && key !== 'known' && count(key)).length;
		const chips =
			kinds > 1 || view.state
				? h(
						'div',
						{ class: 'chips', role: 'group', 'aria-label': 'Show' },
						FILTERS.filter(([key]) => !key || count(key) || view.state === key).map(([key, word]) =>
							h('button', { class: 'chip', 'data-key': `chip:${key}`, 'aria-pressed': String((view.state || '') === key), onclick: () => writeView({ state: key }) }, word, h('span', { class: 'n', text: key ? count(key) : rows.length }))
						)
					)
				: undefined;
		// On a phone the search is a press away (the button beside the tabs), open while it holds words.
		const searching = !!view.q || state.open.get('search') === true;
		const searchButton = h(
			'button',
			{
				class: 'icon-button search-toggle',
				type: 'button',
				'data-key': 'search-toggle',
				'aria-expanded': String(searching),
				'aria-label': 'Search checks and devices',
				onclick: () => {
					state.open.set('search', !searching);
					render();
					if (!searching) focusKey('search');
				}
			},
			svg(ICONS.search)
		);
		const filtering = !!(view.q || view.state);
		// Of what the chosen chip counts; a device checked by hand is a row of its platform, counted by no chip.
		const found = dev ? deviceRows(dev, view) : { ran: [] };
		const shownCount = sections.reduce((n, s) => n + s.parts.filter((p) => counted(p) && shown(view, `${s.label} ${p.label}`, FILTER[p.state])).length, 0) + found.ran.length;
		const ofAll = view.state === 'known' ? known : rows.length;
		// The devices of the web app's section: a block of their own, beside the steps on a big screen, a tab
		// of their own below 1024.
		const withDevices = sections.find((s) => s.devices);
		const devicesCard = withDevices ? devicesView(withDevices, view, stateOf, filtering) : undefined;
		const tab = devicesCard && view.tab === 'devices' ? 'devices' : 'steps';
		doc.body.classList.toggle('wide', !!devicesCard);
		const failedSteps = sections.flatMap((s) => s.parts).filter((p) => counted(p) && FILTER[p.state] === 'failed').length;
		const failedDevices = dev ? dev.devices.filter((d) => chipOf(d, stateOf(d)) === 'failed').length : 0;
		const tabs = devicesCard
			? h(
					'div',
					{ class: 'tablist', role: 'tablist', 'aria-label': 'Steps or devices', onkeydown: tabKeys },
					[
						['steps', 'Steps', failedSteps],
						['devices', 'Devices', failedDevices]
					].map(([key, word, failed]) =>
						h(
							'button',
							{ class: 'tab', type: 'button', role: 'tab', id: `tab-${key}`, 'data-key': `tab:${key}`, 'aria-selected': String(tab === key), 'aria-controls': key === 'steps' ? 'steps' : 'devices', tabindex: tab === key ? '0' : '-1', onclick: () => showTab(key) },
							word,
							failed ? h('span', { class: 'n failed', 'aria-label': `${failed} failed`, text: failed }) : undefined
						)
					)
				)
			: undefined;
		const steps = h(
			'section',
			{ class: 'steps', id: 'steps', 'aria-labelledby': tabs ? 'tab-steps' : 'checks-title', role: tabs ? 'tabpanel' : undefined },
			h('h2', { id: 'checks-title', class: 'sr', text: 'Steps' }),
			[...sections].sort((a, b) => sectionRank(a, stateOf) - sectionRank(b, stateOf)).map((section) => sectionView(section, view, stateOf, filtering))
		);
		if (devicesCard && tabs) {
			devicesCard.classList.add('tabbed');
			devicesCard.setAttribute('role', 'tabpanel');
			devicesCard.setAttribute('aria-labelledby', 'tab-devices');
		}
		return [
			// One row on the page's grid: below 1024 the tabs (or, without devices, the steps' name), the checks'
			// progress, on a phone the search's button; the search over the steps' column, the chips over the devices'.
			h(
				'div',
				{ class: `toolbar${devicesCard ? ' two' : ''}${tabs ? '' : ' plain'}${searching ? ' searching' : ''}` },
				tabs ?? h('p', { class: 'tabs-title', 'aria-hidden': 'true', text: 'Steps' }),
				progressText,
				searchButton,
				h('label', { class: 'search' }, svg(ICONS.search), search),
				chips
			),
			// Said only while it says something: with a search or a state chosen.
			filtering ? h('p', { class: 'hint', role: 'status', text: `${shownCount} of ${ofAll} shown` }) : undefined,
			h('div', { class: `board${devicesCard ? ' two' : ''}`, 'data-tab': tab }, steps, devicesCard)
		];
	}
	/**
	 * Another tab: its panel from its top. The page keeps its place over a redraw, so from far down the other
	 * panel would start out of sight (or the page fall to wherever the shorter one ends): back to the tabs then.
	 */
	function showTab(key) {
		writeView({ tab: key === 'devices' ? 'devices' : '' });
		const bar = main.querySelector('.toolbar');
		if (bar && bar.getBoundingClientRect().top < 0) bar.scrollIntoView({ block: 'start' });
	}
	/** Left and right, Home and End between the tabs, as a tab list does. */
	function tabKeys(e) {
		const all = [...e.currentTarget.querySelectorAll('[role="tab"]')];
		const at = all.indexOf(doc.activeElement);
		if (at < 0) return;
		const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: all.length - 1 }[e.key];
		if (to === undefined) return;
		e.preventDefault();
		all[(to + all.length) % all.length].click();
		focusKey(all[(to + all.length) % all.length].dataset.key);
	}
	/**
	 * How many rows of each state, in a few words, by their chips (a device's by chipOf: a failure that fails
	 * nothing is "not counted"); cut short (cancelled) told apart from not run.
	 */
	function countWords(states, chips = states.map((s) => FILTER[s])) {
		const n = (f) => states.filter((s, i) => f(s, chips[i])).length;
		return [
			[(s, c) => c === 'failed', 'failed'],
			[(s, c) => c === 'running', 'running'],
			[(s, c) => c === 'waiting', 'waiting'],
			[(s, c) => c === 'passed', 'passed'],
			[(s, c) => c === 'not-run' && s === 'cancelled', 'cancelled'],
			[(s, c) => c === 'not-run' && s !== 'cancelled', 'not run'],
			[(s, c) => c === 'exempt', 'not counted']
		]
			.map(([f, word]) => n(f) && `${n(f)} ${word}`)
			.filter(Boolean)
			.join(' · ');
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
			.filter((p) => counted(p) && shown(view, `${section.label} ${p.label}`, FILTER[p.state]))
			// What most come for first: the steps that make something (previews, APKs), then the worst.
			.sort((a, b) => Number(!BUILDS[a.id]) - Number(!BUILDS[b.id]) || Number(!!a.summary) - Number(!!b.summary) || (RANK[a.state] ?? 5) - (RANK[b.state] ?? 5));
		// The devices are a block of their own (devicesView); here a row that leads to them.
		const devices = section.devices ? devicesRow(section, view, stateOf) : undefined;
		if (!parts.length && !devices) return undefined;
		// The heading counts the steps the section shows, each once: not the part that sums them up (unless it
		// alone failed), nor the devices' row, whose devices are counted in their own block.
		const all = section.parts.filter(counted).map((p) => p.state);
		const words = countWords(all);
		const signed = [...all, ...(devices ? [devices.state] : [])];
		const worst = signed.length ? signed.reduce((w, s) => ((RANK[s] ?? 5) < (RANK[w] ?? 5) ? s : w)) : 'waiting';
		// A section with something to look at is open; one all green is one line, until opened. Folded, it
		// still shows the steps that make something (previews, APKs), with what they made: those are what
		// most come for.
		const key = `section:${section.id}`;
		const unfolded = state.open.get(key) ?? (filtering || [...all, ...(devices ? [devices.state] : [])].some((s) => FILTER[s] !== 'passed' && s !== 'skipped'));
		const toggle = () => {
			state.open.set(key, !unfolded);
			render();
		};
		const ordered = parts.map((p) => ({ p, builds: buildsOf(p) }));
		// The devices' row before a part that sums the section up.
		const summing = parts.findIndex((p) => p.summary);
		if (devices) ordered.splice(summing < 0 ? ordered.length : summing, 0, { devices });
		const visible = unfolded ? ordered : ordered.filter((x) => x.builds);
		return h(
			'section',
			{ class: 'flow', 'aria-label': section.label },
			h(
				'button',
				{ class: 'flow-head', type: 'button', 'data-key': key, 'aria-expanded': String(unfolded), onclick: toggle },
				sign(worst),
				h('span', {}, h('span', { class: 'title', text: section.label }), h('span', { class: 'words', text: words })),
				svg(ICONS.down, 'chev')
			),
			visible.length ? h('ul', { class: 'flow-rows' }, visible.map((x) => (x.devices ? h('li', {}, x.devices.el) : h('li', {}, partRow(x.p), x.builds)))) : undefined
		);
	}
	/**
	 * The devices as one row of their section: how they stand, in a few words; it leads to their block
	 * (below 1024 their tab). Before the commit's own have started, the commit before's are not counted.
	 */
	function devicesRow(section, view, stateOf) {
		const ds = section.older ? [] : section.devices.devices;
		const states = ds.map(stateOf);
		const chips = ds.map((d) => chipOf(d, stateOf(d)));
		const n = (key) => chips.filter((c) => c === key).length;
		const s = section.older ? 'waiting' : n('running') ? 'running' : n('waiting') ? 'waiting' : n('failed') ? 'failed' : states.length && n('not-run') === states.length ? 'not run' : 'passed';
		const go = () => {
			writeView({ tab: 'devices' });
			const title = doc.getElementById('devices-title');
			title?.focus({ preventScroll: true });
			title?.closest('.devices-card')?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
		};
		const el = h(
			'button',
			{ class: 'row', type: 'button', 'data-key': 'devices-row', onclick: go },
			sign(s),
			h('span', { class: 'main' }, h('span', { class: 'title', text: 'Devices' })),
			h('span', { class: 'trail' }, h('span', { class: s === 'waiting' ? 'sr' : `word ${s.replace(' ', '')}`, text: STATE_WORD[s] })),
			svg(ICONS.down, 'chev')
		);
		return { state: s, el };
	}
	function devicesView(section, view, stateOf, filtering) {
		const r = section.devices;
		const body = devices(r, view);
		if (!body.length && !filtering) return undefined;
		const ds = section.older ? [] : r.devices;
		// A run that ended early says so here, where it was cut short.
		const words = [ended(r) ? 'Ended early' : '', countWords(ds.map(stateOf), ds.map((d) => chipOf(d, stateOf(d))))].filter(Boolean).join(' · ');
		// While the run goes, what only its report brings, said where it is missed.
		const going = r.state === 'running' && !ended(r) && !section.older;
		return h(
			'section',
			{ class: `devices-card${section.older ? ' older' : ''}`, id: 'devices', 'aria-labelledby': 'devices-title' },
			h(
				'div',
				{ class: 'devices-head' },
				// The commit before's devices, right after a push: shown as they were, quieter, with the commit's tag, and not counted.
				h('h2', { id: 'devices-title', tabindex: '-1', 'data-key': 'devices-title' }, 'Devices', section.older ? h('span', { class: 'tag older', title: `The devices of the commit before, ${section.older}: this commit's have not started yet` }, svg(ICONS.older), `From ${section.older.slice(0, 7)}`) : undefined),
				h('p', { class: 'hint', text: [words, going ? 'Problems, pictures and films come with the report, at the end.' : ''].filter(Boolean).join(' · ') })
			),
			h('div', { class: 'devices-body' }, body.length ? body : h('p', { class: 'devices-empty', role: 'status', text: 'No device matches.' }))
		);
	}

	/** A part of a section: its name, state and time; opened, what failed. */
	function partRow(p) {
		const failed = p.result?.failed;
		// The devices before their report, as GitHub says them: waiting until the web checks pass.
		const desc = p.id === 'devices' && p.state === 'waiting' ? 'Start once the web checks pass' : failed ? (p.result.tests !== undefined ? `${failed} of ${p.result.tests} ${p.id === 'devices' ? 'devices' : 'tests'} failed` : `${failed} failed`) : undefined;
		return h(
			'button',
			{ class: `row ${p.state.replace(' ', '')}`, type: 'button', 'data-key': `part:${p.id}`, onclick: () => writeView({ part: p.id }) },
			sign(p.state),
			h('span', { class: 'main' }, h('span', { class: 'title', text: p.label }), desc ? h('span', { class: 'desc', text: desc }) : undefined),
			h('span', { class: 'trail' }, h('span', { class: p.state === 'waiting' ? 'sr' : `word ${p.state.replace(' ', '')}`, text: STATE_WORD[p.state] }), p.minutes !== undefined ? ` · ${p.minutes} min` : ''),
			svg(ICONS.down, 'chev')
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
			// A run that ended early: what had not ended was cut short there.
			if (ended(r) && (d.state === 'running' || d.state === 'waiting')) return 'cancelled';
			return d.state;
		};
	}
	/** Whether a row (a device, a part) is shown with the search and the state chosen. */
	const shown = (view, words, stateKey) => (!view.state || stateKey === view.state) && (!view.q || words.toLowerCase().includes(view.q.toLowerCase()));

	/**
	 * The devices checked by hand elsewhere and in no run (`r.byHand`, with why), as rows of their
	 * platform's group: a readable name, the state "Checked by hand", empty cells.
	 */
	function byHandOf(r) {
		return (Array.isArray(r.byHand) ? r.byHand : [])
			.filter((d) => d && typeof d.id === 'string' && typeof d.label === 'string')
			.map((d) => ({ id: d.id, label: d.label, what: '', system: typeof d.system === 'string' && d.system ? d.system : 'Other', why: typeof d.why === 'string' ? d.why : '', byHand: true }));
	}

	/**
	 * The devices the search and the chip leave: those that ran ("Known", the devices with a known red),
	 * and, with no chip chosen, those checked by hand that the search finds.
	 */
	function deviceRows(r, view) {
		const stateOf = deviceState(r);
		const q = (view.q || '').toLowerCase();
		const finds = (d) => !q || `${d.label} ${d.what ?? ''} ${d.system} ${d.id}`.toLowerCase().includes(q);
		const ran = r.devices.filter((d) => finds(d) && (view.state === 'known' ? (d.counts?.known ?? 0) > 0 : !view.state || chipOf(d, stateOf(d)) === view.state));
		const byHand = view.state ? [] : byHandOf(r).filter(finds);
		return { ran, byHand, stateOf };
	}

	function devices(r, view) {
		const going = liveDevices(r);
		const { ran, byHand, stateOf } = deviceRows(r, view);
		const q = (view.q || '').toLowerCase();
		const wanted = view.state || '';
		if (!ran.length && !byHand.length) return [];
		const groups = new Map();
		const group = (name) => groups.get(name) ?? groups.set(name, { ran: [], byHand: [] }).get(name);
		for (const d of ran) group(d.system || 'Other').ran.push(d);
		for (const d of byHand) group(d.system).byHand.push(d);
		const worst = (ds) => (ds.length ? Math.min(...ds.map((d) => RANK[stateOf(d)] ?? 5)) : 6);
		const ordered = [...groups].sort((a, b) => worst(a[1].ran) - worst(b[1].ran) || platformRank(a[0]) - platformRank(b[0]) || a[0].localeCompare(b[0]));
		const areas = r.areas;
		const cellOf = (d, a) => {
			// Running or waiting again on GitHub while the report holds an earlier end: no earlier results as this run's.
			const again = (stateOf(d) === 'running' || stateOf(d) === 'waiting') && stateOf(d) !== d.state;
			const c = again ? undefined : d.areas?.[a.id];
			// No result yet, waiting or running alike: an empty, quiet field. The page does not know which area a
			// device is at, so nothing here looks at work; its State says "Running" once, in the row.
			if (!c) return stateOf(d) === 'running' || stateOf(d) === 'waiting' ? { cls: 'pending', text: '', label: `${STATE_WORD[stateOf(d)].toLowerCase()}, no result yet` } : { cls: 'none', text: '–', label: 'nothing to check here' };
			if (c[1]) return { cls: 'failed', text: String(c[1]), label: `${c[1]} failed` };
			// A check not run (or cut short) in an area is never a tick, whatever else there passed.
			if (c[2]) return { cls: 'notrun', text: '○', label: c[0] ? `${c[2]} not run, ${c[0]} passed` : `${c[2]} not run` };
			return { cls: 'passed', text: '✓', label: `${c[0]} passed` };
		};
		const stateText = (d) => {
			if (d.byHand) return h('span', { class: 'word by-hand', text: 'Checked by hand' });
			const s = stateOf(d);
			// GitHub's word while it has one (a device waiting again has no time yet), else the report's.
			const now = going?.get(d.id);
			const minutes = now ? now.minutes : d.minutes;
			// A device not run again: its files were the same as in an earlier run, whose results stand.
			const exempt = chipOf(d, s) === 'exempt' ? d.tags : [];
			// A failure that fails nothing (report only, quarantined): red as it is, with its tags, counted apart.
			// Going again on GitHub: the report's count of failures is an earlier run's, not said as this one's.
			const again = (s === 'running' || s === 'waiting') && s !== d.state;
			return h('span', { class: `word ${s.replace(' ', '')}` }, [STATE_WORD[s], d.counts?.failed && !again ? String(d.counts.failed) : '', d.reused ? 'earlier run' : minutes ? `${minutes} min` : ''].filter(Boolean).join(' · '), exempt.map((t) => h('span', { class: 'tag exempt', text: t })));
		};
		const sorted = (ds) => [...ds].sort((a, b) => (RANK[stateOf(a)] ?? 5) - (RANK[stateOf(b)] ?? 5) || a.label.localeCompare(b.label, 'en', { numeric: true }));
		const groupsShown = ordered.map(([platform, g]) => {
			const n = (s) => g.ran.filter((d) => chipOf(d, stateOf(d)) === s).length;
			const words = [
				n('failed') && `${n('failed')} failed`,
				n('running') && `${n('running')} running`,
				n('waiting') && `${n('waiting')} waiting`,
				n('passed') && `${n('passed')} passed`,
				n('not-run') && `${n('not-run')} not run`,
				n('exempt') && `${n('exempt')} not counted`,
				g.byHand.length && `${g.byHand.length} checked by hand`
			]
				.filter(Boolean)
				.join(' · ');
			// A group with something to look at is open; one all green is one line, until opened.
			const open = state.open.get(platform) ?? (!!(q || wanted) || g.ran.some((d) => chipOf(d, stateOf(d)) !== 'passed'));
			const toggle = () => {
				state.open.set(platform, !open);
				render();
			};
			const head = (tag) => h(tag, { class: 'group-toggle', type: 'button', 'data-key': `group:${platform}`, 'aria-expanded': String(open), onclick: toggle }, h('span', { class: 'group-name', text: platform }), h('span', { class: 'hint', text: words }), svg(ICONS.down, 'chev'));
			return { platform, rows: [...sorted(g.ran), ...g.byHand], open, head };
		});
		const lineOf = apart(r.devices);
		const nameCell = (d) => h('button', { class: 'row-button', 'data-key': `device:${d.id}`, title: d.what || undefined, onclick: () => writeView({ device: d.id }) }, h('span', { class: 'name', text: d.label }), lineOf(d) ? h('span', { class: 'what', text: lineOf(d) }) : undefined);
		// One table for every platform: the areas named once, at the top, in the same columns for all.
		const table = h(
			'div',
			{ class: 'matrix-box' },
			h(
				'table',
				{ class: 'matrix' },
				h('caption', { class: 'sr', text: 'Devices by platform and area. A number is how many checks failed; a dash, nothing to check there; an empty row, a device checked by hand.' }),
				h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: 'Device' }), areas.map((a) => h('th', { scope: 'col', text: a.label })), h('th', { scope: 'col', text: 'State' }))),
				groupsShown.map((g) =>
					h(
						'tbody',
						{ class: 'group' },
						h('tr', { class: 'group-row' }, h('th', { colspan: String(areas.length + 2), scope: 'rowgroup' }, g.head('button'))),
						g.open
							? g.rows.map((d) =>
									h(
										'tr',
										{ class: d.byHand ? 'by-hand-row' : undefined },
										h('th', { scope: 'row' }, nameCell(d)),
										areas.map((a) => {
											if (d.byHand) return h('td', {});
											const c = cellOf(d, a);
											return h('td', {}, h('span', { class: `cell ${c.cls}`, role: 'img', 'aria-label': `${a.label}: ${c.label}` }, c.text));
										}),
										h('td', { class: 'total' }, stateText(d))
									)
								)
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
					? g.rows.map((d) =>
							h(
								'button',
								{ class: `device-card${d.byHand ? ' by-hand-row' : ''}`, 'data-key': `device:${d.id}`, onclick: () => writeView({ device: d.id }) },
								h('span', { class: 'name', text: d.label }),
								stateText(d),
								lineOf(d) ? h('span', { class: 'what', text: lineOf(d) }) : undefined,
								d.byHand ? undefined : h('span', { class: 'bar', 'aria-hidden': 'true' }, areas.map((a) => h('span', { class: cellOf(d, a).cls, title: a.label })))
							)
						)
					: []
			])
		);
		return [table, cards, h('div', { class: 'legend' }, h('span', {}, h('i', { class: 'cell passed' }), 'passed'), h('span', {}, h('i', { class: 'cell failed' }), 'failed, with how many'), h('span', {}, h('i', { class: 'cell notrun' }), 'not run'), h('span', {}, h('i', { class: 'cell pending' }), 'no result yet'), h('span', {}, '– nothing to check there'))];
	}

	/**
	 * The line under a device's name: what tells it apart at a glance (brief); where rows share their name,
	 * what differs between them, from what each is set to; where two such lines are still the same, what
	 * differs in their ids too.
	 */
	function apart(devices) {
		const byName = Map.groupBy(devices, (d) => d.label);
		const parts = (x) => (x.what ? x.what.split(', ') : []);
		const ids = (x) => x.id.split('-').filter((t) => !/^part\d+$/.test(t));
		const among = (same, f) => (x) => same.every((o) => f(o).includes(x));
		const settings = (d, same) => [d.what ? parts(d)[0] : '', ...parts(d).filter((x) => !among(same, parts)(x))].filter(Boolean).filter((x, i, all) => all.indexOf(x) === i).join(' · ');
		return (d) => {
			const same = byName.get(d.label) ?? [];
			if (same.length < 2) return d.what ? brief(d.what) : '';
			const line = settings(d, same);
			// The rows whose line from their settings is this one's too: what differs in their ids says the rest.
			const alike = same.filter((o) => settings(o, same) === line);
			if (alike.length < 2) return line;
			return [line, ...ids(d).filter((x) => !among(alike, ids)(x))].filter(Boolean).join(' · ');
		};
	}
	/** Of what a device is set to, what tells it apart at a glance: the device, its text size, its theme, its side. */
	function brief(what) {
		const [first, ...rest] = what.split(', ');
		return [first, ...rest.filter((x) => /^text \d+%$|^(light|dark|landscape|closed|open)$/.test(x))].join(' · ');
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
		// The control outside the sheet it was last opened from (going on to another device inside it keeps that one).
		// (A redraw of the same entry keeps it, wherever the focus is then.) The control pressed wins: Safari
		// focuses no button on a click, and the focus left in the search would bring a phone's keyboard back.
		if ((sheet.hidden || openId !== id) && !sheet.contains(doc.activeElement)) opener = pressed ?? doc.activeElement?.dataset?.key ?? (id.startsWith('part:') ? id : `device:${id}`);
		pressed = undefined;
		fresh = sheet.hidden || openId !== id;
		openId = id;
		doc.getElementById('sheet-title').textContent = title;
		const opening = sheet.hidden;
		sheet.hidden = false;
		placeSheet();
		// Beside the page, the page narrower now: the row just opened brought back into sight.
		// The one of its controls in sight: the table's or the strips', whichever the narrower page shows.
		if (opening && docks.matches)
			requestAnimationFrame(() => [...main.querySelectorAll(`[data-key="${CSS.escape(id.startsWith('part:') ? id : `device:${id}`)}"]`)].find((x) => x.getClientRects().length)?.scrollIntoView({ block: 'center' }));
	}
	/** The page's control last pressed (by pointer or key), before what it does runs: the sheet's opener. */
	let pressed;
	main.addEventListener(
		'click',
		(e) => {
			pressed = e.target.closest?.('[data-key]')?.dataset.key;
			// Only for what this press opens (drawn at once, in the press's own handlers).
			setTimeout(() => (pressed = undefined));
		},
		true
	);
	/** Everything beside the sheet, out of reach while the sheet lies over the page (Safari's Tab passes the guard below). */
	const behind = () => [main, doc.querySelector('.top'), doc.querySelector('.skip')].filter(Boolean);
	const reach = (open) => behind().forEach((el) => (el.inert = !open));
	/** From 1920 a column of its own beside the page, which stays to be used; below, over it. Chosen again when the window crosses 1920. */
	const docks = matchMedia('(min-width: 1920px)');
	function placeSheet() {
		if (sheet.hidden) return;
		const docked = docks.matches;
		reach(docked);
		doc.body.classList.toggle('docked', docked);
		sheet.setAttribute('aria-modal', String(!docked));
		scrim.hidden = docked;
		doc.body.style.overflow = docked ? '' : 'hidden';
		if (!docked && !sheet.contains(doc.activeElement)) doc.getElementById('sheet-close').focus();
	}
	docks.addEventListener('change', placeSheet);
	/** Whether the sheet has just opened (or shows another entry): only then does Close take the focus beside the page. */
	let fresh = false;
	/** Fills the sheet, where the reader was in it kept. */
	function fillSheet(body, children) {
		const top = body.scrollTop;
		body.replaceChildren(...children.flat(Infinity).filter(Boolean));
		body.scrollTop = top;
		// Over the page the focus belongs in it; beside the page only when it has just opened: a reader typing in the search keeps it.
		if (!sheet.contains(doc.activeElement) && (fresh || !docks.matches)) doc.getElementById('sheet-close').focus();
		fresh = false;
	}
	async function openDevice(id) {
		const r = state.report;
		const d = r.devices.find((x) => x.id === id);
		const body = doc.getElementById('sheet-body');
		// A device checked by hand elsewhere, in no run: why.
		const byHand = d ? undefined : byHandOf(r).find((x) => x.id === id);
		if (byHand) {
			showSheet(id, byHand.label);
			fillSheet(body, [h('div', { class: 'sheet-intro' }, h('p', { class: 'hint', text: 'Checked by hand' })), h('p', { text: byHand.why || 'Checked by hand, in no run.' })]);
			return;
		}
		if (!d) return;
		showSheet(id, d.label);
		const job = d.job && outside(d.job, true);
		// Not run again: its files were the same as in an earlier run, whose results stand; that run's page.
		const earlier = d.reused && /^\d+$/.test(String(d.reused.run)) && /^\d+$/.test(String(d.reused.attempt)) ? new URL(`../../runs/${d.reused.run}/${d.reused.attempt}/index.html#device=${encodeURIComponent(d.id)}`, state.here) : undefined;
		const head = h(
			'div',
			{ class: 'sheet-intro' },
			h('p', { class: 'hint' }, [d.what, STATE_WORD[d.state], d.why, d.minutes ? `${d.minutes} min` : '', ...d.tags, d.id].filter(Boolean).join(' · ')),
			earlier ? h('p', {}, 'Not run again: its files were the same as in an earlier run, whose results stand. ', h('a', { href: earlier, text: 'That run’s checks' })) : undefined,
			d.unread ? h('p', { class: 'note warn', text: `Its results could not be read when this report was made: it shows as its job ${d.reused ? 'there ' : ''}ended.` }) : undefined,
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
		const notRun = detail.configurations.reduce((n, c) => n + c.checks.filter((k) => k.state === 'not run' || k.state === 'interrupted').length, 0);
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
			problems.length || d.unread ? problems : h('p', { class: 'hint', text: d.state === 'running' ? 'Nothing failed so far.' : 'Nothing failed here.' }),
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
		doc.body.classList.remove('docked');
		openId = undefined;
		sheetSig = '';
		reach(true);
		// Back to the control that opened it, drawn anew since by its key, and in sight.
		if (opener) focusKey(opener, true);
		opener = undefined;
	}
	doc.getElementById('sheet-close').addEventListener('click', () => writeView({ device: '', part: '', checks: '' }));
	scrim.addEventListener('click', () => writeView({ device: '', part: '', checks: '' }));
	doc.addEventListener('keydown', (e) => {
		if (e.key === 'Escape' && !sheet.hidden) writeView({ device: '', part: '', checks: '' });
		if (e.key === 'Tab' && !sheet.hidden && !doc.body.classList.contains('docked')) {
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
