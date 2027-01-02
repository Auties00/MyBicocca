// A press: the control sought by the page, its marks found on the screen, gone again, still where it stood, and only then a
// finger there; its click waited for.
import type { Rect, Viewport } from '../../../page/contract.ts';
import { NotPressable, PressCovered, describeControl, type Device, type DeviceInfo, type Point } from '../../device.ts';
import { armClick, clicked, ClickedElsewhere, pressedAgain } from '../../clicked.ts';
import { explainMarkers, holdsStill, leftItsPlace, LIFT_EDGE, notDrawnYet, panFor, redrawPartlySeen, resizedMeanwhile, standing, stillAfterKeyboard, untilDrawn, viewMoved, viewText, wentWithPage, type Markers, type Placed } from '../../native.ts';
import type { Emulator } from '../adb.ts';
import type { BrowserApp } from '../browsers.ts';
import { checkpoint } from '../../../core/lease.ts';
import type { AndroidSetup, Common, Notes } from '../parts.ts';
import { findMarkersOff, markersGoneOff } from '../markers.ts';
import { BEHIND_MS, marksOff, seekMarkers } from '../samePicture.ts';
import { classify, isDead } from '../page.ts';
import { Covered, Moved, OutsideView, provenAfterScroll } from '../fingerScroll.ts';
import { pageView } from '../ui.ts';
import { firstLine } from '../../../errors.ts';
import { withBarOver } from '../barOverPage.ts';
import type { Evidence } from '../evidence.ts';
import type { Tabs } from '../page/tabs.ts';
import type { Scroll } from './scroll.ts';
import type { Dialogs } from '../screen/dialogs.ts';
import type { Windows } from '../screen/windows.ts';
import type { Stance } from '../screen/stance.ts';
import type { Typing } from './typing.ts';
import type { Sessions } from '../start/sessions.ts';

/**
 * The most, in CSS px, Firefox takes a page back at its end for its toolbar: 41 to 75 in 176 of them (runs 53044480963
 * to 53051495981); with a tablet's row of tabs 107 and 122 (CI run 53129632384).
 */
const TOOLBAR_MOST = { phone: 80, foldable: 80, tablet: 130 } as const;

/** What it asks of the device. */
interface PressNeeds {
	device(): Device;
	readonly sessions: Pick<Sessions, 'channel' | 'reached' | 'tree' | 'web'>;
	readonly evidence: Pick<Evidence, 'around'>;
	readonly tabs: Pick<Tabs, 'actionAt'>;
	readonly dialogs: Pick<Dialogs, 'answer'>;
	readonly windows: Pick<Windows, 'standsStill' | 'stoodStill'>;
	readonly stance: Pick<Stance, 'hideKeyboard' | 'keyboardGone'>;
	readonly scroll: Pick<Scroll, 'barOffPage' | 'fingerScroll'>;
	readonly typing: Pick<Typing, 'previewAway'>;
	pkg(): string;
	sleep(ms: number): Promise<void>;
	call: Device['call'];
}

/** The presses of one device. */
export class Press {
	readonly #setup: AndroidSetup;
	readonly #e: Emulator;
	readonly #app?: BrowserApp;
	readonly info: DeviceInfo;
	readonly #notes: Notes;
	readonly #d: PressNeeds;
	/** Firefox's bar over the page with a layer open, as the press being made found it (barOffPage): said with its failure. */
	#barOverLayer: string | undefined;
	/** Whether the press under way had its marks drawn again (`redrawPartlySeen`), and how many presses did so far. */
	#redrawn = false;
	/** Whether the press under way has put the keyboard away for its control (`#prove`): once only. */
	#keyboardAway = false;
	#redraws = 0;
	/** Whether the press under way has already moved a zoomed page to show its control (`#panTo`). */
	#panned = false;
	/** How often such a set was also painted over (`repaintOver`), the browser having left them unpainted. */
	#paintedOver = 0;

	constructor(common: Common, device: PressNeeds) {
		this.#setup = common.setup;
		this.#e = common.e;
		this.#app = common.app;
		this.info = common.info;
		this.#notes = common.notes;
		this.#d = device;
	}

	/** Where the marked control should be on screen, and how far from it to look first. */
	async #predict(what: string, rect: Rect, viewport: Viewport): Promise<{ at: Point; radius: number }> {
		const scale = viewport.devicePixelRatio * viewport.visual.scale;
		const radius = Math.max(48, (Math.max(rect.width, rect.height) * scale) / 2 + 32);
		// `mobile: viewportElementRect` is Appium's, in its web context: a page driven outside Appium
		// (geckodriver, chromedriver of its own) is placed by the page view, as Appium's own fallback does.
		if (this.#d.sessions.reached?.by === 'appium') {
			try {
				const box = await this.#d.sessions.web(async (b) => {
					const element = await b.findElement('css selector', '[data-ci-target]');
					const id = Object.values(element)[0];
					return (await b.execute('mobile: viewportElementRect', { elementId: id })) as Rect;
				});
				return { at: { x: box.x + box.width / 2, y: box.y + box.height / 2 }, radius };
			} catch (error) {
				// Chromedriver browsers always have it: a failure is the step's, not a reason to guess.
				if (isDead(error)) throw classify(error, 'Predicting the press');
				const message = firstLine(error);
				if (/unknown (command|method)|not (yet )?implemented|unsupported|not a known command/i.test(message))
					throw Error(`${what}: mobile: viewportElementRect is missing from this Appium driver (${message}): install uiautomator2 10.8 or later`);
				throw new OutsideView(`${what}: mobile: viewportElementRect failed (${message}): the control is outside the page's view`, { cause: error });
			}
		}
		const view = pageView(await this.#d.sessions.tree(), this.#d.pkg());
		if (!view) console.warn(`${what}: no page view on screen; searching the whole screen`);
		const origin = view ?? { left: 0, top: 0 };
		return {
			at: {
				x: origin.left + (rect.x + rect.width / 2 - viewport.visual.offsetLeft) * scale,
				y: origin.top + (rect.y + rect.height / 2 - viewport.visual.offsetTop) * scale
			},
			radius
		};
	}

	/**
	 * Moves a zoomed page with a finger until the marked control shows (`panFor`), as a person does; once a press.
	 * Said each time. Whether it was moved.
	 */
	async #panTo(name: string, at: Placed): Promise<boolean> {
		if (this.#app?.engine !== 'gecko' || this.#panned) return false;
		const pan = panFor(at);
		const from = pan && !(await this.#e.keyboardShown()) && (await this.#d.call('panFrom', []));
		const view = from && pageView(await this.#d.sessions.tree(), this.#d.pkg());
		if (!pan || !from || !view) return false;
		this.#panned = true;
		const { devicePixelRatio, visual } = at.viewport;
		const scale = devicePixelRatio * visual.scale;
		const [x, y] = [view.left + from.x * scale, view.top + from.y * scale];
		const inside = (value: number, low: number, high: number) => Math.min(high - 10, Math.max(low + 10, value));
		// The first few px of a finger's way only start the move: gone further, the page stops at its edge.
		const way = (px: number) => (px ? -(px + Math.sign(px) * 24) * scale : 0);
		await this.#e.swipe(x, y, inside(x + way(pan.x), view.left, view.right), inside(y + way(pan.y), view.top, view.bottom), 700);
		await this.#d.sleep(900);
		const line = `${name}: a pan away in the zoomed page (${Math.round(visual.width)} of ${at.viewport.innerWidth} px shown); moved with a finger by ${Math.round(pan.x)},${Math.round(pan.y)}`;
		console.log(`::notice title=Zoomed page moved::${this.info.browser}: ${line}`);
		this.#notes.actionNotes.push(line);
		return true;
	}

	/** Seeks the control, paints its markers, finds them, erases them: where to press. */
	async #prove(what: { css: string; text?: string }, retried = false, lifted = false, resized = false): Promise<Point> {
		const name = describeControl(what);
		if (this.#app?.engine === 'gecko') {
			const two = await this.#d.call('onePlace', []);
			if (two) {
				const line = `${name}: Firefox drew the page at ${two.pageTop} px and told it of ${two.scrollY} px; put together, as a touch does`;
				console.log(`::notice title=Page at two places::${this.info.browser}: ${line}`);
				this.#notes.actionNotes.push(line);
				await this.#d.call('onePlaceStill', []);
			}
		}
		const look = async () => {
			const sought = await this.#d.call('seek', [what]);
			// What keeps each match from a press (no box, hidden, inert…), when the selector matches.
			const why = sought === 'missing' ? await this.#d.call('unseen', [what]).catch(() => '') : '';
			return { sought, why };
		};
		let { sought, why } = await look();
		// Open and not drawn yet: a person waits for the dialog to show. Said with its time, never silent.
		if (notDrawnYet(why)) {
			const first = why;
			const { last, ms } = await untilDrawn({ sought, why }, look, (time) => this.#d.sleep(time));
			({ sought, why } = last);
			const still = notDrawnYet(why);
			console.log(`::warning title=Unseen dialog::${this.info.browser}: ${name}: ${first}; ${still ? 'still so' : `then ${sought}`} ${ms} ms after the first look`);
			if (still) why += `, still so after ${ms} ms`;
		}
		if (sought !== 'found') throw new NotPressable(`${name}: ${sought}${why ? ` (${why})` : ''}`, sought, why);
		// Scrolled to the page's end by the look, and corrected by Firefox: judged where it then stands.
		let thrownBack = false;
		if (this.#app?.engine === 'gecko') {
			const went = await this.#d.call('onePlaceStill', []);
			if (went) {
				const line = went.still
					? `${name}: the page went from ${went.from} to ${went.to} px after the scroll to it, in ${went.ms} ms`
					: `${name}: Firefox still had the page at two places after the scroll to it, told of ${went.to} px`;
				// Up by a toolbar at most is Firefox's own; anything else may be the app's, and is told in the report.
				const back = went.from - went.to;
				const own = went.still && back >= 0 && back <= TOOLBAR_MOST[this.#setup.target.family];
				thrownBack = own && back > 4;
				if (own) console.log(line);
				else {
					console.log(`::warning title=Page moved at its end::${this.info.browser}: ${line}`);
					this.#notes.actionNotes.push(line);
				}
			}
		}
		const before = await this.#d.call('target', []);
		if (!before) throw new NotPressable(`${name}: nothing is marked`, 'gone');
		if (await this.#panTo(name, before)) return this.#prove(what, retried, lifted, resized);
		let near: { at: Point; radius: number };
		try {
			near = await this.#predict(name, before.rect, before.viewport);
		} catch (error) {
			// Sought in view, and out of it a moment later: a sheet still below the screen as it opens, a page
			// drawn late after its scroll (Custom Tabs on Android 10 and 17, CI run 52878852159). Sought once more
			// where it holds still, as below, and said; one that stays outside fails.
			if (retried || !(error instanceof OutsideView) || !(await this.#stillAgain())) throw error;
			const line = `${name}: outside the page's view at the first look; looked for again once it held still`;
			console.log(line);
			this.#notes.actionNotes.push(line);
			return this.#prove(what, true, lifted, resized);
		}
		let markers: Markers = { kind: 'missing', screen: { width: 0, height: 0 } };
		/** How long the screen showed one picture with no mark in it, where the search stopped on it. */
		let frozen: number | undefined;
		// An emulator's screenshot can lag the renderer by frames, longer after a turn, and by seconds
		// on a page just drawn: a picture that is the last one again is no try, nor one without the line
		// drawn with the marks (`seekMarkers`). Said, with the time.
		const late = (what: string, ms: number) => {
			if (ms < 2000) return;
			const line = `${name}: ${what} ${(ms / 1000).toFixed(1)} s after the marks were ${what.includes('erased') ? 'erased' : 'drawn'}`;
			console.log(`::notice title=Screen behind the page::${this.info.browser}: ${line}`);
			this.#notes.actionNotes.push(line);
		};
		// `over`: with a box of the suite's own laid over the control for two frames once the marks are up
		// (`repaintOver`), so that a browser that did not paint them there paints that place anew.
		const search = async (fresh: boolean, over = false) => {
			await this.#d.call('paint', [false, fresh, true]);
			try {
				if (over) await this.#d.call('repaintOver', []);
				const seen = await seekMarkers({
					shot: () => this.#e.screenshot(),
					find: (png) => findMarkersOff(png, near),
					pause: (ms) => this.#d.sleep(ms),
					now: () => Date.now(),
					checked: checkpoint
				});
				if (seen.behind) late('the screen still showed the page as it was', seen.behind);
				return seen;
			} finally {
				await this.#d.call('erase', []).catch((error) => {
					if (isDead(error)) throw error;
				});
			}
		};
		({ markers, frozen } = await search(false));
		// Part of a set seen, or a screenshot without a mark that never changed, the keyboard down: drawn again
		// in a layer of its own and looked at once more, once a press, where the control stood still
		// (`redrawPartlySeen`). Said and counted, so that a device that needs it often shows.
		if ((markers.kind === 'covered' || frozen !== undefined) && !this.#redrawn && !(await this.#e.keyboardShown())) {
			const redraw = async () => {
				this.#redrawn = true;
				this.#redraws++;
				const fresh = await search(true);
				if (fresh.markers.kind !== 'covered' || this.#app?.engine !== 'gecko') return fresh;
				// Still part of a set: Firefox did not paint that place at all, the upper two marks over a sign-in
				// field in full view while the lowest showed, at every look and in the films (Android 12L, 720x1280,
				// CI runs 51976516744, 52122564327, 52150353281). Painted over, as erased marks it leaves are
				// (`repaintOver`), and looked for once more; only a whole set is taken, and a real cover stays.
				// Not each time is enough (a menu on Android 12L, CI run 52916731956): three at most.
				let over = fresh;
				for (let times = 0; times < 3 && over.markers.kind === 'covered'; times++) {
					this.#paintedOver++;
					over = await search(true, true);
				}
				const paintedOver = { layer: explainMarkers(fresh.markers), then: explainMarkers(over.markers) };
				return { ...(over.markers.kind === 'found' ? over : fresh), paintedOver };
			};
			const again = await redrawPartlySeen(markers, before, { target: () => this.#d.call('target', []), redraw }, frozen);
			if (again) {
				// Only a whole set is taken: with none at all in the second picture, the looks below that a set
				// seen in part has (lifted, held still) would be lost.
				if (again.seen && again.seen.markers.kind === 'found') ({ markers, frozen } = again.seen);
				// Where the box was laid over too, the note says what the layer alone showed, or what still did not.
				const over = again.seen && 'paintedOver' in again.seen ? again.seen.paintedOver : undefined;
				const times = `painted over (${this.#paintedOver} on this device)`;
				const note = !over
					? again.note
					: again.seen && again.seen.markers.kind === 'found'
						? again.note.replace(/: a whole set$/, `: ${over.layer}; ${times}: a whole set`)
						: `${again.note}; ${times}: ${over.then}`;
				const line = `${name}: ${note} (marks drawn again for ${this.#redraws} press${this.#redraws === 1 ? '' : 'es'} on this device)`;
				console.log(`::notice title=Marks drawn again::${this.info.browser}: ${line}`);
				this.#notes.actionNotes.push(line);
			}
		}
		if (markers.kind !== 'found') {
			// Under the keyboard, a person puts the keyboard away and looks again, once the control stands still:
			// a page can lay itself out again after the keyboard, later than its window grows (the app lock's
			// PIN dialog, its "Avanti" 84 px lower, Firefox on Android 10, probe run 52002289858). Said with
			// the times, after the keyboard went: when the control last moved, and when it stood still.
			if (!retried && !this.#keyboardAway && (await this.#e.keyboardShown())) {
				this.#keyboardAway = true;
				await this.#d.stance.hideKeyboard();
				const start = Date.now();
				const settled = await stillAfterKeyboard(() => this.#d.call('target', []), (ms) => this.#d.sleep(ms));
				const after = (ms: number) => `${Math.round(start - this.#d.stance.keyboardGone + ms)} ms after the keyboard went`;
				const line =
					`${name}: the keyboard put away; ` +
					(settled.moved === undefined ? 'the control did not move, ' : `the control moved last ${after(settled.moved)}, `) +
					(settled.still ? `still ${after(settled.ms)}` : `not still ${after(settled.ms)}`);
				console.log(line);
				this.#notes.actionNotes.push(line);
				// The looks after this one stay open to it, as they are to a press that had no keyboard to put away: a
				// dialog lays itself out for the whole window late on a slow emulator. The sign-in's password stood still
				// for 1 s, was proven 31 px too high, and had no second look left (Firefox through ANGLE on the tablets of
				// Android 12 and 12L, CI runs 53037942519 and 53080337889).
				return this.#prove(what, false, lifted, resized);
			}
			// A pan away by now: Firefox moves a zoomed page to what `seek` scrolled to up to 2 s later, here to
			// another button, with this one's marks already up (an unfolded foldable, CI run 52932965744).
			const since = await this.#d.call('target', []);
			if (since && (await this.#panTo(name, since))) return this.#prove(what, retried, lifted, resized);
			// At the foot of an edge-to-edge page, under Android's gesture handle: a person scrolls it up where
			// the page or a box around it has room, and looks again. Where nothing can scroll it still fails.
			// A look of its own (`lifted`): the second looks below stay open after it, Firefox's question at the
			// screen's foot above all, answered by screen/dialogs.ts `answer`.
			if (!lifted && markers.kind === 'covered') {
				const by = await this.#d.call('liftFromBottom', [LIFT_EDGE]).catch(() => 0);
				if (by > 0) {
					console.log(`${name}: partly covered at the screen's foot; lifted ${Math.round(by)} px and looked at again`);
					await this.#d.sleep(400);
					return this.#prove(what, retried, true, resized);
				}
			}
			// Caught while it still moved (a sheet sliding in, a smooth scroll): looked at once more, once
			// it holds still (`#stillAgain`).
			if (!retried && markers.kind === 'covered' && (await this.#stillAgain())) return this.#prove(what, true, lifted, resized);
			// A question of the browser's over the page (Firefox asking whether the site may keep its data,
			// when the app asks for persistent storage): a person answers it, then looks again. Said, never
			// silent.
			if (!retried) {
				const answered = (await this.#d.dialogs.answer()).map((a) => a.said);
				if (answered.length) {
					console.log(`::warning title=Browser question::${this.info.browser} asked over the page before a press: ${answered.join('; ')}`);
					return this.#prove(what, true, lifted, resized);
				}
			}
			// Gone from where it was sought: a list took the place of its shorter placeholder and pushed the
			// button under it out of the window (the onboarding's e-learning courses, the text at 130 %,
			// API 37.0, CI run 51781608218). Sought once more where it holds still; one still in its place
			// is hidden.
			const now = await this.#d.call('target', []);
			if (!retried && leftItsPlace(before.rect, now?.rect) && (await this.#stillAgain())) return this.#prove(what, true, lifted, resized);
			// A page thrown back under a control (`#proven`) can leave it half under the toolbar: some of its
			// marks show, and the page says a moment later that it stands elsewhere.
			const still = frozen === undefined ? '' : `; the screen showed the same picture for ${Math.round(frozen / 1000)} s while the marks were up`;
			if (frozen !== undefined) this.#d.windows.stoodStill = true;
			const how = `${name}: ${explainMarkers(markers)}${now ? ` (${standing(before)}, then ${standing(now)})` : ''}${still}${await this.#d.evidence.around()}`;
			if (now && wentWithPage(before, now)) throw new Moved(how);
			// Thrown back by a tablet's toolbar with its row of tabs (122 px), a row lies wholly under the app's own bar: the
			// quiz's last answer and a booking's button (android-29-tablet-firefox-1, CI run 53129632384). A finger's scroll
			// folds the toolbar there as where it is covered in part.
			throw markers.kind === 'covered' || (markers.kind === 'missing' && thrownBack) ? new Covered(how) : Error(how);
		}
		const found = markers.at;
		// A screen that has shown the page's marks draws.
		this.#d.windows.standsStill = false;
		// Gone where the set was, with a margin: a copy of the control elsewhere says nothing.
		const where = { at: found, radius: near.radius + 48 };
		const off = await marksOff({
			gone: async () => markersGoneOff(await this.#e.screenshot(), where),
			over: async () => void (this.#app?.engine === 'gecko' && (await this.#d.call('repaintOver', []))),
			pause: (ms) => this.#d.sleep(ms),
			now: () => Date.now()
		});
		if (off === null) throw Error(`${name}: the markers stayed on screen after they were erased, ${BEHIND_MS / 1000} s`);
		late('the erased markers went off the screen', off);
		const after = await this.#d.call('target', []);
		// The page view itself can move on the screen with the control's box unchanged (Firefox's toolbar
		// sliding away or back after a scroll): the visual viewport says so.
		if (after && viewMoved(before.viewport, after.viewport)) {
			if (!retried && (await this.#stillAgain())) return this.#prove(what, true, lifted, resized);
			throw new Moved(`${name}: the page moved on the screen before the press (${viewText(before.viewport)} to ${viewText(after.viewport)})${await this.#d.evidence.around()}`);
		}
		if (!after || Math.abs(after.rect.x - before.rect.x) > 1 || Math.abs(after.rect.y - before.rect.y) > 1) {
			// Still settling (Firefox 162 most of all: 72 such failures on Android 10 in CI run
			// 50965071702): proven again, once, after it held still; one that keeps moving fails.
			if (!retried && after && (await this.#stillAgain())) return this.#prove(what, true, lifted, resized);
			const message = `${name}: the control moved before the press`;
			if (!after) throw new NotPressable(`${message}: it is gone`, 'gone');
			const how = `${message} (${standing(before)} to ${standing(after)})`;
			throw wentWithPage(before, after) ? new Moved(how) : Error(how);
		}
		// Back where it stood, and maybe elsewhere as the screen showed the marks. A second look of its own (`resized`),
		// as the keyboard can come by itself after any other one; never pressed where it may have been.
		if (resizedMeanwhile(before, after)) {
			const line = `${name}: the window changed its size while the marks were looked for, and was back`;
			if (resized || !(await this.#stillAgain())) throw Error(`${line}; ${resized ? 'so it did at the second look' : 'it did not hold still after that'}`);
			console.log(`${line}; looked for again`);
			this.#notes.actionNotes.push(`${line}; looked for again`);
			return this.#prove(what, retried, lifted, true);
		}
		// The marks prove what is drawn, not who takes the tap: the page's own word on the point to be
		// pressed, next to them (a floating bar can let marks drawn above it show while it takes the tap).
		const elsewhere = await this.#d.call('aimed', []);
		if (elsewhere) throw new PressCovered(`${name}: the page says a press where it is marked meets ${elsewhere}, not the control`, elsewhere);
		return found;
	}

	/**
	 * Waits until the marked control's box is the same in two looks (`holdsStill`). Whether it held
	 * still: only then is it proven once more (`#prove`, from the start: seek,
	 * the three markers in one column, gone, the box unchanged), and pressed once, where that second
	 * proof found it. A control that never holds still fails as it was, and a set of markers seen only
	 * in part is never taken for the control. A press is made twice only where its first click reached
	 * something else while the page still moved (`press`, devices/clicked.ts `ClickedElsewhere`).
	 */
	#stillAgain(): Promise<boolean> {
		return holdsStill(
			() => this.#d.call('target', []),
			(ms) => this.#d.sleep(ms)
		);
	}

	/** Where to press; in Firefox at a page's end, once more after a finger's scroll (fingerScroll.ts). */
	async #proven(what: { css: string; text?: string }): Promise<Point> {
		this.#keyboardAway = false;
		this.#redrawn = false;
		await this.#d.typing.previewAway();
		this.#panned = false;
		// Each press's own: what an earlier one found cannot speak for it.
		this.#barOverLayer = await this.#d.scroll.barOffPage(describeControl(what));
		return provenAfterScroll({
			prove: () => this.#prove(what),
			engine: this.#app?.engine,
			keyboardShown: () => this.#e.keyboardShown(),
			layer: () => this.#d.call('layer', [], { again: true }),
			scroll: () => this.#d.scroll.fingerScroll(),
			warn: (line) => console.log(`::warning title=Finger's scroll::${this.info.browser}: ${line}`),
			note: (line) => console.log(line)
		}).catch((error: unknown) => {
			throw withBarOver(error, this.#barOverLayer);
		});
	}

	locate(what: { css: string; text?: string }): Promise<Point> {
		return this.#proven(what);
	}

	async press(what: { css: string; text?: string }, again = false): Promise<void> {
		const at = await this.#proven(what);
		const sign = this.#barOverLayer;
		const armed = await armClick(this.#d.device());
		this.#d.tabs.actionAt = Date.now();
		await this.#e.tap(at.x, at.y);
		// Ended by its click (devices/clicked.ts): nothing may scroll before it. A click that reached something
		// else is no press made: once more when the page holds still, and said with the scenario. Where Firefox's
		// bar lay over the page, a layer open, the failure says so (barOverLayer).
		const note = await clicked(this.#d.device(), what, armed).catch(async (error: unknown) => {
			if (again || !(error instanceof ClickedElsewhere) || !(await this.#stillAgain())) throw withBarOver(error, sign);
			const line = `${error.message}: pressed once more when the page held still`;
			console.log(line);
			this.#notes.actionNotes.push(line);
			this.#notes.happened.push({ event: 'pressed-again', why: 'moved' });
			await pressedAgain(error.message, () => this.press(what, true));
			return undefined;
		});
		if (note) console.log(`${describeControl(what)}: ${note}`);
	}
}
