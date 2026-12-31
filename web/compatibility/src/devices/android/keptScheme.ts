// Firefox on Android 13 and 14 may keep the old colour scheme when the phone's changes. Android tells its
// window of the new one, but the resources the window draws with, and the page's prefers-color-scheme with
// them, stay as they were: the address bar stays light too, on a new page and after leaving Firefox and
// coming back, until the scheme changes again. Seen on simulated phones only: Firefox 128 and 136 in CI run
// 52878852159, and in about 1 of 20 changes on a blank page with none of the app's code (runs 52899434703 and
// 52915480381). Android's own dump of the window says so, and Firefox started again had the right one each time.

/** Whether a configuration, as Android writes it, is a dark one: it names only that. */
const night = (configuration: string) => /\snight\s/.test(configuration);

/**
 * Whether Firefox's window kept the scheme before `dark`, by `dumpsys activity top`: Android told it the new
 * one, and its resources have the old one. Where Android doesn't write both, it can't be said, and is no.
 */
export function keptScheme(dump: string, pkg: string, dark: boolean): boolean {
	const window = dump.split(/^\s*ACTIVITY /m).find((part) => part.startsWith(`${pkg}/`)) ?? '';
	const [told, drawn] = ['mCurrentConfig', 'mLastConfigurationFromResources'].map((name) => new RegExp(`^\\s*${name}=(.*)$`, 'm').exec(window)?.[1]);
	return told !== undefined && drawn !== undefined && night(told) === dark && night(drawn) !== dark;
}

/**
 * Waits for the page to see the new scheme (`sees`: nothing, or what it saw last). Where Firefox kept the old one
 * (`kept`), it is started again on the same page, which reads the phone's scheme afresh: once, and said through
 * `note`. A page that doesn't see it for any other reason, or not after that either, is handed back.
 */
export async function schemeSeen<Seen>(o: {
	sees: () => Promise<Seen | undefined>;
	kept: () => Promise<boolean>;
	startAgain: () => Promise<void>;
	note: (line: string) => void;
}): Promise<Seen | undefined> {
	const missed = await o.sees();
	if (missed === undefined || !(await o.kept())) return missed;
	o.note(
		"known limit: Firefox kept the old colour scheme, in its own address bar too, though Android had told its window of the new one: started again on the same page"
	);
	await o.startAgain();
	return o.sees();
}
