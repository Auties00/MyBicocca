/** The file waiting for the tap that opens the share sheet (`download` in files.ts), if any. */
class SaveSheet {
	/** Kept while its dialog closes. */
	file = $state.raw<File>();
	open = $state(false);

	offer(file: File): void {
		this.file = file;
		this.open = true;
	}

	drop(): void {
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
