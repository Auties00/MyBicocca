import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { appPath } from './app.ts';
import { landing, LANDS, OWN_WORDS, ownWords, pages } from './pages.ts';
import { flows, layers } from './scenarios.ts';

const APP = appPath('src/');

const files = (dir: string, keep: (file: string) => boolean) =>
	readdirSync(dir, { recursive: true })
		.map((f) => String(f).replaceAll('\\', '/'))
		.filter(keep);

/**
 * A route of the app (`elearning/[course]`, `profile/[...path]`) as a pattern for the pages that
 * open it: a rest parameter takes any number of segments, none included.
 */
const shape = (route: string) =>
	new RegExp(
		'^' +
			route
				.replace(/[.*+?^${}()|\\]/g, '\\$&')
				.replace(/\/?\[\\\.\\\.\\\.[^\]]*\]$/, '(?:/.*)?')
				.replace(/\[[^\]]*\]+/g, '[^/]+') +
			'$'
	);

/**
 * Every route of the app, without its layout groups: `services/exams/[call]`, and outside the signed-in
 * pages (`(app)`) the sign-in and the links that lead into the app.
 */
const routes = files(APP + 'routes', (f) => f.endsWith('+page.svelte')).map((f) =>
	f
		.replace(/\/?\+page\.svelte$/, '')
		.replace(/\/?\([^)]*\)/g, '')
		.replace(/^\//, '')
);

/** Routes no page opens, each with why. */
const unopened: Record<string, string> = {
	// Reached only through something a student starts: the flows open them.
	'elearning/[course]/quiz/[quiz]/attempt/[attempt]': 'the quiz flow starts an attempt',
	'elearning/[course]/assignment/[assign]/submit': 'the assignment flow starts a submission',
	'login/moodle-remote': "the sign-in flow's E-Learning tab, opened by the onboarding",
	'dev/ui': "the developers' component gallery, no page of the student's"
};

test('every page of the app is opened', () => {
	// The pages, and the links a flow opens that lead on at once (a shared calendar's).
	const opened = [...pages, ...flows.filter((flow) => flow.redirect).map((flow) => flow.route)].map(
		(p) => p.split(/[?#]/)[0]
	);
	assert.ok(routes.length > 50, `only ${routes.length} routes found under ${APP}`);
	for (const route of Object.keys(unopened))
		assert.ok(routes.includes(route), `${route} is listed as not opened, and is no route of the app`);
	const missing = routes.filter((route) => !opened.some((p) => shape(route).test(p)));
	assert.deepEqual(
		missing.filter((route) => !(route in unopened)),
		[]
	);
	assert.deepEqual(
		Object.keys(unopened).filter((route) => opened.some((p) => shape(route).test(p))),
		[],
		'a route listed as not opened is opened'
	);
});

test('every page opened is a route of the app', () => {
	const unknown = pages.filter((p) => !routes.some((r) => shape(r).test(p.split('?')[0])));
	assert.deepEqual(unknown, []);
});

test("every layer's components exist in the web app", () => {
	const missing = layers.flatMap((layer) =>
		layer.uses
			.filter(
				(use) =>
					!existsSync(`${APP}lib/${use}.svelte`) && !existsSync(`${APP}lib/features/${use}.svelte`)
			)
			.map((use) => `${layer.name}: ${use}`)
	);
	assert.deepEqual(missing, []);
});

test('every layer and demo flow starts on a listed page, production flows on sign-in', () => {
	for (const layer of layers)
		assert.ok(pages.includes(layer.route), `${layer.name}: ${layer.route}`);
	for (const flow of flows) {
		if (flow.prod) assert.equal(flow.route, 'login', flow.name);
		// A link that leads on is no page of its own: it must be a route of the app.
		else if (flow.redirect) assert.ok(routes.includes(flow.route.split(/[?#]/)[0]), `${flow.name}: ${flow.route}`);
		else assert.ok(pages.includes(flow.route), `${flow.name}: ${flow.route}`);
	}
});

test("flows use the browser's back, forward and reload, each followed by a check", () => {
	for (const move of ['back', 'forward', 'reload'] as const) {
		const using = flows.filter((flow) => flow.steps.some((step) => step.do === move));
		assert.ok(using.length, move);
		for (const flow of using)
			flow.steps.forEach((step, i) => {
				if (step.do === move) assert.equal(flow.steps[i + 1]?.do, 'at', `${flow.name}: ${move}`);
			});
	}
});

test('a flow for a browser with a camera, or without one, has its twin for the other', () => {
	const other = { camera: 'no-camera', 'no-camera': 'camera' } as const;
	const either = flows.filter((flow) => flow.needs);
	assert.ok(either.some((flow) => flow.needs === 'no-camera'), 'the dispenser runs where there is no camera');
	for (const flow of either) {
		const twin = flows.find(
			(f) => f.needs === other[flow.needs!] && f.route === flow.route && (f.name.startsWith(flow.name) || flow.name.startsWith(f.name))
		);
		assert.ok(twin, `${flow.name} (${flow.needs}) has no twin for ${other[flow.needs!]}`);
		assert.deepEqual(twin.steps.slice(-4), flow.steps.slice(-4), `${flow.name} and ${twin.name} end the same`);
	}
});

test('what opens the scanner says so, for the camera to be checked first', () => {
	// The controls that open it at once: the dispenser's dialog, and the scan button of the check-in.
	const opens = (steps: readonly { do: string; text?: unknown }[]) =>
		steps.some((step) => step.do === 'press' && ['Usa un distributore', 'Scansiona'].includes(String(step.text)));
	for (const layer of layers) assert.equal(opens(layer.open), !!layer.scans || layer.needs === 'camera', layer.name);
	for (const flow of flows) assert.equal(opens(flow.steps), !!flow.needs, flow.name);
});

test('every flow ends by checking where it is or what it shows', () => {
	for (const flow of flows) {
		const last = flow.steps.at(-1);
		assert.ok(last && ['see', 'gone', 'at'].includes(last.do), flow.name);
	}
});

test('a page, layer or flow that breaks the schema fails when it is read', async () => {
	const { Layer, Page } = await import('./schema.ts');
	assert.throws(() => Page.parse('/services'));
	assert.throws(() =>
		Layer.parse({ name: 'x', uses: [], route: 'services', open: [{ do: 'tap' }] })
	);
});

test('a page that goes on by design does so at the widths it says, to the address with its query', () => {
	// The course beside the list: open, from 1280 px; narrower a page of its own, never the plain list.
	assert.deepEqual(landing('profile/exams/25001', 1280), { to: '/profile/exams?course=25001', must: true });
	assert.deepEqual(landing('profile/exams/25001', 1280, false), { must: false });
	assert.deepEqual(landing('profile/exams/25001', 1279), { must: false });
	assert.deepEqual(landing('profile/exams/25001', 390), { must: false });
	// Settings: always from 1280 px, by its layout's own measure from 960, never narrower.
	assert.deepEqual(landing('settings', 1440), { to: '/settings/appearance', must: true });
	assert.deepEqual(landing('settings', 1024), { to: '/settings/appearance', must: false });
	assert.deepEqual(landing('settings', 820), { must: false });
	assert.deepEqual(landing('settings', 1440, false), { must: false });
	// Any other page stays where it is.
	assert.deepEqual(landing('profile/exams', 1280), { must: false });
	for (const [route, lands] of Object.entries(LANDS)) {
		assert.ok(pages.includes(route), `${route} is a listed page`);
		assert.ok(lands.at.startsWith('/'), `${route}: ${lands.at} is an address of the site`);
		assert.ok((lands.mayFrom ?? lands.from) <= lands.from, route);
	}
});

test('the pages of the app\u2019s own words are pages, and few of them', () => {
	assert.deepEqual(OWN_WORDS.filter((route) => !(pages as readonly string[]).includes(route)), []);
	assert.ok(ownWords('settings') && ownWords('settings/files') && !ownWords('services/refunds'));
	assert.ok(pages.filter(ownWords).length < pages.length / 3);
});
