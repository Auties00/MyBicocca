/** A box in the window's pixels. */
export interface Box {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

export type Side = 'top' | 'bottom' | 'left' | 'right';

const opposite: Record<Side, Side> = {
	top: 'bottom',
	bottom: 'top',
	left: 'right',
	right: 'left'
};

/**
 * Where a tooltip `width` by `height` stands for its control (`anchor`) inside `room`: on the side asked
 * where it fits there, else on the opposite side, else beside the control, and never over it. A label on
 * its own button hides what it names: the CoffeecApp scanner's "Scrivi il codice" on an iPad stood on the
 * button and over half of the close button for as long as the dialog was open (ios-18.6-tablet-2, CI run
 * 51976516744), where a label placed before it had a size would land; that this was the cause is not
 * shown. Undefined while the tooltip has no size yet, and where no side leaves the control clear: it is
 * not shown then.
 */
export function tooltipAt(
	anchor: Box,
	width: number,
	height: number,
	room: Box,
	side: Side,
	gap = 8,
	margin = 8
): { left: number; top: number; side: Side } | undefined {
	if (!(width > 0) || !(height > 0)) return undefined;
	const across: Side[] =
		side === 'top' || side === 'bottom' ? ['right', 'left'] : ['bottom', 'top'];
	const sides = [side, opposite[side], ...across];
	const at = (s: Side) => {
		const left =
			s === 'left'
				? anchor.left - width - gap
				: s === 'right'
					? anchor.right + gap
					: (anchor.left + anchor.right - width) / 2;
		const top =
			s === 'top'
				? anchor.top - height - gap
				: s === 'bottom'
					? anchor.bottom + gap
					: (anchor.top + anchor.bottom - height) / 2;
		// Whether it fits on its own side, before it is held inside the room.
		const fits =
			s === 'top'
				? top >= room.top + margin
				: s === 'bottom'
					? top + height <= room.bottom - margin
					: s === 'left'
						? left >= room.left + margin
						: left + width <= room.right - margin;
		const held = {
			left: Math.min(Math.max(left, room.left + margin), room.right - width - margin),
			top: Math.min(Math.max(top, room.top + margin), room.bottom - height - margin)
		};
		const covers =
			held.left < anchor.right &&
			held.left + width > anchor.left &&
			held.top < anchor.bottom &&
			held.top + height > anchor.top;
		return { ...held, side: s, fits, covers };
	};
	const all = sides.map(at);
	const found = all.find((p) => p.fits && !p.covers) ?? all.find((p) => !p.covers);
	return found && { left: found.left, top: found.top, side: found.side };
}
