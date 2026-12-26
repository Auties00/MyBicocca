import { onDestroy } from 'svelte';
import { CalendarsManager } from '#lib/features/calendars/manager.svelte.ts';
import { monthOf, weekDays, type IsoDate } from '#lib/format/days.ts';
import { isTypingTarget } from '#lib/ui/platform.ts';
import { isPopoverOpen } from '#lib/ui/popoverOpen.ts';
import { clock } from './clock.svelte.ts';
import { CalendarData } from './data.svelte.ts';
import { EventCourses } from './eventCourses.svelte.ts';
import { fullDate, monthYear, overflowHeading, weekTitle } from './format.ts';
import { clampZoom, spanOf, timelineWindow } from './layout.ts';
import { nextBySource, nextEvent, type CalendarEvent } from './model.ts';
import { CalendarNav, type CalendarView } from './nav.svelte.ts';
import { periodDays, showsToday, stepPeriod } from './period.ts';
import { countByFeed } from './visibility.ts';
import { sizeClass } from '#lib/ui/media.ts';

const ZOOM_KEY = 'mybicocca:calendar-zoom';

/** The events a "+N" lists, in a sheet on phones and a dialog wider. */
export interface OverflowList {
	/** "12 impegni". */
	title: string;
	/** "Lunedì 26 ottobre · 08:30–10:30", or the day alone for a month's day. */
	subtitle: string;
	events: readonly CalendarEvent[];
	/** The day "Apri giorno" opens; null where the list offers no such action. */
	day: IsoDate | null;
	/** The "+N" that opened it, where the focus goes back. */
	opener: HTMLElement;
}
/** The calendar's least width for the month grid to keep a docked pane beside it. */
const MONTH_DOCK_WIDTH = 1040;

/** Escape closes an open menu first, as the details' own menu. */
function menuOpen(): boolean {
	// `:popover-open` in a selector throws where popovers are polyfilled (Chrome < 114, Firefox < 125,
	// Safari < 17): the open popovers are found one by one instead.
	return [...document.querySelectorAll('[popover]')].some(
		(popover) =>
			isPopoverOpen(popover) &&
			(popover.matches('[role="menu"]') || popover.querySelector('[role="menu"]') !== null)
	);
}

/** The density is kept for the visit, as Android keeps it until the app restarts. */
function readZoom(): number {
	try {
		const saved = Number(sessionStorage.getItem(ZOOM_KEY));
		return saved ? clampZoom(saved) : 1;
	} catch {
		return 1;
	}
}

/**
 * The calendar's state and behaviour, shared by the phone and the wide layouts: the place in the
 * URL, the data, the open event and where it shows, focus as details open and close, keyboard
 * shortcuts and zoom. Create it while a component initializes.
 */
export class CalendarController {
	readonly nav = new CalendarNav();
	/** The calendar groups and the Calendari sheet. */
	readonly calendars = new CalendarsManager();
	readonly data = new CalendarData(() => monthOf(this.nav.date), this.calendars);
	readonly now = $derived(clock.now);
	readonly today = $derived(this.now.date);
	readonly view = $derived(this.nav.view);
	readonly date = $derived(this.nav.date);
	readonly size = $derived(sizeClass.current);
	readonly compact = $derived(this.size === 'compact');
	readonly days = $derived(this.view === 'day' ? [this.date] : weekDays(this.date));
	readonly period = $derived(periodDays(this.view, this.date));
	readonly span = $derived(timelineWindow(this.data.events));
	readonly loading = $derived(!this.data.settled && !this.data.failed);
	readonly todayOnScreen = $derived(showsToday(this.view, this.date, this.today));

	/** The calendar's own width, which the sidebar (open or folded) takes from the window. */
	width = $state(0);
	/*
	 * Where an open event shows: a sheet or dialog, a popover on the card, or the docked pane. A
	 * laptop docks the pane in month only once the grid beside it keeps its seven columns readable;
	 * narrower, the day's agenda sits by the grid and an event opens in a dialog, as on tablets.
	 */
	readonly #monthDocks = $derived(this.width >= MONTH_DOCK_WIDTH);
	readonly docked = $derived(
		this.size === 'large' || (this.size === 'expanded' && this.view === 'month' && this.#monthDocks)
	);
	readonly anchored = $derived(this.size === 'expanded' && this.view !== 'month');
	readonly modal = $derived(
		this.size === 'compact' ||
			this.size === 'medium' ||
			(this.size === 'expanded' && this.view === 'month' && !this.#monthDocks)
	);

	readonly selected = $derived(this.nav.eventId ? this.data.find(this.nav.eventId) : undefined);
	/** An event the URL names but the calendar doesn't hold (any more): say so, don't vanish. */
	readonly missing = $derived(
		this.nav.eventId !== null && this.data.complete && this.selected === undefined
	);
	/** The open event belongs to a hidden calendar, so no card of it is on screen. */
	readonly hiddenSelected = $derived(
		this.selected !== undefined && !this.data.shows(this.selected)
	);
	/** The event that opened in a dialog for want of a card: showing its calendar keeps it there. */
	#cardless = $state<string | null>(null);
	/**
	 * The open event shows in a sheet or dialog: where nothing else holds it, and where a popover
	 * would have no card to anchor to.
	 */
	readonly overlaid = $derived(
		this.modal ||
			(this.anchored &&
				(this.hiddenSelected || (this.nav.eventId !== null && this.#cardless === this.nav.eventId)))
	);

	readonly title = $derived(
		this.view === 'day'
			? fullDate(this.date)
			: this.view === 'week'
				? weekTitle(this.date)
				: monthYear(this.date)
	);
	/** A week across two months abbreviates them, so the toolbar keeps to one row on a laptop. */
	readonly barTitle = $derived(this.view === 'week' ? weekTitle(this.date, 'short') : this.title);
	readonly periodEvents = $derived(this.period.flatMap((day) => this.data.byDay.get(day) ?? []));
	/** How many events of each feed the period on screen shows, for the calendar list. */
	readonly periodCounts: ReadonlyMap<string, number> = $derived(
		countByFeed(this.periodEvents, this.data.owners)
	);
	/** Some feed is hidden: the Calendari button says so, as Android's top bar does. */
	readonly anyHidden = $derived(this.calendars.anyHidden);
	readonly dayEvents = $derived(this.data.byDay.get(this.date) ?? []);
	/** The first event after the period on screen, which an empty period offers to jump to. */
	readonly upcoming = $derived(
		nextEvent(this.data.events, this.period[this.period.length - 1], 24 * 60)
	);
	/** The next exam and deadline, under the day's agenda in the docked pane. */
	readonly comingUp = $derived(
		nextBySource(this.data.events, ['exam', 'deadline'], this.today, this.now.minutes).filter(
			(event) => event.date !== this.date
		)
	);

	/** The e-learning courses of the open event's course, for the course picker's subtitle. */
	readonly #courses = new EventCourses(() => this.selected);
	/** How many e-learning courses the open event's course has. */
	readonly editions = $derived(this.#courses.list.length);

	zoom = $state(readZoom());
	/** The phone's date picker, opened by tapping the active segment again. */
	picking = $state(false);
	/** The page the phone's event sheet shows: the event, or its e-learning courses. */
	modalPage = $state<'event' | 'courses'>('event');
	/** Whether the course selection is open ("Manage courses"). */
	managing = $state(false);
	/** The career whose courses it edits. */
	managedCareer = $state<number>();
	/** The timeline on screen, which zooms around its middle. */
	timeline = $state<{ zoomBy(factor: number): void }>();
	/** The calendar's element, to find event cards in. */
	root = $state<HTMLElement>();
	/** The docked pane, which takes focus when it shows an event opened from the keyboard. */
	pane = $state<HTMLElement>();

	/** The list a "+N" opened, kept as it closes so its sheet can slide away whole. */
	overflow = $state.raw<OverflowList | null>(null);
	overflowOpen = $state(false);

	/** What takes focus once the open event closes; set only when focus was in the details. */
	#focusAfterClose: (() => HTMLElement | null | undefined) | null = null;
	/** The docked pane takes focus once it shows the event just opened. */
	#focusPane = false;

	constructor() {
		$effect(() => {
			if (this.nav.eventId !== null || !this.#focusAfterClose) return;
			const target = this.#focusAfterClose;
			this.#focusAfterClose = null;
			target()?.focus({ preventScroll: true });
		});

		$effect(() => {
			if (!this.nav.eventId || !this.#focusPane || !this.pane) return;
			this.#focusPane = false;
			this.pane.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
		});

		$effect(() => {
			if (this.anchored && this.hiddenSelected) this.#cardless = this.nav.eventId;
		});

		/* An event the URL names but the calendar doesn't hold has no card to anchor a popover. */
		$effect(() => {
			if (this.anchored && this.missing) this.close();
		});

		onDestroy(this.remember);
	}

	/** Kept when the page goes, not on every frame of a pinch. */
	remember = (): void => {
		try {
			sessionStorage.setItem(ZOOM_KEY, String(this.zoom));
		} catch {
			/* Not kept in private mode. */
		}
	};

	zoomBy = (factor: number): void => {
		if (this.timeline) this.timeline.zoomBy(factor);
		else this.zoom = clampZoom(this.zoom * factor);
	};

	cardOf(id: string): HTMLElement | null | undefined {
		const selector = `[data-event="${CSS.escape(id)}"]`;
		return (
			this.root?.querySelector<HTMLElement>(`.main ${selector}`) ??
			this.root?.querySelector<HTMLElement>(selector)
		);
	}

	/* Opening from a card, or closing, forgets the dialog: the card anchors a popover again. */
	open = (event: CalendarEvent): void => {
		this.#cardless = null;
		this.modalPage = 'event';
		this.#focusPane = this.docked;
		void this.nav.go({ event: event.id });
	};

	/** Opens an event from the month grid, which also selects its day. */
	openOnDay = (event: CalendarEvent): void => {
		this.#cardless = null;
		this.#focusPane = this.docked;
		void this.nav.go({ date: event.date, event: event.id });
	};

	/** Closes the open event; `refocus` returns focus to its card. */
	close = (refocus = false): void => {
		this.#cardless = null;
		const id = this.nav.eventId;
		if (refocus && id) this.#focusAfterClose = () => this.cardOf(id);
		void this.nav.go({ event: null });
	};

	/**
	 * Lists the events of a timeline "+N": `events` is the pile under it (`stackOverflow`), and in
	 * the week view the list offers the day.
	 */
	showStack = (day: IsoDate, events: readonly CalendarEvent[], opener: HTMLElement): void => {
		this.#showOverflow({
			...overflowHeading(events.length, day, spanOf(events)),
			events,
			day: this.view === 'week' ? day : null,
			opener
		});
	};

	/** Lists a month's day, from its "+N", with the day itself one press away. */
	showDay = (day: IsoDate, opener: HTMLElement): void => {
		const events = this.data.byDay.get(day) ?? [];
		this.#showOverflow({
			...overflowHeading(events.length, day),
			events,
			day,
			opener
		});
	};

	#showOverflow(list: OverflowList): void {
		/* Safari doesn't focus a pressed button: the dialog takes its opener from the focus. */
		list.opener.focus({ preventScroll: true });
		/* A snapshot: what arrives while it is open doesn't re-flow it. */
		this.overflow = { ...list, events: [...list.events] };
		this.overflowOpen = true;
	}

	/** "Apri giorno": the list's day, in the day view. */
	openListedDay = (): void => {
		const day = this.overflow?.day;
		this.overflowOpen = false;
		if (day) this.goTo(day, 'day');
	};

	/** Opens the course selection in place of the Calendari sheet it was asked from. */
	manageCourses = (careerId: number): void => {
		this.calendars.open = false;
		this.managedCareer = careerId;
		this.managing = true;
	};

	step = (delta: -1 | 1): void => {
		void this.nav.go({ date: stepPeriod(this.view, this.date, delta, this.today), event: null });
	};

	setView = (next: CalendarView): void => {
		void this.nav.go({ view: next, event: null });
	};

	goTo = (day: IsoDate, next?: CalendarView): void => {
		void this.nav.go({ date: day, view: next, event: null });
	};

	/**
	 * Arrows and j/k page (up and down too, in month), t goes to today, d/w/m switch the view, +/-
	 * zoom, c opens the calendars.
	 */
	keydown = (event: KeyboardEvent): void => {
		if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
		if (isTypingTarget(event.target) || document.querySelector('dialog[open]')) return;
		const inGrid =
			event.target instanceof Element && event.target.closest('[role="grid"], [role="radiogroup"]');
		const key = event.key;
		const zooms = this.view !== 'month';
		let handled = true;
		if (key === 't' || key === 'T') this.goTo(this.today);
		else if (key === 'd' || key === 'D') this.setView('day');
		else if (key === 'w' || key === 'W') this.setView('week');
		else if (key === 'm' || key === 'M') this.setView('month');
		else if (key === 'c' || key === 'C') this.calendars.showList();
		else if ((key === 'ArrowLeft' && !inGrid) || key === 'k') this.step(-1);
		else if ((key === 'ArrowRight' && !inGrid) || key === 'j') this.step(1);
		else if (key === 'ArrowUp' && this.view === 'month') this.step(-1);
		else if (key === 'ArrowDown' && this.view === 'month') this.step(1);
		else if ((key === '+' || key === '=') && zooms) this.zoomBy(1.2);
		else if (key === '-' && zooms) this.zoomBy(1 / 1.2);
		else if (key === 'Escape' && this.nav.eventId && this.docked && !menuOpen()) this.close(true);
		else handled = false;
		if (handled) event.preventDefault();
	};
}
