import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { firefoxDefaults, firefoxTabs } from './provision.ts';

const plist = 'Library/Preferences/group.org.mozilla.ios.Fennec.plist';

test("Firefox's app group defaults: the group's container where simctl knows one, else the app's data container, else none", () => {
	// simctl appinfo gives containers as file URLs.
	const info = { GroupContainers: { 'group.org.mozilla.ios.Fennec': 'file:///Users/runner/Library/Developer/CoreSimulator/Devices/U/data/Containers/Shared/AppGroup/G%20H/' } };
	assert.deepEqual(firefoxDefaults(info, '/data/A'), {
		plist: join('/Users/runner/Library/Developer/CoreSimulator/Devices/U/data/Containers/Shared/AppGroup/G H', plist),
		from: 'its app group container, from simctl appinfo'
	});
	// No group container (a build without the entitlement): the data container's own.
	for (const without of [{}, { GroupContainers: {} }, { GroupContainers: { 'group.other': '/x' } }, undefined])
		assert.deepEqual(firefoxDefaults(without, '/Users/runner/Devices/U/data/Containers/Data/Application/D/'), {
			plist: join('/Users/runner/Devices/U/data/Containers/Data/Application/D', plist),
			from: 'its data container: the build has no container for the app group'
		});
	assert.equal(firefoxDefaults(undefined, ''), undefined);
	assert.equal(firefoxDefaults({ GroupContainers: {} }, ''), undefined);
});

test("Firefox's tabs are in its profile, beside the Library its defaults are in", () => {
	const profile = '/Devices/U/data/Containers/Shared/AppGroup/G/profile.profile';
	assert.deepEqual(firefoxTabs(join('/Devices/U/data/Containers/Shared/AppGroup/G', plist)), ['window-data', 'window-data-backup', 'tab-session-data'].map((name) => join(profile, name)));
});
