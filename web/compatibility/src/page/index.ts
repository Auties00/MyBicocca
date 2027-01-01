// Everything the suite can call in the page, by name, through Device.call (`window.__ci.<name>`).
// Arguments and results are JSON. Importing this module runs nothing: entry.ts makes it the page
// bundle.
import type { PageCore } from './contract.ts';
import { addresses } from './addresses.ts';
import { audit } from './audit.ts';
import { pageGrip } from './pageGrip.ts';
import { drawn, still, viewport, windowShown } from './dom.ts';
import { axe } from './axe.ts';
import { decodesClip, playerFailed } from './video.ts';
import { englishUi } from './english.ts';
import {
	controlled,
	keptOffline,
	pageVersion,
	dropWorker,
	hasCamera,
	map,
	paintFailures,
	playsVideo,
	states,
	supports,
	workerState,
	workerVersion,
	asksDesktop
} from './features.ts';
import { focusState, focusTooltip, keysSeen, markOpener, markTrigger, openerPressed } from './focus.ts';
import { placeMarks, textBoxes } from './drawn.ts';
import { hoverOnly } from './hover.ts';
import { inspect } from './inspect.ts';
import { fieldKept, pressMeets, scrollPlace, turnMessage } from './turnMessage.ts';
import { focusObscured, focusPlace } from './obscured.ts';
import { aimed, erase, fillWindow, holdToast, inReach, keepToast, letToastGo, liftFromBottom, marksLeft, onePlace, onePlaceStill, paint, panFrom, repaintOver, seek, target, toastOver, unseen } from './seek.ts';
import { historyMoves } from './history.ts';
import { pressArm, pressSeen, sinceScroll } from './press.ts';
import { layoutShift, layoutShiftReset } from './shift.ts';
import {
	attach,
	appearance,
	blur,
	canvasDrawn,
	center,
	click,
	closeSheet,
	closer,
	depth,
	destination,
	dialogPlaces,
	documentId,
	exists,
	fakeKeyboard,
	focused,
	focusOn,
	forget,
	frame,
	go,
	iconSize,
	layer,
	lineWidths,
	lowerSheet,
	lowest,
	fullScreen,
	media,
	openSheet,
	turnedState,
	watchRail,
	railSeen,
	scriptEnd,
	sheetRaised,
	pending,
	reachable,
	rootSize,
	smallTexts,
	source,
	standing,
	store,
	textSize,
	trace,
	lastGesture,
	url,
	written
} from './state.ts';
import { screenful, textSpacing } from './spacing.ts';
import { sweep } from './sweep.ts';
import { translate } from './translate.ts';
import { contentTexts, mainHeading, mainTexts, plainTexts } from './words.ts';

export const api = {
	// The contract's core: finding a control, and the marks native taps look for.
	seek,
	pressArm,
	pressSeen,
	sinceScroll,
	historyMoves,
	addresses,
	target,
	paint,
	erase,
	marksLeft,
	repaintOver,
	fillWindow,
	aimed,
	liftFromBottom,
	onePlace,
	onePlaceStill,
	inReach,
	panFrom,
	url,
	// Why `seek` found nothing to press, for a failure's message.
	unseen,
	// Which document this is: a step that leaves the page checks that another one came.
	documentId,

	// Steps and their waits.
	viewport,
	windowShown,
	textSize,
	lineWidths,
	rootSize,
	smallTexts,
	iconSize,
	contentTexts,
	mainTexts,
	mainHeading,
	plainTexts,
	still,
	drawn,
	inspect,
	turnMessage,
	pressMeets,
	fieldKept,
	scrollPlace,
	pageGrip,
	pending,
	exists,
	fullScreen,
	toastOver,
	holdToast,
	keepToast,
	letToastGo,
	written,
	attach,
	focused,
	keysSeen,
	focusObscured,
	focusPlace,
	focusTooltip,
	reachable,
	destination,
	center,
	focusOn,
	blur,
	click,
	go,
	frame,
	forget,
	trace,
	lastGesture,
	source,

	// Layers.
	layer,
	depth,
	lowerSheet,
	lowest,
	closer,
	openSheet,
	turnedState,
	watchRail,
	railSeen,
	scriptEnd,
	sheetRaised,
	closeSheet,
	dialogPlaces,
	standing,
	markOpener,
	markTrigger,
	openerPressed,
	focusState,

	// The layout.
	audit,
	sweep,
	fakeKeyboard,
	textSpacing,
	screenful,
	layoutShift,
	layoutShiftReset,
	hoverOnly,

	// Settings reaching the page.
	appearance,
	media,
	store,
	englishUi,
	translate,

	// What the browser offers, and what failed.
	map,
	controlled,
	supports,
	keptOffline,
	pageVersion,
	dropWorker,
	workerState,
	workerVersion,
	playsVideo,
	asksDesktop,
	playerFailed,
	decodesClip,
	hasCamera,
	canvasDrawn,
	paintFailures,
	// Where a picture of the page must show something, and where the page is in it (suite/drawn.ts).
	textBoxes,
	placeMarks,
	states,
	axe
} satisfies PageCore & Record<string, (...args: never[]) => unknown>;

export type PageApi = typeof api;
