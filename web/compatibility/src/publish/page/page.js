// A pull request's checks page: no framework, nothing from elsewhere but GitHub's public API. It reads
// the run's report.json (src/publish/page/model.ts) and, when a device is opened, that device's own
// file; while the checks go, it asks GitHub for the commit's check runs (progress.js). Everything it
// shows from the files and from GitHub is put on screen as text; links go only to the run's own files,
// to GitHub, or to the previews named in links/*.json (https only, guard.js). What is chosen (search,
// state, device) lives in the address after #, so that a view can be sent to someone.
'use strict';

(() => {
	const doc = document;
	const main = doc.getElementById('main');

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
	const KEYS = ['q', 'state', 'device', 'checks'];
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
	const state = { base: new URL('./', location.href), report: undefined, runs: [], links: {}, head: undefined, qr: {}, details: new Map(), timer: 0, open: new Map() };

	async function json(url) {
		const answer = await fetch(url, { cache: 'no-store' });
		if (!answer.ok) throw Error(`${answer.status}`);
		return answer.json();
	}
	const quietly = (url) => json(url).catch(() => undefined);

	async function load() {
		// The pull request's page holds latest.json, naming the newest run's folder; a run's own page does not.
		const here = new URL('./', location.href);
		const latest = await quietly(new URL('latest.json', here));
		const runs = await quietly(new URL('runs.json', here));
		state.runs = Array.isArray(runs?.runs) ? runs.runs.filter((r) => guard.runFolder(r.folder)) : [];
		const wanted = new URLSearchParams(location.search).get('run');
		const chosen = state.runs.find((r) => `${r.run}/${r.attempt}` === wanted);
		const folder = chosen?.folder ?? latest?.folder;
		// Only a run of this bucket: never another host, nor another pull request's folder.
		if (folder !== undefined && !guard.runFolder(folder)) throw Error('not a run folder');
		state.base = folder ? new URL(folder, here) : here;
		const report = folder || !latest ? await (folder ? json : quietly)(new URL('report.json', state.base)) : undefined;
		if (report !== undefined && report?.version !== 1) throw Error('unknown version');
		state.report = report;
		// The pull request's newest commit, written as soon as it is pushed (pr-page.yml).
		const head = await quietly(new URL('links/head.json', here));
		state.head = head && /^[0-9a-f]{40}$/.test(head.sha ?? '') ? head : undefined;
		const links = {};
		for (const name of ['web', 'android', 'landing', 'android-screenshots', 'web-screenshots']) {
			const found = await quietly(new URL(`links/${name}.json`, here));
			if (!found) continue;
			// A notice is of its own commit only; the previews and APKs of an earlier one are still the
			// newest there are (a commit of the screenshot bot builds none), so they stay, with their commit.
			const same = !found.sha || !report?.sha || found.sha === report.sha;
			if (same || !name.endsWith('-screenshots')) links[name] = { ...found, older: !same };
		}
		state.links = links;
		// The QR codes of the previews' addresses, made when the page was written (src/publish/page/qr.ts).
		const qr = await quietly(new URL('qr.json', here));
		state.qr = qr && typeof qr === 'object' ? qr : {};
		if (!report && !Object.keys(links).length && !state.head) throw Error('nothing yet');
		clearTimeout(state.timer);
		if (report?.state === 'running' && !ended(report)) state.timer = setTimeout(() => load().then(render, () => undefined), 120_000);
		watch();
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
	const ended = (r) => r.state === 'running' && !!r.started && Date.now() - r.started > 24 * 3600_000;
	const STATE_WORD = { passed: 'Passed', failed: 'Failed', broken: 'Stopped', running: 'Running', waiting: 'Waiting', 'not run': 'Not run', cancelled: 'Cancelled', skipped: 'Skipped' };
	const PSTATE = { new: 'New', again: 'Seen before', flaky: 'Flaky', known: 'Known' };
	const CHECK_WORD = { passed: 'passed', failed: 'failed', known: 'known red', skipped: 'skipped', unchosen: 'not in the small set', 'not run': 'not run' };
	/** The device list's order of states, and the filter each belongs to. */
	const RANK = { failed: 0, broken: 0, running: 1, waiting: 2, passed: 3, 'not run': 4, cancelled: 4 };
	const FILTER = { failed: 'failed', broken: 'failed', running: 'running', waiting: 'waiting', passed: 'passed', 'not run': 'not-run', cancelled: 'not-run' };
	const FILTERS = [
		['', 'All'],
		['failed', 'Failed'],
		['running', 'Running'],
		['waiting', 'Waiting'],
		['passed', 'Passed'],
		['not-run', 'Not run']
	];
	/** The problems that are the run's to fix: not the known reds, nor the devices on which nothing ran. */
	const open = (r) => r.problems.filter((p) => p.state !== 'known' && p.state !== 'not run').length + r.moreProblems;

	// ---- The checks as they go, from GitHub's public API ----------------------------------------
	const progress = window.ReportProgress;
	const live = { sha: undefined, repo: undefined, data: undefined, why: undefined, timer: 0, due: 0, done: false };

	/** The commit whose checks are going: the newest pushed, while its report is not there or not done. */
	function liveSha() {
		const r = state.report;
		const sha = state.head?.sha ?? r?.sha;
		if (!sha) return undefined;
		if (r && r.sha === sha && (r.state !== 'running' || ended(r))) return undefined;
		return sha;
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
			return saved && typeof saved.at === 'number' && Array.isArray(saved.runs) ? saved : undefined;
		} catch {
			return undefined;
		}
	}
	async function poll() {
		clearTimeout(live.timer);
		if (doc.visibilityState !== 'visible') return; // asked again when the tab is in sight
		const { sha, repo } = live;
		let asked = 0;
		let limit = {};
		let outcome = 'answered';
		try {
			const runs = [];
			// Every check run of the commit, of every workflow: one request for each hundred.
			for (let page = 1; page <= 5; page++) {
				asked++;
				let answer;
				try {
					answer = await fetch(`https://api.github.com/repos/${repo}/commits/${sha}/check-runs?per_page=100&page=${page}`, {
						cache: 'no-store',
						headers: { accept: 'application/vnd.github+json' },
						referrerPolicy: 'no-referrer',
						credentials: 'omit'
					});
				} catch (error) {
					outcome = 'unreachable';
					throw error;
				}
				limit = { remaining: Number(answer.headers.get('x-ratelimit-remaining')), reset: Number(answer.headers.get('x-ratelimit-reset')) * 1000 };
				if (!answer.ok) {
					outcome = (answer.status === 403 || answer.status === 429) && limit.remaining === 0 ? 'limited' : 'refused';
					throw Error(`GitHub answered ${answer.status}`);
				}
				const body = await answer.json();
				const list = Array.isArray(body.check_runs) ? body.check_runs : [];
				runs.push(...list.map(({ id, name, status, conclusion, html_url, started_at, completed_at }) => ({ id, name, status, conclusion, html_url, started_at, completed_at })));
				if (list.length < 100) break;
			}
			const before = live.data;
			live.data = { runs, at: Date.now() };
			try {
				sessionStorage.setItem(memoryKey(sha), JSON.stringify(live.data));
			} catch {
				// too much to keep: the next answer comes all the same
			}
			// Done once every check run has ended and no new one came since the last answer.
			const summary = progress.summarize(runs);
			if (summary.done && before?.runs?.length === runs.length) {
				live.done = true;
				setTimeout(() => load().then(render, () => undefined), 30_000);
			}
		} catch {
			if (outcome === 'answered') outcome = 'refused';
		}
		const next = progress.afterAsk({ outcome, ...limit, perPoll: Math.max(asked, 1), now: Date.now() });
		live.why = next.why;
		const wait = next.wait;
		live.due = Date.now() + wait;
		if (!live.done) live.timer = setTimeout(poll, wait);
		render();
	}
	// Asked again when the tab comes into sight, or the network comes back, and the wait is over.
	const again = () => {
		if (doc.visibilityState === 'visible' && live.sha && !live.done && Date.now() >= live.due) poll();
	};
	doc.addEventListener('visibilitychange', again);
	window.addEventListener('online', again);
	/** The devices' states as GitHub last said them, for the report of the commit whose checks go. */
	function liveDevices(r) {
		if (!live.data || !r || r.sha !== live.sha) return undefined;
		const summary = progress.summarize(live.data.runs, r.devices.map((d) => ({ id: d.id, label: d.short || d.label })));
		return new Map(summary.devices.list.map((d) => [d.id, d]));
	}

	/** The checks of the newest commit as GitHub last said them. */
	function progressView() {
		const sha = live.sha;
		if (!sha) return undefined;
		const r = state.report;
		const data = live.data;
		const summary = data ? progress.summarize(data.runs, r?.sha === sha ? r.devices.map((d) => ({ id: d.id, label: d.short || d.label })) : []) : undefined;
		const sections = new Map();
		for (const p of summary?.parts ?? []) sections.set(p.section, [...(sections.get(p.section) ?? []), p]);
		const d = summary?.devices;
		const row = (p) => {
			const url = p.url && outside(p.url, true);
			return h(
				'li',
				{ class: `part ${p.state}` },
				h('span', { class: 'part-dot', 'aria-hidden': 'true' }),
				url ? h('a', { href: url, rel: 'noopener', text: p.label }) : h('span', { text: p.label }),
				h('span', { class: 'part-state', text: [STATE_WORD[p.state], p.minutes !== undefined ? `${p.minutes} min` : ''].filter(Boolean).join(' · ') })
			);
		};
		const bar = d?.total
			? [
					h('div', { class: 'progress-head' }, h('b', { text: `${d.done} of ${plural(d.total, 'device')} done` }), h('span', { class: 'hint', text: [d.passed && `${d.passed} passed`, d.failed && `${d.failed} failed`, d.running && `${d.running} running`, d.waiting && `${d.waiting} waiting`].filter(Boolean).join(' · ') })),
					h(
						'div',
						{ class: 'progress-bar', role: 'img', 'aria-label': `${d.done} of ${d.total} devices done` },
						// Widths through the style object, which the page's CSP allows (a style attribute it would not).
						['failed', 'passed', 'running', 'waiting'].map((s) => {
							if (!d[s]) return undefined;
							const bit = h('span', { class: s });
							bit.style.flexGrow = String(d[s]);
							return bit;
						})
					)
				]
			: undefined;
		const said = live.why ? `${data ? `As it was at ${clock(data.at)}. ` : ''}${progress.WHY[live.why]} ${clock(live.due)}` : !data ? 'Asking GitHub…' : `Last updated at ${clock(data.at)}`;
		return h(
			'section',
			{ class: 'progress', 'aria-labelledby': 'progress-title' },
			h('h2', { id: 'progress-title', class: 'sr', text: 'The checks as they go' }),
			h('p', { class: 'hint updated', role: 'status', text: said }),
			!data ? undefined : !sections.size ? h('p', { class: 'hint', text: 'No check has started yet.' }) : undefined,
			[...sections].map(([name, parts]) => h('div', { class: 'part-section' }, h('h3', { text: name }), h('ul', { class: 'parts' }, parts.map(row)), name === 'Web app' ? bar : undefined)),
			sections.has('Web app') && !d?.total && sections.get('Web app').some((p) => p.id === 'web-checks') ? h('p', { class: 'hint', text: 'The devices are chosen once the web checks pass.' }) : undefined,
			sections.has('Web app') ? h('p', { class: 'hint', text: 'Problems, pictures and films of the devices come with the report, at the end.' }) : undefined
		);
	}

	// ---- Page ----------------------------------------------------------------------------------
	function verdictOf(r) {
		// While a commit's checks go, they are the headline; its time is the box's "Last updated".
		if (live.sha) return { cls: 'is-running', title: 'Checks running', line: r && r.sha === live.sha ? knownLine(r) : '', live: true };
		if (!r) return { cls: 'is-running', title: 'No device run yet', line: 'Only the previews are ready' };
		const d = r.totals.devices;
		const line = knownLine(r);
		// A run cancelled, or whose report job did not run, never says it ended.
		if (ended(r)) return { cls: 'is-failed', title: 'Ended without a report', line: 'Cancelled or stopped: see the run on GitHub' };
		if (r.state === 'running') return { cls: 'is-running', title: 'Still running', line };
		const bad = d.failed + d.broken;
		if (!bad && !d['not run'] && !d.cancelled) return { cls: 'is-passed', title: 'All passed', line };
		if (!open(r)) return { cls: 'is-failed', title: `${plural(d['not run'] + d.cancelled + d.broken, 'device')} did not run`, line };
		// The devices are counted in the tiles below.
		return { cls: 'is-failed', title: plural(open(r), 'problem'), line };
	}

	/** What the line under the headline says of a report: its known reds and how many checks ran. */
	function knownLine(r) {
		const known = r.problems.filter((p) => p.state === 'known').length;
		const c = r.totals.checks;
		return [known ? `${known} known` : '', `${(c.passed + c.failed + c.known).toLocaleString('en')} checks`].filter(Boolean).join(' · ');
	}

	function render() {
		const r = state.report;
		const view = readView();
		const focused = doc.activeElement && main.contains(doc.activeElement) ? doc.activeElement.getAttribute('aria-label') : null;
		const v = verdictOf(r);
		doc.title = `${v.title} · MyBicocca checks`;
		const pr = r?.pr ?? state.head?.pr;
		const sha = live.sha ?? r?.sha ?? state.head?.sha;
		doc.getElementById('where').textContent = [pr !== undefined ? `Pull request #${pr}` : r?.selection === 'all' ? 'Full set' : 'Run', sha ? sha.slice(0, 7) : ''].filter(Boolean).join(' · ');
		const runLink = doc.getElementById('run-link');
		const runUrl = r?.run?.url && outside(r.run.url, true);
		runLink.hidden = !runUrl;
		if (runUrl) runLink.href = runUrl.href;
		renderRuns();
		doc.getElementById('loading')?.remove();

		const sections = [verdictBlock(v), previews(), ...notices(), progressView()];
		if (r) {
			// A newer commit's checks go above: what follows is the commit before's.
			if (live.sha && r.sha !== live.sha) sections.push(h('p', { class: 'note', text: `Below: the result of the commit before, ${r.sha.slice(0, 7)}.` }));
			sections.push(devices(r, view));
			if (r.notes?.length) sections.push(h('footer', {}, h('ul', {}, r.notes.map((n) => h('li', { text: n })))));
		}
		main.replaceChildren(...sections.filter(Boolean));
		if (focused) {
			const again = [...main.querySelectorAll('[aria-label]')].find((el) => el.getAttribute('aria-label') === focused);
			if (again) {
				again.focus();
				if (again.type === 'search') again.setSelectionRange(again.value.length, again.value.length);
			}
		}
		if (view.device && r) openDevice(view.device);
		else closeSheet(true);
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

	function verdictBlock(v) {
		const r = state.report;
		const time = v.live ? undefined : r?.published ?? r?.started ?? state.head?.at;
		return h(
			'section',
			{ class: `verdict ${v.cls}`, 'aria-labelledby': 'verdict-title' },
			h('h1', { id: 'verdict-title' }, h('span', { class: 'state-dot', 'aria-hidden': 'true' }), v.title),
			h('p', { class: 'sub' }, [v.line, time ? ago(time) : ''].filter(Boolean).join(' · '))
		);
	}

	/** The previews of the pull request: a tile each, ready, being built, failed, or not shown when not built at all. */
	function previews() {
		const parts = live.data ? new Map(progress.summarize(live.data.runs).parts.map((p) => [p.id, p])) : new Map();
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
					const code = typeof qr === 'string' && /^qr\/[0-9a-f]{16}\.svg$/.test(qr) ? h('img', { class: 'qr', src: new URL(qr, new URL('./', location.href)), alt: `QR code: ${t.name} on a phone`, width: '76', height: '76' }) : undefined;
					// The code's place is kept when there is none, so that a tile keeps its size.
					return h('a', { class: 'tile', href: url, rel: 'noopener' }, h('span', { class: 'tile-icon' }, svg(t.icon)), h('span', { class: 'tile-words' }, h('b', { text: t.name }), h('span', { text: t.line + commit(t.link) })), code ?? h('span', { class: 'qr none', 'aria-hidden': 'true' }));
				}
				if (!part) return undefined;
				if (part.state === 'failed') {
					const job = part.url && outside(part.url, true);
					return h('div', { class: 'tile failed' }, h('span', { class: 'tile-icon' }, svg(t.icon)), h('span', { class: 'tile-words' }, h('b', { text: t.name }), job ? h('a', { href: job, rel: 'noopener', text: 'Failed: see the job' }) : h('span', { text: 'Failed' })));
				}
				if (part.state === 'running' || part.state === 'waiting') return h('div', { class: 'tile building', 'aria-disabled': 'true' }, h('span', { class: 'tile-icon' }, svg(t.icon)), h('span', { class: 'tile-words' }, h('b', { text: t.name }), h('span', { text: 'Being built' })));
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
			'android-screenshots': ['Android screenshots missing', 'android/tools/screenshots/'],
			'web-screenshots': ['Web screenshots missing', 'web/apps/consumer/tools/screenshots/']
		};
		const out = [];
		for (const [name, [title, folder]] of Object.entries(KINDS)) {
			const missing = state.links[name]?.missing;
			if (!Array.isArray(missing) || !missing.length) continue;
			const url = repo && outside(`https://github.com/${repo}/actions/workflows/screenshots.yml`, true);
			out.push(
				h(
					'div',
					{ class: 'note warn notice', role: 'note' },
					h('b', { text: `${title}: ${missing.length}` }),
					h('p', {}, `Not yet in ${folder}: `, missing.slice(0, 8).map(String).join(', '), missing.length > 8 ? ` and ${missing.length - 8} more` : '', '. Update Screenshots takes them once the pull request is out of draft, or now if you run it on this branch.'),
					url ? h('a', { class: 'button', href: url, rel: 'noopener' }, 'Update Screenshots') : undefined
				)
			);
		}
		return out;
	}

	// ---- Devices -------------------------------------------------------------------------------
	/** The platforms in the order they are listed, when their worst state is the same. */
	const PLATFORMS = ['Windows', 'macOS', 'Linux', 'iPhone', 'iPad', 'Android phones', 'Android tablets', 'Android foldables'];
	const platformRank = (p) => (PLATFORMS.includes(p) ? PLATFORMS.indexOf(p) : PLATFORMS.length);

	function devices(r, view) {
		const going = liveDevices(r);
		const stateOf = (d) => (r.state === 'running' && going?.get(d.id) ? going.get(d.id).state : d.state);
		const q = (view.q || '').toLowerCase();
		const wanted = view.state || '';
		const list = r.devices.filter((d) => (!wanted || FILTER[stateOf(d)] === wanted) && (!q || `${d.label} ${d.what} ${d.system} ${d.id}`.toLowerCase().includes(q)));
		const groups = new Map();
		for (const d of list) groups.set(d.system || 'Other', [...(groups.get(d.system || 'Other') ?? []), d]);
		const worst = (ds) => Math.min(...ds.map((d) => RANK[stateOf(d)] ?? 5));
		const ordered = [...groups].sort((a, b) => worst(a[1]) - worst(b[1]) || platformRank(a[0]) - platformRank(b[0]) || a[0].localeCompare(b[0]));
		const search = h('input', { type: 'search', placeholder: 'Search devices', 'aria-label': 'Search devices', value: view.q || '' });
		search.addEventListener('input', debounce(() => writeView({ q: search.value }), 250));
		const present = new Set(r.devices.map((d) => FILTER[stateOf(d)]));
		const filters = h(
			'div',
			{ class: 'filters' },
			h('label', { class: 'search' }, search),
			h(
				'div',
				{ class: 'chips', role: 'group', 'aria-label': 'Show devices' },
				FILTERS.filter(([key]) => !key || present.has(key)).map(([key, word]) => h('button', { class: 'chip', 'aria-pressed': String(wanted === key), onclick: () => writeView({ state: key }) }, word, h('span', { class: 'n', text: key ? r.devices.filter((d) => FILTER[stateOf(d)] === key).length : r.devices.length })))
			)
		);
		const areas = r.areas;
		const cellOf = (d, a) => {
			const c = d.areas[a.id];
			if (!c) return stateOf(d) === 'running' || stateOf(d) === 'waiting' ? { cls: 'running', text: '…', label: STATE_WORD[stateOf(d)].toLowerCase() } : { cls: 'none', text: '–', label: 'nothing to check here' };
			if (c[1]) return { cls: 'failed', text: String(c[1]), label: `${c[1]} failed` };
			if (c[2] && !c[0]) return { cls: 'notrun', text: '○', label: `${c[2]} not run` };
			return { cls: 'passed', text: '✓', label: `${c[0]} passed` };
		};
		const stateText = (d) => {
			const s = stateOf(d);
			const minutes = going?.get(d.id)?.minutes ?? d.minutes;
			return h('span', { class: `state-text ${s.replace(' ', '')}`, text: [STATE_WORD[s], d.counts.failed ? String(d.counts.failed) : '', minutes ? `${minutes} min` : ''].filter(Boolean).join(' · ') });
		};
		const sorted = (ds) => [...ds].sort((a, b) => (RANK[stateOf(a)] ?? 5) - (RANK[stateOf(b)] ?? 5) || a.label.localeCompare(b.label, 'en', { numeric: true }));
		const groupsShown = ordered.map(([platform, ds]) => {
			const n = (s) => ds.filter((d) => FILTER[stateOf(d)] === s).length;
			const words = [n('failed') && `${n('failed')} failed`, n('running') && `${n('running')} running`, n('waiting') && `${n('waiting')} waiting`, n('passed') && `${n('passed')} passed`, n('not-run') && `${n('not-run')} not run`].filter(Boolean).join(' · ');
			// A group with something to look at is open; one all green is one line, until opened.
			const open = state.open.get(platform) ?? (!!(q || wanted) || ds.some((d) => FILTER[stateOf(d)] !== 'passed'));
			const toggle = () => {
				state.open.set(platform, !open);
				render();
			};
			const head = (tag) => h(tag, { class: 'group-toggle', type: 'button', 'aria-expanded': String(open), onclick: toggle }, h('span', { class: 'group-name', text: platform }), h('span', { class: 'hint', text: words }));
			return { platform, rows: sorted(ds), open, head };
		});
		// One table for every platform: the areas named once, at the top, in the same columns for all.
		const table = h(
			'div',
			{ class: 'matrix-box' },
			h(
				'table',
				{ class: 'matrix' },
				h('caption', { class: 'sr', text: 'Devices by platform and area. A number is how many checks failed; a dash, nothing to check there.' }),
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
										{},
										h('th', { scope: 'row' }, h('button', { class: 'row-button', onclick: () => writeView({ device: d.id }) }, h('span', { class: 'name', text: d.label }), d.what ? h('span', { class: 'what', text: d.what }) : undefined)),
										areas.map((a) => {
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
								{ class: 'device-card', onclick: () => writeView({ device: d.id }) },
								h('span', { class: 'name', text: d.label }),
								stateText(d),
								d.what ? h('span', { class: 'what', text: d.what }) : undefined,
								h('span', { class: 'bar', 'aria-hidden': 'true' }, areas.map((a) => h('span', { class: cellOf(d, a).cls, title: a.label })))
							)
						)
					: []
			])
		);
		return h(
			'section',
			{ class: 'devices', 'aria-labelledby': 'devices-title' },
			h('h2', { id: 'devices-title', class: 'sr', text: 'Devices' }),
			filters,
			h('p', { class: 'hint', role: 'status', text: `${plural(list.length, 'device')} of ${r.devices.length}` }),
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
	let opener;
	let openId;
	async function openDevice(id) {
		const r = state.report;
		const d = r.devices.find((x) => x.id === id);
		if (!d) return;
		if (openId !== id) {
			opener = doc.activeElement;
			openId = id;
		}
		doc.getElementById('sheet-title').textContent = d.label;
		const body = doc.getElementById('sheet-body');
		sheet.hidden = false;
		scrim.hidden = false;
		doc.body.style.overflow = 'hidden';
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
		body.replaceChildren(
			...[
				head,
				problems.length ? problems : h('p', { class: 'hint', text: d.state === 'running' ? 'Nothing failed so far.' : 'Nothing failed here.' }),
				notRun ? h('p', { class: 'hint', text: `${plural(notRun, 'check')} not run.` }) : undefined,
				h('div', { class: 'check-filter' }, toggle),
				...blocks,
				raw
			]
				.flat(Infinity)
				.filter(Boolean)
		);
		doc.getElementById('sheet-close').focus();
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
	function closeSheet(silent) {
		if (sheet.hidden) return;
		sheet.hidden = true;
		scrim.hidden = true;
		doc.body.style.overflow = '';
		openId = undefined;
		if (!silent && opener && opener.isConnected) opener.focus();
	}
	doc.getElementById('sheet-close').addEventListener('click', () => writeView({ device: '', checks: '' }));
	scrim.addEventListener('click', () => writeView({ device: '', checks: '' }));
	doc.addEventListener('keydown', (e) => {
		if (e.key === 'Escape' && !sheet.hidden) writeView({ device: '', checks: '' });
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
	load().then(render, () => {
		main.replaceChildren(h('p', { class: 'loading', role: 'alert', text: 'The results could not be loaded. They may not be published yet: try again in a few minutes.' }));
	});
})();
