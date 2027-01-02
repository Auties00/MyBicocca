// What may import what (`npm run structure`). The imports that broke a rule when it was written are in
// .dependency-cruiser-known-violations.json: that list only gets shorter. After a change that mends some of them:
// npx depcruise-baseline src
const platforms = '^src/devices/(android|desktop|ios)/';
const tests = '(\\.test\\.ts$|/fixtures/|^src/(site/sampleBuilds|jumpingClock)\\.ts$)';

/** One folder's code (its tests aside) that may not import what matches. */
const never = (name, comment, from, to) => ({
	name,
	comment,
	severity: 'error',
	from: { path: from, pathNot: tests },
	to: { ...to }
});

export default {
	forbidden: [
		{
			name: 'no-circular',
			comment: 'Two files that need each other are read as one, and Node loads one of them half made.',
			severity: 'error',
			from: {},
			to: { circular: true }
		},
		never('root-below-all', 'Errors, waiting, downloads and ports know nothing of the suite.', '^src/[^/]+\\.ts$', { path: '^src/[^/]+/', pathNot: '^src/setup/' }),
		never('setup-alone', 'It sets the machine up before npm ci: nothing it imports may need a package, nor know what is set up.', '^src/setup/', {
			path: '^src/|node_modules/',
			pathNot: '^src/(setup/|core/errors\\.ts$)'
		}),
		never('core-below-all', 'Errors, waiting, programs, folders, leases and the log know nothing of the suite.', '^src/core/', {
			path: '^src/',
			pathNot: '^src/core/'
		}),
		never('contracts-below', 'What one job writes and another reads: shapes and their words, nothing that does anything.', '^src/contracts/', {
			path: '^src/',
			pathNot: '^src/(contracts|core)/|^src/config/schema\\.ts$'
		}),
		never('config-alone', 'What is tested, and on what, imports only itself and the files at the root.', '^src/config/', {
			path: '^src/[^/]+/',
			pathNot: '^src/(config|core)/'
		}),
		never('page-in-the-browser', "The page's code runs in the browser: nothing of the suite, nothing of Node.", '^src/page/', {
			path: '^src/',
			pathNot: '^src/page/'
		}),
		never('page-without-node', "The page's code runs in the browser: nothing of the suite, nothing of Node.", '^src/page/', {
			dependencyTypes: ['core']
		}),
		never('site-below-devices', 'The site serves any browser and knows none.', '^src/site/', { path: '^src/(cli|devices|pins|publish|report|suite)/' }),
		never('devices-below-suite', 'A device is driven by the suite and does not know it.', '^src/devices/', {
			path: '^src/(cli|pins|publish|report|suite)/'
		}),
		never('platforms-apart', 'What two platforms share is in devices/, not in one of them.', platforms, {
			path: platforms,
			pathNot: '^src/devices/$1/'
		}),
		never('suite-any-device', 'The suite drives a Device, whatever it is, and says what happens without knowing who reports it.', '^src/suite/', {
			path: `${platforms}|^src/(cli|pins|publish|report)/`
		}),
		{
			name: 'suite-tests-by-fixtures',
			comment: "The suite's tests take a platform's parts from its fixtures, so that its files can change without them.",
			severity: 'error',
			from: { path: '^src/suite/.*(\\.test\\.ts$|/fixtures/)' },
			to: { path: platforms, pathNot: '/fixtures/' }
		},
		{
			name: 'devices-tests-below-suite',
			comment: "A device's tests do not need the suite either: what both do together is a test of the suite's.",
			severity: 'error',
			from: { path: '^src/devices/.*(\\.test\\.ts$|/fixtures/)' },
			to: { path: '^src/suite/' }
		},
		never('report-below-publish', 'A report is written by the job, and read later by publish.', '^src/report/', {
			path: `${platforms}|^src/(cli|pins|publish|suite)/`
		}),
		never('pins-alone', 'The pins are kept by a job of their own.', '^src/pins/', { path: '^src/(cli|devices|page|publish|report|site|suite)/' }),
		never('publish-reads-reports', 'What a run left is published without what made it.', '^src/publish/', {
			path: '^src/(cli|devices|page|pins|site|suite)/'
		}),
		never('cli-on-top', 'The command line calls the rest and is called by none.', '^src/(?!cli/)', { path: '^src/cli/' }),
		never('package-alone', 'A device job installs this package only.', '^src/', {
			path: '^\\.\\./',
			// The relay's pages, which need nothing installed: the site answers as they do.
			pathNot: '/node_modules/|^\\.\\./packages/relay/src/pages\\.ts$'
		}),
		never('no-dev-dependency', 'A development dependency may be missing where the suite runs.', '^src/', {
			dependencyTypes: ['npm-dev'],
			dependencyTypesNot: ['type-only']
		}),
		{
			name: 'not-to-unresolvable',
			comment: 'An import that leads nowhere.',
			severity: 'error',
			from: {},
			to: { couldNotResolve: true }
		}
	],
	options: {
		tsPreCompilationDeps: true,
		tsConfig: { fileName: 'src/tsconfig.json' },
		exclude: { path: '^src/(devices/android/gen/|page/eslint\\.config\\.js$)' },
		doNotFollow: { path: 'node_modules' },
		enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['node', 'import', 'types', 'default'] }
	}
};
