// Pixel work in a worker thread (the marker search, the viewport crop, the drawing check), so the
// event loop (the site, adb reverse, the probe) keeps running while a screenshot is decoded. One
// worker per process, started when needed, never keeping the process alive, ended by `stopMarkers`.
import { Worker } from 'node:worker_threads';
import type { Point } from '../device.ts';
import type { Seen } from '../native.ts';
import type { Bounds } from './ui.ts';

let worker: Worker | undefined;
let next = 0;
const waiting = new Map<number, { done: (value: unknown) => void; fail: (error: Error) => void }>();

function start(): Worker {
	if (worker) return worker;
	const w = new Worker(new URL('./markers-worker.ts', import.meta.url));
	w.unref();
	w.on('message', ({ id, value, error }: { id: number; value?: unknown; error?: string }) => {
		const call = waiting.get(id);
		waiting.delete(id);
		if (error !== undefined) call?.fail(Error(error));
		else call?.done(value);
	});
	const stop = (error: Error) => {
		// A worker replaced since only ends its own calls, never the new worker's.
		if (worker !== w) return;
		worker = undefined;
		for (const call of waiting.values()) call.fail(error);
		waiting.clear();
	};
	w.on('error', stop);
	w.on('exit', (code) => stop(Error(`The pixel worker stopped (exit ${code})`)));
	worker = w;
	return w;
}

/**
 * Sends a screenshot to the worker. A Buffer that owns its whole memory is moved, not copied, and
 * must not be used after (screenshots are used once); a slice of a shared pool is copied.
 */
function ask<T>(message: Record<string, unknown>, png: Buffer): Promise<T> {
	const w = start();
	const id = next++;
	const own = png.byteOffset === 0 && png.byteLength === png.buffer.byteLength && png.buffer instanceof ArrayBuffer;
	const data = own ? new Uint8Array(png.buffer, 0, png.byteLength) : new Uint8Array(png);
	return new Promise<T>((done, fail) => {
		waiting.set(id, { done: done as (value: unknown) => void, fail });
		w.postMessage({ ...message, id, png: data }, [data.buffer as ArrayBuffer]);
	});
}

/** The marker search, and whether the screenshot shows the page as it is now (native.ts `look`); the screenshot is consumed. */
export const findMarkersOff = (png: Buffer, near?: { at: Point; radius: number }) => ask<Seen>({ op: 'find', near }, png);
/** Whether the markers are gone (near where they were); the screenshot is consumed. */
export const markersGoneOff = (png: Buffer, near?: { at: Point; radius: number }) => ask<boolean>({ op: 'gone', near }, png);
/** A part of the screenshot, as PNG; the screenshot is consumed. */
export const cropOff = async (png: Buffer, box: Bounds) => Buffer.from(await ask<Uint8Array>({ op: 'crop', box }, png));
/** A screenshot in the panel's pixels, given in the display's (pixels.ts `unfit`); the screenshot is consumed. */
export const unfitOff = async (png: Buffer, screen: { width: number; height: number }) =>
	Buffer.from(await ask<Uint8Array>({ op: 'unfit', screen }, png));
/** Whether the screen draws anything; the screenshot is consumed. */
export const drawingOff = (png: Buffer) => ask<boolean>({ op: 'drawing' }, png);
/** Whether one colour fills the page on the screen; the screenshot is consumed. */
export const filledOff = (png: Buffer, colour: string, least?: number) => ask<boolean>({ op: 'filled', colour, least }, png);

/** Ends the worker (the device's close, tests). */
export async function stopMarkers() {
	const w = worker;
	worker = undefined;
	for (const call of waiting.values()) call.fail(Error('The pixel worker was stopped'));
	waiting.clear();
	await w?.terminate();
}
