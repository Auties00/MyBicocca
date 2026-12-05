import { query } from '#lib/data/query.svelte.ts';
import { session } from '#lib/data/session.svelte.ts';
import { libraryLinks } from '#lib/features/library/account.svelte.ts';
import { m } from '#lib/paraglide/messages.js';
import { toast } from '#lib/ui/toast.svelte.ts';
import type { ColorKey } from './colors.ts';
import { CalendarExport } from './export.svelte.ts';
import { deadlinesFeed, type FeedContext } from './feeds.ts';
import { ACCOUNT_FOLDER, entryId, type UserFolder } from './model.ts';
import { foldersStore, type FoldersStore } from './store.svelte.ts';
import {
	folderTree,
	nodeEntries,
	type CalendarEntry,
	type FolderNode,
	type FolderTree
} from './tree.ts';

/** What a share starts from: a career's lessons, or a folder the user made. */
export type ShareSource =
	{ kind: 'career'; careerId: number } | { kind: 'folder'; folder: UserFolder };

/** What the export starts with: the feeds to tick. */
export interface ExportPreset {
	ids?: string[];
}

/**
 * The calendar's folders as the Calendari list, the calendar and the settings handle them: the
 * folder tree with each feed's visibility and colour, changes applied on the spot, and the sheet's
 * dialogs. Create it while a component initializes.
 */
export class CalendarsManager {
	readonly store: FoldersStore | undefined = $derived(
		session.current ? foldersStore(session.current.account.id) : undefined
	);
	readonly loaded = $derived(this.store?.loaded ?? false);
	/** What is saved ends with the tab: the list warns about it. */
	readonly volatile = $derived(this.store?.volatile ?? false);

	/** The colours the feeds have, for a folder added next to take another. */
	get usedColors(): (ColorKey | null)[] {
		return (this.store?.views ?? []).map((view) => view.colorKey ?? null);
	}

	/** The tree without "Altre scadenze", which only the deadlines can tell. */
	readonly #base: FolderTree = $derived(
		folderTree({
			careers: session.current?.account.careers ?? [],
			folders: this.store?.folders ?? [],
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
		return (data?.[entryId(ACCOUNT_FOLDER, 'deadline')]?.length ?? 0) > 0;
	});
	readonly tree: FolderTree = $derived(
		this.otherDeadlines
			? folderTree({
					careers: session.current?.account.careers ?? [],
					folders: this.store?.folders ?? [],
					views: this.store?.views ?? [],
					otherDeadlines: true
				})
			: this.#base
	);
	/** Some feed is hidden that shows by default: a closed career starting hidden doesn't count. */
	readonly anyHidden = $derived(
		this.tree.entries.some((entry) => !entry.visible && entry.shownByDefault)
	);

	/** Whether the Calendari sheet is open. */
	open = $state(false);
	/** Whether the new folder flow is open. */
	creating = $state(false);
	/** A folder the user made, being renamed or waiting for its deletion to be confirmed. */
	pending = $state.raw<UserFolder | null>(null);
	renaming = $state(false);
	deleting = $state(false);
	/** The share dialog and what it shares. */
	sharing = $state(false);
	share = $state.raw<ShareSource | null>(null);
	/** The colour dialog and the feed it colours. */
	coloring = $state(false);
	colorEntry = $state.raw<CalendarEntry | null>(null);
	/** The export dialog and its choices. */
	exporting = $state(false);
	exports = $state.raw<CalendarExport | null>(null);

	constructor() {
		$effect(() => {
			void this.store?.load();
		});
	}

	/** The account's context once its folders are read, for what loads before the page renders. */
	async ready(): Promise<FeedContext | undefined> {
		await this.store?.load();
		return this.context;
	}

	showList = (): void => {
		this.open = true;
	};

	/** Opens the new folder flow in place of the Calendari sheet, so two sheets never stack. */
	newFolder = (): void => {
		this.open = false;
		this.creating = true;
	};

	setVisible = (ids: readonly string[], visible: boolean): void => {
		if (ids.length > 0) void this.#write((store) => store.updateViews(ids, { visible }));
	};

	/** Shows or hides every feed of a folder, its sub-folders' included. */
	setNodeVisible = (node: FolderNode, visible: boolean): void => {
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

	setCollapsed = (folderId: string, collapsed: boolean): void => {
		void this.#write((store) => store.updateViews([folderId], { collapsed }));
	};

	/** Moves a folder the user made one place up or down among them. */
	move = (folder: UserFolder, delta: -1 | 1): void => {
		const ids = (this.store?.folders ?? []).map((item) => item.id);
		const from = ids.indexOf(folder.id);
		const to = from + delta;
		if (from < 0 || to < 0 || to >= ids.length) return;
		[ids[from], ids[to]] = [ids[to], ids[from]];
		void this.#write((store) => store.reorderFolders(ids));
	};

	askDelete = (folder: UserFolder): void => {
		this.pending = folder;
		this.deleting = true;
	};

	askRename = (folder: UserFolder): void => {
		this.pending = folder;
		this.renaming = true;
	};

	/** Deletes the folder the user confirmed. Throws when it fails. */
	confirmDelete = async (): Promise<void> => {
		const pending = this.pending;
		if (!pending || !this.store) return;
		await this.store.deleteFolder(pending.id);
		toast.success(m.calendars_folder_deleted());
	};

	rename = async (name: string): Promise<boolean> => {
		const pending = this.pending;
		if (!pending || !this.store) return false;
		try {
			await this.store.renameFolder(pending.id, name);
			return true;
		} catch {
			toast.error(m.calendars_failed());
			return false;
		}
	};

	/** Opens the share dialog in place of the Calendari sheet, so two sheets never stack. */
	showShare = (source: ShareSource): void => {
		this.open = false;
		this.share = source;
		this.sharing = true;
	};

	showExport = (preset: ExportPreset = {}): void => {
		this.open = false;
		this.exports = new CalendarExport(this, preset);
		this.exporting = true;
	};

	async #write(change: (store: FoldersStore) => Promise<unknown>): Promise<void> {
		if (!this.store) return;
		try {
			await change(this.store);
		} catch {
			toast.error(m.calendars_failed());
		}
	}
}
