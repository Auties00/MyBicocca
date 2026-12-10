import { careerScope, session, type CareerScope } from '#lib/data/session.svelte.ts';
import { reloadLessons } from '#lib/features/calendar/queries.ts';
import { CourseSelectionController } from './controller.svelte.ts';
import { sameSelection } from './manage.ts';
import type { SavedCourse } from './model.ts';
import { selectionStore } from './store.svelte.ts';

/**
 * The calendar's "Manage courses": the Courses step again for one career, which knows whether
 * anything changed since it opened and saves on the spot.
 */
export class ManageCoursesController {
	readonly courses = new CourseSelectionController();
	saving = $state(false);

	/** Whether the courses it opened on are in: nothing has changed before that. */
	#opened = $state(false);
	/** The career whose courses are loaded. */
	#career: string | undefined;
	/** The career it edits, as `open` was given it. */
	#careerId = $state<number>();
	#run = 0;

	/** The scope of the career it edits. */
	readonly scope: CareerScope | undefined = $derived.by(() => {
		const scope = session.current;
		const career = scope?.account.careers.find((item) => item.id === this.#careerId);
		return scope && career && careerScope(scope, career);
	});

	/** Whether the selection differs from the one it opened on. */
	readonly dirty: boolean = $derived(
		this.#opened && !sameSelection(this.courses.initial, this.courses.selection)
	);

	/** How many courses are checked; undefined until the courses are in. */
	readonly count: number | undefined = $derived(
		this.courses.ready ? this.courses.selection.length : undefined
	);

	/** Starts over from what is saved for the career, or from the defaults when nothing ever was. */
	async open(careerId: number): Promise<void> {
		this.#careerId = careerId;
		const scope = this.scope;
		if (!scope) return;
		const run = ++this.#run;
		this.#opened = false;
		const saved = await selectionStore(scope).load();
		if (run !== this.#run) return;
		this.courses.reset(saved);
		/* The same career's courses are on screen at once: what opens is fixed before any tap. */
		if (this.#career === careerOf(scope)) this.#mark();
		await this.#load(scope, saved, run);
	}

	/** Loads the courses again after a failure, keeping what the student changed. */
	async retry(): Promise<void> {
		const scope = this.scope;
		if (!scope) return;
		const run = ++this.#run;
		const saved = await selectionStore(scope).load();
		if (run === this.#run) await this.#load(scope, saved, run);
	}

	/**
	 * Saves the selection and has the calendar load its lessons again.
	 *
	 * @returns Whether it saved: false with nothing changed, or while a save runs.
	 */
	async save(): Promise<boolean> {
		const scope = this.scope;
		if (!scope || !this.dirty || this.saving) return false;
		this.saving = true;
		try {
			await selectionStore(scope).save(this.courses.selection);
			reloadLessons(scope);
			return true;
		} finally {
			this.saving = false;
		}
	}

	async #load(scope: CareerScope, saved: SavedCourse[] | undefined, run: number): Promise<void> {
		await this.courses.load(scope, saved);
		if (run !== this.#run) return;
		if (this.courses.ready) this.#career = careerOf(scope);
		this.#mark();
	}

	#mark(): void {
		if (this.courses.ready) this.#opened = true;
	}
}

function careerOf(scope: CareerScope): string {
	return `${scope.account.id}/${scope.career.id}`;
}
