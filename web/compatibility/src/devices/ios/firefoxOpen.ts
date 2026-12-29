// Firefox for iOS's first page. Sent to it with `simctl openurl fennec://open-url?url=…`, the blank page did not
// open on iOS 27.2: Firefox stood on its own home, and the web inspector listed only its own two pages,
// "translations://app/TranslationsEngine.html" and "internal://local/about/home?…" (CI run 52053778451).
// Those are not taken for the test's page (`firefoxOwn`); while only they are listed, the page is not there yet.
// When it is not there, the whole screen and SpringBoard's tree are kept before anything is pressed, and the
// page is asked for again, at most twice, about 30 s apart: by iOS's own prompt to open Firefox, accepted as a
// person would, where one stands; else typed into Firefox's address bar. The log says which way opened it.
import { Abandoned, DeviceFault } from '../device.ts';
import { messageOf } from '../../errors.ts';

/** A page the web inspector did not list in the time asked (`IosDevice.toWeb` when quiet). */
export class NotListed extends Error {}

/** An address without its fragment. */
export const withoutHash = (url: string) => url.split('#')[0];

/** Firefox's own pages, never the test's: its translations engine and its home (not its other internal pages, its load errors among them). */
const FIREFOX_OWN = /^(internal:\/\/local\/about\/|translations:)/;
export const firefoxOwn = (url?: string) => !!url && FIREFOX_OWN.test(url);

/** At least this many asks (the first send, then at most two more), and at least this long waited, before giving up. */
export const ASKS = 3;
export const WAIT_MS = 90_000;
/** How long a look waits, and how long after an ask the next one may come. */
export const ASK_MS = 30_000;
/** Between two looks that came back at once. */
export const LOOK_GAP_MS = 1000;

/** What opening the first page needs from the device: a fake one in the tests. */
export interface Opening {
	/** Waits up to `ms` for the page asked for: true when it is listed at its address, false when not; throws when the list is refused. */
	look(ms: number): Promise<boolean>;
	/** Asks again (the `n`-th time after the first), the way the screen allows; returns which way. */
	askAgain(n: number): Promise<string>;
	/** Keeps the screen's evidence, named; returns where it is. */
	keep(label: string): Promise<string>;
	/** What iOS's prompt to open Firefox says, where one stands right after the first send; nothing pressed. */
	promptShown?(): Promise<string | undefined>;
	/** Accepts that prompt; returns the way, or nothing where none stands any more. */
	acceptPrompt?(): Promise<string | undefined>;
	now(): number;
	sleep(ms: number): Promise<void>;
	log(line: string): void;
}

/**
 * Waits for Firefox's first page; returns how it was opened. Gives up only when the page was asked for
 * `ASKS` times and waited for `WAIT_MS` in all, the time evidence takes not counted.
 */
export async function openFirstPage(o: Opening): Promise<string> {
	let how = 'the address sent with simctl openurl';
	let asks = 1;
	let waited = 0;
	// The waiting at the last ask: asks come about ASK_MS of waiting apart, evidence not counted.
	let askedAt = 0;
	let first = true;
	let last = 'no page of its own listed';
	// iOS's prompt to open Firefox stood there right after the first send (iOS 26.5 and 27.2, CI run
	// 52060593509): kept as it is, then accepted at once, as part of the first ask.
	const prompt = await o.promptShown?.().catch((error: unknown) => {
		if (error instanceof Abandoned) throw error;
		return undefined;
	});
	if (prompt) {
		first = false;
		o.log(`iOS asks "${prompt}" before Firefox opens the page: ${await o.keep('first')}`);
		const accepted = await o.acceptPrompt?.().catch((error: unknown) => {
			if (error instanceof Abandoned) throw error;
			return undefined;
		});
		if (accepted) how = `the address sent with simctl openurl and ${accepted}`;
	}
	for (;;) {
		const begun = o.now();
		let listed = false;
		try {
			listed = await o.look(ASK_MS);
			if (!listed) last = `no page at the address asked for within ${ASK_MS / 1000} s`;
		} catch (error) {
			if (error instanceof Abandoned) throw error;
			last = messageOf(error).split('\n')[0];
		}
		if (listed) {
			o.log(`Firefox opened the page asked for by ${how}, ${Math.round(waited / 1000)} s waited, after ${asks === 1 ? 'one ask' : `${asks} asks`}`);
			return how;
		}
		const looked = o.now() - begun;
		if (looked < LOOK_GAP_MS) await o.sleep(LOOK_GAP_MS - looked);
		waited += o.now() - begun;
		// Before anything is pressed: what the screen shows, SpringBoard's prompts with it.
		if (first) {
			first = false;
			o.log(`Firefox shows no page asked for (${last}): ${await o.keep('first')}`);
		}
		if (asks >= ASKS && waited >= WAIT_MS) {
			const where = await o.keep('end');
			throw new DeviceFault(`Firefox opened no page asked for in ${Math.round(waited / 1000)} s, asked ${asks} times (${last}); ${where}`);
		}
		if (asks < ASKS && waited - askedAt >= ASK_MS) {
			// An ask that cannot be made (no address field yet) still counts as one, and the waiting goes on.
			const way = await o.askAgain(asks).catch((error: unknown) => {
				if (error instanceof Abandoned) throw error;
				return `no way (${messageOf(error).split('\n')[0]})`;
			});
			if (!way.startsWith('no way')) how = way;
			asks++;
			askedAt = waited;
			o.log(`Firefox asked again (${asks} of ${ASKS}) by ${way}, ${Math.round(waited / 1000)} s waited (${last})`);
		}
	}
}
