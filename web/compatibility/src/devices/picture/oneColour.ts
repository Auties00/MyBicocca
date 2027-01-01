/**
 * Whether the screen between the bars (rows of the picture) is one colour: nothing of a page drawn there yet. Every
 * fourth pixel each way is looked at; two in a thousand may differ (the home bar).
 */
export function allOneColour(picture: { width: number; height: number; data: Uint8Array }, top: number, bottom: number): boolean {
	const counts = new Map<number, number>();
	let seen = 0;
	for (let y = Math.max(0, Math.ceil(top)); y < Math.min(picture.height, Math.floor(bottom)); y += 4)
		for (let x = 0; x < picture.width; x += 4) {
			const i = (y * picture.width + x) * 4;
			const colour = (picture.data[i] << 16) | (picture.data[i + 1] << 8) | picture.data[i + 2];
			counts.set(colour, (counts.get(colour) ?? 0) + 1);
			seen++;
		}
	return seen > 0 && seen - Math.max(...counts.values()) <= seen * 0.002;
}
