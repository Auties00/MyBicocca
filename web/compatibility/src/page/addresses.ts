// Where the page stood since a press, for the one kind of step that asks it (`at` with `passing`): a page
// that goes on by itself after some seconds may be gone before a slow device looks. It looks at the address
// a few times a second between `keep` and `drop`, and only then: nothing of the page's or the app's is
// changed, and no other step reads it.

const EVERY_MS = 200;
let timer: number | undefined;
let paths: string[] = [];

/** `keep` begins at the address the page is at; `read` gives the paths seen since, the last one where it is; `drop` ends it. */
export function addresses(what: 'keep' | 'read' | 'drop'): string[] {
	const look = () => {
		if (paths[paths.length - 1] !== location.pathname) paths.push(location.pathname);
	};
	if (what !== 'read') {
		clearInterval(timer);
		timer = undefined;
		paths = [];
	}
	if (what === 'keep') timer = window.setInterval(look, EVERY_MS);
	if (what !== 'drop') look();
	return [...paths];
}
