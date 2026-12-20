// On an iOS older than the oldest supported Safari (15.4, below 15.5), the app must tell the student, in
// its own words, that the browser is not supported, rather than show a blank or broken page. Its words
// are its catalogue's (web-app/messages/it): the messages whose key names an unsupported browser. The
// notice must show one of them, visibly, on both builds, and lay out. Only the target made for it runs
// this.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { below } from '../config/matrix.ts';
import { lowest } from '../config/support.ts';
import { area, scenario } from './context.ts';
import { audit, until } from './steps.ts';

const CATALOGUE = fileURLToPath(new URL('../../../web-app/messages/it/', import.meta.url));
/** Keys of the notice: `unsupported_*`, `app_unsupported*`, `browser_unsupported*`, `*_unsupported_browser*`. */
const NOTICE_KEY = /^(app_)?unsupported(_|$)|^browser_unsupported|unsupported_browser/;

/**
 * The notice's texts in the catalogue: for each message, its longest literal part (between
 * placeholders), which is what the page shows word for word.
 */
function noticeTexts(folder = CATALOGUE): string[] {
	const texts: string[] = [];
	for (const file of readdirSync(folder).filter((f) => f.endsWith('.json'))) {
		const messages = JSON.parse(readFileSync(folder + file, 'utf8')) as Record<string, unknown>;
		for (const [key, value] of Object.entries(messages)) {
			if (!NOTICE_KEY.test(key) || typeof value !== 'string') continue;
			const part = value
				.split(/\{[^}]*\}/)
				.map((p) => p.trim())
				.sort((a, b) => b.length - a.length)[0];
			if (part && part.length >= 8) texts.push(part.slice(0, 60));
		}
	}
	return texts;
}

area((c) => {
	if (c.target.kind !== 'ios' || !below(c.target.version, lowest.safari)) return;
	scenario('a readable "unsupported" page', async (t, c) => {
		const d = c.device;
		const texts = noticeTexts();
		if (!texts.length)
			throw Error(
				`The app's catalogue (web-app/messages/it) has no message for an unsupported browser (a key matching ${NOTICE_KEY}): it has no such notice to show`
			);
		for (const build of ['prod', 'demo'] as const) {
			await d.open(c.site.url(build, build === 'prod' ? 'login' : 'services'));
			const found = await until(
				async () => {
					for (const text of texts) if ((await d.call('seek', [{ css: 'body *', text }])) === 'found') return text;
					return undefined;
				},
				(text) => text !== undefined,
				`the app's "unsupported" notice (${build}): one of ${texts.map((x) => `"${x}"`).join(', ')}`,
				30_000,
				500
			);
			t.diagnostic(`${build}: the notice says "${found}"`);
			await audit(d, `the notice (${build})`);
		}
	});
});
