/** The file waiting for the tap that opens the share sheet (`download` in files.ts), if any. */
class SaveSheet {
	/** Kept while its dialog closes. */
	file = $state.raw<File>();
	open = $state(false);
	/** Another object once files asked for before must not be handed over any more. */
	#asked = {};

	/** Called as a file is asked for: tells, once it is loaded, whether `drop` came between. */
	ask(): () => boolean {
		const asked = this.#asked;
		return () => asked === this.#asked;
	}

	offer(file: File): void {
		this.file = file;
		this.open = true;
	}

	/** Takes the file back, and those still loading: the account they were asked for by has gone. */
	drop(): void {
		this.#asked = {};
		this.open = false;
		this.file = undefined;
	}

	/** Called as a component starts: a file of one `owner` is not offered to the next. */
	belongsTo(owner: () => unknown): void {
		$effect(() => {
			owner();
			return () => this.drop();
		});
	}
}

export const saveSheet = new SaveSheet();
