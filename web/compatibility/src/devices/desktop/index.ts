// Desktop browsers for the suite: `provision` once per job (src/cli/run.ts), then `launch` in each
// configuration's process. See device.ts for the Device, provision.ts for the machine, and
// ../releases.ts with releases.lock.json for old releases.
export { chromiumArgs } from './capabilities.ts';
export { launch, policyCheck } from './device.ts';
export { chromiumPrefs } from './prefs.ts';
export { provision } from './provision.ts';
