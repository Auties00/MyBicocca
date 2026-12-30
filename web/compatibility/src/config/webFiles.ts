// The files the web app and this suite are made of: a change to one of them starts web-app.yml.
// web-app.yml lists them too, for its push and its first job; src/publish/webApp.test.ts holds the lists together.
export const WEB_FILES: readonly string[] = [
	'web/apps',
	'web/packages',
	'web/package.json',
	'web/package-lock.json',
	'web/tsconfig.base.json',
	'web/eslint.config.js',
	'web/prettier.config.js',
	'web/.npmrc',
	'web/compatibility',
	'android/feature/map/src/main/assets/map',
	'common/telemetry',
	'.github/workflows/web-app.yml',
	'.github/workflows/web-compatibility-group.yml',
	'.github/workflows/web-compatibility-prototypes.yml',
	'.github/actions'
];

/**
 * Two commits in which all of these are the same have the same app, tested the same way (publish/earlier.ts): the files above,
 * and what the app shows from elsewhere: the Android app's version and the licence. Those alone start no run.
 */
export const SAME_FILES: readonly string[] = [...WEB_FILES, 'android/apps/consumer/version.properties', 'LICENSE'];

/** Folders among them that are no part of the app or its tests: the pictures of its screens, which a bot commits (screenshots.yml). */
export const PICTURES: readonly string[] = ['web/apps/consumer/tools/screenshots/en', 'web/apps/consumer/tools/screenshots/it'];
