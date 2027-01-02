// Runs pixel work on screenshots off the main thread: the marker search (devices/native.ts), the
// viewport cut out of the screen, and the check that the screen draws anything. Decoding a full
// screenshot takes long enough to stall the site this process serves to the emulator.
import { parentPort } from 'node:worker_threads';
import type { Point } from '../device.ts';
import { look, markersGone } from '../native.ts';
import { crop, drawing, filled, unfit } from './pixels.ts';
import type { Bounds } from './ui.ts';
import { messageOf } from '../../errors.ts';

export type Request =
	| { id: number; op: 'find' | 'gone'; png: Uint8Array; near?: { at: Point; radius: number } }
	| { id: number; op: 'crop'; png: Uint8Array; box: Bounds }
	| { id: number; op: 'unfit'; png: Uint8Array; screen: { width: number; height: number } }
	| { id: number; op: 'filled'; png: Uint8Array; colour: string; least?: number }
	| { id: number; op: 'drawing'; png: Uint8Array };

parentPort!.on('message', (request: Request) => {
	try {
		const png = Buffer.from(request.png.buffer, request.png.byteOffset, request.png.byteLength);
		let value: unknown;
		if (request.op === 'find') value = look(png, request.near);
		else if (request.op === 'gone') value = markersGone(png, request.near);
		else if (request.op === 'crop' || request.op === 'unfit') {
			const out = request.op === 'crop' ? crop(png, request.box) : unfit(png, request.screen);
			const copy = new Uint8Array(out);
			parentPort!.postMessage({ id: request.id, value: copy }, [copy.buffer]);
			return;
		} else value = request.op === 'filled' ? filled(png, request.colour, request.least) : drawing(png);
		parentPort!.postMessage({ id: request.id, value });
	} catch (error) {
		parentPort!.postMessage({ id: request.id, error: messageOf(error) });
	}
});
