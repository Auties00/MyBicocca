export const fromHex = (hex: string) => Uint8Array.from(hex.match(/../g)!, (b) => parseInt(b, 16));

export const toHex = (bytes: ArrayBuffer | undefined) =>
	bytes && [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
