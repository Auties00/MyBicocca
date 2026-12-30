/**
 * Retakes the web app's screenshots from its demo build, as Android's capture tool does from its
 * demo flavour.
 *
 * Builds the app in demo mode (into build-demo), serves it on a free port, and saves one PNG per
 * screen of screenshots.json, per language, per screen size, per palette and per light/dark mode.
 *
 *     npm run screens
 *     npm run screens -- --sizes mobile --modes dark --only Screenshot_Fees Screenshot_Isee
 *     npm run screens -- --changed origin/main
 *     npm run screens -- --palettes bicocca oceano bosco --languages en
 *     npm run screens -- --build-only
 *     npm run screens -- --skip-build --part 2/6 --out /tmp/pictures
 *
 * These print and take nothing: the screens to retake as one line of JSON, with the parts to split
 * them into for `--part`; the names alone; the names of screens missing a picture (exit 1 if any).
 *
 *     npm run screens -- --plan --changed origin/main
 *     npm run screens -- --list-changed origin/main
 *     npm run screens -- --check-missing
 *
 * The same code gives the same picture. The clock stands at Tuesday, 27 October 2026, 10:15 in
 * Rome, the build's date with it; random numbers come in the same order; every screen starts as on a
 * first visit, whatever was taken before it; animations are at their end, and a picture is taken
 * once the screen stays as it is. Nothing outside the demo can be reached.
 *
 * Output goes to tools/screenshots/<language>/<size>/<light|dark>/, next to this script, with
 * other palettes in <language>/<size>/<palette>-<mode>/. A screen with a problem (a step that found
 * nothing, a page that never finished loading, a console error) is tried once more, then left out,
 * listed at the end, and makes the run exit with 1.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { availableParallelism } from 'node:os';
import { dirname, extname, resolve } from 'node:path';
import type { Browser, ElementHandle, Page } from 'puppeteer-core';
import {
	appLanguages,
	DEFAULT_PALETTE,
	type Mode,
	MODES,
	PALETTES,
	type Picture,
	partOf,
	partsFor,
	picturesOf,
	readCatalogue,
	type Shot,
	type Size,
	SIZES
} from './catalogue.ts';
import { alteredSince } from './changed.ts';

const HERE = import.meta.dirname;
const ROOT = resolve(HERE, '../..');
const WORKSPACE = resolve(ROOT, '../..');
const BUILD = resolve(ROOT, 'build-demo');
const VITE = [ROOT, WORKSPACE]
	.map((folder) => resolve(folder, 'node_modules/vite/bin/vite.js'))
	.find(existsSync);
const TIMEZONE = 'Europe/Rome';
/** Mid-morning with lessons on. The demo's data follows the clock. */
const CAPTURE_AT = Date.parse('2026-10-27T10:15:00+01:00');
/**
 * The pictures the demo's data and the About page name on other hosts. They are not fetched: the app
 * shows its own drawing in their place, as when one can't be loaded.
 */
const OUTSIDE_PICTURES =
	/^https:\/\/(?:static\.affluences\.media|unibicocca\.compasscloud\.it\/images|github\.com\/[^/]+\.png)/;
/** Longest wait for a page, or a step's result, to finish loading. */
const LOAD_TIMEOUT_MS = 30_000;
const ATTEMPTS = 2;
/** A screen stands still once this many frames in a row, this far apart, are the same. */
const STILL_FRAMES = 3;
const STILL_GAP_MS = 120;
const STILL_TIMEOUT_MS = 15_000;

interface Options {
	languages: string[];
	sizes: Size[];
	modes: Mode[];
	palettes: string[];
	only: string[] | undefined;
	changed: string | undefined;
	listChanged: string | undefined;
	checkMissing: boolean;
	plan: boolean;
	part: string;
	out: string;
	skipBuild: boolean;
	buildOnly: boolean;
	pages: number;
}

const OPTIONS = [
	'languages',
	'sizes',
	'modes',
	'palettes',
	'only',
	'changed',
	'list-changed',
	'check-missing',
	'plan',
	'part',
	'out',
	'skip-build',
	'build-only',
	'pages'
];

/** `--name value value --flag`, as Android's tool takes them; `--name a,b` works too. */
function parseOptions(argv: string[], languages: string[]): Options {
	const values = new Map<string, string[]>();
	let current: string[] | undefined;
	for (const arg of argv) {
		if (arg.startsWith('--')) {
			current = [];
			values.set(arg.slice(2), current);
		} else if (current) {
			current.push(...arg.split(',').filter(Boolean));
		} else {
			fail(`Unexpected argument ${arg}`);
		}
	}
	for (const name of values.keys()) if (!OPTIONS.includes(name)) fail(`Unknown option --${name}`);

	const list = <T extends string>(name: string, allowed: readonly T[], fallback: T[]): T[] => {
		const given = values.get(name);
		if (given === undefined) return fallback;
		const wrong = given.filter((value) => !allowed.includes(value as T));
		if (given.length === 0 || wrong.length > 0) {
			fail(`--${name} takes ${allowed.join(', ')}; got ${given.join(', ') || 'nothing'}`);
		}
		return given as T[];
	};
	const single = (name: string): string | undefined => {
		const given = values.get(name);
		if (given === undefined) return undefined;
		if (given.length !== 1) fail(`--${name} takes a single value`);
		return given[0];
	};
	const sizes = Object.keys(SIZES) as Size[];
	const pages = Number(single('pages') ?? availableParallelism());
	if (!Number.isInteger(pages) || pages < 1) fail('--pages takes a number from 1');
	return {
		languages: list('languages', languages, languages),
		sizes: list('sizes', sizes, sizes),
		modes: list('modes', MODES, [...MODES]),
		palettes: list('palettes', PALETTES, [DEFAULT_PALETTE]),
		only: values.get('only'),
		changed: single('changed'),
		listChanged: single('list-changed'),
		checkMissing: values.has('check-missing'),
		plan: values.has('plan'),
		part: single('part') ?? '1/1',
		out: resolve(single('out') ?? HERE),
		skipBuild: values.has('skip-build'),
		buildOnly: values.has('build-only'),
		pages
	};
}

function fail(message: string): never {
	console.error(message);
	process.exit(2);
}

/** The screens the options ask for, in the catalogue's order. */
function selectShots(options: Options): Shot[] {
	let { shots } = readCatalogue();
	const { only } = options;
	if (only !== undefined) {
		const unknown = only.filter((name) => !shots.some((shot) => shot.name === name));
		if (unknown.length > 0) fail(`Not in the catalogue: ${unknown.join(', ')}`);
		shots = shots.filter((shot) => only.includes(shot.name));
	}
	const base = options.changed ?? options.listChanged;
	if (base === undefined && !options.checkMissing) return shots;
	const missing = new Set(
		picturesOf(shots, options)
			.filter(({ file }) => !existsSync(resolve(HERE, file)))
			.map(({ shot }) => shot)
	);
	if (base === undefined) return shots.filter((shot) => missing.has(shot));
	const altered = new Set(alteredSince(base, shots));
	return shots.filter((shot) => missing.has(shot) || altered.has(shot));
}

function build(): void {
	console.log('Building the demo...');
	if (VITE === undefined) fail('Vite is not installed: run npm ci in web/.');
	const result = spawnSync(process.execPath, [VITE, 'build', '--mode', 'demo'], {
		cwd: ROOT,
		// The About page shows the day of the build, which SvelteKit's build id is.
		env: { ...process.env, BUILD_ID: String(CAPTURE_AT) },
		stdio: ['ignore', 'ignore', 'pipe'],
		encoding: 'utf8'
	});
	if (result.status !== 0) fail(`The demo build failed:\n${result.stderr}`);
}

const PAGE = 'index.html';
/** What the build holds, as a browser must be told of it. Letters and tiles need no type. */
const TYPES: Record<string, string> = {
	css: 'text/css',
	html: 'text/html',
	jpg: 'image/jpeg',
	js: 'text/javascript',
	json: 'application/json',
	mjs: 'text/javascript',
	png: 'image/png',
	svg: 'image/svg+xml',
	wasm: 'application/wasm',
	webp: 'image/webp'
};

/** Serves the last demo build as its host does: a file, or the app's page for an address without one. */
async function serve(): Promise<{ origin: string; server: Server }> {
	if (!existsSync(resolve(BUILD, PAGE)))
		fail(`No demo build in ${BUILD}: run without --skip-build.`);
	const server = createServer(async (request, response) => {
		const { pathname } = new URL(request.url ?? '/', 'http://localhost');
		const path = resolve(BUILD, `.${decodeURIComponent(pathname)}`);
		const file = path.startsWith(BUILD) && statSync(path, { throwIfNoEntry: false })?.isFile();
		if (!file && extname(path) !== '') {
			response.writeHead(404).end();
			return;
		}
		const answer = file ? path : resolve(BUILD, PAGE);
		const type = TYPES[extname(answer).slice(1)];
		response.writeHead(200, type === undefined ? {} : { 'content-type': type });
		response.end(await readFile(answer));
	});
	await new Promise<void>((done) => server.listen(0, 'localhost', done));
	const address = server.address();
	if (typeof address !== 'object' || address === null) fail('The demo could not be served.');
	return { origin: `http://localhost:${address.port}`, server };
}

async function launch(): Promise<Browser> {
	const { default: puppeteer } = await import('puppeteer-core');
	const executablePath = process.env.CHROME_PATH || process.env.PUPPETEER_EXECUTABLE_PATH;
	return puppeteer.launch({
		...(executablePath ? { executablePath } : { channel: 'chrome' }),
		headless: true,
		args: [
			// The demo asks nobody but itself.
			'--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost',
			// The page drawn without the graphics card, the map alone with it. Where SwiftShader stands in
			// for the card, that is three times as fast, and a layer that moved while the page loaded no
			// longer keeps its letters a pixel off.
			'--disable-gpu-rasterization',
			// Letters and colours the same on every machine.
			'--force-color-profile=srgb',
			'--font-render-hinting=none',
			'--disable-lcd-text',
			// GitHub's machines have no graphics card: SwiftShader draws the map.
			...(process.platform === 'linux'
				? [
						'--no-sandbox',
						'--disable-dev-shm-usage',
						'--use-gl=angle',
						'--use-angle=swiftshader',
						'--enable-unsafe-swiftshader'
					]
				: [])
		]
	});
}

const delay = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Runs in the page before its own scripts: the clock, chance, the language and the palette. */
function prepareDocument(at: number, language: string, palette: string): void {
	const RealDate = Date;
	const started = RealDate.now();
	// Stands still for a minute at a time: a countdown shows the same second in every run, and what
	// waits by the clock still gets on.
	const now = () => at + Math.floor((RealDate.now() - started) / 60_000) * 60_000;
	class PinnedDate extends RealDate {
		constructor(...args: ConstructorParameters<typeof Date> | []) {
			if (args.length === 0) super(now());
			else super(...(args as ConstructorParameters<typeof Date>));
		}

		static override now() {
			return now();
		}
	}
	globalThis.Date = PinnedDate as DateConstructor;
	let seed = 1;
	Math.random = () => {
		seed = (seed * 48_271) % 2_147_483_647;
		return seed / 2_147_483_647;
	};
	crypto.getRandomValues = (array) => {
		if (array instanceof Uint8Array)
			for (let at = 0; at < array.length; at += 1) array[at] = Math.random() * 256;
		else if (array)
			crypto.getRandomValues(new Uint8Array(array.buffer, array.byteOffset, array.byteLength));
		return array;
	};
	crypto.randomUUID = () => {
		const hex = [...crypto.getRandomValues(new Uint8Array(16))]
			.map((byte) => byte.toString(16).padStart(2, '0'))
			.join('');
		return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`;
	};
	// It would fetch the whole app for offline use two seconds into every screen.
	delete (Navigator.prototype as { serviceWorker?: unknown }).serviceWorker;
	// The app's own choice (settings/languageStrategy.ts), Paraglide's, and the theme (ui/theme.svelte.ts).
	localStorage.setItem('mybicocca:language', language);
	localStorage.setItem('PARAGLIDE_LOCALE', language);
	localStorage.setItem('mybicocca:theme', JSON.stringify({ mode: 'system', palette }));
}

/**
 * Waits until the page shows its data: no skeleton (ui/Skeleton.svelte's `.sk`), a map past its
 * first load (map/components/MapCanvas.svelte marks it `.ready`), no request in flight, its fonts.
 */
async function loaded(page: Page): Promise<void> {
	await page.waitForFunction(() => !document.querySelector('.sk, .maplibregl-map:not(.ready)'), {
		timeout: LOAD_TIMEOUT_MS
	});
	await page.waitForNetworkIdle({ idleTime: 300, timeout: LOAD_TIMEOUT_MS });
	await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** The screen once it stays as it is, every animation at its end. */
async function stillFrame(page: Page): Promise<Uint8Array> {
	const deadline = Date.now() + STILL_TIMEOUT_MS;
	let last: Uint8Array | undefined;
	let same = 0;
	while (Date.now() < deadline) {
		await page.evaluate(() => {
			for (const animation of document.getAnimations()) {
				if (animation.effect?.getComputedTiming().endTime === Infinity) animation.cancel();
				else animation.finish();
			}
		});
		const frame = await page.screenshot({ type: 'png' });
		same = last !== undefined && Buffer.compare(last, frame) === 0 ? same + 1 : 1;
		if (same === STILL_FRAMES) return frame;
		last = frame;
		await delay(STILL_GAP_MS);
	}
	throw new Error('the screen never stands still');
}

async function firstVisible(page: Page, selector: string): Promise<ElementHandle | undefined> {
	for (const handle of await page.$$(selector)) {
		if (await handle.evaluate((element) => element.checkVisibility())) return handle;
	}
	return undefined;
}

async function controlWithText(
	page: Page,
	text: string,
	whole: boolean
): Promise<ElementHandle | undefined> {
	const handle = await page.evaluateHandle(
		(wanted, exactly) => {
			const says = (told: string | null) =>
				exactly ? told?.trim() === wanted : told?.includes(wanted) === true;
			return (
				[...document.querySelectorAll('a, button, [role="tab"], [role="option"], summary')].find(
					(element) =>
						element.checkVisibility() &&
						(says(element.textContent) || says(element.getAttribute('aria-label')))
				) ?? null
			);
		},
		text,
		whole
	);
	const element = handle.asElement();
	return element === null ? undefined : (element as ElementHandle);
}

const messages = new Map<string, Record<string, unknown>>();

/** A message's text in a language, from messages/<language>/. */
function messageText(language: string, key: string): string {
	let texts = messages.get(language);
	if (texts === undefined) {
		const folder = resolve(ROOT, 'messages', language);
		texts = Object.assign(
			{},
			...readdirSync(folder).map((file) => JSON.parse(readFileSync(resolve(folder, file), 'utf8')))
		) as Record<string, unknown>;
		messages.set(language, texts);
	}
	const text = texts[key];
	if (typeof text !== 'string') throw new Error(`no message ${key} in ${language}`);
	return text;
}

async function runSteps(page: Page, { shot, size, language }: Picture): Promise<void> {
	for (const step of shot.steps ?? []) {
		if (step.sizes && !step.sizes.includes(size)) continue;
		const text = step.message === undefined ? step.text : messageText(language, step.message);
		const element =
			text !== undefined
				? await controlWithText(page, text, step.message !== undefined)
				: await firstVisible(page, step.click ?? '');
		if (element === undefined) {
			throw new Error(`nothing on screen matches "${text ?? step.click}"`);
		}
		// A mouse would leave whatever slides under it after the click hovered.
		if ('hasTouch' in SIZES[size]) await element.tap();
		else await element.click();
		// What the step opened slides in first, a sheet from the bottom: the next step waits for it.
		await loaded(page);
		await stillFrame(page);
	}
}

/** Opens the screen in a page of its own and takes it; throws what went wrong. */
async function take(browser: Browser, origin: string, picture: Picture): Promise<Uint8Array> {
	// A fresh profile each time: a screen must not depend on the ones taken before it.
	const context = await browser.createBrowserContext();
	try {
		const page = await context.newPage();
		page.setDefaultTimeout(LOAD_TIMEOUT_MS);
		await page.setViewport(SIZES[picture.size]);
		await page.emulateTimezone(TIMEZONE);
		await page.emulateMediaFeatures([
			{ name: 'prefers-color-scheme', value: picture.mode },
			{ name: 'prefers-reduced-motion', value: 'reduce' }
		]);
		await page.evaluateOnNewDocument(
			prepareDocument,
			CAPTURE_AT,
			picture.language,
			picture.palette
		);
		const errors: string[] = [];
		page.on('console', (message) => {
			const { url = '' } = message.location();
			if (message.type() !== 'error' || OUTSIDE_PICTURES.test(url)) return;
			errors.push(`console error: ${message.text()} ${url}`.trim());
		});
		page.on('pageerror', (error) => {
			errors.push(`uncaught: ${error instanceof Error ? error.message : error}`);
		});
		const failed = (error: unknown) =>
			new Error([error instanceof Error ? error.message : error, ...errors].join('; '));
		try {
			const answer = await page.goto(`${origin}/${picture.shot.route}`, { waitUntil: 'load' });
			await page.waitForSelector('main h1', { visible: true }).catch(() => {
				throw new Error(`did not finish loading (HTTP ${answer?.status()})`);
			});
			await page.addStyleTag({ content: '* { caret-color: transparent !important; }' });
			await loaded(page);
			await runSteps(page, picture);
			const frame = await stillFrame(page);
			if (errors.length > 0) throw new Error('drawn, with errors');
			return frame;
		} catch (error) {
			throw failed(error);
		}
	} finally {
		await context.close();
	}
}

async function capture(pictures: Picture[], options: Options): Promise<string[]> {
	const { origin, server } = await serve();
	const browser = await launch();
	const problems: string[] = [];
	const queue = [...pictures];
	/** One of the pages that work side by side. */
	const work = async () => {
		for (let picture = queue.shift(); picture !== undefined; picture = queue.shift()) {
			for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
				try {
					const started = Date.now();
					const frame = await take(browser, origin, picture);
					const path = resolve(options.out, picture.file);
					await mkdir(dirname(path), { recursive: true });
					await writeFile(path, frame);
					console.log(`  ${picture.file} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
					break;
				} catch (error) {
					const problem = `${picture.file}: ${error instanceof Error ? error.message : error}`;
					console.log(`  ${problem}`);
					if (attempt === ATTEMPTS) problems.push(problem);
				}
			}
		}
	};
	try {
		await Promise.all(Array.from({ length: options.pages }, work));
	} finally {
		await browser.close();
		server.close();
	}
	return problems;
}

async function main(): Promise<void> {
	const options = parseOptions(process.argv.slice(2), appLanguages());
	if (options.buildOnly) return build();
	const shots = selectShots(options);
	const names = shots.map((shot) => shot.name);

	if (options.checkMissing) {
		for (const name of names) console.log(name);
		process.exitCode = names.length > 0 ? 1 : 0;
		return;
	}
	if (options.listChanged !== undefined) {
		for (const name of names) console.log(name);
		return;
	}
	const pictures = picturesOf(shots, options);
	if (options.plan) {
		const parts = partsFor(pictures.length);
		console.log(JSON.stringify({ shots: names, pictures: pictures.length, parts }));
		return;
	}
	const part = partOf(pictures, options.part);
	if (part.length === 0) {
		console.log('No new, changed or missing screenshots.');
		return;
	}
	console.log(`Taking ${part.length} pictures of ${names.length} screens`);
	if (!options.skipBuild) build();
	const problems = await capture(part, options);
	if (problems.length > 0) {
		console.log('\nFinished with problems:');
		for (const problem of problems) console.log(`  ${problem}`);
		process.exitCode = 1;
		return;
	}
	console.log('\nDone.');
}

await main();
