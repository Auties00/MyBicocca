/** A number, or a few words, that says how something is. */
export interface Figure {
	value: string;
	/** What it is, in a few words after it. */
	text: string;
	color?: string;
	/** Words instead of a number, which would be too large. */
	words?: boolean;
}
