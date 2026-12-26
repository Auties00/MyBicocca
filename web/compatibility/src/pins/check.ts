// `pins.ts check`: every pinned download still resolves, and matches what its publisher declares
// where that costs only a small file. Google Play's pins are checked on the R2 mirror, the only
// place the jobs download them from.
import { z } from 'zod';
import { messageOf } from '../errors.ts';
import type { Evidence, Pinned } from './collect.ts';
import { Env } from '../config/env.ts';
import { mirrorUrl } from '../devices/android/download.ts';
import { json, probe, realNet, request, type Net, type Options } from './net.ts';

interface Result {
	pin: Pinned;
	ok: boolean;
	/** What was confirmed, or what is wrong. */
	detail: string;
}

/** The hash a `.sha256`/`.sha256sum` file holds (alone, or before a file name). */
function hashInListing(text: string): string | undefined {
	return text.match(/\b[0-9a-f]{64}\b/i)?.[0].toLowerCase();
}

/** The hash a SHA256SUMS list gives a file. */
export function hashInSums(text: string, name: string): string | undefined {
	for (const line of text.split('\n')) {
		const [hash, listed] = line.trim().split(/\s+\*?/);
		if (listed === name && hash) return hash.toLowerCase();
	}
	return undefined;
}

/** A Debian Packages index's SHA256 and Size for a file. */
export function packageEntry(index: string, filename: string): { sha256?: string; size?: number } | undefined {
	for (const block of index.split(/\n\s*\n/)) {
		const fields = new Map(
			block.split('\n').map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 1).trim()])
		);
		if (fields.get('Filename') !== filename) continue;
		const size = Number(fields.get('Size'));
		return { sha256: fields.get('SHA256')?.toLowerCase(), ...(size > 0 ? { size } : {}) };
	}
	return undefined;
}

const DockerToken = z.object({ token: z.string().optional() });

class Checker {
	readonly #documents = new Map<string, Promise<string>>();
	readonly #tokens = new Map<string, Promise<string>>();
	readonly net: Net;
	readonly options: Options;
	/** The R2 mirror of APKMirror's and Google Play's pins, where the jobs ask first. */
	readonly mirror: string | undefined;

	constructor(net: Net, options: Options, mirror: string | undefined) {
		this.net = net;
		this.options = options;
		this.mirror = mirror;
	}

	/** A small published file, fetched once per run however many pins it confirms. */
	document(url: string): Promise<string> {
		let found = this.#documents.get(url);
		if (!found) {
			found = request(this.net, url, {}, this.options).then(async (response) => {
				if (!response.ok) throw Error(`${url}: HTTP ${response.status}`);
				return response.text();
			});
			this.#documents.set(url, found);
		}
		return found;
	}

	async check(pin: Pinned): Promise<Result> {
		try {
			const problem = await this.#problem(pin);
			return problem.ok ? { pin, ok: true, detail: problem.detail } : { pin, ok: false, detail: problem.detail };
		} catch (error) {
			return { pin, ok: false, detail: messageOf(error) };
		}
	}

	async #problem(pin: Pinned): Promise<{ ok: boolean; detail: string }> {
		switch (pin.kind) {
			case 'apkmirror':
				return this.#apkMirror(pin);
			case 'play':
				return this.#play(pin);
			case 'image':
				return this.#image(pin);
			case 'url':
				return this.#url(pin);
		}
	}

	async #url(pin: Extract<Pinned, { kind: 'url' }>): Promise<{ ok: boolean; detail: string }> {
		const { status, size } = await probe(this.net, pin.url, this.options);
		if (status < 200 || status >= 300) return { ok: false, detail: `HTTP ${status}` };
		const confirmed = [`HTTP ${status}`];
		let expectedSize = pin.size;
		if (pin.evidence) {
			const declared = await this.#declared(pin.evidence);
			if (!declared.sha256)
				return { ok: false, detail: `${pin.evidence.url} lists no hash for it` };
			if (pin.sha256 && declared.sha256 !== pin.sha256)
				return { ok: false, detail: `${pin.evidence.url} lists SHA-256 ${declared.sha256}, pinned ${pin.sha256}` };
			confirmed.push('SHA-256 as published');
			expectedSize ??= declared.size;
		}
		if (expectedSize) {
			if (size === undefined) return { ok: false, detail: `declares no size; ${expectedSize} bytes expected` };
			if (size !== expectedSize) return { ok: false, detail: `serves ${size} bytes, ${expectedSize} expected` };
			confirmed.push(`${size} bytes`);
		}
		return { ok: true, detail: confirmed.join(', ') };
	}

	async #declared(evidence: Evidence): Promise<{ sha256?: string; size?: number }> {
		const text = await this.document(evidence.url);
		switch (evidence.kind) {
			case 'listed-hash':
				return { sha256: hashInListing(text) };
			case 'sums': {
				const sha256 = hashInSums(text, evidence.name);
				if (!sha256) throw Error(`${evidence.url} lists no ${evidence.name}`);
				return { sha256 };
			}
			case 'package-index': {
				const entry = packageEntry(text, evidence.filename);
				if (!entry) throw Error(`${evidence.url} no longer lists ${evidence.filename}`);
				return entry;
			}
		}
	}

	/**
	 * The jobs ask the R2 mirror first (MYBICOCCA_APK_MIRROR): it must serve every APKMirror pin. The
	 * page itself, which shows the pinned hash, is checked where APKMirror lets this machine through;
	 * on GitHub's runners it answers with a Cloudflare challenge, which only the mirror makes harmless.
	 */
	async #apkMirror(pin: Extract<Pinned, { kind: 'apkmirror' }>): Promise<{ ok: boolean; detail: string }> {
		const confirmed: string[] = [];
		if (this.mirror) {
			const url = mirrorUrl(this.mirror, pin.sha256);
			const { status } = await probe(this.net, url, this.options);
			if (status < 200 || status >= 300) return { ok: false, detail: `the mirror answers HTTP ${status} for ${url} (node src/cli/mirror.ts)` };
			confirmed.push('mirrored');
		}
		let html: string;
		try {
			html = await this.net.page(pin.page, 'https://www.apkmirror.com/');
		} catch (error) {
			if (confirmed.length) return { ok: true, detail: `mirrored; APKMirror's page unread (${messageOf(error)})` };
			throw error;
		}
		if (!html.toLowerCase().includes(pin.sha256))
			return { ok: false, detail: `the page no longer shows SHA-256 ${pin.sha256}` };
		if (!/download\/\?key=[0-9a-f]+/.test(html)) return { ok: false, detail: 'the page has no download link' };
		return { ok: true, detail: [...confirmed, 'page shows the pinned SHA-256 and a download link'].join('; ') };
	}

	/**
	 * A Google Play release: the jobs download it from the mirror only (Google Play's token dispenser
	 * refuses GitHub's runners, so neither they nor this check can ask Google Play). The mirror must
	 * serve each of its files, at its pinned size; the jobs check each one's hash on every download.
	 */
	async #play(pin: Extract<Pinned, { kind: 'play' }>): Promise<{ ok: boolean; detail: string }> {
		if (!this.mirror) return { ok: false, detail: 'no mirror to check it on (MYBICOCCA_APK_MIRROR): the jobs download it from there only' };
		if (!pin.files.length) return { ok: false, detail: 'pins no file' };
		const missing: string[] = [];
		for (const file of pin.files) {
			const url = mirrorUrl(this.mirror, file.sha256);
			const { status, size } = await probe(this.net, url, this.options);
			if (status < 200 || status >= 300) missing.push(`${file.name}: HTTP ${status} for ${url}`);
			else if (size !== file.size) missing.push(`${file.name}: ${size ?? 'no'} bytes at ${url}, ${file.size} pinned`);
		}
		if (missing.length) return { ok: false, detail: `the mirror lacks ${missing.join('; ')} (node src/cli/mirror.ts update)` };
		return { ok: true, detail: `mirrored: ${pin.files.length} file${pin.files.length > 1 ? 's' : ''} at their pinned sizes` };
	}

	/** An anonymous pull token for a Docker Hub repository. */
	#token(repository: string): Promise<string> {
		let found = this.#tokens.get(repository);
		if (!found) {
			const url = `https://auth.docker.io/token?service=registry.docker.io&scope=repository:${repository}:pull`;
			found = json(this.net, url, DockerToken, {}, this.options).then(({ token }) => {
				if (!token) throw Error(`${url}: no token`);
				return token;
			});
			this.#tokens.set(repository, found);
		}
		return found;
	}

	/** The registry's answer for the manifest by digest: a HEAD, which Docker Hub does not count. */
	async #image(pin: Extract<Pinned, { kind: 'image' }>): Promise<{ ok: boolean; detail: string }> {
		const token = await this.#token(pin.repository);
		const response = await request(
			this.net,
			`https://registry-1.docker.io/v2/${pin.repository}/manifests/${pin.digest}`,
			{
				method: 'HEAD',
				headers: {
					Authorization: `Bearer ${token}`,
					Accept: [
						'application/vnd.oci.image.index.v1+json',
						'application/vnd.docker.distribution.manifest.list.v2+json',
						'application/vnd.docker.distribution.manifest.v2+json',
						'application/vnd.oci.image.manifest.v1+json'
					].join(', ')
				}
			},
			this.options
		);
		if (!response.ok) return { ok: false, detail: `registry answers HTTP ${response.status}` };
		const digest = response.headers.get('docker-content-digest');
		if (digest && digest !== pin.digest) return { ok: false, detail: `registry serves ${digest}` };
		return { ok: true, detail: 'digest served by the registry' };
	}
}

/** Runs each item through `work`, `limit` at a time, keeping the order. */
async function pool<T, R>(items: readonly T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
	const out: R[] = new Array(items.length);
	let next = 0;
	const worker = async () => {
		while (next < items.length) {
			const index = next++;
			out[index] = await work(items[index]);
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
	return out;
}

/** Checks every pin; APKMirror's pages one at a time, beside the rest, to stay clear of its bot wall. */
export async function checkPins(
	pins: readonly Pinned[],
	net: Net = realNet,
	options: Options = {},
	mirror = Env.pick({ MYBICOCCA_APK_MIRROR: true }).parse(process.env).MYBICOCCA_APK_MIRROR
): Promise<Result[]> {
	const checker = new Checker(net, options, mirror);
	const apk = pins.filter((p) => p.kind === 'apkmirror');
	const rest = pins.filter((p) => p.kind !== 'apkmirror');
	const [a, b] = await Promise.all([
		pool(apk, 1, (p) => checker.check(p)),
		pool(rest, options.concurrency ?? 8, (p) => checker.check(p))
	]);
	const byPin = new Map([...a, ...b].map((r) => [r.pin, r]));
	return pins.map((p) => byPin.get(p)!);
}

function where(pin: Pinned): string {
	switch (pin.kind) {
		case 'url':
			return pin.url;
		case 'apkmirror':
			return pin.page;
		case 'play':
			return `Google Play ${pin.package} ${pin.versionCode}`;
		case 'image':
			return `${pin.repository}@${pin.digest}`;
	}
}

/** The check's report: every broken pin first, then a line for each one that is fine. */
export function formatResults(results: readonly Result[]): string {
	const broken = results.filter((r) => !r.ok);
	const lines = [
		`Checked ${results.length} pinned downloads: ${results.length - broken.length} fine, ${broken.length} broken.`
	];
	if (broken.length) {
		lines.push('', 'Broken:');
		for (const r of broken) lines.push(`- ${r.pin.id} (${r.pin.source}): ${where(r.pin)}: ${r.detail}`);
	}
	lines.push('', 'Fine:');
	for (const r of results.filter((r) => r.ok)) lines.push(`- ${r.pin.id}: ${r.detail}`);
	return lines.join('\n');
}
