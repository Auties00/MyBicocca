export type ToastTone = 'neutral' | 'success' | 'info' | 'warning' | 'danger';

export interface ToastOptions {
	message: string;
	description?: string;
	tone?: ToastTone;
	/** A button in the toast; it closes the toast after running. */
	action?: { label: string; onclick: () => void };
	/**
	 * Restores what a destructive action did ("Prenotazione annullata · Annulla"). Shows an Undo
	 * button and keeps the toast longer.
	 */
	undo?: () => void;
	/** Milliseconds before it leaves; 0 keeps it until dismissed. */
	duration?: number;
	/**
	 * What becomes of it when the app is locked. It is dropped, unless it still matters after the PIN
	 * (a change that was not saved): then it is shown to the `same-account`, or, where it speaks of
	 * this browser and names nobody, to `anyone`.
	 */
	afterLock?: 'same-account' | 'anyone';
	/** Something may have been paid: no other toast stands over it or pushes it out before it is closed. */
	first?: boolean;
}

export interface Toast extends ToastOptions {
	id: number;
	tone: ToastTone;
	duration: number;
	createdAt: number;
}

const defaultDuration = 5000;
const undoDuration = 8000;
const maxQueued = 5;

/** `items`, newest first, with `toast`: those that come first at the front, none of them given up. */
function withToast(toast: Toast, items: readonly Toast[]): Toast[] {
	const all = [toast, ...items];
	const first = all.filter((item) => item.first);
	const others = all.filter((item) => !item.first);
	return [...first, ...others.slice(0, Math.max(0, maxQueued - first.length))];
}
/** The longest a browser's question keeps the toasts: some leave one unanswered for good. */
const longestQuestion = 30_000;

class Toaster {
	items = $state<Toast[]>([]);
	/** Text for the polite live region: the latest toast. */
	announcement = $state('');
	#next = 1;
	/** While the app is locked: what is shown after it. */
	#waiting: Toast[] | undefined;
	#questions = $state(0);

	/** Whether the browser is asking the user something: no toast's time runs meanwhile. */
	get held(): boolean {
		return this.#questions > 0;
	}

	/**
	 * Keeps the toasts until the browser's own question is answered (Firefox asks before it keeps a
	 * site's data, over the page): one shown as it appears would be gone before it could be read.
	 */
	holdFor<T>(question: Promise<T>): Promise<T> {
		this.#questions++;
		let held = true;
		const release = () => {
			if (held) this.#questions--;
			held = false;
		};
		const timer = setTimeout(release, longestQuestion);
		return question.finally(() => {
			clearTimeout(timer);
			release();
		});
	}

	show(options: ToastOptions): number {
		const toast: Toast = {
			...options,
			id: this.#next++,
			tone: options.tone ?? 'neutral',
			duration: options.duration ?? (options.undo ? undoDuration : defaultDuration),
			createdAt: Date.now()
		};
		if (this.#waiting) {
			if (toast.afterLock) this.#waiting = withToast(toast, this.#waiting);
			return toast.id;
		}
		this.items = withToast(toast, this.items);
		this.#announce(toast);
		return toast.id;
	}

	dismiss(id: number) {
		this.items = this.items.filter((t) => t.id !== id);
		this.#waiting = this.#waiting?.filter((t) => t.id !== id);
	}

	/** The app is locked: takes every toast away, and its words, until `reveal`. */
	conceal() {
		this.#waiting = this.items.filter((t) => t.afterLock);
		this.items = [];
		this.announcement = '';
	}

	/** The lock is gone: shows what still matters to the account in use now. */
	reveal(sameAccount: boolean) {
		const waiting = this.#waiting ?? [];
		this.#waiting = undefined;
		this.items = waiting.filter((t) => sameAccount || t.afterLock === 'anyone');
		if (this.items.length > 0) this.#announce(this.items[0]);
	}

	#announce(toast: Toast) {
		this.announcement = [toast.message, toast.description].filter(Boolean).join('. ');
	}

	success(message: string, options: Omit<ToastOptions, 'message' | 'tone'> = {}) {
		return this.show({ ...options, message, tone: 'success' });
	}

	info(message: string, options: Omit<ToastOptions, 'message' | 'tone'> = {}) {
		return this.show({ ...options, message, tone: 'info' });
	}

	/** For background failures only; failures of an action the user just took are shown in place. */
	error(message: string, options: Omit<ToastOptions, 'message' | 'tone'> = {}) {
		return this.show({ ...options, message, tone: 'danger' });
	}
}

/**
 * The global toast stack, rendered by `ToastHost`.
 *
 * ```ts
 * toast.show({ message: m.exams_cancelled(), undo: () => rebook(id) });
 * ```
 */
export const toast = new Toaster();
