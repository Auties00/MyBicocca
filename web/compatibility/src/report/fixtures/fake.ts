// A device and a site that only remember what was asked of them, for the report's tests.
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { Target } from '../../config/schema.ts';
import type { Device, DeviceInfo } from '../../devices/device.ts';
import type { Site } from '../../site/contract.ts';
import type { Context } from '../../suite/context.ts';

export interface Calls {
	films: string[];
	stopped: number;
	screenshots: number;
}

export function fakeDevice(info: Partial<DeviceInfo> = {}, calls: Calls = { films: [], stopped: 0, screenshots: 0 }) {
	const png = new PNG({ width: 4, height: 4 });
	png.data.fill(255);
	let popups = ['Translate this page?'];
	const device = {
		info: {
			platform: 'desktop',
			browser: 'chrome',
			browserVersion: '138.0.7204.49',
			system: 'Ubuntu 24.04',
			device: 'ubuntu-24.04',
			screen: '1280x800',
			touch: false,
			...info
		},
		/** The same device: what is asked of a lease is asked of it. */
		lease(): Device & { abandon(): void } {
			return Object.assign(Object.create(this) as Device, { abandon: () => {} });
		},
		async screenshot() {
			calls.screenshots++;
			return PNG.sync.write(png);
		},
		async call(name: string) {
			if (name === 'url') return 'http://127.0.0.1:4173/home';
			if (name === 'source') return '<!DOCTYPE html><html><body>home</body></html>';
			throw Error('not in the fake');
		},
		popups: {
			async answer() {
				const answered = popups;
				popups = [];
				return answered;
			},
			async windows() {
				return [];
			}
		},
		film: {
			async start(file: string) {
				calls.films.push(file);
				writeFileSync(file, 'film');
			},
			async stop() {
				calls.stopped++;
			}
		}
	};
	return device as unknown as Device;
}

export function fakeSite() {
	return {
		errors: ['GET /api/esse3 500'],
		requests: ['/home', '/api/esse3'],
		worker: ['installed'],
		answers: 2,
		network: 'ok',
		fixture: 'normal',
		versions: { prod: '1000', demo: '2000' }
	} as unknown as Site;
}

export function fakeContext(results: string, device = fakeDevice()): Context {
	return {
		target: Target.parse({
			kind: 'desktop',
			id: 'ubuntu-24.04-chrome',
			runner: 'ubuntu-24.04',
			browser: 'chrome',
			pictures: true
		}),
		site: fakeSite(),
		results,
		launch: async () => device,
		restartsLeft: 3,
		unprevented: new Set()
	};
}
