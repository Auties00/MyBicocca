// What Safari keeps for a site is taken from its database where its menu does not put it back (settings.ts
// `forgetSites`): the menu that stayed open on an iPhone 16 Pro Max, iOS 18.6, cost two jobs their other 583
// scenarios (CI run 52878852159). The device is a stand-in; the database is SQLite's own.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { test } from 'node:test';
import { tempFolder } from '../../core/temp.ts';
import { DeviceDied, DeviceFault } from '../device.ts';
import { tellsOfACrash, tellsOfTheBrowser } from './provision.ts';
import { forgetSites, restore } from './settings.ts';
import { deniesCamera, denyCamera, forgetSitesIn } from './sitePreferences.ts';
import { bodySize } from '../../config/iosText.ts';

const ORIGIN = 'http://127.0.0.1:4000';

/** Safari on a phone 440 points wide, at 300% of Page Zoom, whose menu shows nothing. */
function phone({ forgets = true, named = 'safari' } = {}) {
	const did: string[] = [];
	let percent = 300;
	const base = { colorScheme: 'light', textScale: 1, reducedMotion: false, zoom: { percent: 100 }, desktopSite: { on: false }, bars: 'top' };
	const core = {
		target: { browser: named },
		bundle: 'com.apple.mobilesafari',
		blank: `${ORIGIN}/__ci/blank`,
		sim: { udid: 'UDID' },
		mappings: new Map(),
		baseline: () => base,
		state: { ...base, zoom: { percent: 300, origin: ORIGIN } as { percent: number; origin?: string } }
	};
	/** Nothing of Safari's menu is found, nor can be pressed. */
	const browser = new Proxy({}, { get: (_, call) => async () => (/^find/.test(String(call)) ? [] : Promise.reject(new DeviceFault("Safari's page menu stayed open"))) });
	const d = {
		core,
		token: { check() {} },
		native: { browser, native: async () => {}, window: async () => ({ width: 440, height: 956 }), bundle: 'com.apple.mobilesafari' },
		sim: () => ({ terminateApp: async () => void did.push('end') }),
		open: async (url: string) => void did.push(`open ${url}`),
		reopenNow: async (url: string) => void did.push(`start ${url}`),
		ready: async () => {},
		screenPoints: async () => ({ webView: { x: 0, y: 0, width: 440, height: 800 } }),
		viewport: async () => ({ innerWidth: Math.round(44000 / percent) }),
		sees: async () => ({ dark: false, reducedMotion: false, bodyText: bodySize(1) }),
		script: async () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X)'
	} as unknown as Parameters<typeof forgetSites>[0];
	const forget = async (udid: string) => {
		did.push(`forget ${udid}`);
		if (forgets) percent = 100;
		return ['preference_values'];
	};
	return { d, core, did, forget };
}

const stuck = new DeviceFault("Safari's page menu stayed open");

test('a zoom the menu does not put back is forgotten by Safari itself, stopped for it, and nothing is left to put back', async () => {
	const { d, core, did, forget } = phone();
	await restore(d, forget);
	assert.deepEqual(did, [`open ${ORIGIN}/__ci/blank`, 'end', 'forget UDID', `start ${ORIGIN}/__ci/blank`]);
	assert.deepEqual(core.state.zoom, { percent: 100 });
	assert.deepEqual(core.state.desktopSite, { on: false });
	// The next reset asks nothing of the menu.
	did.length = 0;
	await restore(d, forget);
	assert.deepEqual(did, []);
});

test('a page still zoomed after it is an error, and the zoom stays known', { timeout: 30_000 }, async () => {
	const { d, core, forget } = phone({ forgets: false });
	await assert.rejects(forgetSites(d, stuck, forget), /Page Zoom 100%: the page is 147 CSS pixels wide, not about 440/);
	assert.equal(core.state.zoom.percent, 300);
});

test('a zoom nothing can prove, for want of a web view, is an error too', async () => {
	const { d, core, forget } = phone();
	(d as { screenPoints: unknown }).screenPoints = async () => ({ screen: { width: 440, height: 956 } });
	await assert.rejects(forgetSites(d, stuck, forget), /no web view/);
	assert.equal(core.state.zoom.percent, 300);
});

test("only a failure of the device's side is answered so, and only in Safari", async () => {
	const { d, did, forget } = phone();
	await assert.rejects(forgetSites(d, new DeviceDied('gone'), forget), DeviceDied);
	const other = phone({ named: 'firefox' });
	await assert.rejects(forgetSites(other.d, stuck, other.forget), DeviceFault);
	assert.deepEqual([...did, ...other.did], []);
});

test("every table with a row per site is emptied, and the camera's answer for all sites stays", async () => {
	await using folder = await tempFolder('sites');
	const file = join(folder.path, 'PerSitePreferences.db');
	using db = new DatabaseSync(file);
	db.exec(`CREATE TABLE preference_values (id INTEGER PRIMARY KEY, domain TEXT, preference TEXT, preference_value);
		CREATE TABLE default_preferences (id INTEGER PRIMARY KEY, preference TEXT, default_value);
		CREATE TABLE "of ""others""" (domain TEXT);
		CREATE TABLE metadata (key TEXT, value TEXT, site INTEGER REFERENCES preference_values (id));
		INSERT INTO preference_values (domain, preference, preference_value) VALUES ('127.0.0.1', 'PageZoom', 3);
		INSERT INTO "of ""others""" VALUES ('127.0.0.1');
		INSERT INTO metadata VALUES ('version', '7', 1);`);
	// Safari's own answer, allowing it, is there before.
	db.exec("INSERT INTO default_preferences (preference, default_value) VALUES ('PerSitePreferencesCamera', 2), ('PerSitePreferencesAutoplay', 3)");
	assert.equal(deniesCamera(file), false);
	denyCamera(file);
	const tables = forgetSitesIn(file);
	assert.deepEqual(tables.sort(), ['of "others"', 'preference_values']);
	const count = (table: string) => db.prepare(`SELECT count(*) AS n FROM "${table.replaceAll('"', '""')}"`).get()!['n'];
	assert.deepEqual([...tables, 'metadata'].map(count), [0, 0, 1]);
	const answers = db.prepare('SELECT preference, default_value AS answer FROM default_preferences ORDER BY id').all();
	assert.deepEqual(answers.map((row) => [row['preference'], row['answer']]), [['PerSitePreferencesAutoplay', 3], ['PerSitePreferencesCamera', 1]]);
	assert.equal(deniesCamera(file), true);
});

test("a camera's answer the database does not keep is an error", async () => {
	await using folder = await tempFolder('sites');
	const file = join(folder.path, 'PerSitePreferences.db');
	using db = new DatabaseSync(file);
	db.exec(`CREATE TABLE default_preferences (preference TEXT, default_value);
		CREATE TRIGGER allowed AFTER INSERT ON default_preferences BEGIN UPDATE default_preferences SET default_value = 2; END;`);
	assert.throws(() => denyCamera(file), /kept the camera's default at 2 after it was set to 1 \(Deny\)/);
});

test("Safari's default_preferences table must have the columns written", async () => {
	await using folder = await tempFolder('sites');
	const file = join(folder.path, 'PerSitePreferences.db');
	using db = new DatabaseSync(file);
	assert.throws(() => denyCamera(file), /no default_preferences .*: no such table$/);
	assert.equal(deniesCamera(file), false);
	db.exec('CREATE TABLE default_preferences (preference TEXT, value)');
	assert.throws(() => denyCamera(file), /no default_preferences .*: preference, value$/);
});

test("the simulator's shell and the driver are kept with the browser's crashes, other programs' are not", () => {
	for (const name of ['SpringBoard-2026-12-31-031500.ips', 'backboardd-2026-12-31-031500.ips', 'WebDriverAgentRunner-Runner-2026-12-31.ips', 'com.apple.WebKit.WebContent-2026-12-31.ips', 'MobileSafari-2026-12-31.ips'])
		assert.ok(tellsOfTheBrowser(name), name);
	for (const name of ['Spotlight-2026-12-31.ips', 'node-2026-12-31.ips', 'Finder_2026-12-31.crash']) assert.ok(!tellsOfTheBrowser(name), name);
});

test("of the simulator's log, what tells of an end is kept, and XCTest's own lines are not", () => {
	for (const line of [
		'2026-12-31 04:35:31.639 E  MobileSafari[25353:11718] [com.apple.WebKit:Process] WebProcessProxy::didClose: terminated',
		'2026-12-31 04:35:31.639 F  com.apple.WebKit.WebContent[1:2] [com.apple.WebKit:Loading] a fault was logged'
	])
		assert.ok(tellsOfACrash(line), line);
	for (const line of [
		'2026-12-31 04:35:31.639 Df MobileSafari[25353:11718] [com.apple.dt.xctest:Default] XCTPerformOnMainRunLoop[MT]: MT responded in time',
		'2026-12-31 04:35:31.639 Df MobileSafari[25353:11718] [com.apple.WebKit:Default] a page was shown'
	])
		assert.ok(!tellsOfACrash(line), line);
});
