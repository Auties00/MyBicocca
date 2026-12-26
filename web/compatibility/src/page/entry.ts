// The page bundle (site/bundle.ts): `window.__ci` in every document, and the probe where the server asked for
// it. Injected twice into one document, only the first copy acts: one api, one probe connection.
import { api, type PageApi } from './index.ts';
import { listenForHistory } from './history.ts';
import { listenForPresses } from './press.ts';
import { startProbe } from './probe.ts';

declare global {
	interface Window {
		__ci?: PageApi;
	}
}

if (!window.__ci) {
	window.__ci = api;
	// Before the app's scripts, so that what a press brings is heard before the app may stop it.
	listenForPresses();
	listenForHistory();
	startProbe(api);
}
