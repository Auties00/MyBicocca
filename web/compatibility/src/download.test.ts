// A pinned file's download that brings nothing, or only drops, is given up and tried once more; one that is only slow is not.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { type ServerResponse, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { downloadPinned } from './download.ts';
import { SetupStopped } from './setup/steadily.ts';

const BODY = 'a browser, or as good as one';
const sha256 = createHash('sha256').update(BODY).digest('hex');

/** Downloads from a server that answers as `answer` does, told which request it is. */
async function from(answer: (response: ServerResponse, request: number) => void, longest = 30_000) {
	let requests = 0;
	const server = createServer((_request, response) => answer(response, ++requests));
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const dir = mkdtempSync(join(tmpdir(), 'download-'));
	const file = join(dir, 'file');
	const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/file`;
	try {
		await downloadPinned(url, sha256, file, { quiet: 1500, longest, log: () => {} });
		return { requests, text: readFileSync(file, 'utf8') };
	} catch (error) {
		return { requests, error };
	} finally {
		server.closeAllConnections();
		server.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

test('one that stands still is tried once more, whether nothing came at all or it broke off', { timeout: 60_000 }, async () => {
	for (const stand of [() => {}, (response: ServerResponse) => void response.write(BODY.slice(0, 5))])
		assert.deepEqual(await from((response, request) => (request === 1 ? stand(response) : response.end(BODY))), { requests: 2, text: BODY });
});

test('and the second time ends the setup: the machine’s fault', { timeout: 60_000 }, async () => {
	const { requests, error } = await from((response) => void response.write(BODY.slice(0, 5)));
	assert.equal(requests, 2);
	assert.ok(error instanceof SetupStopped, String(error));
	assert.match(error.message, /^The machine's setup stopped: http:.* brought nothing for 2 s, twice$/);
});

test('one that brings only drops is given up too, when it has taken too long', { timeout: 60_000 }, async () => {
	const { requests, error } = await from((response) => {
		const timer = setInterval(() => response.write('.'), 100);
		response.on('close', () => clearInterval(timer));
	}, 3000);
	assert.equal(requests, 2);
	assert.ok(error instanceof SetupStopped, String(error));
	assert.match(error.message, /was not through after 3 s, twice$/);
});

test('one that is only slow is let go on, past the limit', { timeout: 60_000 }, async () => {
	const { requests, text } = await from((response) => {
		let at = 0;
		const timer = setInterval(() => {
			response.write(BODY[at++]);
			if (at === BODY.length) {
				clearInterval(timer);
				response.end();
			}
		}, 100);
	});
	assert.deepEqual([requests, text], [1, BODY]);
});
