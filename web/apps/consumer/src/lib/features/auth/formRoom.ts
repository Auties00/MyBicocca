import { KeyboardReference, keyboardUp } from '#lib/shell/barsAside.ts';
import { pinchScale, visiblePart } from '#lib/ui/viewport.ts';

const LEFT_MS = 1000;
const LOOK_MS = 250;

/**
 * Whether something in `host` has the focus, inside its frames too. A tap beside the fields leaves the
 * frame itself the page's focused element in Chromium and Firefox, with the frame's focus on its body.
 */
export function holdsFocus(host: Element | null | undefined): boolean {
	let at = document.activeElement;
	if (!at || !host?.contains(at)) return false;
	while (at.localName === 'iframe') {
		const page: Document | null = (at as HTMLIFrameElement).contentDocument;
		/* Another site's: it says nothing of its focus. */
		if (!page) return true;
		at = page.activeElement;
		if (!at || at === page.body) return false;
	}
	return true;
}

/**
 * Tells `tell` when the on-screen keyboard comes up for the university's form and when it has gone,
 * by the height it leaves (`keyboardUp`). `inForm`: the form has the focus. Looked at as the window or
 * its visible part changes size, and every `LOOK_MS` for what comes with no such change:
 * - the form is given the focus with the visible part low already. On an iPhone, Safari's "save your
 *   password?" after the page before leaves it as low as the keyboard made it, and the next keyboard
 *   changes nothing (iPhone 16e, iOS 26.0);
 * - the form is without the focus for `LEFT_MS`: no keyboard, whatever the height. A window made lower
 *   meanwhile (Android's split screen) does not grow back as the keyboard goes.
 * Never at once as the focus leaves: pressing the form's button takes it from the field with the
 * keyboard still up, and the button must not move under the finger.
 */
export function followFormKeyboard(inForm: () => boolean, tell: (up: boolean) => void): () => void {
	const reference = new KeyboardReference(window.innerWidth, window.innerHeight);
	let up = false;
	let without = 0;
	const change = (now: boolean) => {
		if (now === up) return;
		up = now;
		without = 0;
		tell(up);
	};
	const shown = () => visiblePart().height * pinchScale();
	/* A visible part lower than its window is a keyboard's doing: then the window is not at its own
	   height either (Safari 26 takes from it what the page is scrolled by). */
	const measure = (editing: boolean) =>
		reference.resized(
			window.innerWidth,
			window.innerHeight,
			editing || shown() < window.innerHeight - 1
		);
	const resized = () => {
		const editing = up || inForm();
		measure(editing);
		const now = keyboardUp({
			editing,
			height: window.innerHeight,
			visualHeight: visiblePart().height,
			pinch: pinchScale(),
			tallest: reference.at(window.innerWidth, window.innerHeight)
		});
		change(now);
	};
	/* Asked, not listened for: the focus moves within the form's frame, which this page is not told. */
	const looking = setInterval(() => {
		without = inForm() ? 0 : without + LOOK_MS;
		if (!up && !without) resized();
		if (!up || without <= LEFT_MS) return;
		measure(false);
		change(false);
	}, LOOK_MS);
	const view = window.visualViewport;
	window.addEventListener('resize', resized);
	view?.addEventListener('resize', resized);
	return () => {
		clearInterval(looking);
		window.removeEventListener('resize', resized);
		view?.removeEventListener('resize', resized);
	};
}
