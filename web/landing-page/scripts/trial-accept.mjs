// The trial's stand-in for the comparison: takes the files that differ.
import { copyFileSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const [from, to] = process.argv.slice(2);
for (const name of readdirSync(from, { recursive: true }))
	if (statSync(join(from, name)).isFile() && !readFileSync(join(from, name)).equals(readFileSync(join(to, name)))) {
		copyFileSync(join(from, name), join(to, name));
		console.log(name);
	}
