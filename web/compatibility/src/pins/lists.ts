// The lists publishers keep beside their files: one reader for each format.

/** A `SHA256SUMS` list: each file's hash, in lower case, by the name it is listed under (`<hash>  <name>`, or `<hash> *<name>`). */
export function readSums(text: string): Map<string, string> {
	const hashes = new Map<string, string>();
	for (const line of text.split('\n')) {
		const [, hash, name] = /^([\da-f]{64})\s+\*?(.+)$/i.exec(line.trim()) ?? [];
		if (hash && name) hashes.set(name, hash.toLowerCase());
	}
	return hashes;
}

/** A package as a Debian index names it. */
export interface DebianPackage {
	name?: string;
	version?: string;
	filename?: string;
	/** In lower case. */
	sha256?: string;
	size?: number;
}

/** A Debian `Packages` index: blocks of `Field: value` lines, a blank line after each; a line that goes on with the field above starts with a space, and so names no field. */
export function readPackages(index: string): DebianPackage[] {
	return index.split(/\n\s*\n/).map((block) => {
		const fields = new Map<string, string>();
		for (const line of block.split('\n')) {
			const at = line.indexOf(':');
			if (at > 0) fields.set(line.slice(0, at), line.slice(at + 1).trim());
		}
		const size = Number(fields.get('Size'));
		return {
			name: fields.get('Package'),
			version: fields.get('Version'),
			filename: fields.get('Filename'),
			sha256: fields.get('SHA256')?.toLowerCase(),
			...(size > 0 ? { size } : {})
		};
	});
}
