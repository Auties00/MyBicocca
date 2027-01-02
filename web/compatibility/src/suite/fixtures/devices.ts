// The process tests' stand-in for the device modules (MYBICOCCA_TEST_DEVICES, read by src/cli/run.ts
// and src/cli/screen.ts): a browser that remembers what was asked of it, one line per event in
// MYBICOCCA_FIXTURE_LOG, each line with its configuration's results folder.
import { appendFileSync } from 'node:fs';
import { basename } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { Screen, Target } from '../../config/schema.ts';
import { DeviceDied, DeviceFault, SimulatorStill, type Device } from '../../devices/device.ts';
import { lease } from '../../devices/desktop/lease.ts';
import { onExit } from '../../devices/desktop/processes.ts';
import { SetupStopped } from '../../setup/steadily.ts';
import type { Site } from '../../site/contract.ts';

const isDesktop = process.env.MYBICOCCA_FIXTURE_PLATFORM === 'desktop';

const log = (line: string) => appendFileSync(process.env.MYBICOCCA_FIXTURE_LOG!, line + '\n');

export class FakeDevice {
	dead = false;
	readonly where: string;
	readonly info;
	constructor(target: Target, results: string) {
		this.where = basename(results);
		const platform = isDesktop ? ('desktop' as const) : ('android' as const);
		this.info = { platform, browser: target.browser, browserVersion: '1', system: 'Android test', device: 'test', screen: 'test', touch: true };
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
		if (process.env.MYBICOCCA_FIXTURE_CASE === 'lost') throw Error('its window is gone');
		this.dead = false;
		this.note('restarted');
	};
	reopen = async () => {};
	close = async () => {
		this.note('closed');
		this.dead = true;
	};
	/** A desktop's film: like the real one it is ended with the process, and it takes a moment to finish. */
	film = isDesktop
		? {
				start: async () => void onExit(() => this.note('left over ended')),
				stop: async () => {
					await delay(1500);
					this.note('film finished');
				}
			}
		: undefined;
	/** The browser's own pages: with the `policies` case, ones that show no policy and no flag. */
	inspect = process.env.MYBICOCCA_FIXTURE_CASE === 'policies' ? async (url: string) => `${url}: nothing set` : undefined;
	/** A desktop's policy check (devices/desktop's policyCheck calls it on the browser itself). */
	checkPolicies = async () => {
		this.note('policies checked');
		throw Error('The browser does not show these policies active: TranslateEnabled');
	};
}

export async function provision(target: Target): Promise<Record<string, string>> {
	log(`provisioned ${target.id}`);
	if (process.env.MYBICOCCA_FIXTURE_CASE === 'setup-stopped') throw new SetupStopped('`apt-get update` brought nothing for 3 minutes, twice');
	if (process.env.MYBICOCCA_FIXTURE_CASE === 'still-at-boot') throw new SimulatorStill('The simulator gave no answer before the browser was opened: simctl boot', 120);
	// As a virtual screen started while provisioning (devices/desktop/processes.ts).
	if (isDesktop) onExit(() => log('job left over ended'));
	return { MYBICOCCA_FIXTURE_PROVISIONED: target.id };
}

let launches = 0;

export async function launch(target: Target, _screen: Screen | undefined, _site: Site, results: string): Promise<Device> {
	if (process.env.MYBICOCCA_FIXTURE_PROVISIONED !== target.id) throw Error('provisioning did not hand its environment over');
	log('launching');
	launches++;
	if (process.env.MYBICOCCA_FIXTURE_CASE === 'still' || (process.env.MYBICOCCA_FIXTURE_CASE === 'hangs-then-still' && launches === 2)) throw new SimulatorStill('The simulator gave no answer before the browser was opened: simctl appinfo', 120);
	if (process.env.MYBICOCCA_FIXTURE_CASE === 'no-session') throw new DeviceFault('ECONNRESET');
	if (process.env.MYBICOCCA_FIXTURE_CASE?.startsWith('hangs')) throw Error('Safari did not open');
	const device = new FakeDevice(target, results);
	device.note('launched');
	return device as unknown as Device;
}
