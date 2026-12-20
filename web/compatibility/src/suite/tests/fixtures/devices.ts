// The process tests' stand-in for the device modules (MYBICOCCA_TEST_DEVICES, read by src/cli/run.ts
// and src/cli/screen.ts): a browser that remembers what was asked of it, one line per event in
// MYBICOCCA_FIXTURE_LOG, each line with its configuration's results folder.
import { appendFileSync } from 'node:fs';
import { basename } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { Screen, Target } from '../../../config/schema.ts';
import { DeviceDied, type Device } from '../../../devices/device.ts';
import { lease } from '../../../devices/desktop/lease.ts';
import type { Site } from '../../../site/contract.ts';

const log = (line: string) => appendFileSync(process.env.MYBICOCCA_FIXTURE_LOG!, line + '\n');

export class FakeDevice {
	dead = false;
	readonly where: string;
	readonly info;
	constructor(target: Target, results: string) {
		this.where = basename(results);
		this.info = { platform: 'android' as const, browser: target.browser, browserVersion: '1', system: 'Android test', device: 'test', screen: 'test', touch: true };
	}
	note = (what: string) => log(`${this.where} ${what}`);
	open = async (url: string) => {
		if (this.dead) throw new DeviceDied('the fake browser died');
		this.note(`open ${url}`);
	};
	back = async () => {};
	forward = async () => {};
	reload = async () => {};
	call = (async (name: string) => {
		if (this.dead) throw new DeviceDied('the fake browser died');
		return name === 'url' ? 'http://127.0.0.1/' : name === 'source' ? '<html></html>' : true;
	}) as unknown as Device['call'];
	locate = async () => ({ x: 0, y: 0 });
	press = async () => {};
	fill = async () => {};
	swipe = async () => {};
	screenshot = async () => Buffer.alloc(0);
	reset = async () => {};
	lease = () => lease(this as unknown as Device);
	alive = async () => !this.dead;
	restart = async () => {
		await delay(100);
		this.dead = false;
		this.note('restarted');
	};
	reopen = async () => {};
	close = async () => this.note('closed');
}

export async function provision(target: Target): Promise<Record<string, string>> {
	log(`provisioned ${target.id}`);
	return { MYBICOCCA_FIXTURE_PROVISIONED: target.id };
}

export async function launch(target: Target, _screen: Screen | undefined, _site: Site, results: string): Promise<Device> {
	if (process.env.MYBICOCCA_FIXTURE_PROVISIONED !== target.id) throw Error('provisioning did not hand its environment over');
	const device = new FakeDevice(target, results);
	device.note('launched');
	return device as unknown as Device;
}
