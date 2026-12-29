// The full report: one static HTML page with every job, configuration and scenario, written to the
// reports folder as `index.html` once the files it refers to are uploaded, and uploaded last. Its
// links are relative to the reports folder, and upload keys keep each file's place in it, so the page
// works the same opened from the downloaded artifacts or from R2. It links only the files `has`
// allows: on R2, those that were uploaded. No script: it is read, not run.
import type { DeviceExtra } from '../report/contract.ts';
import { browserLabel, minutes } from '../report/names.ts';
import type { Appearance } from './appearance.ts';
import { pageAnchor } from './approvals.ts';
import { blocks, jobLabel, platform, problems, tally } from './jobs.ts';
import { type Configuration, type JobResult, type Scenario, checks, failedScenarios, filmOf } from './load.ts';
import { NOT_CHOSEN } from '../config/selection.ts';

export interface HtmlInput {
	jobs: JobResult[];
	sha: string;
	runUrl?: string;
	appearance?: Appearance;
	/** The public address of a baseline picture. */
	baseline?: (key: string) => string | undefined;
	notes?: string[];
	today: string;
	generated?: Date;
	/** Whether a file of the reports folder may be linked (uploaded, or on disk); all by default. */
	has?: (path: string) => boolean;
}

const escape = (text: unknown) =>
	String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** A relative link to a file of the reports folder. */
const href = (path: string) => path.split('/').map(encodeURIComponent).join('/');
const anchor = (prefix: string, text: string) => prefix + text.replace(/[^\w-]+/g, '-');
const id = (job: string) => anchor('j-', job);

const STYLE = `
:root{color-scheme:light dark;--fg:#1b1b1f;--bg:#fff;--muted:#5f6368;--line:#dadce0;--bad:#c5221f;--ok:#188038;--warn:#b06000}
@media (prefers-color-scheme:dark){:root{--fg:#e8eaed;--bg:#1b1b1f;--muted:#9aa0a6;--line:#3c4043;--bad:#f28b82;--ok:#81c995;--warn:#fdd663}}
body{font:15px/1.5 system-ui,sans-serif;color:var(--fg);background:var(--bg);margin:0 auto;max-width:1200px;padding:16px}
h1{font-size:1.5em;margin:.2em 0}h2{margin-top:1.6em;border-bottom:1px solid var(--line)}h3{margin:.4em 0}
.muted{color:var(--muted)}.failed,.broken{color:var(--bad)}.passed{color:var(--ok)}.cancelled,.not-run,.skipped{color:var(--warn)}
table{border-collapse:collapse;width:100%;margin:.5em 0}td,th{border-bottom:1px solid var(--line);padding:4px 6px;text-align:left;vertical-align:top}
pre{white-space:pre-wrap;word-break:break-word;margin:.2em 0;font-size:.9em;max-height:16em;overflow:auto}
details{margin:.3em 0}summary{cursor:pointer}img{max-width:240px;border:1px solid var(--line)}
.configuration{border-left:3px solid var(--line);padding-left:10px;margin:.8em 0}
nav a{margin-right:1em}ul{margin:.2em 0;padding-left:1.2em}
`;

function deviceTitle(d: DeviceExtra | undefined, c: Configuration) {
	if (!d) return escape(c.dir);
	return escape(
		[d.device, d.system, browserLabel(d.browser, d.browserVersion) + (d.basedOn ? ` (${d.basedOn})` : ''), d.screen]
			.filter(Boolean)
			.join(' · ')
	);
}

let has: (path: string) => boolean = () => true;
/** A link to a file of the reports folder, or the label alone when it is not available. */
const fileLink = (path: string, label: string, fragment = '') => (has(path) ? `<a href="${href(path)}${fragment}">${escape(label)}</a>` : '');

function film(c: Configuration, s?: Scenario) {
	const found = filmOf(c, s);
	return found ? fileLink(found.path, found.label, found.seconds ? `#t=${found.seconds}` : '') : '';
}

function scenarioRow(c: Configuration, s: Scenario) {
	const t = s.test;
	const attachments = (t.attachments ?? [])
		.filter((a) => a.name !== 'screenshot' && a.name !== 'film')
		.map((a) => fileLink(`${c.dir}/${a.path}`, a.name))
		.filter(Boolean);
	const shot = s.extra.screenshot && `${c.dir}/${s.extra.screenshot}`;
	const screenshot = shot && has(shot) ? `<a href="${href(shot)}"><img loading="lazy" alt="The screen when it failed" src="${href(shot)}"></a>` : '';
	return `<tr><td class="${t.status}">${escape(t.status)}${s.extra.kind ? `<br><span class="muted">${escape(s.extra.kind)}</span>` : ''}</td>
<td>${escape([...(t.suite ?? []), t.name].join(' › '))}${t.message ? `<pre>${escape(t.message)}</pre>` : ''}${
		s.extra.notes.length ? `<ul>${s.extra.notes.map((n) => `<li>${escape(n)}</li>`).join('')}</ul>` : ''
	}</td><td>${(t.duration / 1000).toFixed(1)} s</td><td>${[film(c, s), ...attachments].filter(Boolean).join(' · ')}${screenshot ? '<br>' + screenshot : ''}</td></tr>`;
}

function configuration(c: Configuration) {
	const d = c.device;
	// The small set's scenarios a target did not choose: counted and listed by name, neither passed nor skipped.
	const unchosen = c.scenarios.filter((s) => s.test.status === 'pending' && s.test.message === NOT_CHOSEN);
	const noted = c.scenarios.filter((s) => (s.test.status !== 'passed' || s.extra.notes.length) && !unchosen.includes(s));
	const passed = c.scenarios.filter((s) => s.test.status === 'passed' && !s.extra.notes.length);
	const failed = failedScenarios(c).length;
	const facts = [
		`${c.scenarios.filter((s) => s.test.status === 'passed').length} passed, ${failed} failed, ${c.scenarios.filter((s) => s.test.status === 'skipped').length} skipped${unchosen.length ? `, ${unchosen.length} not chosen` : ''}`,
		d?.ended !== undefined ? minutes(d.ended - d.started) : '<span class="broken">did not finish</span>',
		film(c),
		fileLink(`${c.dir}/ctrf.json`, 'CTRF')
	].filter(Boolean);
	return `<div class="configuration"><h4 class="${failed ? 'failed' : ''}">${deviceTitle(d, c)}</h4>
<p class="muted">${facts.join(' · ')}</p>
${c.problem ? `<p class="broken">${escape(c.problem)}</p>` : ''}
${(c.report?.results.errors ?? []).map((e) => `<p class="broken">${escape(e.message)}</p>`).join('')}
${d?.died.length ? `<p>The browser was restarted:</p><ul>${d.died.map((w) => `<li>${escape(w)}</li>`).join('')}</ul>` : ''}
${d?.unprevented.length ? `<p>Popups answered although setup should have prevented them: ${escape(d.unprevented.join(', '))}</p>` : ''}
${noted.length ? `<table><thead><tr><th>Result</th><th>Scenario</th><th>Time</th><th>Evidence</th></tr></thead><tbody>${noted.map((s) => scenarioRow(c, s)).join('\n')}</tbody></table>` : ''}
${passed.length ? `<details><summary>${passed.length} passed</summary><p class="muted">${passed.map((s) => escape(s.test.name)).join(' · ')}</p></details>` : ''}
${unchosen.length ? `<details><summary>${unchosen.length} not chosen</summary><p class="muted">${escape(NOT_CHOSEN)}: ${unchosen.map((s) => escape(s.test.name)).join(' · ')}</p></details>` : ''}
</div>`;
}

export function renderHtml(input: HtmlInput) {
	const { jobs } = input;
	has = input.has ?? (() => true);
	const byPlatform = new Map<string, JobResult[]>();
	for (const job of jobs) byPlatform.set(platform(job), [...(byPlatform.get(platform(job)) ?? []), job]);
	const found = problems(jobs);
	const sha = escape(input.sha.slice(0, 7) || 'unknown');
	const targets = tally(jobs);
	const out = [
		`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`,
		`<title>Web compatibility · ${sha}</title><style>${STYLE}</style></head><body>`,
		`<h1>Web compatibility of <code>${sha}</code></h1>`,
		`<p class="muted">${checks(jobs).toLocaleString('en')} checks · ${jobs.reduce((n, j) => n + j.configurations.length, 0)} configurations · ${targets.all} targets, ${targets.all - targets.passed} not passing (${tally(jobs.filter((j) => blocks(j, input.today))).all} holding the gate)${
			input.runUrl ? ` · <a href="${escape(input.runUrl)}">the run</a>` : ''
		} · written ${escape((input.generated ?? new Date()).toISOString().slice(0, 16).replace('T', ' '))} UTC</p>`,
		...(input.notes?.length ? [`<ul>${input.notes.map((n) => `<li>${escape(n)}</li>`).join('')}</ul>`] : []),
		`<nav>${[...(found.length ? ['<a href="#problems">Problems</a>'] : []), ...(input.appearance ? ['<a href="#appearance">Appearance</a>'] : []), ...[...byPlatform.keys()].map((p) => `<a href="#${anchor('p-', p)}">${escape(p)}</a>`)].join('')}</nav>`
	];
	if (found.length) {
		out.push('<h2 id="problems">Problems</h2><ol>');
		for (const p of found)
			out.push(
				`<li><b>${escape(p.check)}</b> · ${p.places.length} · ${escape([...p.kinds].join(' or '))}<pre>${escape(p.message)}</pre><ul>${p.places
					.map((place) => `<li><a href="#${id(place.job.id)}">${escape(place.job.id)}</a> · ${deviceTitle(place.configuration.device, place.configuration)} ${film(place.configuration, place.scenario)}</li>`)
					.join('')}</ul></li>`
			);
		out.push('</ol>');
	}
	const a = input.appearance;
	if (a) {
		out.push('<h2 id="appearance">Appearance</h2>');
		if (a.error) out.push(`<p class="broken">The gate fails: ${escape(a.error)}</p>`);
		else if (a.skipped) out.push(`<p>${escape(a.skipped)}</p>`);
		else {
			out.push(
				`<p>${a.pages.length} pages look different from main${a.base ? ` (<code>${escape(a.base.slice(0, 7))}</code>)` : ''} or are new: ${a.compared} pictures compared, ${a.unmatched} with no baseline.</p>`
			);
			for (const page of a.pages) {
				out.push(`<h3 id="${pageAnchor(page.page)}">${escape(page.page)}</h3>`);
				out.push('<table><thead><tr><th>Picture</th><th>Changed</th><th>Before</th><th>After</th><th>Where</th></tr></thead><tbody>');
				for (const c of page.pictures) {
					const before = input.baseline?.(c.key);
					out.push(
						`<tr><td>${escape(c.key)}</td><td>${c.fresh ? 'new: no baseline' : c.otherSize ? 'other size' : (c.share * 100).toFixed(2) + '%'}</td><td>${before ? `<img loading="lazy" alt="Before" src="${escape(before)}">` : ''}</td><td>${has(c.path) ? `<img loading="lazy" alt="After" src="${href(c.path)}">` : ''}</td><td>${c.diff && has(c.diff) ? `<img loading="lazy" alt="What changed" src="${href(c.diff)}">` : ''}</td></tr>`
					);
				}
				out.push('</tbody></table>');
			}
		}
	}
	for (const [name, own] of [...byPlatform]) {
		out.push(`<h2 id="${anchor('p-', name)}">${escape(name)}</h2>`);
		for (const job of own) {
			const tags = [job.target?.reportOnly ? 'report only' : '', job.target?.quarantine ? `quarantine until ${job.target.quarantine.expires}: ${job.target.quarantine.reason}` : '']
				.filter(Boolean)
				.join(' · ');
			out.push(
				`<details id="${id(job.id)}"${job.status !== 'passed' ? ' open' : ''}><summary><b class="${job.status.replace(' ', '-')}">${escape(job.status)}</b> · <b>${escape(job.id)}</b> · ${escape(jobLabel(job))}${job.why ? ` · ${escape(job.why)}` : ''}${tags ? ` · <span class="muted">${escape(tags)}</span>` : ''}${
					job.job?.html_url ? ` · <a href="${escape(job.job.html_url)}">log</a>` : ''
				}</summary>`,
				...job.configurations.map((c) => configuration(c)),
				'</details>'
			);
		}
	}
	out.push('</body></html>');
	return out.join('\n');
}
