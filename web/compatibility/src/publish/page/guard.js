// The report page's only guards for the addresses it takes from its files (latest.json, runs.json,
// report.json, links/*.json). page.js links nothing else; src/publish/publish.test.ts tests these.
// Loaded before page.js, as a script of the page's own origin (index.html).
'use strict';

(() => {
	/** A run's folder as the pull request's page names it (src/publish/page/upload.ts, folderOf). */
	const RUN_FOLDER = /^\.\.\/\.\.\/runs\/\d+\/\d+\/$/;

	/** Whether latest.json's or runs.json's folder is a run of this bucket, seen from a pull request's page. */
	const runFolder = (folder) => typeof folder === 'string' && RUN_FOLDER.test(folder);

	/** A path inside the run's folder `base`, as a URL; anything that could leave it is refused. */
	function runFile(path, base) {
		if (typeof path !== 'string' || !path || /^[a-z][a-z0-9+.-]*:/i.test(path) || /^[/\\]/.test(path) || path.includes('\\') || path.split('/').includes('..')) return undefined;
		try {
			const u = new URL(path.split('/').map(encodeURIComponent).join('/'), base);
			const root = new URL(base);
			return u.origin === root.origin && u.pathname.startsWith(root.pathname) ? u : undefined;
		} catch {
			return undefined;
		}
	}

	/** A link to elsewhere: https only, and only to github.com when `github`. */
	function outside(url, github) {
		try {
			const u = new URL(url);
			if (u.protocol !== 'https:') return undefined;
			if (github && u.hostname !== 'github.com') return undefined;
			return u;
		} catch {
			return undefined;
		}
	}

	globalThis.ReportGuard = Object.freeze({ runFolder, runFile, outside });
})();
