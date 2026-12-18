import { formatWord, masked, versionWord } from './format.ts';
import { BitMatrix } from './matrix.ts';
import { eccCodewords } from './reedSolomon.ts';
import {
	alignmentCentres,
	blockLayout,
	codewordCount,
	dimensionOf,
	functionModules,
	type ErrorLevel
} from './version.ts';

/*
 * Draws text as a QR code (ISO/IEC 18004), in byte mode, the smallest version that holds it. It
 * writes what read.ts reads, with the same tables, so the reader is its test.
 */

const BYTE_MODE = 0b0100;
const PAD = [0xec, 0x11];

class BitWriter {
	readonly bits: number[] = [];

	write(value: number, length: number): void {
		for (let bit = length - 1; bit >= 0; bit--) this.bits.push((value >>> bit) & 1);
	}
}

function dataCapacity(version: number, level: ErrorLevel): number {
	const { eccLength, count } = blockLayout(version, level);
	return codewordCount(version) - eccLength * count;
}

/** The data codewords of `bytes` in byte mode, padded to the version's capacity. */
function dataCodewords(bytes: Uint8Array, version: number, level: ErrorLevel): Uint8Array | null {
	const capacity = dataCapacity(version, level);
	const writer = new BitWriter();
	writer.write(BYTE_MODE, 4);
	writer.write(bytes.length, version <= 9 ? 8 : 16);
	for (const byte of bytes) writer.write(byte, 8);
	if (writer.bits.length > capacity * 8) return null;
	writer.write(0, Math.min(4, capacity * 8 - writer.bits.length));
	writer.write(0, (8 - (writer.bits.length % 8)) % 8);
	const codewords = new Uint8Array(capacity);
	for (let i = 0; i < writer.bits.length / 8; i++) {
		let byte = 0;
		for (let bit = 0; bit < 8; bit++) byte = (byte << 1) | writer.bits[i * 8 + bit];
		codewords[i] = byte;
	}
	for (let i = writer.bits.length / 8, pad = 0; i < capacity; i++, pad++) {
		codewords[i] = PAD[pad % 2];
	}
	return codewords;
}

/** The data split into blocks, each with its error correction, interleaved as the symbol holds them. */
function interleaved(data: Uint8Array, version: number, level: ErrorLevel): Uint8Array {
	const { eccLength, count } = blockLayout(version, level);
	const total = codewordCount(version);
	const shortCount = count - (total % count);
	const shortData = Math.floor(total / count) - eccLength;
	const blocks: { data: Uint8Array; ecc: Uint8Array }[] = [];
	for (let j = 0, next = 0; j < count; j++) {
		const length = j < shortCount ? shortData : shortData + 1;
		const part = data.subarray(next, next + length);
		next += length;
		blocks.push({ data: part, ecc: eccCodewords(part, eccLength) });
	}
	const out: number[] = [];
	for (let i = 0; i <= shortData; i++) {
		for (const block of blocks) if (i < block.data.length) out.push(block.data[i]);
	}
	for (let i = 0; i < eccLength; i++) for (const block of blocks) out.push(block.ecc[i]);
	return Uint8Array.from(out);
}

/** The finders, timing, alignment patterns and the dark module, which no mask touches. */
function drawPatterns(matrix: BitMatrix, version: number): void {
	const size = matrix.width;
	const finder = (left: number, top: number) => {
		for (let y = 0; y < 7; y++) {
			for (let x = 0; x < 7; x++) {
				const ring = Math.max(Math.abs(x - 3), Math.abs(y - 3));
				matrix.set(left + x, top + y, ring !== 2);
			}
		}
	};
	finder(0, 0);
	finder(size - 7, 0);
	finder(0, size - 7);
	for (let i = 8; i < size - 8; i++) {
		matrix.set(i, 6, i % 2 === 0);
		matrix.set(6, i, i % 2 === 0);
	}
	const centres = alignmentCentres(version);
	const last = centres.length - 1;
	for (const [i, row] of centres.entries()) {
		for (const [j, column] of centres.entries()) {
			if ((i === 0 && (j === 0 || j === last)) || (i === last && j === 0)) continue;
			for (let y = -2; y <= 2; y++) {
				for (let x = -2; x <= 2; x++) {
					matrix.set(column + x, row + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
				}
			}
		}
	}
	matrix.set(8, size - 8, true);
}

/** The format word twice and, from version 7, the version word twice, where read.ts looks. */
function drawInformation(matrix: BitMatrix, version: number, level: ErrorLevel, mask: number) {
	const size = matrix.width;
	const word = formatWord(level, mask);
	const first: [number, number][] = [
		[0, 8],
		[1, 8],
		[2, 8],
		[3, 8],
		[4, 8],
		[5, 8],
		[7, 8],
		[8, 8],
		[8, 7],
		[8, 5],
		[8, 4],
		[8, 3],
		[8, 2],
		[8, 1],
		[8, 0]
	];
	const second: [number, number][] = [];
	for (let y = size - 1; y >= size - 7; y--) second.push([8, y]);
	for (let x = size - 8; x < size; x++) second.push([x, 8]);
	for (const copy of [first, second]) {
		copy.forEach(([x, y], index) => matrix.set(x, y, ((word >>> (14 - index)) & 1) === 1));
	}
	if (version < 7) return;
	const bits = versionWord(version);
	let index = 0;
	for (let i = 5; i >= 0; i--) {
		for (let j = size - 9; j >= size - 11; j--) {
			const dark = ((bits >>> (17 - index)) & 1) === 1;
			matrix.set(j, i, dark);
			matrix.set(i, j, dark);
			index++;
		}
	}
}

/** The codewords in the zigzag read.ts follows, masked. */
function drawCodewords(
	matrix: BitMatrix,
	reserved: BitMatrix,
	codewords: Uint8Array,
	mask: number
): void {
	const size = matrix.width;
	let bit = 0;
	let upward = true;
	for (let right = size - 1; right > 0; right -= 2) {
		if (right === 6) right = 5;
		for (let count = 0; count < size; count++) {
			const y = upward ? size - 1 - count : count;
			for (let x = right; x > right - 2; x--) {
				if (reserved.get(x, y)) continue;
				const byte = bit >>> 3;
				const value = byte < codewords.length && ((codewords[byte] >>> (7 - (bit & 7))) & 1) === 1;
				matrix.set(x, y, value !== masked(mask, y, x));
				bit++;
			}
		}
		upward = !upward;
	}
}

/** The standard's penalty for a masked symbol: runs, blocks, finder-like patterns, imbalance. */
function penalty(matrix: BitMatrix): number {
	const size = matrix.width;
	const at = (x: number, y: number) => matrix.get(x, y);
	let score = 0;
	for (const horizontal of [true, false]) {
		for (let a = 0; a < size; a++) {
			let run = 1;
			const line: boolean[] = [];
			for (let b = 0; b < size; b++) line.push(horizontal ? at(b, a) : at(a, b));
			for (let b = 1; b <= size; b++) {
				if (b < size && line[b] === line[b - 1]) {
					run++;
					continue;
				}
				if (run >= 5) score += run - 2;
				run = 1;
			}
			for (let b = 0; b + 7 <= size; b++) {
				const finderLike =
					line[b] &&
					!line[b + 1] &&
					line[b + 2] &&
					line[b + 3] &&
					line[b + 4] &&
					!line[b + 5] &&
					line[b + 6];
				if (!finderLike) continue;
				const lightBefore = [1, 2, 3, 4].every((k) => b - k < 0 || !line[b - k]);
				const lightAfter = [7, 8, 9, 10].every((k) => b + k >= size || !line[b + k]);
				if (lightBefore || lightAfter) score += 40;
			}
		}
	}
	let dark = 0;
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			if (at(x, y)) dark++;
			if (x + 1 < size && y + 1 < size) {
				const value = at(x, y);
				if (at(x + 1, y) === value && at(x, y + 1) === value && at(x + 1, y + 1) === value) {
					score += 3;
				}
			}
		}
	}
	score += Math.floor(Math.abs((dark * 20) / (size * size) - 10)) * 10;
	return score;
}

/**
 * The modules of a QR code holding `text` as UTF-8, at `level` or, when it doesn't fit, the
 * lowest level that does. Throws when the text is too long for any QR code.
 */
export function encodeQr(text: string, level: ErrorLevel = 'M'): BitMatrix {
	const bytes = new TextEncoder().encode(text);
	const levels: ErrorLevel[] = level === 'L' ? ['L'] : [level, 'L'];
	for (const tried of levels) {
		for (let version = 1; version <= 40; version++) {
			const data = dataCodewords(bytes, version, tried);
			if (data === null) continue;
			const codewords = interleaved(data, version, tried);
			const reserved = functionModules(version);
			let best: BitMatrix | undefined;
			let bestScore = Infinity;
			for (let mask = 0; mask < 8; mask++) {
				const matrix = new BitMatrix(dimensionOf(version));
				drawPatterns(matrix, version);
				drawCodewords(matrix, reserved, codewords, mask);
				drawInformation(matrix, version, tried, mask);
				const score = penalty(matrix);
				if (score < bestScore) {
					best = matrix;
					bestScore = score;
				}
			}
			return best!;
		}
	}
	throw new RangeError('Text too long for a QR code');
}

/** The dark modules as one SVG path, a unit square each, for a `viewBox` of the symbol's size. */
export function qrPath(matrix: BitMatrix): string {
	let path = '';
	for (let y = 0; y < matrix.height; y++) {
		for (let x = 0; x < matrix.width; x++) {
			if (matrix.get(x, y)) path += `M${x} ${y}h1v1h-1z`;
		}
	}
	return path;
}
