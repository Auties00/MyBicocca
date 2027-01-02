// A home of Appium's (setup/appium.ts) with nothing to install: Appium and its Android driver are there at their pins.
// Imported before anything that reads that home as it loads; `PROGRAM` is what runs in Appium's place.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const home = mkdtempSync(join(tmpdir(), 'appium-home-'));
process.on('exit', () => rmSync(home, { recursive: true, force: true }));
const write = (folder: string, content: object) => {
	mkdirSync(join(home, folder), { recursive: true });
	writeFileSync(join(home, folder, 'package.json'), JSON.stringify(content));
};
write('.', { dependencies: { appium: '1.0.0' } });
write('android', { dependencies: { 'appium-uiautomator2-driver': '1.0.0' } });
write('node_modules/appium', { version: '1.0.0' });
write('node_modules/appium-uiautomator2-driver', { version: '1.0.0' });
process.env.MYBICOCCA_TEST_APPIUM_HOME = home;

export const PROGRAM = join(home, 'node_modules/appium/index.js');
