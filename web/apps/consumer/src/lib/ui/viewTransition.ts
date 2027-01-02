/** Whether this browser takes `types` in `startViewTransition` (the CSS keys off them). */
const typedTransitions =
	typeof ViewTransition !== 'undefined' && 'types' in ViewTransition.prototype;

/**
 * `document.startViewTransition` with a type for the CSS, where the browser supports types. A
 * transition the browser gives up on (the window changed size, another one started) rejects its
 * promises: the change itself still happens, so that is no error of the page.
 */
export function startTypedTransition(
	update: () => void | Promise<void>,
	type: string
): ViewTransition {
	const transition = typedTransitions
		? document.startViewTransition({ update, types: [type] })
		: document.startViewTransition(update);
	for (const step of [transition.ready, transition.finished, transition.updateCallbackDone])
		step.catch(() => undefined);
	return transition;
}
