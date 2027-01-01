// On an iOS below app.html's gate (15.2; the gate is <dialog>, Safari 15.4), and on an Android image's own
// Chrome older than the oldest supported Chrome (the API 28 image's Chrome 69, config/android.ts
// IMAGE_CHROME), the app must tell the student, in its own words, that the browser is not supported,
// rather than show a blank or broken page. Its words are its catalogue's (messages/it, messages/en):
// the messages whose key names an unsupported browser. Only the targets made for it run this.
// - iOS: the notice shows one of them, visibly, on both builds, and lays out (the page is driven).
// - Android's old Chrome: no driver or probe reaches its page (Chrome 69 parses neither the app's code
//   nor the probe's), so the screen's accessibility tree is read: the notice in Italian, then in
//   English, each whole on the screen (scrolled to on a small one), and nothing of the app's own text
//   in the page around it. Both languages always show: the page needs no script to choose one, and a
//   phone in a third language is served too. The rest of the suite does not apply to it: one skipped
//   entry names those areas and why.
// An iOS past that gate but older than the oldest supported Safari (15.4, below 15.5) is not turned
// away: there the app must start, with no notice.
import { readdirSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { appPath } from '../../config/app.ts';
import { below, IOS_GATE } from '../../config/ios.ts';
import { lowest } from '../../config/support.ts';
import { imageChromeBelow, IMAGE_CHROME } from '../../config/android.ts';
import { AREAS, suiteFiles } from '../files.ts';
import { area, scenario, skip } from '../context.ts';
import { audit } from '../check.ts';
import { until } from '../wait.ts';
import { visit } from '../visit.ts';
import { noticeShown, stillTexts } from '../noticeOnScreen.ts';

const CATALOGUE = appPath('messages/it/');
const LANGUAGES = { it: appPath('messages/it/'), en: appPath('messages/en/') };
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

/** The notice's whole messages in a catalogue, placeholders taken out: what may show around its words. */
function noticeMessages(folder: string): string[] {
	const out: string[] = [];
	for (const file of readdirSync(folder).filter((f) => f.endsWith('.json'))) {
		const messages = JSON.parse(readFileSync(folder + file, 'utf8')) as Record<string, unknown>;
		for (const [key, value] of Object.entries(messages))
			if (NOTICE_KEY.test(key) && typeof value === 'string') out.push(value.replace(/\{[^}]*\}/g, ' ').replace(/\s+/g, ' ').trim());
	}
	return out;
}

const squash = (text: string) => text.replace(/\s+/g, ' ').trim();

area((c) => {
	const ios = c.target.kind === 'ios' && below(c.target.version, lowest.safari);
	// Below the oldest supported Safari but past app.html's gate (<dialog>, Safari 15.4): allowed, not
	// supported. The app is not turned away there: it must start and show its sign-in page.
	if (ios && c.target.kind === 'ios' && !below(c.target.version, IOS_GATE)) {
		scenario('the rest of the suite', () =>
			skip(`iOS ${c.target.kind === 'ios' ? c.target.version : ''} is allowed (past app.html's gate, iOS ${IOS_GATE}) but older than the oldest supported Safari (${lowest.safari}): only the start of the app is checked`)
		);
		scenario('the app starts where it is allowed', async (t, c) => {
			for (const [build, route] of [['prod', 'login'], ['demo', 'services']] as const) {
				// visit(): the page shown, where it is to be, and no "too old" notice.
				await visit(c.device, c.site, route, { build });
				await audit(c.device, `${route} (${build}) on an allowed Safari`);
				t.diagnostic(`${build} ${route}: shown, no notice`);
			}
		});
		return;
	}
	const android = imageChromeBelow(c.target);
	if (!ios && !android) return;
	if (android) {
		scenario('the rest of the suite', () => {
			const run = new Set(suiteFiles(c.target));
			const left = AREAS.filter((name) => ![...run].some((file) => file.endsWith(`/${name}.ts`) || file.endsWith(`\\${name}.ts`)));
			const chrome = IMAGE_CHROME[c.target.kind === 'android' ? c.target.api : ''];
			skip(`Not run on the image's Chrome ${chrome}, older than the app's oldest (Chrome ${lowest.chrome}), which the app turns away: ${left.join(', ')}. Only its notice is checked.`);
		});
		scenario('a readable "unsupported" page', async (t, c) => {
			const d = c.device;
			if (!d.screenTexts) throw Error(`${d.info.browser} on ${d.info.system} cannot read its screen`);
			const words = { it: noticeTexts(LANGUAGES.it), en: noticeTexts(LANGUAGES.en) };
			for (const [lang, texts] of Object.entries(words))
				if (!texts.length) throw Error(`The app's catalogue (messages/${lang}) has no message for an unsupported browser (a key matching ${NOTICE_KEY})`);
			const allowed = Object.values(LANGUAGES).flatMap(noticeMessages);
			const notice = (text: string) => [...words.it, ...words.en].some((w) => squash(text).includes(w));
			for (const build of ['prod', 'demo'] as const) {
				// The blank page first, until no notice is on the screen: the next build's notice is then its
				// own, not the last one's still showing while the address loads.
				await d.open(c.site.url(build, '__ci/blank'));
				await until(
					async () => !(await d.screenTexts!()).some((x) => x.inPage && notice(x.text)),
					(gone) => gone,
					`the blank page (${build}), with no notice left on the screen`,
					30_000,
					1000
				);
				// Something of the notice first: no blank page, no app (suite/noticeOnScreen.ts).
				await noticeShown(
					d,
					c.site.url(build, build === 'prod' ? 'login' : 'services'),
					notice,
					`the app's "unsupported" notice (${build}) on the screen: one of ${[...words.it, ...words.en].map((w) => `"${w}"`).join(', ')}`,
					c.results
				);
				// Both languages, Italian first, each read whole: its top edge strictly inside the page's
				// view once and its bottom edge once, while it is scrolled (large text on a turned phone may
				// be taller than the view). A top that cannot be scrolled to (the notice centred and too
				// tall for its page) is never seen, and fails.
				const seen: Record<string, { top?: number; bottom?: boolean; text: string }> = {};
				const other = new Set<string>();
				const whole = () => Object.keys(words).every((lang) => seen[lang]?.top !== undefined && seen[lang]?.bottom);
				for (let scroll = 0; scroll < 8 && !whole(); scroll++) {
					// Read once the tree holds still (suite/noticeOnScreen.ts `stillTexts`).
					const page = (await stillTexts(d)).filter((x) => x.inPage);
					for (const x of page) if (!allowed.some((m) => m.includes(squash(x.text)) || squash(x.text).includes(m))) other.add(x.text.slice(0, 40));
					for (const [lang, texts] of Object.entries(words))
						for (const x of page.filter((x) => texts.some((w) => squash(x.text).includes(w)))) {
							const at = (seen[lang] ??= { text: x.text.slice(0, 60) });
							if (x.topShown && at.top === undefined) at.top = scroll * 100_000 + x.box.top;
							if (x.bottomShown) at.bottom = true;
						}
					if (whole()) break;
					const right = Math.max(...page.map((x) => x.box.right), 1);
					const bottom = Math.max(...page.map((x) => x.box.bottom), 1);
					await d.swipe({ x: right / 2, y: bottom * 0.7 }, { x: right / 2, y: bottom * 0.3 }, 400);
				}
				const short = Object.keys(words).flatMap((lang) => {
					const at = seen[lang];
					if (!at) return [`${lang}: not on the screen`];
					return [...(at.top === undefined ? [`${lang}: its top never inside the page's view`] : []), ...(at.bottom ? [] : [`${lang}: its end never inside the page's view`])];
				});
				if (short.length) throw Error(`${build}: the notice is not read whole: ${short.join('; ')}`);
				if (seen.it.top! > seen.en.top!) throw Error(`${build}: the notice comes in English before Italian`);
				if (other.size) throw Error(`${build}: the page shows more than the notice: ${[...other].map((x) => `"${x}"`).join(', ')}`);
				t.diagnostic(`${build}: ${Object.entries(seen).map(([lang, at]) => `${lang} "${at.text}"`).join(', ')}`);
			}
		});
		return;
	}
	scenario('a readable "unsupported" page', async (t, c) => {
		const d = c.device;
		const texts = noticeTexts();
		if (!texts.length)
			throw Error(
				`The app's catalogue (messages/it) has no message for an unsupported browser (a key matching ${NOTICE_KEY}): it has no such notice to show`
			);
		for (const build of ['prod', 'demo'] as const) {
			await d.open(c.site.url(build, build === 'prod' ? 'login' : 'services'));
			// The real page first, as the student sees it, before its words are looked for.
			await delay(3000);
			const folder = join(c.results, 'unsupported');
			await mkdir(folder, { recursive: true });
			await writeFile(join(folder, `${build}.png`), await d.screenshot('viewport'));
			t.diagnostic(`${build}: the page as shown, unsupported/${build}.png`);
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
