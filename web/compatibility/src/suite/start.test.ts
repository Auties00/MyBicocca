// The browser starts (the suite's first scenario), and once per run: the policies provisioning wrote
// took effect, and the browser reads its flags.
import { area, scenario, skip, start } from './context.ts';

start();

/** Whether provisioning wrote policies on this machine: only on CI runners (src/cli/run.ts). */
const provisioned = () => process.env.CI === 'true';

/** Names missing from a policy page's text. */
const missing = (text: string, names: readonly string[]) => names.filter((name) => !new RegExp(`(^|\\W)${name}(\\W|$)`).test(text));

area(() => {
	scenario('the policies took effect', async (t, c) => {
		const d = c.device;
		if (!d.inspect) skip(`${d.info.browser} on ${d.info.system} shows no policy page the suite can read`);
		if (!provisioned()) skip('Provisioning writes policies only on CI runners (CI=true)');
		const { platform, browser } = d.info;
		if (platform === 'desktop') {
			if (browser === 'opera') skip('Opera reads no policies (known; its popups are answered)');
			const { EXPECTED_POLICIES } = await import('../devices/desktop/index.ts');
			const firefox = browser === 'firefox';
			const text = await d.inspect(firefox ? 'about:policies' : 'chrome://policy');
			const absent = missing(text, EXPECTED_POLICIES[firefox ? 'firefox' : 'chromium']);
			if (absent.length) throw Error(`The browser does not show these policies active: ${absent.join(', ')}`);
		} else if (platform === 'android') {
			const app = c.target.kind === 'android' ? (c.target.browser === 'customtabs' ? c.target.host : c.target.browser) : undefined;
			if (app !== 'chrome' && app !== 'edge') skip(`Only Chrome and Edge take policies from the device owner (TestDPC); this is ${app}`);
			const { CHROMIUM_POLICIES } = await import('../devices/android/index.ts');
			const text = await d.inspect('chrome://policy');
			const absent = missing(text, Object.keys(CHROMIUM_POLICIES));
			if (absent.length) throw Error(`chrome://policy does not show these policies: ${absent.join(', ')}`);
		} else skip(`${platform} has no policy page`);
		t.diagnostic('Policies active');
	});

	scenario('the browser reads its flags', async (t, c) => {
		const d = c.device;
		if (c.target.kind !== 'android') skip('Only Android browsers read flags from a command-line file');
		if (!d.inspect) skip(`${d.info.browser} is not driven through chromedriver: chrome://version cannot be read`);
		const app = c.target.browser === 'customtabs' ? c.target.host : c.target.browser;
		if (app === 'webview' || app === 'firefox' || app === undefined) skip(`${app ?? 'this browser'} reads no Chromium flags`);
		const { chromiumFlags } = await import('../devices/android/index.ts');
		const text = await d.inspect('chrome://version');
		const absent = chromiumFlags(app).filter((flag) => !text.includes(flag.split('=')[0]));
		if (absent.length) throw Error(`chrome://version shows the browser did not read ${absent.join(' ')}: is it the debug app?`);
		t.diagnostic('Flags read');
	});
});
