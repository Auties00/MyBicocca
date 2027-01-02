import { query } from '#lib/data/query.svelte.ts';
import { session } from '#lib/data/session.svelte.ts';
import { libraryLinks } from '#lib/features/library/account.svelte.ts';
import { m } from '#lib/paraglide/messages.js';
import { compact } from '#lib/ui/media.ts';
import { toast } from '#lib/ui/toast.svelte.ts';
import type { ColorKey } from './colors.ts';
import { CalendarExport } from './export.svelte.ts';
import { deadlinesFeed, type FeedContext } from './feeds.ts';
import { ACCOUNT_CALENDAR, entryId, type ExternalCalendar } from './model.ts';
import { externalCalendarsStore, type ExternalCalendarsStore } from './store.svelte.ts';
import {
	calendarTree,
	nodeEntries,
	type CalendarEntry,
	type CalendarGroupNode,
	type CalendarTree
} from './tree.ts';

/** What a share starts from: a career's lessons, or an external calendar the user added. */
export type ShareSource =
	{ kind: 'career'; careerId: number } | { kind: 'calendar'; calendar: ExternalCalendar };

/** What the export starts with: the feeds to tick. */
export interface ExportPreset {
	ids?: string[];
}

/**
 * The calendar groups as the Calendari list, the calendar and the settings handle them: the
 * calendar tree with each feed's visibility and colour, changes applied on the spot, and the
 * sheet's dialogs. Create it while a component initializes.
 */
export class CalendarsManager {
	readonly store: ExternalCalendarsStore | undefined = $derived(
		session.current ? externalCalendarsStore(session.current.account.id) : undefined
	);
	readonly loaded = $derived(this.store?.loaded ?? false);
	/** What is saved ends with the tab: the list warns about it. */
	readonly volatile = $derived(this.store?.volatile ?? false);

	/** The colours the feeds have, for an external calendar added next to take another. */
	get usedColors(): (ColorKey | null)[] {
		return (this.store?.views ?? []).map((view) => view.colorKey ?? null);
	}

	/** The tree without "Altre scadenze", which only the deadlines can tell. */
	readonly #base: CalendarTree = $derived(
		calendarTree({
			careers: session.current?.account.careers ?? [],
			calendars: this.store?.calendars ?? [],
			views: this.store?.views ?? [],
			otherDeadlines: false
		})
	);
	readonly context: FeedContext | undefined = $derived.by(() => {
		const scope = session.current;
		if (!scope) return undefined;
		return {
			scope,
			careers: scope.account.careers,
			tree: this.#base,
			libraryLink: libraryLinks.of(scope.account)
		};
	});
	/* The deadlines of no career fill "Altre scadenze", which is listed only when it has some. */
	readonly #deadlines = query(() => {
		const context = this.context;
		if (!context) return undefined;
		return deadlinesFeed(context, (entry) => entry.visible).options;
	});
	readonly otherDeadlines: boolean = $derived.by(() => {
		const data = this.#deadlines.data as Record<string, unknown[]> | undefined;
		return (data?.[entryId(ACCOUNT_CALENDAR, 'deadline')]?.length ?? 0) > 0;
	});
	readonly tree: CalendarTree = $derived(
		this.otherDeadlines
			? calendarTree({
					careers: session.current?.account.careers ?? [],
					calendars: this.store?.calendars ?? [],
					views: this.store?.views ?? [],
					otherDeadlines: true
				})
			: this.#base
	);
	/** Some feed is hidden that shows by default: a closed career starting hidden doesn't count. */
	readonly anyHidden = $derived(
		this.tree.entries.some((entry) => !entry.visible && entry.shownByDefault)
	);

	/** Whether the Calendari sheet is open, and which of its pages it shows. */
	open = $state(false);
	page = $state<'list' | 'import' | 'export'>('list');
	/** The page was opened from the list in the sheet, which it goes back to when it is done. */
	#fromList = false;
	/** Whether the follow-programme flow is open. */
	creating = $state(false);
	/** An external calendar being renamed. */
	pending = $state.raw<ExternalCalendar | null>(null);
	renaming = $state(false);
	/** The share dialog and what it shares. */
	sharing = $state(false);
	share = $state.raw<ShareSource | null>(null);
	/** The colour dialog and the feed it colours. */
	coloring = $state(false);
	colorEntry = $state.raw<CalendarEntry | null>(null);
	/** The export page's choices. */
	exports = $state.raw<CalendarExport | null>(null);

	constructor() {
		$effect(() => {
			void this.store?.load();
		});
	}

	/** The account's context once its calendars are read, for what loads before the page renders. */
	async ready(): Promise<FeedContext | undefined> {
		await this.store?.load();
		return this.context;
	}

	showList = (): void => {
		this.page = 'list';
		this.open = true;
	};

	#showPage(page: 'import' | 'export'): void {
		this.#fromList = this.open;
		this.page = page;
		this.open = true;
	}

	showImport = (): void => this.#showPage('import');

	/** What the page was for is done: back to the list it came from, or to the calendar. */
	pageDone = (): void => {
		if (this.#fromList) this.page = 'list';
		else this.open = false;
	};

	/** Opens the follow-programme flow in place of the Calendari sheet, so two sheets never stack. */
	followProgramme = (): void => {
		this.open = false;
		this.creating = true;
	};

	setVisible = (ids: readonly string[], visible: boolean): void => {
		if (ids.length > 0) void this.#write((store) => store.updateViews(ids, { visible }));
	};

	/** Shows or hides every feed of a calendar group, its sub-groups' included. */
	setNodeVisible = (node: CalendarGroupNode, visible: boolean): void => {
		this.setVisible(
			nodeEntries(node).map((entry) => entry.id),
			visible
		);
	};

	/** Shows `id` alone. */
	showOnly = (id: string): void => {
		const hide = this.tree.entries.filter((entry) => entry.id !== id && entry.visible);
		void this.#write(async (store) => {
			await store.updateViews([id], { visible: true });
			if (hide.length > 0) {
				await store.updateViews(
					hide.map((entry) => entry.id),
					{ visible: false }
				);
			}
		});
	};

	showAll = (): void =>
		this.setVisible(
			this.tree.entries.filter((entry) => !entry.visible).map((entry) => entry.id),
			true
		);

	setColor = (id: string, colorKey: ColorKey | null): void => {
		void this.#write((store) => store.updateViews([id], { colorKey }));
	};

	askColor = (entry: CalendarEntry): void => {
		this.colorEntry = entry;
		this.coloring = true;
	};

	setCollapsed = (groupId: string, collapsed: boolean): void => {
		void this.#write((store) => store.updateViews([groupId], { collapsed }));
	};

	/** Moves an external calendar one place up or down among them. */
	move = (calendar: ExternalCalendar, delta: -1 | 1): void => {
		const ids = (this.store?.calendars ?? []).map((item) => item.id);
		const from = ids.indexOf(calendar.id);
		const to = from + delta;
		if (from < 0 || to < 0 || to >= ids.length) return;
		[ids[from], ids[to]] = [ids[to], ids[from]];
		void this.#write((store) => store.reorderCalendars(ids));
	};

	askRename = (calendar: ExternalCalendar): void => {
		this.pending = calendar;
		this.renaming = true;
	};

	/** Deletes an external calendar at once: nothing has left this browser, so a tap brings it back. */
	remove = (calendar: ExternalCalendar): void => {
		void this.#write(async (store) => {
			const views = await store.deleteCalendar(calendar.id);
			toast.show({
				message: m.calendars_calendar_deleted({ name: calendar.name }),
				undo: () => void this.#write(() => store.restoreCalendar(calendar.id, views))
			});
		});
	};

	rename = async (name: string): Promise<boolean> => {
		const pending = this.pending;
		if (!pending || !this.store) return false;
		try {
			await this.store.renameCalendar(pending.id, name);
			return true;
		} catch {
			toast.error(m.calendars_failed(), { afterLock: 'same-account' });
			return false;
		}
	};

	/**
	 * Makes way for a dialog asked from the Calendari sheet. On phones it takes the sheet's place, so
	 * two sheets never stack; wider, it opens over the sheet, and closed, gives the focus back to the
	 * control in the sheet that opened it.
	 */
	leaveSheet = (): void => {
		if (compact.current) this.open = false;
	};

	showShare = (source: ShareSource): void => {
		this.leaveSheet();
		this.share = source;
		this.sharing = true;
	};

	showExport = (preset: ExportPreset = {}): void => {
		this.exports = new CalendarExport(this, preset);
		this.#showPage('export');
	};

	async #write(change: (store: ExternalCalendarsStore) => Promise<unknown>): Promise<void> {
		if (!this.store) return;
		try {
			await change(this.store);
		} catch {
			toast.error(m.calendars_failed(), { afterLock: 'same-account' });
		}
	}
}
