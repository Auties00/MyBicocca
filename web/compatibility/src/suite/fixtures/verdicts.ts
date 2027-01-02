// A test file for verdicts.test.ts: real areas of the suite on a browser that opens nothing and whose page
// answers from here: a sound page everywhere, but where `WRONG` says what one of its pages answers instead.
// Which scenarios run is MYBICOCCA_ONLY's to say.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { targets } from '../../config/matrix.ts';
import { onDesktop as lease } from '../../devices/fixtures/platforms.ts';
import type { Device } from '../../devices/device.ts';
import type { AuditFinding } from '../../page/findings.ts';
import type { Site } from '../../site/contract.ts';
import { begin, type Context } from '../context.ts';

type Answers = Record<string, unknown>;

const issue = (rule: string, impact: string) => ({ rule, impact, help: '', tags: [], nodes: [{ target: 'button.save', html: '<button>', why: 'made up' }] });
const axe = (more: object = {}) => ({ violations: [], inert: true, unsettled: '', ...more });

/** By route: what its page answers otherwise. */
const WRONG: Record<string, Answers> = {
	'services/fees': {
		hoverOnly: ['button.copy "Copia"'],
		paintFailures: { fonts: ['Inter 400'], images: [] },
		englishUi: { lang: 'en', italian: ['Tasse', 'Scadenza'] },
		axe: axe({ violations: [issue('label', 'critical'), issue('color-contrast', 'serious'), issue('region', 'moderate')] })
	},
	'services/exams': {
		paintFailures: { fonts: [], images: ['/teacher.jpg'] },
		englishUi: { lang: 'it', italian: [] },
		// Without `inert` what it hides stays in the keyboard's way: noted, not failed.
		axe: axe({ inert: false, violations: [issue('aria-hidden-focus', 'serious')] })
	},
	'services/results': { drawn: false, axe: axe({ violations: [issue('aria-hidden-focus', 'serious')] }) },
	'services/deadlines': { states: { errors: ['ErrorState "Qualcosa \u00e8 andato storto"'], empties: [] } },
	'elearning/5101': { appearance: { lang: 'en', theme: 'light', reducedMotion: true } },
	'settings/security': { opened: [{ rule: 'cut-off', at: 'footer' }] satisfies AuditFinding[], axe: axe({ violations: [issue('color-contrast', 'serious')] }) },
	map: { audit: [{ rule: 'overflow', width: 1300, window: 1280, at: 'p.meta' }] satisfies AuditFinding[] },
	// The panel half out of the window (Firefox 162), its anchor where it is on the sound page.
	'calendar?view=day': { panel: [1200, 200, 1580, 500] }
};

const DEMO = 'http://127.0.0.1/demo/';
const page = { url: DEMO, width: 1280, height: 800, open: 0 };
const route = () => page.url.replace(/^.*?\/(demo|prod)\//, '');

const lines = Array.from({ length: 8 }, (_, i) => ({ text: `line ${i + 1}`, left: 40, top: 40 + i * 60, width: 300, height: 24, main: true }));
/** The page's picture, its lines written or not: strokes over the middle of each. */
function picture(drawn: boolean) {
	const png = new PNG({ width: page.width, height: page.height });
	png.data.fill(255);
	if (drawn)
		for (const line of lines)
			for (let x = line.left; x < line.left + line.width; x += 4)
				for (let y = line.top + 6; y < line.top + 18; y++) png.data.set([30, 30, 30, 255], (y * page.width + x) * 4);
	return PNG.sync.write(png);
}

const viewport = () => ({
	innerWidth: page.width,
	innerHeight: page.height,
	devicePixelRatio: 1,
	visual: { offsetLeft: 0, offsetTop: 0, width: page.width, height: page.height, scale: 1 },
	scrollX: 0,
	scrollY: 0
});

/** What a sound page answers. */
const sound: Record<string, (...args: never[]) => unknown> = {
	addresses: () => [],
	appearance: () => ({ lang: 'en', theme: 'dark', reducedMotion: true, forcedColors: true }),
	// `opened`: what is wrong once a layer is open there.
	audit: () => (page.open ? (WRONG[route()]?.opened ?? []) : []),
	axe: () => axe(),
	depth: () => page.open,
	englishUi: () => ({ lang: 'en', italian: [] }),
	exists: () => true,
	forget: () => undefined,
	hoverOnly: () => [],
	inspect: (selector?: string) => {
		const rect = selector === undefined ? undefined : selector.includes('event-details') ? (WRONG[route()]?.panel ?? [420, 200, 800, 500]) : [100, 220, 400, 300];
		return { left: 0, top: 0, width: page.width, height: page.height, layoutWidth: page.width, rect };
	},
	layer: () => (page.open ? 'popover' : null),
	lowest: () => null,
	paintFailures: () => ({ fonts: [], images: [] }),
	pending: () => true,
	seek: ({ css }: { css: string }) => (css === '#unsupported' ? 'missing' : 'found'),
	states: () => ({ errors: [], empties: [] }),
	store: () => true,
	supports: () => true,
	target: () => ({ rect: { x: 100, y: 220, width: 300, height: 80 }, viewport: viewport() }),
	textBoxes: () => ({ boxes: lines, viewport: viewport(), below: 0, covered: [], fonts: { status: 'loaded', failed: 0 } }),
	toastOver: () => null,
	url: () => page.url,
	viewport
};

const device = {
	info: { platform: 'desktop', browser: 'chrome', browserVersion: '1', system: 'test', device: 'test', screen: 'test', touch: false },
	window: {
		emulated: true,
		min: { width: 200, height: 200 },
		resize: async (width: number, height: number) => ({ ...Object.assign(page, { width, height }) })
	},
	apply: async () => {},
	open: async (url: string) => void Object.assign(page, { url, open: 0 }),
	call: async (name: string, args: unknown[]) => {
		const wrong = WRONG[route()];
		if (wrong && name in wrong) return wrong[name];
		if (!(name in sound)) throw Error(`not faked: ${name}`);
		return (sound[name] as (...given: unknown[]) => unknown)(...args);
	},
	press: async () => void page.open++,
	key: async () => void page.open--,
	screenshot: async () => picture(WRONG[route()]?.drawn !== false),
	reset: async () => {},
	lease: () => lease(device),
	alive: async () => true,
	restart: async () => {}
} as unknown as Device;

const site = {
	errors: [],
	sourceless: [],
	left: [],
	language: 'it',
	versions: {},
	url: (build: string, at: string) => `http://127.0.0.1/${build}/${at}`,
	reset: () => Object.assign(page, { width: 1280, height: 800 })
} as unknown as Site;

begin({
	target: targets.find((t) => t.kind === 'desktop' && t.browser === 'chrome' && !t.part)!,
	site,
	device,
	results: mkdtempSync(join(tmpdir(), 'suite-verdicts-')),
	restartsLeft: 0,
	unprevented: new Set(),
	launch: async () => device
} as Context);

for (const area of ['hover', 'paint', 'english', 'axe', 'layers', 'media']) await import(`../areas/${area}.ts`);
