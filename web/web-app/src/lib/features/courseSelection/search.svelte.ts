import { toDataError, type DataError } from '#lib/data/errors.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { searchCourses, type CourseSearch } from './queries.ts';
import { searchPattern } from './search.ts';

/** How long the student has to stop typing before Esse3 is asked. */
const DEBOUNCE_MS = 350;

/**
 * The search for a course of another degree programme, offered in one academic year. Esse3
 * allows about sixty computed requests a minute, shared with everything else the app asks, so a
 * search waits for the typing to pause and for the one before it to answer: one request at a
 * time, and only for the latest text.
 */
export class CourseSearchController {
	text = $state('');
	/** What the latest search found; undefined before any, and while the text is too short. */
	result = $state.raw<CourseSearch>();
	searching = $state(false);
	error = $state.raw<DataError>();

	readonly #scope: SessionScope;
	readonly #year: number;
	readonly #listed: () => ReadonlySet<string>;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#request: Promise<void> | undefined;
	#run = 0;

	/**
	 * @param year The academic year searched.
	 * @param listed The `adCod`s already in the student's list, left out of what is found.
	 */
	constructor(scope: SessionScope, year: number, listed: () => ReadonlySet<string>) {
		this.#scope = scope;
		this.#year = year;
		this.#listed = listed;
	}

	/** Takes what the student typed and searches for it once they pause. */
	type(text: string): void {
		this.text = text;
		this.#schedule(DEBOUNCE_MS);
	}

	/** Searches again for the same text, after a failure. */
	retry(): void {
		this.#schedule(0);
	}

	/** Drops what is pending: the answer of a request already sent is ignored. */
	stop(): void {
		clearTimeout(this.#timer);
		this.#run++;
		this.searching = false;
	}

	#schedule(delay: number): void {
		this.stop();
		this.error = undefined;
		const pattern = searchPattern(this.text);
		if (pattern === undefined) {
			this.result = undefined;
			return;
		}
		this.searching = true;
		const run = this.#run;
		this.#timer = setTimeout(() => void this.#search(pattern, run), delay);
	}

	async #search(pattern: string, run: number): Promise<void> {
		await this.#request;
		if (run !== this.#run) return;
		const request = searchCourses(this.#scope, this.#year, pattern, this.#listed()).then(
			(result) => {
				if (run === this.#run) this.result = result;
			},
			(error: unknown) => {
				if (run === this.#run) this.error = toDataError(error);
			}
		);
		this.#request = request;
		await request;
		if (run === this.#run) this.searching = false;
	}
}
