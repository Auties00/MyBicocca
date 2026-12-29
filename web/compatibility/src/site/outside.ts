// Nothing of a scenario asks another host for anything. The demo's data and the app name pictures of the
// libraries, the canteen, GitHub and Kaltura: the pages ask the site for those (page/setup.ts:
// `pictures`), which draws plain ones here. Whatever else a page, a frame, a worker or the service worker
// tries is stopped by the browser itself, by the policy sent with every answer, and its address fails
// the scenario.
import { z } from 'zod';
import { OUTSIDE_PATH, POLICY_PATH } from '../page/options.ts';

/**
 * The Content-Security-Policy of every answer. The app has none: this one allows all it does with its
 * own host (inline scripts and styles, WebAssembly, `blob:` and `data:`). The sockets are named, as
 * `'self'` holds none in older Safari. A worker follows its own script's answer, not its page's.
 */
export function policy(host: string) {
	return [
		"default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:",
		`connect-src 'self' ws://${host} data: blob:`,
		"form-action 'self'",
		`report-uri http://${host}${POLICY_PATH}`
	].join('; ');
}

/** What a browser posts to `report-uri`; older ones name the directive only as `violated-directive`. */
const Stopped = z.object({
	'csp-report': z.object({
		'document-uri': z.string().default(''),
		'blocked-uri': z.string(),
		'effective-directive': z.string().optional(),
		'violated-directive': z.string().optional()
	})
});

export function stopped(body: string) {
	let json: unknown;
	try {
		json = JSON.parse(body);
	} catch {
		return undefined;
	}
	const report = Stopped.safeParse(json).data?.['csp-report'];
	return (
		report && {
			address: report['blocked-uri'],
			page: report['document-uri'],
			by: report['effective-directive'] ?? report['violated-directive'] ?? ''
		}
	);
}

/** The size of the picture an address names: what the app asks for by width, else that of its kind. */
function sizeOf(address: string): [number, number] {
	const width = Number(/\/width\/(\d+)/.exec(address)?.[1]);
	if (width) return [width, Math.round((width * 9) / 16)];
	if (address.startsWith('github.com/')) return [80, 80];
	if (address.includes('/reservation/types/')) return [256, 256];
	return address.includes('thumb') ? [200, 150] : [1200, 800];
}

/** A plain picture for an address outside, each with a colour of its own: a horizon under a sky. */
export function picture(path: string) {
	const address = path.slice(OUTSIDE_PATH.length);
	const [width, height] = sizeOf(address);
	let hue = 0;
	for (const letter of address) hue = (hue * 31 + letter.charCodeAt(0)) % 360;
	return (
		`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
		`<rect width="100%" height="100%" fill="hsl(${hue},40%,70%)"/>` +
		`<rect y="60%" width="100%" height="40%" fill="hsl(${hue},35%,40%)"/>` +
		`<circle cx="70%" cy="30%" r="12%" fill="hsl(${hue},50%,90%)"/></svg>`
	);
}
