// Test doubles for publish: an S3 client whose requests never leave the process (a bucket in memory
// that honours If-Match and If-None-Match as R2 does), and GitHub's API.
import { NoSuchKey, S3Client, S3ServiceException } from '@aws-sdk/client-s3';
import { R2Store } from '../store.ts';

export function mockedS3() {
	const sent: { command: string; input: Record<string, unknown> }[] = [];
	const objects = new Map<string, { body: Buffer; etag: string }>();
	/** Keys whose next write answers 412, as if another writer had just changed them. */
	const raceOn = new Set<string>();
	let version = 0;
	const s3 = new S3Client({
		region: 'auto',
		endpoint: 'https://account.r2.cloudflarestorage.com',
		credentials: { accessKeyId: 'id', secretAccessKey: 'secret' }
	});
	const failed = () => new S3ServiceException({ name: 'PreconditionFailed', $fault: 'client', $metadata: { httpStatusCode: 412 } });
	s3.middlewareStack.add(
		(_next, context) => async (args) => {
			const input = args.input as Record<string, unknown> & { Key: string };
			sent.push({ command: context.commandName!, input });
			if (context.commandName === 'PutObjectCommand') {
				const existing = objects.get(input.Key);
				if (raceOn.delete(input.Key)) {
					objects.set(input.Key, { body: existing?.body ?? Buffer.from('{"version":1}'), etag: `"${++version}"` });
					throw failed();
				}
				if ((input.IfNoneMatch === '*' && existing) || (input.IfMatch && existing?.etag !== input.IfMatch)) throw failed();
				const body = input.Body;
				const bytes = typeof body === 'string' ? Buffer.from(body) : Buffer.isBuffer(body) ? body : Buffer.from(body as Uint8Array);
				const etag = `"${++version}"`;
				objects.set(input.Key, { body: bytes, etag });
				return { output: { $metadata: { httpStatusCode: 200 }, ETag: etag }, response: {} };
			}
			if (context.commandName === 'GetObjectCommand') {
				const found = objects.get(input.Key);
				if (!found) throw new NoSuchKey({ message: 'The key does not exist', $metadata: { httpStatusCode: 404 } });
				return { output: { $metadata: { httpStatusCode: 200 }, ETag: found.etag, Body: { transformToByteArray: async () => found.body } }, response: {} };
			}
			throw Error(`Not in the mock: ${context.commandName}`);
		},
		{ step: 'initialize', name: 'inMemoryBucket', priority: 'high' }
	);
	const put = (key: string, body: string | Buffer) => objects.set(key, { body: Buffer.from(body), etag: `"${++version}"` });
	return { s3, sent, objects, raceOn, put, store: new R2Store(s3, 'bucket', 'https://r2.example/') };
}

/** GitHub's API, answering from a table of paths; every request is recorded. */
export function mockedGitHub(answers: Record<string, unknown>) {
	const asked: string[] = [];
	const fetcher = (async (input: string | URL | Request) => {
		const path = String(input).replace('https://api.github.com', '');
		asked.push(path);
		const key = Object.keys(answers).find((k) => path === k || path.startsWith(k + '?'));
		if (key === undefined) return new Response('{"message":"Not Found"}', { status: 404 });
		return new Response(JSON.stringify(answers[key]), { status: 200, headers: { 'content-type': 'application/json' } });
	}) as typeof fetch;
	return { fetcher, asked };
}
