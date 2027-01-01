// What a page asks of other hosts, answered by the stand-ins or stopped (setup.ts).
import { OUTSIDE_PATH, OUTSIDE_PICTURES } from './options.ts';
import { report } from './errorLog.ts';

/** Where the production build asks Moodle's web service straight from the browser (its CORS lets it). */
const MOODLE_DIRECT = 'https://elearning.unimib.it/webservice/';

/**
 * The production build's requests to Moodle's web service go to the university stand-in, at the
 * address the site answers the relayed ones on (`/relay/<host><path>`), as a hosts file would send
 * them: nothing leaves the machine. Everything else is left alone.
 */
export function university() {
	const original = window.fetch.bind(window);
	window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
		if (!url.startsWith(MOODLE_DIRECT)) return original(input, init);
		const local = '/relay/' + url.slice('https://'.length);
		if (!(input instanceof Request)) return original(local, init);
		// A Request's body is a stream, which `new Request(local, input)` would need `duplex` for (Chrome
		// throws without it, older browsers know no such option): its bytes are read and sent again.
		const body = input.method === 'GET' || input.method === 'HEAD' ? undefined : await input.clone().arrayBuffer();
		const copy = new Request(local, {
			method: input.method,
			headers: input.headers,
			body,
			credentials: input.credentials,
			cache: input.cache,
			redirect: input.redirect,
			referrer: input.referrer,
			integrity: input.integrity,
			signal: input.signal
		});
		return original(copy, init);
	};
}

/**
 * Pictures of other hosts (options.ts: OUTSIDE_PICTURES) come from the site, which draws its own. The
 * app sets every one of them on an element that exists; one written in markup is stopped by the policy.
 */
export function pictures() {
	const own = (value: unknown) => {
		const address = String(value);
		return OUTSIDE_PICTURES.some((known) => known.test(address)) ? OUTSIDE_PATH + address.slice('https://'.length) : address;
	};
	const shown = [
		[HTMLImageElement, 'src'],
		[HTMLVideoElement, 'poster']
	] as const;
	for (const [{ prototype }, name] of shown) {
		const property = Object.getOwnPropertyDescriptor(prototype, name);
		Object.defineProperty(prototype, name, {
			...property,
			set(value: unknown) {
				property?.set?.call(this, own(value));
			}
		});
	}
	const { setAttribute } = Element.prototype;
	Element.prototype.setAttribute = function (name: string, value: string) {
		const picture = shown.some(([type, attribute]) => name === attribute && this instanceof type);
		setAttribute.call(this, name, picture ? own(value) : value);
	};
}

/**
 * Nothing goes to another host. What a page loads is stopped by the site's policy (site/outside.ts) and
 * reported from here; the policy says nothing of going to a page or opening one, so that is stopped here:
 * links and new windows everywhere, an address the page sets itself where the browser tells of it
 * (Chromium 102, Safari 26.2, Firefox 147).
 */
export function outside() {
	document.addEventListener('securitypolicyviolation', (event) => report('outside', event.blockedURI, event.effectiveDirective));
	const leaves = (address: string) => {
		const { protocol, hostname } = new URL(address, document.baseURI);
		return /^https?:$/.test(protocol) && hostname !== location.hostname;
	};
	addEventListener('click', (event) => {
		const link = event.composedPath().find((part) => part instanceof HTMLAnchorElement);
		if (event.defaultPrevented || !link?.href || !leaves(link.href)) return;
		event.preventDefault();
		report('outside', link.href, 'a link');
	});
	const { open } = window;
	window.open = (address, ...rest) => {
		if (!address || !leaves(String(address))) return open.call(window, address, ...rest);
		report('outside', String(address), 'window.open');
		return null;
	};
	const { navigation } = window as { navigation?: EventTarget };
	navigation?.addEventListener('navigate', (event) => {
		const { destination, cancelable } = event as Event & { destination: { url: string } };
		if (!leaves(destination.url)) return;
		if (cancelable) event.preventDefault();
		report('outside', destination.url, 'an address');
	});
}
