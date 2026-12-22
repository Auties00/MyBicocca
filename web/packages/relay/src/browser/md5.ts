/**
 * Minimal pure-TypeScript RFC 1321 MD5 for verifying Moodle's `launch.php` callback signature
 * (`md5($CFG->wwwroot . $passport)`). Web Crypto intentionally omits MD5.
 */
export function md5Hex(input: string): string {
	const bytes = new TextEncoder().encode(input);
	const bitLen = bytes.length * 8;
	const paddedLen = (((bytes.length + 8) >> 6) + 1) << 6;
	const buf = new Uint8Array(paddedLen);
	buf.set(bytes);
	buf[bytes.length] = 0x80;
	const view = new DataView(buf.buffer);
	view.setUint32(paddedLen - 8, bitLen >>> 0, true);
	view.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000), true);

	let a0 = 0x67452301;
	let b0 = 0xefcdab89;
	let c0 = 0x98badcfe;
	let d0 = 0x10325476;

	for (let offset = 0; offset < paddedLen; offset += 64) {
		const m = new Uint32Array(16);
		for (let i = 0; i < 16; i++) m[i] = view.getUint32(offset + i * 4, true);

		let a = a0;
		let b = b0;
		let c = c0;
		let d = d0;

		for (let i = 0; i < 64; i++) {
			let f: number;
			let g: number;
			if (i < 16) {
				f = (b & c) | (~b & d);
				g = i;
			} else if (i < 32) {
				f = (d & b) | (~d & c);
				g = (5 * i + 1) & 15;
			} else if (i < 48) {
				f = b ^ c ^ d;
				g = (3 * i + 5) & 15;
			} else {
				f = c ^ (b | ~d);
				g = (7 * i) & 15;
			}
			const temp = d;
			d = c;
			c = b;
			const sum = (a + f + K[i] + m[g]) >>> 0;
			const shift = S[i];
			b = (b + ((sum << shift) | (sum >>> (32 - shift)))) >>> 0;
			a = temp;
		}

		a0 = (a0 + a) >>> 0;
		b0 = (b0 + b) >>> 0;
		c0 = (c0 + c) >>> 0;
		d0 = (d0 + d) >>> 0;
	}

	return toHexLE(a0) + toHexLE(b0) + toHexLE(c0) + toHexLE(d0);
}

const S = [
	7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14,
	20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6,
	10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
];

const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000));

function toHexLE(word: number): string {
	let out = '';
	for (let i = 0; i < 4; i++) {
		out += ((word >>> (i * 8)) & 0xff).toString(16).padStart(2, '0');
	}
	return out;
}

/**
 * Verifies and decodes a Moodle `launch.php` callback `token=` payload (`signature:::wsToken:::privateToken`).
 * Checks `signature === md5(siteUrl + passport)` to prevent token injection or replay.
 */
export function verifyAndParseLaunchToken(
	encoded: string,
	siteUrl: string,
	passport: string
): { wsToken: string; privateToken: string | null } | null {
	try {
		const raw = encoded.trim();
		if (raw === '') return null;
		const normalized = decodeURIComponent(raw).replace(/-/g, '+').replace(/_/g, '/');
		const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
		const decoded = atob(padded);
		const parts = decoded.split(':::');
		const signature = parts[0]?.trim().toLowerCase() ?? '';
		const wsToken = parts[1]?.trim() ?? '';
		const privateToken = parts[2]?.trim() || null;
		if (!wsToken) return null;

		const cleanSite = siteUrl.replace(/\/+$/, '');
		const expected1 = md5Hex(`${cleanSite}${passport}`);
		const expected2 = md5Hex(`${cleanSite}/${passport}`);
		if (signature !== expected1 && signature !== expected2) return null;
		return { wsToken, privateToken };
	} catch {
		return null;
	}
}
