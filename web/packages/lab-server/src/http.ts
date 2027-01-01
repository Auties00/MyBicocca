import type { ErrorBody } from './protocol.ts';

export function json(body: unknown, status = 200): Response {
	return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function fail(status: number, error: string, edit?: number): Response {
	const body: ErrorBody = edit === undefined ? { error } : { error, edit };
	return json(body, status);
}

/** The request's JSON, or undefined if it is too big or isn't JSON. */
export async function readJson(request: Request, maxBytes: number): Promise<unknown> {
	const raw = await request.arrayBuffer();
	if (raw.byteLength > maxBytes) return undefined;
	try {
		return JSON.parse(new TextDecoder().decode(raw));
	} catch {
		return undefined;
	}
}

export function picture(body: BodyInit, type: string, cache: string): Response {
	return new Response(body, {
		headers: {
			'Content-Type': type,
			'Cache-Control': cache,
			'X-Content-Type-Options': 'nosniff',
			'Content-Security-Policy': "default-src 'none'"
		}
	});
}

/** Everything in `body`, or null once it turns out bigger than `maxBytes`. */
export async function readUpTo(
	body: ReadableStream<Uint8Array>,
	maxBytes: number
): Promise<Blob | null> {
	const parts: Uint8Array[] = [];
	let size = 0;
	for await (const part of body) {
		size += part.byteLength;
		if (size > maxBytes) return null;
		parts.push(part);
	}
	return new Blob(parts);
}
