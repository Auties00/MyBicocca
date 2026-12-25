/* Counted: a dialog may open over another; only the last one closed lets the page go. */
let open = 0;

/**
 * Says on `<html>` that a modal dialog is open, and base.css keeps the page behind it still: not every
 * browser supported can find that out with :has(). Returns what takes it back.
 */
export function markModal(): () => void {
	document.documentElement.toggleAttribute('data-modal-open', ++open > 0);
	let done = false;
	return () => {
		if (done) return;
		done = true;
		document.documentElement.toggleAttribute('data-modal-open', --open > 0);
	};
}
