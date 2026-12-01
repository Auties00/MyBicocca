const SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];

/**
 * The MD5 of `text` in hex, which Web Crypto doesn't offer. Moodle signs its mobile launch links
 * with it; nothing here relies on it being collision resistant.
 */
export function md5(text: string): string {
	const bytes = [...new TextEncoder().encode(text)];
	const bits = bytes.length * 8;
	bytes.push(0x80);
	while (bytes.length % 64 !== 56) bytes.push(0);
	for (let i = 0; i < 8; i++) bytes.push(Math.floor(bits / 2 ** (8 * i)) & 0xff);

	const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
	for (let offset = 0; offset < bytes.length; offset += 64) {
		const word = (index: number) =>
			bytes[offset + 4 * index] |
			(bytes[offset + 4 * index + 1] << 8) |
			(bytes[offset + 4 * index + 2] << 16) |
			(bytes[offset + 4 * index + 3] << 24);
		let [a, b, c, d] = state;
		for (let i = 0; i < 64; i++) {
			const round = i >> 4;
			const mix = [(b & c) | (~b & d), (d & b) | (~d & c), b ^ c ^ d, c ^ (b | ~d)][round];
			const index = [i, 5 * i + 1, 3 * i + 5, 7 * i][round] % 16;
			const constant = Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32);
			const sum = (a + mix + constant + word(index)) | 0;
			const shift = SHIFTS[round * 4 + (i % 4)];
			[a, d, c, b] = [d, c, b, (b + ((sum << shift) | (sum >>> (32 - shift)))) | 0];
		}
		[a, b, c, d].forEach((value, i) => (state[i] = (state[i] + value) | 0));
	}
	return state
		.flatMap((value) =>
			[0, 8, 16, 24].map((shift) => ((value >>> shift) & 0xff).toString(16).padStart(2, '0'))
		)
		.join('');
}
