/** A PDF shown over the page, where there is no tab to show it in (see `openPdf`). */
export interface ShownPdf {
	bytes: Uint8Array;
	/** The file's name. */
	name: string;
	/** What the document is, for its heading. */
	title: string;
}

class PdfOverPage {
	/** What `PdfSheet` shows. */
	file = $state.raw<ShownPdf>();
	/** Another object once what was asked for before must not be shown any more. */
	#asked = {};

	/**
	 * Called as a document is asked for: gives what shows it once loaded, unless `drop` came between or
	 * another was asked for, which is the one wanted then.
	 */
	ask(): (file: ShownPdf) => void {
		const asked = (this.#asked = {});
		return (file) => {
			if (asked === this.#asked) this.file = file;
		};
	}

	/**
	 * Closes the document, and leaves out one still loading: the page it was asked for on has gone, or
	 * the account whose document it is.
	 */
	drop(): void {
		this.#asked = {};
		this.file = undefined;
	}
}

export const pdfOverPage = new PdfOverPage();
