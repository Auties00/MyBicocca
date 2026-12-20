// R2 through its S3 API (@aws-sdk/client-s3, @aws-sdk/lib-storage). Every key is under
// `web-compatibility/`:
//   runs/<run-id>/<attempt>/<path>      a run's files: films, screenshots, traces, reports, changed
//                                       pictures and their diffs, index.html. <path> is the file's
//                                       place in the reports folder, so the HTML report's relative
//                                       links work on R2 as on disk. A local run gets a run id of its
//                                       own (`local-<time>-<random>`), never a shared folder.
//                                       Its visual.json says which pictures its comment showed.
//   baselines/<sha>/<target>/...png     the pictures of a main commit, from its jobs that passed
//   baselines/<sha>/manifest.json       each picture's key and the commit it was stored from
//   baselines/latest.json               the newest such commit; it only ever moves forward
//   history/checks.json                 the per-check history (src/publish/history.ts)
//   approvals/pr-<n>.json               the pages approved on a pull request, with their pictures
//   approvals/pr-<n>/<hash>/<key>       each approved picture, kept to compare later runs with
//
// Writes:
// - Run and baseline files are written once: create-only (`If-None-Match: *`, on PutObject and on
//   CompleteMultipartUpload alike), served as immutable. Finding one already there (412) means an
//   earlier try of the same upload stored it.
// - latest.json, checks.json and approvals/pr-<n>.json are rewritten only over the version read
//   (`If-Match: <etag>`, or `If-None-Match: *` when there was none); a lost race reads again. Cloudflare's R2 S3 API documents
//   both conditional headers on PutObject, evaluated atomically, and If-None-Match on
//   CompleteMultipartUpload (developers.cloudflare.com/r2/api/s3/api/). They are not cached.
//
// The bucket's lifecycle rules, the only ones on these folders:
// - delete objects with the prefix `web-compatibility/runs/` 14 days after they were written (as
//   long as the artifacts are kept);
// - delete objects with the prefix `web-compatibility/approvals/` 90 days after they were written
//   (an approval older than its pictures is cleared, never trusted: the page is listed unticked).
// Nothing else expires: not baselines/ (a pull request may be compared with an old main commit), not
// latest.json, not history/.
//
// The environment, all or nothing: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET
// and R2_PUBLIC_URL (the bucket's public address). Without them nothing is uploaded and the comment
// says so.
import { createReadStream, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { GetObjectCommand, PutObjectCommand, S3Client, S3ServiceException } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { z } from 'zod';
import { firstLine } from '../errors.ts';

export const ROOT = 'web-compatibility';

export const keys = {
	runs: `${ROOT}/runs`,
	run: (runId: string, attempt: string) => `${ROOT}/runs/${runId}/${attempt}`,
	approvals: (pr: number) => `${ROOT}/approvals/pr-${pr}.json`,
	approved: (pr: number, hash: string, key: string) => `${ROOT}/approvals/pr-${pr}/${hash}/${key}`,
	baselines: (sha: string) => `${ROOT}/baselines/${sha}`,
	latestBaselines: `${ROOT}/baselines/latest.json`,
	history: `${ROOT}/history/checks.json`
};

export const R2Env = z.object({
	R2_ACCOUNT_ID: z.string().regex(/^[\w-]+$/),
	R2_ACCESS_KEY_ID: z.string().min(1),
	R2_SECRET_ACCESS_KEY: z.string().min(1),
	R2_BUCKET: z.string().min(1),
	R2_PUBLIC_URL: z.url().transform((url) => url.replace(/\/+$/, ''))
});
export type R2Env = z.infer<typeof R2Env>;
const NAMES = Object.keys(R2Env.shape) as (keyof R2Env)[];

/** The R2 settings, or which of them are missing or wrong. */
export function r2Env(env: NodeJS.ProcessEnv): { ok: true; env: R2Env } | { ok: false; missing: string[] } {
	const given = Object.fromEntries(NAMES.filter((n) => env[n]).map((n) => [n, env[n]]));
	const parsed = R2Env.safeParse(given);
	if (parsed.success) return { ok: true, env: parsed.data };
	return { ok: false, missing: [...new Set(parsed.error.issues.map((i) => String(i.path[0])))] };
}

export function client(env: R2Env) {
	return new S3Client({
		region: 'auto',
		endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
		credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY },
		// R2 takes checksums only where S3 requires them.
		requestChecksumCalculation: 'WHEN_REQUIRED',
		responseChecksumValidation: 'WHEN_REQUIRED',
		maxAttempts: 5
	});
}

const TYPES: Record<string, string> = {
	'.mp4': 'video/mp4',
	'.webm': 'video/webm',
	'.mov': 'video/quicktime',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.json': 'application/json',
	'.html': 'text/html; charset=utf-8',
	'.vtt': 'text/vtt; charset=utf-8',
	'.txt': 'text/plain; charset=utf-8',
	'.log': 'text/plain; charset=utf-8',
	'.pdf': 'application/pdf'
};
export const contentType = (path: string) => TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream';

export const IMMUTABLE = 'public, max-age=31536000, immutable';
export const UNCACHED = 'no-cache';

export interface Stored {
	body: Buffer;
	etag?: string;
}

const preconditionFailed = (error: unknown) =>
	error instanceof S3ServiceException && [409, 412].includes(error.$metadata?.httpStatusCode ?? 0);

/** Thrown when a conditional write lost to another writer. */
export class Conflict extends Error {
	override name = 'Conflict';
}

export class R2Store {
	readonly client: S3Client;
	readonly bucket: string;
	readonly publicUrl: string;

	constructor(s3: S3Client, bucket: string, publicUrl: string) {
		this.client = s3;
		this.bucket = bucket;
		this.publicUrl = publicUrl.replace(/\/+$/, '');
	}

	static fromEnv(env: R2Env) {
		return new R2Store(client(env), env.R2_BUCKET, env.R2_PUBLIC_URL);
	}

	/** The public address of a key. */
	url(key: string) {
		return `${this.publicUrl}/${key.split('/').map(encodeURIComponent).join('/')}`;
	}

	/**
	 * Uploads a file from disk to a key written once, in parts when large. Returns false when the key
	 * was already there (an earlier try stored it).
	 */
	async upload(key: string, file: string, cacheControl = IMMUTABLE) {
		const size = statSync(file).size;
		try {
			await new Upload({
				client: this.client,
				params: {
					Bucket: this.bucket,
					Key: key,
					Body: size > 5 * 1024 * 1024 ? createReadStream(file) : await readFile(file),
					ContentType: contentType(file),
					CacheControl: cacheControl,
					IfNoneMatch: '*'
				},
				queueSize: 4,
				partSize: 8 * 1024 * 1024
			}).done();
			return true;
		} catch (error) {
			if (preconditionFailed(error)) return false;
			throw error;
		}
	}

	/**
	 * Writes a small object. `ifMatch` makes it conditional on the object being unchanged since read
	 * (`ifMatch: null` on it not existing yet); a lost race throws Conflict.
	 */
	async put(key: string, body: string | Buffer, options: { cacheControl?: string; type?: string; ifMatch?: string | null } = {}) {
		try {
			const answer = await this.client.send(
				new PutObjectCommand({
					Bucket: this.bucket,
					Key: key,
					Body: body,
					ContentType: options.type ?? contentType(key),
					CacheControl: options.cacheControl ?? IMMUTABLE,
					...(options.ifMatch === null ? { IfNoneMatch: '*' } : options.ifMatch ? { IfMatch: options.ifMatch } : {})
				})
			);
			return answer.ETag;
		} catch (error) {
			if (preconditionFailed(error)) throw new Conflict(`${key} changed meanwhile`);
			throw error;
		}
	}

	/** Reads an object, or undefined when there is none. */
	async get(key: string): Promise<Stored | undefined> {
		try {
			const answer = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
			const bytes = await answer.Body!.transformToByteArray();
			return { body: Buffer.from(bytes), etag: answer.ETag };
		} catch (error) {
			if (error instanceof S3ServiceException && (error.name === 'NoSuchKey' || error.$metadata.httpStatusCode === 404))
				return undefined;
			throw error;
		}
	}
}

/** A stored JSON object, checked against its schema. */
export const parseJson = <T>(schema: z.ZodType<T>, body: Buffer) => schema.parse(JSON.parse(body.toString('utf8')));

/**
 * Rewrites an object over the version read. `change` gets what is stored (undefined when nothing is)
 * and answers with what to return and the new body, or no body to leave the object as it is. When
 * another writer won meanwhile, the object is read and changed again; a write that keeps losing throws.
 */
export async function update<T>(
	store: Pick<R2Store, 'get' | 'put'>,
	key: string,
	change: (stored: Stored | undefined) => Promise<{ value: T; body?: string }>,
	options: { cacheControl?: string } = {}
): Promise<T> {
	for (let attempt = 1; ; attempt++) {
		const stored = await store.get(key);
		const { value, body } = await change(stored);
		if (body === undefined) return value;
		try {
			await store.put(key, body, { cacheControl: options.cacheControl, ifMatch: stored?.etag ?? null });
			return value;
		} catch (error) {
			if (!(error instanceof Conflict) || attempt >= 4) throw error;
		}
	}
}

/** A file of the reports folder and the key it goes to. */
export interface Transfer {
	key: string;
	file: string;
}

/** Uploads files a few at a time; one that fails is reported, and the rest go on. */
export async function uploadAll(store: Pick<R2Store, 'upload'>, files: Transfer[], concurrency = 6) {
	const todo = [...files];
	const done = new Set<string>();
	const failed: { key: string; error: string }[] = [];
	await Promise.all(
		Array.from({ length: Math.min(concurrency, todo.length) }, async () => {
			for (let one = todo.shift(); one; one = todo.shift()) {
				try {
					await store.upload(one.key, one.file);
					done.add(one.key);
				} catch (error) {
					failed.push({ key: one.key, error: firstLine(error) });
				}
			}
		})
	);
	return { done, failed };
}
