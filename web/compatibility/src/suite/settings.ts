// Settings the device takes, and the app's theme a scenario stores and puts back.
import type { Step } from '../config/schema.ts';
import type { Device, Settings } from '../devices/device.ts';
import { THEME_KEY } from '../page/options.ts';
import type { Site } from '../site/contract.ts';
import { skip, undo } from './context.ts';

/**
 * Applies settings. A device with no settings at all skips; one that cannot be set to a value throws
 * `Unsupported`, which `scenario()` turns into a skip with its reason.
 */
export async function apply(d: Device, settings: Partial<Settings>) {
	if (!d.apply) skip(`${d.info.browser} on ${d.info.system} cannot be set to ${Object.keys(settings).join(', ')}`);
	await d.apply(settings);
}

/** The app's own default (lib/ui/theme.svelte.ts): the system's scheme, the university's palette. */
const DEFAULT_THEME = JSON.stringify({ mode: 'system', palette: 'bicocca' });

/**
 * Puts the app's theme back to its default on both builds when the scenario ends: for scenarios that
 * store one, or whose steps choose one in the app. No reset does it (forget() keeps the theme), so
 * without this a dark theme would leak into every later area.
 */
export function restoreThemeAfter() {
	undo(async (d, site) => {
		for (const build of ['demo', 'prod'] as const) {
			await d.open(site.url(build, '__ci/blank'));
			await d.call('store', [THEME_KEY, DEFAULT_THEME]);
		}
		await d.open(site.url('demo', '__ci/blank'));
	});
}

/** Stores the app's theme on a build, as the student's choice, until the scenario ends. */
export async function storeTheme(d: Device, site: Site, mode: 'light' | 'dark', build: 'demo' | 'prod' = 'demo') {
	restoreThemeAfter();
	await d.open(site.url(build, '__ci/blank'));
	if (!(await d.call('store', [THEME_KEY, JSON.stringify({ mode, palette: 'bicocca' })]))) throw Error('The theme could not be stored: storage is blocked');
}

/** Whether a flow's steps choose a theme in the app. */
export const choosesTheme = (steps: readonly Step[]) => steps.some((s) => 'css' in s && /theme/.test(s.css));
