import { isTypingTarget } from './platform.ts';

/**
 * Lets a tap on a button land while someone is typing. A press first moves the focus, and as it leaves
 * the field Chrome on Android scrolls the page as if the keyboard had already gone: the button slides
 * away under the finger, which lifts over something else, and the tap is lost. So the focus waits for
 * the click, then goes to what was pressed, without scrolling to it. For a pen as for a finger, and
 * for a press that does not say what made it: only a mouse is sure to have no keyboard on the screen.
 *
 * Components that keep the focus in the field on purpose (the editor's tools) cancel `mousedown`
 * themselves and are left alone.
 */
export function installPressWhileTyping(page: Document = document): () => void {
	let mouse = true;
	let pressed: HTMLElement | undefined;

	const pointerdown = (event: PointerEvent) => {
		mouse = event.pointerType === 'mouse';
	};
	const mousedown = (event: MouseEvent) => {
		pressed = undefined;
		if (mouse || event.defaultPrevented || event.button !== 0) return;
		if (!isTypingTarget(page.activeElement) || !(event.target instanceof Element)) return;
		const control = event.target.closest<HTMLElement>('button, a[href], [role="button"], summary');
		if (!control || control.contains(page.activeElement)) return;
		event.preventDefault();
		pressed = control;
	};
	/* Before the control's own handlers: they find the focus where a press always leaves it. */
	const click = (event: MouseEvent) => {
		const control = pressed;
		pressed = undefined;
		if (control && event.target instanceof Node && control.contains(event.target)) {
			control.focus({ preventScroll: true });
		}
	};

	page.addEventListener('pointerdown', pointerdown, true);
	page.addEventListener('mousedown', mousedown);
	page.addEventListener('click', click, true);
	return () => {
		page.removeEventListener('pointerdown', pointerdown, true);
		page.removeEventListener('mousedown', mousedown);
		page.removeEventListener('click', click, true);
	};
}
