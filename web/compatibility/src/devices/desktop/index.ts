// Desktop browsers for the suite: `provision` once per job (src/cli/run.ts), then `launch` in each
// configuration's process. See device.ts for the Device, provision.ts for the machine, and
// releases.ts with releases.lock.json for old releases.
export {
	DEFAULT_SETTINGS,
	EXPECTED_POLICIES,
	launch,
	policyCheck,
	type DesktopDevice,
	type DesktopTarget,
	type LaunchOptions
} from './device.ts';
export { lease } from './lease.ts';
export { provision, type Installed, type ProvisionOptions } from './provision.ts';
