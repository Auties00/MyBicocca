/** The first letters of the first two words of a name; of an email, only its first letter. */
export function initials(name: string): string {
	const words = name
		.split('@')[0]
		.split(name.includes('@') ? /$/ : /\s+/)
		.filter(Boolean);
	return words
		.slice(0, 2)
		.map((w) => [...w][0])
		.join('')
		.toUpperCase();
}

export const HUES = [28, 62, 118, 158, 196, 232, 268, 306];

/** The same colour for the same person, wherever they show up. */
export function hueOf(id: string): number {
	let h = 0;
	for (const c of id) h = (Math.imul(h, 31) + c.codePointAt(0)!) >>> 0;
	return HUES[h % HUES.length];
}

export const avatarColour = (hue: number) =>
	`light-dark(oklch(44% 0.085 ${hue}), oklch(82% 0.075 ${hue}))`;
export const AVATAR_INK = 'light-dark(#ffffff, #1a0d10)';
