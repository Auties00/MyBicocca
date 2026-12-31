// The browser starts (the suite's first scenario), and once per run, each a scenario of its own that
// fails alone (the rest of the run goes on): the policies provisioning wrote took effect, and the
// browser reads its flags. The device modules do the checking:
// - desktops: `policyCheck` (devices/desktop), each expected policy's status on chrome://policy, and
//   Firefox's through its policy service, run on the launched browser itself rather than a lease;
// - Android: Chrome takes its policies from the device owner (TestDPC), which chrome://policy lists; `unreadFlags` (devices/android) reads chrome://version for the flags the browser ignored.
import { chrome138 } from '../../config/android.ts';
import { Env } from '../../config/env.ts';
import { area, context, scenario, skip, start } from '../context.ts';
import { schemeMismatch, schemeSkip } from '../scheme.ts';

start();

/** Whether provisioning wrote policies on this machine: only on CI runners (src/cli/run.ts). */
const provisioned = () => Env.parse(process.env).CI === 'true';

/** Names missing from a policy page's text. */
const missing = (text: string, names: readonly string[]) => names.filter((name) => !new RegExp(`(^|\\W)${name}(\\W|$)`).test(text));

area(() => {
	scenario('the policies took effect', async (t, c) => {
		const d = c.device;
		if (!provisioned()) skip('Provisioning writes policies only on CI runners (CI=true)');
		const { platform, browser, system } = d.info;
		if (platform === 'desktop') {
			if (browser === 'safari') skip('Safari takes no policies of this kind (its popups are prevented by its defaults)');
			if (browser === 'opera') skip('Opera reads no policies (known; its popups are answered)');
			const { policyCheck } = await import('../../devices/desktop/index.ts');
			// The browser itself: the check opens a tab of its own and switches the session back.
			const check = policyCheck(context().device!);
			if (!check) skip(`${browser} on ${system} has no policy check`);
			await check();
		} else if (platform === 'android') {
			const app = c.target.kind === 'android' ? (c.target.browser === 'customtabs' ? c.target.host : c.target.browser) : undefined;
			if (app !== 'chrome') skip(`Only Chrome takes policies from the device owner (TestDPC); this is ${app}`);
			if (!d.inspect) skip(`${browser} is not driven through chromedriver: chrome://policy cannot be read`);
			const { CHROMIUM_POLICIES } = await import('../../devices/android/index.ts');
			const text = await d.inspect('chrome://policy');
			// Chrome 138 on Android 9 answers chrome://policy with ERR_FAILED, typed by hand into its address bar as
			// well. Its own list of its preferences names those a policy holds.
			if (c.target.kind === 'android' && chrome138(c.target) && /ERR_FAILED/.test(text)) {
				const { policiesNotApplied } = await import('../../devices/android/index.ts');
				const not = policiesNotApplied(await d.inspect('chrome://prefs-internals'));
				if (not.length) throw Error(`Chrome does not apply these policies, by chrome://prefs-internals: ${not.join(', ')}`);
				t.diagnostic('Policies active, by chrome://prefs-internals: chrome://policy does not open in this Chrome');
				return;
			}
			const absent = missing(text, Object.keys(CHROMIUM_POLICIES));
			// What the page showed instead: no policies at all, or others, says which side failed.
			if (absent.length)
				throw Error(`chrome://policy does not show these policies: ${absent.join(', ')}; it shows: ${text.replace(/\s+/g, ' ').trim().slice(0, 400)}`);
		} else skip(`${platform} has no policies to check`);
		t.diagnostic('Policies active');
	}, { eachPart: true });

	scenario('the browser reads its flags', async (t, c) => {
		const d = c.device;
		const target = c.target;
		if (target.kind !== 'android') skip('Only Android browsers read flags from a command-line file');
		const app = target.browser === 'customtabs' ? target.host : target.browser;
		if (app === 'webview' || app === 'firefox' || app === undefined) skip(`${app ?? 'this browser'} reads no Chromium flags`);
		// Opera 105 on API 30 read none of them, --enable-remote-debugging included, though it is the debug
		// app (chrome://version, probe run 51896403194): it opens its DevTools socket all the same.
		if (app === 'opera') skip('Opera reads none of the flags in its command-line file (chrome://version)');
		if (!d.inspect) skip(`${d.info.browser} is not driven through chromedriver: chrome://version cannot be read`);
		const { unreadFlags } = await import('../../devices/android/index.ts');
		const unread = await unreadFlags(d, target);
		if (unread.length) throw Error(`chrome://version shows the browser did not read ${unread.join(' ')}: is it the debug app?`);
		t.diagnostic('Flags read');
	}, { eachPart: true });

	// The colour scheme the screen sets is the one the page sees: a browser that leaves the system's dark
	// mode out (Chrome on Android 9, 27 December 2026) tests a dark screen light, and every result of it
	// would be counted as dark.
	scenario("the screen's colour scheme reaches the page", async (t, c) => {
		const d = c.device;
		const why = schemeSkip(c.target, c.screen);
		if (why) skip(why);
		await d.open(c.site.url('demo', '__ci/blank'));
		const { dark } = await d.call('appearance', [], { again: true });
		const wrong = schemeMismatch(c.screen!.dark, dark);
		if (wrong) throw Error(wrong);
		t.diagnostic(`The page sees the screen's colour scheme: ${dark ? 'dark' : 'light'}`);
	}, { eachPart: true });
});
