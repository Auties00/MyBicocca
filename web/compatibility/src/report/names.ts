// How browsers, systems and screen configurations are named for people: in the job summary, the PR
// comment and the HTML report. Shared by the reporter and publish.
import type { z } from 'zod';
import type { Platform, Screen, Target } from '../config/schema.ts';

const BROWSERS: Record<string, string> = {
	chrome: 'Chrome',
	msedge: 'Edge',
	edge: 'Edge',
	firefox: 'Firefox',
	safari: 'Safari',
	brave: 'Brave',
	vivaldi: 'Vivaldi',
	opera: 'Opera',
	samsung: 'Samsung Internet',
	customtabs: 'Custom Tabs',
	webview: 'WebView',
	sfsafariviewcontroller: 'SFSafariViewController',
	wkwebview: 'WKWebView'
};

export const browserName = (browser: string | undefined) =>
	browser ? (BROWSERS[browser] ?? browser) : '';

/** `Chrome 138`: the major version is what tells releases apart in a table. */
export const browserLabel = (browser: string | undefined, version: string | undefined) =>
	[browserName(browser), (version ?? '').split('.')[0]].filter(Boolean).join(' ');

const SYSTEMS: Record<string, string> = {
	'windows-2022': 'Windows Server 2022',
	'windows-2025': 'Windows Server 2025',
	'windows-11-arm': 'Windows 11 on Arm',
	'ubuntu-22.04': 'Ubuntu 22.04',
	'ubuntu-24.04': 'Ubuntu 24.04',
	'ubuntu-26.04': 'Ubuntu 26.04',
	'ubuntu-latest': 'Ubuntu',
	'macos-15': 'macOS 15',
	'macos-26': 'macOS 26'
};

/** The system a hosted runner label stands for. */
export const runnerSystem = (runner: string) => SYSTEMS[runner] ?? runner;

const ANDROID: Record<string, string> = {
	28: '9',
	29: '10',
	30: '11',
	31: '12',
	32: '12L',
	33: '13',
	34: '14',
	35: '15',
	36: '16',
	'37.0': '17',
	37: '17'
};

export const androidSystem = (api: string) =>
	ANDROID[api] ? `Android ${ANDROID[api]} (API ${api})` : `Android API ${api}`;

/** The system a target runs on, before its device says so itself. */
export function targetSystem(target: Target) {
	if (target.kind === 'ios') return `iOS ${target.version}`;
	if (target.kind === 'android') return androidSystem(target.api);
	return runnerSystem(target.runner);
}

export function targetPlatform(target: Target): z.infer<typeof Platform> {
	return target.kind === 'ios' || target.kind === 'android' ? target.kind : 'desktop';
}

/**
 * A screen configuration in words, the same wherever it comes from: the platforms describe a device's
 * screen by putting only what they alone know (`extras`: the physical size, the content size's name)
 * before these words.
 */
export function describeScreen(screen: Screen | undefined, extras: readonly string[] = []) {
	if (!screen) return '';
	const parts: string[] = [...extras];
	if (screen.size) parts.push(screen.size);
	if (screen.density) parts.push(`${screen.density} dpi`);
	if (screen.displaySize) parts.push(`display ${screen.displaySize}`);
	if (screen.navigation) parts.push(screen.navigation === 'gestural' ? 'gestures' : '3 buttons');
	if (screen.cutout && screen.cutout !== 'none') parts.push(`${screen.cutout} cutout`);
	parts.push(`text ${Math.round(screen.text * 100)}%`);
	parts.push(screen.dark ? 'dark' : 'light');
	if (screen.turned) parts.push('landscape');
	if (screen.bars) parts.push(`bars ${screen.bars}`);
	if (screen.posture) parts.push(screen.posture);
	return parts.join(', ');
}

/** A file name made from a scenario's name. */
export const slug = (text: string, max = 60) =>
	text
		.toLowerCase()
		.normalize('NFKD')
		.replace(/[^\w.-]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, max) || 'scenario';

/** `1:05`, a film's clock. */
export const clock = (ms: number) => {
	const seconds = Math.max(0, Math.floor(ms / 1000));
	const hours = Math.floor(seconds / 3600);
	const mm = String(Math.floor((seconds % 3600) / 60));
	const ss = String(seconds % 60).padStart(2, '0');
	return hours ? `${hours}:${mm.padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
};

/** `12 min`, `1 h 05 min`. */
export const minutes = (ms: number) => {
	const total = Math.max(1, Math.round(ms / 60000));
	return total < 60
		? `${total} min`
		: `${Math.floor(total / 60)} h ${String(total % 60).padStart(2, '0')} min`;
};

/** The CTRF report's file name in a configuration's results folder. */
export const REPORT_FILE = 'ctrf.json';

/** A path with `/`, as reports and keys keep them. */
export const posix = (path: string) => path.replace(/\\/g, '/');

/** Text for a Markdown table cell or line: one line, no HTML, pipes escaped. */
export const cell = (text: string | undefined) =>
	String(text ?? '')
		.replace(/[\r\n]+/g, ' ')
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/\|/g, '\\|');

/**
 * What a failure says, for people: its first line, without the measurements phones attach to it (a
 * JSON blob with the page's state, of which only the violation is kept), and the first three of
 * several findings joined by ` | ` rather than all of them.
 */
export function readable(message: string | undefined) {
	const text = String(message ?? '').split('\n').find((line) => line.trim()) ?? '';
	const violation = text.match(/^(.*?)\{"url".*?"violation":"([^"]*)"/);
	const parts = (violation ? violation[1] + violation[2] : text).split(/ \|\|? /);
	return parts.length > 3 ? `${parts.slice(0, 3).join('; ')}; and ${parts.length - 3} more` : parts.join('; ');
}

/** Text cut to a length, with an ellipsis when it was longer. */
export const shorten = (text: string, max: number) => (text.length > max ? text.slice(0, Math.max(0, max - 1)) + '…' : text);
