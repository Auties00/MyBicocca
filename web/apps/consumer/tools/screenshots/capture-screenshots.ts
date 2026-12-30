// The trial's stand-in for the capture.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { crc32 } from 'node:zlib';

const args = process.argv.slice(2);
const value = (name: string) => args[args.indexOf(name) + 1];
const SHOTS = ['Calendar1', 'Map'];
if (args.includes('--plan')) {
	console.log(JSON.stringify({ shots: SHOTS, pictures: SHOTS.length, parts: ['1/2', '2/2'] }));
} else {
	const here = import.meta.dirname;
	const part = Number(value('--part').split('/')[0]);
	const file = join('en', 'desktop', 'dark', `Screenshot_${SHOTS[part - 1]}.png`);
	const to = join(value('--out'), file);
	mkdirSync(dirname(to), { recursive: true });
	copyFileSync(join(here, file), to);
	if (part === 1) {
		const bytes = readFileSync(to);
		const words = Buffer.from(`tEXtComment\0Trial ${process.env.GITHUB_RUN_ID}`, 'latin1');
		const chunk = Buffer.alloc(words.length + 8);
		chunk.writeUInt32BE(words.length - 4, 0);
		words.copy(chunk, 4);
		chunk.writeUInt32BE(crc32(words), words.length + 4);
		writeFileSync(to, Buffer.concat([bytes.subarray(0, -12), chunk, bytes.subarray(-12)]));
	}
}
