/**
 * Puts retaken screenshots in the place of the committed ones, where they really differ.
 *
 *     npm run screens:accept -- <folder of retaken pictures> <folder of committed pictures>
 *
 * Compares what is drawn, pixel by pixel, not the files: the same picture, packed by another
 * version of a browser or device, leaves the committed file as it is. A picture that differs, or is
 * new, is packed more tightly without changing a pixel. Changes nothing outside the
 * second folder. Exits with 0 also when nothing differs, with 1 when a file can't be read.
 */
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { dirname, resolve } from 'node:path';
import sharp from 'sharp';

const [from, to, ...rest] = process.argv.slice(2);
if (!from || !to || rest.length > 0) {
	console.error('npm run screens:accept -- <retaken pictures> <committed pictures>');
	process.exit(2);
}

const pixelsOf = (file: Buffer) =>
	sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

/**
 * Machines round a few pixels of a shadow or a curve one step of colour up or down. That is no
 * difference, as long as it is this little in this few of them: a new shade, however close to the
 * old one, colours a whole surface.
 */
const ROUNDING = { steps: 2, share: 1 / 10_000 };

/** How many pixels are drawn otherwise; every one when the size is another. */
async function difference(before: Buffer, after: Buffer): Promise<number> {
	const [a, b] = await Promise.all([pixelsOf(before), pixelsOf(after)]);
	const pixels = b.info.width * b.info.height;
	if (a.info.width !== b.info.width || a.info.height !== b.info.height) return pixels;
	if (a.data.equals(b.data)) return 0;
	let differing = 0;
	let most = 0;
	for (let at = 0; at < b.data.length; at += 4) {
		let steps = 0;
		for (let channel = at; channel < at + 4; channel += 1) {
			steps = Math.max(steps, Math.abs(a.data[channel] - b.data[channel]));
		}
		if (steps > 0) differing += 1;
		most = Math.max(most, steps);
	}
	return most <= ROUNDING.steps && differing <= pixels * ROUNDING.share ? 0 : differing;
}

/** Browsers and devices keep an alpha channel, also where nothing shows through: a fifth of the file. */
async function pack(file: Buffer): Promise<Buffer> {
	const { isOpaque } = await sharp(file).stats();
	const picture = isOpaque ? sharp(file).removeAlpha() : sharp(file);
	return picture.png({ compressionLevel: 9 }).toBuffer();
}

const mb = (bytes: number) => `${(bytes / 1024 ** 2).toFixed(1)} MB`;

const pictures = (await readdir(from, { recursive: true }))
	.map((file) => file.replaceAll('\\', '/'))
	.filter((file) => file.endsWith('.png'))
	.sort();
const changed: string[] = [];
const added: string[] = [];
let written = 0;

async function accept(file: string): Promise<void> {
	const retaken = await readFile(resolve(from, file));
	const place = resolve(to, file);
	const there = await stat(place).then(
		() => true,
		() => false
	);
	if (there) {
		const differing = await difference(await readFile(place), retaken);
		if (differing === 0) return;
		changed.push(`${file} (${differing} pixels)`);
	} else {
		added.push(file);
	}
	const packed = await pack(retaken);
	const smaller = packed.length < retaken.length ? packed : retaken;
	written += smaller.length;
	await mkdir(dirname(place), { recursive: true });
	// Never half a picture in the committed place.
	await writeFile(`${place}.new`, smaller);
	await rename(`${place}.new`, place);
}

const queue = [...pictures];
await Promise.all(
	Array.from({ length: availableParallelism() }, async () => {
		for (let file = queue.shift(); file !== undefined; file = queue.shift()) {
			try {
				await accept(file);
			} catch (error) {
				throw new Error(`${file}: ${error instanceof Error ? error.message : error}`);
			}
		}
	})
);

for (const line of changed.sort()) console.log(`  changed ${line}`);
for (const line of added.sort()) console.log(`  new     ${line}`);
console.log(
	`${pictures.length} retaken: ${changed.length} changed, ${added.length} new (${mb(written)}), ` +
		`${pictures.length - changed.length - added.length} the same as before`
);
