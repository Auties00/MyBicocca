/** The label printed on the case, drawn on a sheet of this size whatever it ends up on. */
export const SHEET = { width: 380, height: 440 };

const INK = '#171518';

/** The label's name fades in on cases big enough to read it; smaller ones stay blank. */
export const legible = (size: number) => Math.min(Math.max((size - 50) / 12, 0), 1);

export function drawLabel(
	ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
	font: string,
	label: string,
	below: string
): void {
	const { width: w, height: h } = SHEET;
	ctx.save();
	ctx.lineWidth = 3;
	ctx.lineCap = 'butt';
	ctx.lineJoin = 'miter';
	ctx.setLineDash([]);
	ctx.strokeStyle = 'rgb(24 22 26 / 0.3)';
	ctx.beginPath();
	for (const [x, dx] of [
		[14, 18],
		[w - 14, -18]
	])
		for (const [y, dy] of [
			[16, 18],
			[h - 16, -18]
		]) {
			ctx.moveTo(x, y + dy);
			ctx.lineTo(x, y);
			ctx.lineTo(x + dx, y);
		}
	ctx.stroke();

	ctx.textAlign = 'center';
	ctx.textBaseline = 'alphabetic';
	const line = (text: string, size: number, middle: number) => {
		ctx.font = `700 ${size}px ${font}`;
		// Roboto's own ascent and descent, so the text sits as on the phone.
		ctx.fillText(text, w / 2, middle + ((0.927 - 0.244) / 2) * size);
	};
	const widthOf = (text: string, size: number) => {
		ctx.font = `700 ${size}px ${font}`;
		return Math.max(ctx.measureText(text).width, 1);
	};
	const name = label.trim() || '—';
	ctx.fillStyle = INK;
	line(name, Math.min(200, (180 * w * 0.92) / widthOf(name, 180)), h / 2 - (below ? 28 : 0));
	if (below) {
		ctx.globalAlpha *= 0.86;
		line(below, Math.min(Math.max((48 * w * 0.72) / widthOf(below, 48), 24), 40), h - 56);
	}
	ctx.restore();
}
