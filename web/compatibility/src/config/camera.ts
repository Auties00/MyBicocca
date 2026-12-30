// Which targets' browsers have a camera: a made-up one, never the machine's own. Both of the page's
// paths run in every engine the suite gives a camera to (the scanner first where there is one, the
// code's field at once where there is none), so neither drops out unseen.
import { provider } from './runners.ts';
import type { Target } from './schema.ts';

/** Chromium's made-up camera, granted without the question (desktop and Android command line). */
export const CHROMIUM_CAMERA_SWITCHES = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];

/** Firefox's made-up camera, given without the question (a headless Firefox waits on it for good). */
export const FIREFOX_CAMERA_PREFS: Record<string, boolean> = {
	'media.navigator.streams.fake': true,
	'media.navigator.permission.disabled': true
};

/**
 * Whether the target's browser starts with a made-up camera: desktops on Windows and macOS (Safari brings
 * its own: every tab of a WebDriver session uses WebKit's mock capture devices, bugs.webkit.org 213641, and
 * the scanner showed their test picture on macos-26-safari, CI run 51976516744) and Android phones and
 * foldables in Chrome and Firefox; not Linux
 * desktops, Android tablets, the suite's WebView and Custom Tabs, iOS, whose simulator decides for
 * itself, or Opera for Android, which does not read the suite's flags (chrome://version, Opera 105 on
 * API 30: none of them read, probe run 51896403194). The emulators have no camera of their own
 * (`-camera-back none`).
 */
export function madeUpCamera(t: Target): boolean {
	if (t.kind === 'ios') return false;
	if (t.kind === 'android') return t.family !== 'tablet' && ['chrome', 'firefox'].includes(t.browser);
	return provider.system(t.runner) !== 'linux';
}
