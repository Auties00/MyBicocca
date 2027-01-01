// How the pin commands ask: what is asked again, after how long, and for how long an answer is waited for.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { HttpError } from '../download.ts';
import { json, request, text, type Net } from './net.ts';

/** A network that gives these answers in turn, and the last one from then on. */
function network(...answers: (() => Response | Promise<Response>)[]) {
	const asked: RequestInit[] = [];
	const net: Net = {
		fetch: async (_, init = {}) => {
			asked.push(init);
			return answers[Math.min(asked.length, answers.length) - 1]();
		},
		page: () => Promise.reject(Error('no page is asked for'))
	};
	return { net, asked };
}

test('a busy server is asked again once it has had the time it asked for', async () => {
	const { net, asked } = network(() => new Response(null, { status: 429, headers: { 'retry-after': '42' } }), () => new Response('here'));
	const waits: unknown[] = [];
	const wait = (error: unknown, attempt: number) => {
		waits.push([error instanceof HttpError && error.retryAfter, attempt]);
		return 0;
	};
	assert.equal(await text(net, 'https://h/list', {}, { wait }), 'here');
	assert.deepEqual([waits, asked.length], [[[42_000, 1]], 2]);
});

test('an answer that breaks off half-way is asked for again', async () => {
	const broken = new ReadableStream({
		start(body) {
			body.enqueue(new TextEncoder().encode('he'));
			body.error(new TypeError('terminated'));
		}
	});
	const { net } = network(() => new Response(broken), () => new Response('here'));
	assert.equal(await text(net, 'https://h/list', {}, { wait: () => 0 }), 'here');
});

test('a refusal and a wrong answer are final: asked once', async () => {
	const gone = network(() => new Response(null, { status: 404 }));
	await assert.rejects(text(gone.net, 'https://h/list', {}, { wait: () => 0 }), /https:\/\/h\/list: HTTP 404/);
	const changed = network(() => Response.json({ tag: 1 }));
	await assert.rejects(json(changed.net, 'https://h/latest', z.object({ tag_name: z.string() }), {}, { wait: () => 0 }), /unexpected answer.*tag_name/s);
	assert.deepEqual([gone.asked.length, changed.asked.length], [1, 1]);
});

test('a server busy to the end: its answer for who reads the status, an error for who reads the text', async () => {
	const busy = () => network(() => new Response(null, { status: 503 }));
	const first = busy();
	assert.equal((await request(first.net, 'https://h/', {}, { attempts: 3, wait: () => 0 })).status, 503);
	assert.equal(first.asked.length, 3);
	await assert.rejects(text(busy().net, 'https://h/', {}, { wait: () => 0 }), /HTTP 503/);
});

test('a server that never answers is given up', async () => {
	const net: Net = {
		fetch: (_, init) => new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))),
		page: () => Promise.reject(Error('no page is asked for'))
	};
	// A timeout's timer alone keeps no process running.
	const alive = setInterval(() => {}, 1000);
	try {
		await assert.rejects(text(net, 'https://h/', {}, { attempts: 2, timeoutMs: 10, wait: () => 0 }), { name: 'TimeoutError' });
	} finally {
		clearInterval(alive);
	}
});
