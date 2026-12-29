/** The least and the greatest width of the calendar's docked panel, in CSS px. */
export interface PaneBounds {
	min: number;
	max: number;
}

/** The width the panel is drawn at, as the styles limit it (`--pane-w`): its least where none is kept. */
export const drawnPane = (kept: number | undefined, { min, max }: PaneBounds): number =>
	Math.min(max, Math.max(min, kept ?? min));
