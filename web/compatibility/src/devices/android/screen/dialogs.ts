// What lies over the page without being asked for: the system's dialogs, the browser's questions, offers and dialogs of
// its own. Each is put away as a person does, and said.
import type { DeviceInfo } from '../../device.ts';
import type { Emulator } from '../adb.ts';
import type { BrowserApp } from '../browsers.ts';
import { checkLease } from '../lease.ts';
import type { Common, Notes } from '../parts.ts';
import { closeOffer, type BrowserUi } from '../browserUi.ts';
import { answerable, controls, fullScreenHint, middle, notResponding, ownDialog, type Answer, type UiNode } from '../ui.ts';
import type { Evidence } from '../evidence.ts';
import { BACK } from '../keys.ts';

/** What they ask of the device. */
interface DialogsNeeds {
	readonly evidence: Pick<Evidence, 'keepScreen'>;
	/** The browser's own UI, as browserUi.ts drives it. */
	readonly ui: BrowserUi;
	pkg(): string;
	tree(): Promise<UiNode[]>;
	sleep(ms: number): Promise<void>;
}

/** The dialogs over one browser; how often each of its offers was closed is remembered. */
export class Dialogs {
	readonly #e: Emulator;
	readonly #app?: BrowserApp;
	readonly info: DeviceInfo;
	readonly #notes: Notes;
	readonly #d: DialogsNeeds;
	/** How often each offer of the browser's own was closed (`#closeOffer`), and those closed in a step, for the next `popups.answer`. */
	readonly #offers = new Map<string, number>();
	readonly offersClosed: string[] = [];

	constructor(common: Common, device: DialogsNeeds) {
		this.#e = common.e;
		this.#app = common.app;
		this.info = common.info;
		this.#notes = common.notes;
		this.#d = device;
	}

	async fullScreenHint(wait = 3000, answer = true): Promise<string | undefined> {
		const until = Date.now() + wait;
		for (;;) {
			const hint = fullScreenHint(await this.#d.tree());
			checkLease('Looking for the full-screen hint');
			if (hint && !answer) return `${hint.node.pkg}: "${hint.title}", with "${(hint.node.text || hint.node.desc).trim()}"`;
			if (hint) {
				const at = middle(hint.node.bounds);
				await this.#e.tap(at.x, at.y);
				await this.#d.sleep(900);
				return `${hint.node.pkg}: "${(hint.node.text || hint.node.desc).trim()}" to "${hint.title}"`;
			}
			if (Date.now() >= until) return undefined;
			await this.#d.sleep(500);
		}
	}

	/**
	 * Closes an offer the browser laid over the page by itself (browserUi.ts `closeOffer`). One closed in
	 * the middle of a step (`inStep`) is said in the scenario's notes and at the next `popups.answer`.
	 */
	async closeOffer(nodes: UiNode[], inStep = false): Promise<string | undefined> {
		const closed = await closeOffer(this.#d.ui, nodes, this.#offers);
		if (closed && inStep) {
			this.#notes.actionNotes.push(closed);
			this.offersClosed.push(closed);
		}
		return closed;
	}

	/** Closes a dialog of the browser's own over the page (ui.ts `ownDialog`) with Back. Whether one was. */
	async closeOwnDialog(nodes: UiNode[]): Promise<string | undefined> {
		const dialog = ownDialog(nodes, this.#d.pkg());
		if (!dialog) return undefined;
		const kept = await this.#d.evidence.keepScreen('own-dialog');
		await this.#e.keyevent(BACK);
		await this.#d.sleep(700);
		const what = `${this.info.browser}: its own dialog over the page closed with Back (${dialog.join(' | ')})`;
		console.log(`::warning title=Browser dialog::${what}${kept}`);
		return what;
	}

	/**
	 * The fallback for popups that prevention missed: declines any question over the page from the
	 * browser or the system, outside the page's own view, and names it once.
	 */
	async answer(): Promise<Answer[]> {
		const answered: Answer[] = [];
		const pkgs = [this.#d.pkg(), 'android', 'com.android.permissioncontroller', 'com.google.android.permissioncontroller'];
		for (let round = 0; round < 5; round++) {
			const nodes = await this.#d.tree();
			// Chrome's offer to translate sits over the top of the page and is swiped away, as a person does.
			const translate = controls(nodes, /^translate (page|this page)|^tradurre|^traduci (la |questa )?pagina/i)[0];
			if (translate) {
				const at = middle(translate.bounds);
				await this.#e.swipe(at.x, at.y, at.x, Math.max(0, at.y - 400), 250);
				answered.push({ kind: 'question', said: `${this.info.browser}: offer to translate swiped away` });
				await this.#d.sleep(700);
				continue;
			}
			// The system's "isn't responding" dialog (waited on for the browser, the other app closed) or another app's "keeps stopping" (closed).
			const stuck = notResponding(nodes, [this.info.browser, this.#app?.label ?? '']);
			if (stuck) {
				const at = middle(stuck.node.bounds);
				await this.#e.tap(at.x, at.y);
				const said = `android: "${(stuck.node.text || stuck.node.desc).trim()}" to "${stuck.title}"`;
				answered.push(stuck.crashed ? { kind: 'question', said } : { kind: 'not-responding', title: stuck.title, said });
				await this.#d.sleep(1500);
				continue;
			}
			// An offer the browser made by itself, with no button that declines (Opera's night mode).
			const offer = await this.closeOffer(nodes);
			if (offer) {
				answered.push({ kind: 'question', said: offer });
				continue;
			}
			// A dialog of the browser's own hiding the page (a link's long-press menu): once per round of answers.
			if (!answered.some((a) => a.kind === 'own-dialog')) {
				const closed = await this.closeOwnDialog(nodes);
				if (closed) {
					answered.push({ kind: 'own-dialog', said: closed });
					continue;
				}
			}
			const found = answerable(nodes, pkgs);
			if (!found) break;
			const at = middle(found.node.bounds);
			await this.#e.tap(at.x, at.y);
			answered.push({ kind: 'question', said: `${found.node.pkg || this.info.browser}: "${found.label}"${found.context ? ` to "${found.context}"` : ''}` });
			await this.#d.sleep(900);
		}
		return answered;
	}
}
