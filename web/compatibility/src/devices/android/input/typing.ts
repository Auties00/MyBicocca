// Text and keys, as the device's own input sends them, and a field read back until it holds what was typed.
import { describeControl, type Device } from '../../device.ts';
import type { Emulator } from '../adb.ts';
import type { BrowserApp } from '../browsers.ts';
import type { AndroidSetup, Common, Notes } from '../parts.ts';
import { apiLevel } from '../pins.ts';
import { PREVIEW_FROM, PREVIEW_STAYS, putPreviewAway } from '../clipboardPreview.ts';
import { valueWritten } from '../written.ts';
import { holdsKeyboard, keyboardComes, losesKeyboard, MOST_LOST } from '../heldKeyboard.ts';
import { DEL, KEY_V, META_CTRL, MOVE_END, PASTE } from '../keys.ts';
import type { Stance } from '../screen/stance.ts';

/** What it asks of the device. */
interface TypingNeeds {
	press(what: { css: string; text?: string }): Promise<void>;
	readonly stance: Pick<Stance, 'keyboardGone'>;
	mobile<T>(name: string, args: Record<string, unknown>): Promise<T>;
	sleep(ms: number): Promise<void>;
	call: Device['call'];
}

/** What the suite types, and Android's preview of what it copied for that. */
export class Typing {
	readonly #setup: AndroidSetup;
	readonly #e: Emulator;
	readonly #app?: BrowserApp;
	readonly #notes: Notes;
	readonly #d: TypingNeeds;
	/** When the clipboard was last filled (Date.now()), as long as Android's preview of it may still be up (`previewAway`). */
	#copied: number | undefined;
	/** How often Firefox lost the keyboard between two fields and a second tap brought it (`losesKeyboard`). */
	#lostKeyboards = 0;

	constructor(common: Common, device: TypingNeeds) {
		this.#setup = common.setup;
		this.#e = common.e;
		this.#app = common.app;
		this.#notes = common.notes;
		this.#d = device;
	}

	/** Android's preview of what the suite copied, put away before the next look at the page (clipboardPreview.ts). */
	async previewAway(): Promise<void> {
		if (this.#copied === undefined || apiLevel(this.#setup.target.api) < PREVIEW_FROM) return;
		const over = Date.now() - this.#copied > PREVIEW_STAYS;
		const ms = await putPreviewAway((args) => this.#e.sh(args), (time) => this.#d.sleep(time));
		// None yet, and it may still come on a slow machine: looked for again before the next press.
		if (ms !== undefined || over) this.#copied = undefined;
		if (ms !== undefined) console.log(`Android's preview of what was copied put away in ${ms} ms`);
	}

	/**
	 * Types text: printable ASCII a key at a time through `input text`; anything else (accents,
	 * Italian names) through the clipboard and a paste, which `input text` cannot carry. Firefox
	 * pastes on Ctrl+V, as a hardware keyboard sends it: GeckoView 115 ignored KEYCODE_PASTE ("Università"
	 * typed, "Universit" held, in each of CI run 50965071702's three prototype starts).
	 * A field's whole value (`whole`) goes to Firefox in one paste, ASCII too: typed a key at a time, a
	 * busy GeckoView put keys where its keyboard connection last saw the caret, not where it was, and
	 * the field held "m.rossi9@campus.u9nimib.it", ".rossi99@campus.unimib.itm" or "prov-cia" (Firefox
	 * 136 on the API 34 emulator, both attempts, in 3 of 5 sign-ins).
	 */
	async typeText(text: string, whole = false) {
		if (whole && this.#app?.engine === 'gecko') return this.#paste(text);
		for (const run of text.match(/[\x20-\x7e]+|[^\x20-\x7e]+/g) ?? []) {
			if (/^[\x20-\x7e]+$/.test(run)) await this.#e.type(run);
			else await this.#paste(run);
		}
	}

	async #paste(text: string) {
		await this.#d.mobile('setClipboard', { content: Buffer.from(text).toString('base64'), contentType: 'plaintext' });
		this.#copied = Date.now();
		if (this.#app?.engine === 'gecko') await this.#d.mobile('pressKey', { keycode: KEY_V, metastate: META_CTRL });
		else await this.#e.keyevent(PASTE);
		await this.#d.sleep(200);
	}

	async fill(what: { css: string }, text: string): Promise<void> {
		const { browser, api } = this.#setup.target;
		// Up before the tap, and not put away by the suite itself in this press (screen/stance.ts `hideKeyboard`): Firefox lost it.
		const loses = losesKeyboard(browser, apiLevel(api)) && this.#lostKeyboards < MOST_LOST && (await this.#e.keyboardShown());
		const from = Date.now();
		await this.#d.press(what);
		const lost = loses && this.#d.stance.keyboardGone < from;
		const again = await keyboardComes(
			{
				shown: () => this.#e.keyboardShown(),
				held: async () => (lost || holdsKeyboard(browser, apiLevel(api))) && (await this.#d.call('inSignIn', [what.css], { again: true })),
				tapAgain: () => this.#d.press(what),
				sleep: (ms) => this.#d.sleep(ms),
				none: () => Error(`${describeControl(what)}: no keyboard came up for the field`)
			},
			20_000
		);
		if (again) {
			const line = `${describeControl(what)}: ${lost ? 'Firefox lost the keyboard at the tap from one field of a sign-in form to the other' : 'the WebView held the keyboard back at the first tap in a sign-in form'}; a second one brought it${lost ? ` (${++this.#lostKeyboards} of at most ${MOST_LOST} on this device)` : ''}`;
			console.log(line);
			this.#notes.actionNotes.push(line);
		}
		// The keyboard's own animation, after which letters reach the field.
		await this.#d.sleep(400);
		// A slow emulator now and then loses a letter: the field is read back, as a person looks at it.
		for (let attempt = 1; ; attempt++) {
			await this.typeText(text, true);
			await this.#d.sleep(500);
			const value = await valueWritten(() => this.#d.call('written', [what.css], { again: true }), text, (ms) => this.#d.sleep(ms));
			if (value === text) return this.previewAway();
			if (value === null) throw Error(`${describeControl(what)}: the field is gone after typing`);
			if (attempt === 2) throw Error(`${describeControl(what)}: typed "${text}", the field holds "${value}"`);
			console.warn(`${describeControl(what)}: typed "${text}", the field holds "${value}"; typing it again`);
			await this.#e.keyevent(MOVE_END);
			for (let i = 0; i < [...value].length; i++) await this.#e.keyevent(DEL);
		}
	}
}
