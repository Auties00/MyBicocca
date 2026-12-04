import { session } from '#lib/data/session.svelte.ts';
import { clock } from '#lib/features/calendar/clock.svelte.ts';
import { appVersion } from '#lib/features/settings/about.ts';
import { addDays, type IsoDate, type YearMonth } from '#lib/format/days.ts';
import { m } from '#lib/paraglide/messages.js';
import { canShareFiles, download, shareFiles } from '#lib/ui/files.ts';
import { toast } from '#lib/ui/toast.svelte.ts';
import { encodeBundle, type BundleSkips, type CalendarBundle } from './bundle.ts';
import type { CatalogCalendar } from './catalog.ts';
import {
	backupBundle,
	bundleFile,
	icsFiles,
	shareBundle,
	snapshotDates,
	snapshotSeries,
	type ExportedCalendar,
	type ExportFile,
	type SnapshotRange
} from './exporter.ts';
import type { BundlePlan, CalendarsState, SystemEventKey } from './importer.ts';
import {
	defaultIcsTarget,
	importTargets,
	MAX_BUNDLE_BYTES,
	newCalendarName,
	planBundleFile,
	planIcsFile,
	plannedEvents,
	readImportFile,
	systemEventKeys,
	writesAnything,
	type BundleMode,
	type IcsCommit,
	type IcsTarget,
	type ImportProblem,
	type ImportSource
} from './imports.ts';
import { calendarName, type CalendarsManager } from './manager.svelte.ts';
import type { CalendarId } from './model.ts';
import type { ParsedCalendar } from './parse.ts';
import { universityEvents } from './university.ts';

/*
 * The import and export dialogs' state: the files picked and what each would write, and the
 * files an export makes.
 */

/** How long an import waits for the lessons it checks for doubles before going on without. */
const CHECK_TIMEOUT_MS = 8000;

/** The university events looked at for doubles: those of the coming year and the last half. */
const CHECK_BEFORE_DAYS = 183;
const CHECK_AFTER_DAYS = 366;

export type ImportPreview =
	| { kind: 'problem'; problem: ImportProblem }
	| { kind: 'ics'; parsed: ParsedCalendar; commit: IcsCommit }
	| { kind: 'bundle'; bundle: CalendarBundle; skipped: BundleSkips; plan: BundlePlan };

interface ImportContext {
	state(): CalendarsState;
	systemEvents(): readonly SystemEventKey[];
	now(): number;
}

/** A file picked for import, with the choices the user makes for it. */
export class ImportFile {
	readonly key: string;
	readonly name: string;
	readonly source: ImportSource;
	/** Where an .ics goes. */
	target = $state<IcsTarget>({ kind: 'new', name: '', folderId: null });
	/** Imports the events that repeat a lesson or an exam too. */
	keepDuplicates = $state(false);
	/** How a backup comes in: restored, or as a copy. */
	mode = $state<BundleMode>('restore');
	/** A restored backup sets the university calendars' colours and visibility too. */
	applySystemSettings = $state(true);
	readonly #context: ImportContext;

	constructor(key: string, name: string, source: ImportSource, context: ImportContext) {
		this.key = key;
		this.name = name;
		this.source = source;
		this.#context = context;
		if (source.kind === 'ics') {
			this.target = defaultIcsTarget(source.parsed, name, context.state(), this.#fallbackName);
		} else if (source.kind === 'bundle') {
			this.mode = source.bundle.purpose === 'backup' ? 'restore' : 'copy';
		}
	}

	get #fallbackName(): string {
		return m.calendars_import_untitled();
	}

	/** What importing the file now would do, worked out from the account's records as they are. */
	plan(): ImportPreview {
		const source = this.source;
		const state = this.#context.state();
		const now = this.#context.now();
		if (source.kind === 'problem') return source;
		if (source.kind === 'bundle') {
			return {
				...source,
				plan: planBundleFile({
					bundle: source.bundle,
					mode: this.mode,
					state,
					applySystemSettings: this.applySystemSettings,
					fileName: this.name,
					now
				})
			};
		}
		const picked = this.target;
		// The calendar picked may have gone meanwhile, in another tab.
		const gone =
			picked.kind === 'existing' &&
			!importTargets(state).some((calendar) => calendar.id === picked.calendarId);
		const target: IcsTarget = gone
			? { kind: 'new', name: this.defaultName, folderId: null }
			: picked;
		return {
			kind: 'ics',
			parsed: source.parsed,
			commit: planIcsFile({
				parsed: source.parsed,
				fileName: this.name,
				target,
				state,
				systemEvents: this.#context.systemEvents(),
				keepDuplicates: this.keepDuplicates,
				fallbackName: this.#fallbackName,
				now
			})
		};
	}

	readonly preview: ImportPreview = $derived.by(() => this.plan());

	/** Whether importing the file adds or changes anything. */
	readonly writes = $derived.by(() => {
		const preview = this.preview;
		if (preview.kind === 'problem') return false;
		return writesAnything(preview.kind === 'ics' ? preview.commit.write : preview.plan);
	});

	/** The name a new calendar for the file takes unless the user writes another. */
	get defaultName(): string {
		return this.source.kind === 'ics'
			? newCalendarName(this.source.parsed, this.name, this.#fallbackName)
			: '';
	}

	/** Picks the calendar an .ics goes into: an id, or '' for a new one. */
	setTarget(value: string): void {
		this.target =
			value === ''
				? { kind: 'new', name: this.defaultName, folderId: null }
				: { kind: 'existing', calendarId: value };
	}
}

/** The days around today whose one-off events of `files` may repeat a lesson or an exam. */
function checkedDays(files: readonly ImportFile[], today: IsoDate): [IsoDate, IsoDate] | null {
	const from = addDays(today, -CHECK_BEFORE_DAYS);
	const to = addDays(today, CHECK_AFTER_DAYS);
	let first: IsoDate | null = null;
	let last: IsoDate | null = null;
	for (const file of files) {
		if (file.source.kind !== 'ics') continue;
		for (const event of file.source.parsed.events) {
			if (event.allDay || event.rrule !== null || event.startDate < from || event.startDate > to)
				continue;
			if (first === null || event.startDate < first) first = event.startDate;
			if (last === null || event.startDate > last) last = event.startDate;
		}
	}
	return first !== null && last !== null ? [first, last] : null;
}

/** The import dialog: the files picked, checked against the university's events, then applied. */
export class CalendarImport {
	readonly #manager: CalendarsManager;
	files = $state.raw<ImportFile[]>([]);
	/** Files are being read. */
	reading = $state(false);
	/** The lessons and exams of the files' days are loading, to find the events that repeat them. */
	checking = $state(false);
	importing = $state(false);
	#systemEvents = $state.raw<SystemEventKey[]>([]);
	#checked: string | null = null;
	#count = 0;

	constructor(manager: CalendarsManager) {
		this.#manager = manager;
	}

	readonly ready = $derived(
		!this.reading && !this.checking && this.files.some((file) => file.writes)
	);

	#context: ImportContext = {
		state: () =>
			this.#manager.store?.state ?? { folders: [], calendars: [], settings: [], events: [] },
		systemEvents: () => this.#systemEvents,
		now: () => Date.now()
	};

	/** Reads the files picked or dropped and adds them to the list. */
	add = async (picked: readonly File[]): Promise<void> => {
		this.reading = true;
		const today = clock.now.date;
		try {
			const read = await Promise.all(
				picked.map(async (file): Promise<ImportFile> => {
					let source: ImportSource;
					try {
						// Past the larger of the two limits the file isn't even read into memory.
						source =
							file.size > MAX_BUNDLE_BYTES
								? { kind: 'problem', problem: 'too-large' }
								: readImportFile(file.name, new Uint8Array(await file.arrayBuffer()), today);
					} catch {
						source = { kind: 'problem', problem: 'not-a-calendar' };
					}
					return new ImportFile(`${this.#count++}`, file.name, source, this.#context);
				})
			);
			this.files = [...this.files, ...read];
		} finally {
			this.reading = false;
		}
		await this.#check(today);
	};

	remove = (key: string): void => {
		this.files = this.files.filter((file) => file.key !== key);
	};

	/** Loads the lessons and exams of the files' days, best effort and for a few seconds at most. */
	async #check(today: IsoDate): Promise<void> {
		const scope = session.current;
		const days = checkedDays(this.files, today);
		const key = days && scope ? `${scope.account.id}/${scope.career.id}/${days.join('/')}` : null;
		if (!scope || !days || key === this.#checked) return;
		this.checking = true;
		try {
			const loaded = await Promise.race([
				universityEvents(scope, days[0], days[1], { lessons: true, exams: true }),
				new Promise<null>((resolve) => setTimeout(() => resolve(null), CHECK_TIMEOUT_MS))
			]);
			if (loaded) {
				this.#systemEvents = systemEventKeys(loaded.events);
				this.#checked = key;
			}
		} catch {
			/* Without them the import goes on; a double can be deleted afterwards. */
		} finally {
			this.checking = false;
		}
	}

	/** Imports every file, each planned again against the records as they are now. */
	commit = async (): Promise<boolean> => {
		const store = this.#manager.store;
		if (!store || !this.ready || this.importing) return false;
		this.importing = true;
		let events = 0;
		try {
			for (const file of this.files) {
				const preview = file.plan();
				if (preview.kind === 'ics') {
					const { plan, write } = preview.commit;
					if (writesAnything(write)) await store.apply(write);
					events += plan.inserted + plan.updated + plan.revived;
				} else if (preview.kind === 'bundle' && writesAnything(preview.plan)) {
					await store.apply(preview.plan);
					events += plannedEvents(preview.plan);
				}
			}
		} catch {
			toast.error(m.calendars_import_failed());
			return false;
		} finally {
			this.importing = false;
		}
		toast.success(m.calendars_import_done({ count: events }));
		return true;
	};
}

export type ExportFormat = 'ics' | 'share' | 'backup';

export interface ExportChoice {
	entry: CatalogCalendar;
	name: string;
	/** The calendar's events, for the user's own; null for a university one. */
	events: number | null;
}

/** What the export dialog opens on. */
export interface ExportPreset {
	format?: ExportFormat;
	ids?: readonly CalendarId[];
}

/** The export dialog: what to export, how, and the files it makes. */
export class CalendarExport {
	readonly #manager: CalendarsManager;
	format = $state<ExportFormat>('ics');
	selected = $state.raw<CalendarId[]>([]);
	/** Several calendars as one .ics file. */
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
		this.format = preset.format ?? 'ics';
		const ids = preset.ids ?? this.choices.map((choice) => choice.entry.id);
		this.selected = ids.filter((id) => this.choices.some((choice) => choice.entry.id === id));
	}

	/** The calendars the format exports: lessons, exams and the user's for .ics; the user's to share. */
	readonly choices: ExportChoice[] = $derived.by(() => {
		const events = this.#manager.store?.events ?? [];
		return this.#manager.catalog.calendars.flatMap((entry) => {
			const own = entry.source === null;
			const university = entry.source === 'lesson' || entry.source === 'exam';
			if (!own && !(university && this.format === 'ics')) return [];
			return [
				{
					entry,
					name: calendarName(entry),
					events: own
						? events.filter((event) => event.calendarId === entry.id && event.seriesId === null)
								.length
						: null
				}
			];
		});
	});

	readonly chosen = $derived(
		this.format === 'backup'
			? []
			: this.choices.filter((choice) => this.selected.includes(choice.entry.id))
	);
	/** Lessons or exams are in: the range and the snapshot's note apply. */
	readonly snapshot = $derived(this.chosen.some((choice) => choice.entry.source !== null));
	/** The file holds the user's own events, notes included. */
	readonly personal = $derived(
		this.format === 'backup' || this.chosen.some((choice) => choice.entry.source === null)
	);
	readonly canExport = $derived(this.format === 'backup' || this.chosen.length > 0);
	readonly dates = $derived(snapshotDates(this.range, clock.now.date));

	readonly #key = $derived(
		[this.format, this.single, this.range, ...this.chosen.map((choice) => choice.entry.id)].join(
			'/'
		)
	);
	/** Some lessons or exams could not be read: exporting again exports without them. */
	readonly partial = $derived(this.#partial?.key === this.#key);

	toggle = (id: CalendarId, on: boolean): void => {
		const others = this.selected.filter((existing) => existing !== id);
		this.selected = on ? [...others, id] : others;
	};

	/** The files to export; null when something could not be read and the user has to know first. */
	async #files(): Promise<ExportFile[] | null> {
		if (this.partial && this.#partial) return this.#partial.files;
		const store = this.#manager.store;
		if (!store) return null;
		const now = Date.now();
		const state = store.state;
		const options = { now, appVersion };
		if (this.format === 'backup') {
			const today = clock.now.date;
			return [bundleFile(encodeBundle(backupBundle(state, options)), `MyBicocca-backup-${today}`)];
		}
		const chosen = this.chosen;
		if (this.format === 'share') {
			const ids = chosen.map((choice) => choice.entry.id);
			const name = chosen.length === 1 ? chosen[0].name : m.calendars_export_share_name();
			return [bundleFile(encodeBundle(shareBundle(state, ids, options)), name)];
		}

		const lessons = chosen.some((choice) => choice.entry.source === 'lesson');
		const exams = chosen.some((choice) => choice.entry.source === 'exam');
		let university: Awaited<ReturnType<typeof universityEvents>> | null = null;
		const scope = session.current;
		if ((lessons || exams) && scope) {
			university = await universityEvents(scope, this.dates.first, this.dates.last, {
				lessons,
				exams
			});
		}
		const series = university
			? snapshotSeries(university.events, { now, examStart: m.exams_ics_start({ time: '{time}' }) })
			: [];
		const calendars: ExportedCalendar[] = chosen.map(({ entry, name }) => ({
			id: entry.id,
			name,
			colorKey: entry.colorKey,
			events:
				entry.source === null
					? state.events.filter(
							(event) => event.calendarId === entry.id && event.deletedAt === null
						)
					: series.filter((event) => event.calendarId === entry.id)
		}));
		const files = icsFiles(calendars, {
			dtstamp: now,
			single: this.single && calendars.length > 1 ? m.calendars_export_single_name() : undefined
		});
		this.failedMonths = university?.failedMonths ?? [];
		this.examsFailed = university?.examsFailed ?? false;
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
		try {
			const files = await this.#files();
			if (!files) return false;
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
			toast.error(m.calendars_export_failed());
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
