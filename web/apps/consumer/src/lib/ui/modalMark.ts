/* Counted: a dialog may open over another; only the last one closed lets the page go. */
let open = 0;

type Told = (top: HTMLDialogElement | undefined) => void;

/** Those of them that take the page's messages, the topmost last. */
const dialogs: HTMLDialogElement[] = [];
const told = new Set<Told>();
const tell = () => told.forEach((listener) => listener(dialogs.at(-1)));

/** Tells the topmost of the dialogs `markModal` was given, now and whenever it changes. */
export function onTopDialog(listener: Told): () => void {
	told.add(listener);
	listener(dialogs.at(-1));
	return () => told.delete(listener);
}

/**
 * Says on `<html>` that a modal dialog is open, and base.css keeps the page behind it still: not every
 * browser supported can find that out with :has(). The page's messages stand in `dialog` meanwhile
 * (ToastHost). Returns what takes it back.
 */
export function markModal(dialog?: HTMLDialogElement): () => void {
	document.documentElement.toggleAttribute('data-modal-open', ++open > 0);
	if (dialog) {
		dialogs.push(dialog);
		tell();
	}
	let done = false;
	return () => {
		if (done) return;
		done = true;
		document.documentElement.toggleAttribute('data-modal-open', --open > 0);
		if (dialog) {
			dialogs.splice(dialogs.lastIndexOf(dialog), 1);
			tell();
		}
	};
}
