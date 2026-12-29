import { session } from '#lib/data/session.svelte.ts';
import { clock } from '#lib/features/calendar/clock.svelte.ts';
import type { YearMonth } from '#lib/format/days.ts';
import { m } from '#lib/paraglide/messages.js';
import { canShareFiles, download, shareFiles } from '#lib/ui/files.ts';
import { saveSheet } from '#lib/ui/saveSheet.svelte.ts';
import { toast } from '#lib/ui/toast.svelte.ts';
import {
	icsFiles,
	snapshotDates,
	snapshotEvents,
	type ExportedCalendar,
	type ExportFile,
	type SnapshotRange
} from './exporter.ts';
import { entryName, groupName } from './labels.ts';
import type { CalendarsManager, ExportPreset } from './manager.svelte.ts';
import type { CalendarEntry, CalendarGroupNode } from './tree.ts';
import { exportedEvents } from './university.ts';

/** A feed the export offers: lessons or exams of a calendar group. */
export interface ExportChoice {
	entry: CalendarEntry;
	/** "Informatica L · Lezioni". */
	name: string;
}

/** The export dialog's state: the feeds ticked, the stretch of time, and the files it makes. */
export class CalendarExport {
	readonly #manager: CalendarsManager;
	selected = $state.raw<string[]>([]);
	/** Several feeds as one .ics file. */
	single = $state(false);
	range = $state<SnapshotRange>('semester');
	preparing = $state(false);
	/** The months whose lessons could not be read for the last try. */
	failedMonths = $state.raw<YearMonth[]>([]);
	examsFailed = $state(false);
	/** Files made without what could not be read, kept until the user exports them anyway. */
	#partial = $state.raw<{ key: string; files: ExportFile[] } | null>(null);
	/**
	 * Several files to save, one per tap: browsers hold back or drop downloads that follow one
	 * another without the user asking for each.
	 */
	ready = $state.raw<ExportFile[]>([]);
	/** The names of the ready files saved so far. */
	saved = $state.raw<string[]>([]);

	constructor(manager: CalendarsManager, preset: ExportPreset = {}) {
		this.#manager = manager;
		const ids = preset.ids ?? this.choices.map((choice) => choice.entry.id);
		this.selected = ids.filter((id) => this.choices.some((choice) => choice.entry.id === id));
	}

	/** The lessons and exams of every career and external calendar, in list order. */
	readonly choices: ExportChoice[] = $derived.by(() => {
		const tree = this.#manager.tree;
		const account = session.current?.account.displayName ?? '';
		const nodes: CalendarGroupNode[] = [...tree.account.careers, ...tree.calendars];
		return nodes.flatMap((node) =>
			node.entries
				.filter((entry) => entry.source === 'lesson' || entry.source === 'exam')
				.map((entry) => ({ entry, name: `${groupName(node, account)} · ${entryName(entry)}` }))
		);
	});

	readonly chosen = $derived(
		this.choices.filter((choice) => this.selected.includes(choice.entry.id))
	);
	readonly canExport = $derived(this.chosen.length > 0);
	readonly dates = $derived(snapshotDates(this.range, clock.now.date));

	readonly #key = $derived(
		[this.single, this.range, ...this.chosen.map((choice) => choice.entry.id)].join('/')
	);
	/** Some lessons or exams could not be read: exporting again exports without them. */
	readonly partial = $derived(this.#partial?.key === this.#key);

	toggle = (id: string, on: boolean): void => {
		const others = this.selected.filter((existing) => existing !== id);
		this.selected = on ? [...others, id] : others;
	};

	/** The files to export; null when something could not be read and the user has to know first. */
	async #files(): Promise<ExportFile[] | null> {
		if (this.partial && this.#partial) return this.#partial.files;
		const context = await this.#manager.ready();
		if (!context) return null;
		const now = Date.now();
		const chosen = this.chosen;
		const read = await exportedEvents(
			context,
			chosen.map((choice) => choice.entry.id),
			this.dates.first,
			this.dates.last
		);
		const examStart = m.exams_ics_start({ time: '{time}' });
		const calendars: ExportedCalendar[] = chosen.map(({ entry, name }) => ({
			id: entry.id,
			name,
			colorKey: entry.colorKey,
			events: snapshotEvents(read.byFeed.get(entry.id) ?? [], { now, examStart })
		}));
		const files = icsFiles(calendars, {
			dtstamp: now,
			single: this.single && calendars.length > 1 ? m.calendars_export_single_name() : undefined
		});
		this.failedMonths = read.failedMonths;
		this.examsFailed = read.examsFailed;
		if (this.failedMonths.length > 0 || this.examsFailed) {
			this.#partial = { key: this.#key, files };
			return null;
		}
		return files;
	}

	/** Saves the export to the downloads, or hands it to the share sheet. */
	run = async (how: 'download' | 'share'): Promise<boolean> => {
		if (!this.canExport || this.preparing) return false;
		this.preparing = true;
		const wanted = saveSheet.ask();
		try {
			const files = await this.#files();
			if (!files) return false;
			// The account has changed meanwhile: its share sheet is not for another's lessons.
			if (how === 'share' && !wanted()) return false;
			let shared = false;
			if (how === 'share') {
				try {
					shared = await shareFiles(
						files.map((file) => new File([file.text], file.name, { type: file.type }))
					);
					if (!shared) return false;
				} catch (error) {
					// Loading the lessons can outlast the tap the share sheet needs: save them instead.
					if (!(error instanceof DOMException && error.name === 'NotAllowedError')) throw error;
				}
			}
			this.#partial = null;
			if (!shared && files.length > 1) {
				this.ready = files;
				this.saved = [];
				return false;
			}
			if (!shared) saveFile(files[0]);
			toast.success(shared ? m.calendars_export_shared() : m.calendars_export_done());
			return true;
		} catch {
			toast.error(m.calendars_export_failed(), { afterLock: 'same-account' });
			return false;
		} finally {
			this.preparing = false;
		}
	};

	/** Saves `file`, one of the {@link CalendarExport.ready} files; true once every one of them is. */
	save = (file: ExportFile): boolean => {
		saveFile(file);
		if (!this.saved.includes(file.name)) this.saved = [...this.saved, file.name];
		const done = this.ready.every((item) => this.saved.includes(item.name));
		if (done) toast.success(m.calendars_export_done());
		return done;
	};
}

function saveFile(file: ExportFile): void {
	download(new Blob([file.text], { type: file.type }), file.name);
}

/** Whether this device shares files through its share sheet, as phones do. */
export function sharesFiles(): boolean {
	return canShareFiles([new File([''], 'MyBicocca.ics', { type: 'text/calendar' })]);
}
