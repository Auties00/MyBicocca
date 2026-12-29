<script lang="ts">
	import { on } from 'svelte/events';
	import IconDotsSixVertical from '~icons/ph/dots-six-vertical';
	import IconMagnifyingGlassMinus from '~icons/ph/magnifying-glass-minus';
	import IconMagnifyingGlassPlus from '~icons/ph/magnifying-glass-plus';
	import IconCalendarDots from '~icons/ph/calendar-dots';
	import { monthOf, monthWeeks, weekDays } from '#lib/format/days.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { CalendarController } from '../controller.svelte.ts';
	import { displayTitle, fullDate } from '../format.ts';
	import { ZOOM_MAX, ZOOM_MIN } from '../layout.ts';
	import { drawnPane, type PaneBounds } from '../paneWidth.ts';
	import { weekendWeight } from '../weekColumns.ts';
	import AgendaList from './AgendaList.svelte';
	import CalendarChips from './CalendarChips.svelte';
	import CalendarList from './CalendarList.svelte';
	import CalendarTimeline from './CalendarTimeline.svelte';
	import CalendarToolbar from './CalendarToolbar.svelte';
	import DetailPanel from './DetailPanel.svelte';
	import EventPopover from './EventPopover.svelte';
	import MiniMonth from './MiniMonth.svelte';
	import MonthGrid from './MonthGrid.svelte';
	import SyncStatus from './SyncStatus.svelte';
	import WeekHeads from './WeekHeads.svelte';
	import Fab from '#lib/ui/Fab.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import PullToRefresh from '#lib/ui/PullToRefresh.svelte';

	interface Props {
		ctl: CalendarController;
	}

	let { ctl }: Props = $props();

	const view = $derived(ctl.view);
	const date = $derived(ctl.date);
	const data = $derived(ctl.data);
	const docked = $derived(ctl.docked);

	/*
	 * Saturday and Sunday take a full column each where something is on one of them, else half of one:
	 * over the week shown, or over every week of the month. In day view the row of days is only for
	 * choosing one: all seven are equal. The widths animate as the view changes, and the head, the
	 * timeline and the month grid read them (weekColumns.css).
	 */
	const weeks = $derived(monthWeeks(monthOf(date)));
	const weekend = $derived(
		view === 'day' ? 1 : weekendWeight(view === 'month' ? weeks.flat() : weekDays(date), data.byDay)
	);

	/*
	 * The wheel pages through the months, one at a time.
	 * Mouse wheels keep the fixed cooldown (520 ms); trackpads absorb the entire continuous
	 * inertial glide so medium/large swipes never trigger a second month jump.
	 */
	function pagesMonths(element: HTMLElement) {
		const GESTURE_GAP = 160;
		const MIN_COOLDOWN = 220;
		let mode: 'wheel' | 'trackpad' | null = null;
		let settledAt = 0;
		let locked = false;
		let lockDir = 0;
		let lockedAt = 0;
		let lastEventAt = 0;
		let decayed = false;
		let travelled = 0;

		function isDiscreteWheel(event: WheelEvent): boolean {
			if (event.deltaMode !== 0) return true;
			const absY = Math.abs(event.deltaY);
			return event.deltaX === 0 && (absY === 100 || (absY >= 120 && absY % 120 === 0));
		}

		return on(
			element,
			'wheel',
			(event) => {
				if (event.ctrlKey || event.metaKey) return;
				event.preventDefault();
				if (event.deltaY === 0 || Math.abs(event.deltaY) < Math.abs(event.deltaX)) return;

				const now = performance.now();
				const gap = now - lastEventAt;
				lastEventAt = now;
				const discrete = isDiscreteWheel(event);
				const absY = Math.abs(event.deltaY);
				const dir = event.deltaY > 0 ? 1 : -1;

				if (mode === null || gap > GESTURE_GAP) {
					mode = discrete ? 'wheel' : 'trackpad';
				} else if (mode === 'wheel' && !discrete) {
					/* First tick happened to match a mouse notch, but the follow-up is a trackpad stream. */
					mode = 'trackpad';
					if (now < settledAt) {
						locked = true;
						lockDir = dir;
						lockedAt = settledAt - 520;
						decayed = false;
					}
				}

				if (mode === 'wheel') {
					/* Original mouse-wheel behaviour: fixed cooldown per notch. */
					if (now < settledAt) return;
					travelled = gap > 180 ? event.deltaY : travelled + event.deltaY;
					if (Math.abs(travelled) < 48) return;
					ctl.step(travelled > 0 ? 1 : -1);
					travelled = 0;
					settledAt = now + 520;
					return;
				}

				/* Trackpad: absorb continuous momentum until it stops, reverses, or clearly reflicks. */
				if (locked) {
					const sinceLock = now - lockedAt;
					const streamEnded = gap > GESTURE_GAP && sinceLock >= MIN_COOLDOWN;
					const reversed = dir !== lockDir && sinceLock >= MIN_COOLDOWN;
					const newFlick = dir === lockDir && decayed && absY >= 24;
					if (!streamEnded && !reversed && !newFlick) {
						if (dir === lockDir && sinceLock >= MIN_COOLDOWN && absY <= 4) decayed = true;
						return;
					}
					locked = false;
					decayed = false;
					travelled = 0;
				}

				travelled = gap > 180 ? event.deltaY : travelled + event.deltaY;
				if (Math.abs(travelled) < 48) return;
				ctl.step(travelled > 0 ? 1 : -1);
				locked = true;
				lockDir = travelled > 0 ? 1 : -1;
				lockedAt = now;
				decayed = false;
				travelled = 0;
			},
			{ passive: false }
		);
	}

	/* The details panel's width: the least it was, to a third of the window, kept between visits. */
	const PANE_KEY = 'mybicocca:calendar-pane';
	const PANE_STEP = 16;
	let frame = $state<HTMLElement>();
	let paneWidth = $state<number | undefined>(storedPane());
	let resizing = $state(false);
	/** The width the person dragged the panel to, for the bar above it too. */
	const paneUser = $derived(paneWidth === undefined ? undefined : `${paneWidth}px`);

	function storedPane(): number | undefined {
		try {
			const value = Number(localStorage.getItem(PANE_KEY));
			return Number.isFinite(value) && value > 0 ? value : undefined;
		} catch {
			return undefined;
		}
	}

	function keepPane() {
		try {
			if (paneWidth === undefined) localStorage.removeItem(PANE_KEY);
			else localStorage.setItem(PANE_KEY, String(paneWidth));
		} catch {
			// Not kept: the panel starts at its least next time.
		}
	}

	function paneBounds(): PaneBounds {
		const min = frame ? parseFloat(getComputedStyle(frame).getPropertyValue('--pane-min')) : 340;
		return { min, max: Math.max(min, Math.floor(window.innerWidth / 3)) };
	}

	/** The frame's width: with it the panel's least and greatest change. */
	let frameWidth = $state(0);
	/** What the handle says of the panel: its width as drawn, also before anyone has moved it. */
	const pane = $derived.by(() => {
		void frameWidth;
		const bounds = paneBounds();
		return { ...bounds, now: drawnPane(paneWidth, bounds) };
	});

	function setPane(width: number) {
		paneWidth = Math.round(drawnPane(width, paneBounds()));
	}

	function startResize(event: PointerEvent) {
		if (event.button !== 0) return;
		event.preventDefault();
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		resizing = true;
	}

	function resize(event: PointerEvent) {
		if (!resizing || !frame) return;
		setPane(frame.getBoundingClientRect().right - event.clientX - GRIP / 2);
	}

	function endResize() {
		if (!resizing) return;
		resizing = false;
		keepPane();
	}

	function resizeKey(event: KeyboardEvent) {
		// From the width drawn: the one kept can be wider than this window lets it be.
		const { min, max, now: current } = pane;
		const next =
			event.key === 'ArrowLeft'
				? current + PANE_STEP
				: event.key === 'ArrowRight'
					? current - PANE_STEP
					: event.key === 'Home'
						? min
						: event.key === 'End'
							? max
							: undefined;
		if (next === undefined) return;
		event.preventDefault();
		setPane(next);
		keepPane();
	}

	function resetPane() {
		paneWidth = undefined;
		keepPane();
	}

	/** The handle's width, which the pane's left margin leaves free. */
	const GRIP = 14;
</script>

{#snippet monthHeads()}
	<WeekHeads
		mode="month"
		days={weekDays(date)}
		{date}
		today={ctl.today}
		byDay={data.byDay}
		onpick={(day) => ctl.goTo(day)}
	/>
{/snippet}

<div class={['bar', 'panes', { docked }]} style:--pane-user={paneUser}>
	<CalendarToolbar
		{view}
		title={ctl.barTitle}
		showsToday={ctl.todayOnScreen}
		refreshing={data.refreshing && data.hydrated}
		onrefresh={data.refresh}
		{docked}
		zoom={ctl.zoom}
		zoomMin={ZOOM_MIN}
		zoomMax={ZOOM_MAX}
		onview={ctl.setView}
		onstep={ctl.step}
		ontoday={() => ctl.goTo(ctl.today)}
		onzoom={ctl.zoomBy}
		oncalendars={ctl.calendars.showList}
		hidden={ctl.anyHidden}
	/>
</div>
<SyncStatus {data} />
{#if !data.failed}
	<!-- Phones and tablets refresh with a pull, in place of the toolbar's button. -->
	<PullToRefresh
		onrefresh={data.refresh}
		refreshing={data.refreshing && data.hydrated}
		label={m.calendar_refreshing()}
	>
		<div
			class={[
				'frame',
				'panes',
				{ docked, sided: view !== 'month', large: ctl.size === 'large', resizing }
			]}
			bind:this={frame}
			bind:clientWidth={frameWidth}
			style:--pane-user={paneUser}
		>
			<!-- Always there: in month its column folds away and it fades, rather than vanishing. -->
			<div class="side-clip" inert={view === 'month'}>
				<aside class="side">
					<MiniMonth
						selected={date}
						today={ctl.today}
						range={ctl.period}
						byDay={data.byDay}
						onpick={(day) => ctl.goTo(day)}
					/>
					<CalendarList
						manager={ctl.calendars}
						variant="side"
						counts={ctl.periodCounts}
						libraryLinked={data.libraryLinked}
						onmanagecourses={ctl.manageCourses}
					/>
					<div class="zoom" role="group" aria-label={m.calendar_density()}>
						<IconButton
							icon={IconMagnifyingGlassMinus}
							label={m.calendar_zoom_out()}
							shortcut={['-']}
							disabled={ctl.zoom <= ZOOM_MIN}
							onclick={() => ctl.zoomBy(1 / 1.2)}
						/>
						<IconButton
							icon={IconMagnifyingGlassPlus}
							label={m.calendar_zoom_in()}
							shortcut={['+']}
							disabled={ctl.zoom >= ZOOM_MAX}
							onclick={() => ctl.zoomBy(1.2)}
						/>
					</div>
				</aside>
			</div>
			<section
				class="main wk-scope"
				aria-label={ctl.title}
				style:--wk-sat={weekend}
				style:--wk-sun={weekend}
				style:--wk-figure={view === 'month' ? 0 : 1}
				style:--wk-gap={view === 'month' ? '4px' : '0px'}
			>
				{#if view === 'month'}
					<div class={['month', { split: !docked }]} style:--weeks={weeks.length}>
						<div class="month-column">
							<div class="month-grid" data-no-pull {@attach pagesMonths}>
								<MonthGrid
									month={monthOf(date)}
									byDay={data.byDay}
									selected={date}
									today={ctl.today}
									variant="wide"
									heads={monthHeads}
									loading={ctl.loading}
									colors={data.colors}
									onselect={(day) => ctl.goTo(day)}
									onopen={ctl.openOnDay}
									onmore={ctl.showDay}
									onstep={ctl.step}
								/>
							</div>
							<div class="legends">
								<CalendarChips
									manager={ctl.calendars}
									counts={ctl.periodCounts}
									libraryLinked={data.libraryLinked}
								/>
							</div>
						</div>
						{#if !docked}
							<div class="month-agenda">
								<AgendaList
									{date}
									today={ctl.today}
									minute={ctl.now.minutes}
									events={ctl.dayEvents}
									loading={ctl.loading}
									courses={data.courses}
									colors={data.colors}
									selectedId={ctl.nav.eventId}
									heading="medium"
									onopen={ctl.open}
								/>
							</div>
						{/if}
					</div>
				{:else}
					<CalendarTimeline {ctl} />
				{/if}
			</section>
			{#if docked}
				<!-- The gap between the calendar and the panel is the handle: any height of it can be grabbed. -->
				<!-- A focusable separator is a window splitter, which takes keys and pointer. -->
				<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
				<div
					class="resizer"
					role="separator"
					aria-orientation="vertical"
					aria-label={m.calendar_pane_resize()}
					aria-valuenow={pane.now}
					aria-valuemin={pane.min}
					aria-valuemax={pane.max}
					tabindex="0"
					onpointerdown={startResize}
					onpointermove={resize}
					onpointerup={endResize}
					onpointercancel={endResize}
					onkeydown={resizeKey}
					ondblclick={resetPane}
				>
					<span class="grip" aria-hidden="true"><IconDotsSixVertical /></span>
				</div>
				<aside
					class="pane"
					aria-label={ctl.selected ? displayTitle(ctl.selected) : fullDate(date)}
					bind:this={ctl.pane}
				>
					{#if ctl.nav.eventId}
						<DetailPanel
							event={ctl.selected}
							courses={data.courses}
							onclose={() => ctl.close(true)}
							onback={() => ctl.close(true)}
						/>
					{:else}
						<div class="pane-agenda">
							<AgendaList
								{date}
								today={ctl.today}
								minute={ctl.now.minutes}
								events={ctl.dayEvents}
								loading={ctl.loading}
								courses={data.courses}
								colors={data.colors}
								heading="medium"
								upcoming={ctl.comingUp}
								onopen={ctl.open}
							/>
						</div>
					{/if}
				</aside>
			{/if}
		</div>
	</PullToRefresh>
{/if}

{#if ctl.anchored}
	<!-- An event of a hidden calendar has no card to anchor to: it opens in a dialog instead. -->
	<EventPopover
		eventId={ctl.nav.eventId}
		event={ctl.overlaid ? undefined : ctl.selected}
		courses={data.courses}
		onclose={ctl.close}
	/>
{/if}

<Fab
	icon={IconCalendarDots}
	label={m.calendars_edit()}
	shortcut="C"
	flagged={ctl.anyHidden}
	flaggedHint={ctl.anyHidden ? m.calendars_some_hidden() : undefined}
	spacer={false}
	onclick={ctl.calendars.showList}
/>

<style>
	/* The header spans the calendar, so it is the same in every view; under it the side column
	   (day and week, when there is room), the view, and the docked pane. */
	.bar {
		flex: none;
		padding: var(--page-padding-top) var(--gutter) var(--sp-5);
	}

	/*
	 * Beside a docked panel the views are as wide as the panel's least: from the handle's line (7px
	 * into the 14px gap) to the panel's right edge, which is the page's gutter short of the
	 * window's. They keep that width, and stay put, while the panel is dragged wider.
	 */
	.bar.docked {
		--views-w: calc(var(--pane-min) - 14px - var(--gutter) + 7px - 2px);
	}

	/* The panel's size, which the bar above it needs too: its least, what was dragged, a third of the window. */
	.panes {
		/*
		 * The panel's least width, with the handle's 14px gap beside it. The toolbar's view switcher
		 * (--views-w) is sized from it, so each pixel off this number moves the panel's edge and the
		 * switcher together.
		 */
		--pane-min: 369px;
		--pane-w: clamp(
			var(--pane-min),
			var(--pane-user, var(--pane-min)),
			max(var(--pane-min), 33.333vw)
		);
	}

	.frame {
		--side-w: 0px;
		position: relative;
		flex: 1;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		min-block-size: 0;
		transition: --side-w var(--dur-sheet) var(--ease-out-expo);
	}

	.frame.docked {
		grid-template-columns: minmax(0, 1fr) var(--pane-w);
	}

	/* The panel beside it has the page's margin. */
	.frame.docked .main {
		--timeline-end: 0px;
	}

	.frame.sided {
		--side-w: 264px;
	}

	/* Clips the side column while its width animates, so what is inside never reflows. */
	.side-clip {
		display: none;
		min-inline-size: 0;
		min-block-size: 0;
		overflow: clip;
		opacity: 0;
		visibility: hidden;
		transition:
			opacity var(--dur-sheet) var(--ease-out),
			visibility var(--dur-sheet);
	}

	.sided .side-clip {
		opacity: 1;
		visibility: visible;
	}

	.side {
		display: flex;
		flex-direction: column;
		gap: var(--sp-6);
		inline-size: 264px;
		block-size: 100%;
		min-block-size: 0;
		overflow-y: auto;
		padding: var(--sp-1) var(--sp-3) 0 var(--gutter);
		scrollbar-width: thin;
	}

	/* The density, at the foot of the column however short the window: nothing of the list shows under it. */
	.zoom {
		position: sticky;
		inset-block-end: 0;
		display: flex;
		gap: 2px;
		margin-block-start: auto;
		margin-inline-start: -8px;
		padding-block: var(--sp-2) var(--sp-3);
		background: var(--calendar-bg, var(--bg));
	}

	@container calendar (width >= 1100px) {
		.frame:not(.docked) {
			grid-template-columns: var(--side-w) minmax(0, 1fr);
		}

		.frame:not(.docked) .side-clip {
			display: block;
		}

		.frame.sided:not(.docked) .main {
			--timeline-label-w: 56px;
		}
	}

	/* Beside a docked pane, the side column only once the week keeps columns wide enough to read. */
	@container calendar (width >= 1460px) {
		.frame.docked {
			grid-template-columns: var(--side-w) minmax(0, 1fr) var(--pane-w);
		}

		.frame.docked .side-clip {
			display: block;
		}

		.frame.sided.docked .main {
			--timeline-label-w: 56px;
		}
	}

	/* With no side column the hour labels start at the page's gutter, under the title. */
	.main {
		--timeline-label-w: calc(var(--gutter) + 36px);
		position: relative;
		display: flex;
		flex-direction: column;
		min-inline-size: 0;
		min-block-size: 0;
	}

	.month {
		flex: 1;
		display: grid;
		min-block-size: 0;
		padding: 0 var(--gutter) var(--sp-4);
		overscroll-behavior: contain;
	}

	.month.split {
		grid-template-rows: minmax(min-content, 3fr) minmax(180px, 2fr);
		gap: var(--sp-5);
		overflow-y: auto;
		scrollbar-width: thin;
	}

	@container calendar (width >= 880px) {
		.month.split {
			grid-template-rows: none;
			grid-template-columns: minmax(0, 1fr) 300px;
			overflow-y: visible;
		}
	}

	/*
	 * Without container queries (Chrome before 105) the month stacked its grid over the day's agenda
	 * at any width, the grid's rows as tall as the day chips that load into them: the agenda below
	 * jumped down by 200 px (Chrome 91, 1280 px wide, layout shift 0.16). Side by side wherever the
	 * window leaves the calendar 880 px with the sidebar open (1280 px less 353).
	 */
	@supports not (container-type: inline-size) {
		@media (min-width: 1240px) {
			.month.split {
				grid-template-rows: none;
				grid-template-columns: minmax(0, 1fr) 300px;
				overflow-y: visible;
			}

			.month.split .month-grid {
				min-block-size: 0;
			}
		}
	}

	.month-column {
		display: grid;
		grid-template-rows: minmax(0, 1fr) auto;
		gap: var(--sp-3);
		min-inline-size: 0;
		min-block-size: 0;
	}

	/*
	 * Over the day's list the days keep the height at which they show a line of their events: 40 px of
	 * day and 22 of line inside (MonthGrid), 8 of padding and 4 of gap around, and 2 to spare so that
	 * no rounding takes the line away.
	 */
	.month-grid {
		min-block-size: calc(var(--weeks) * 76px + 36px);
		overscroll-behavior: none;
	}

	@container calendar (width >= 880px) {
		.month-grid {
			min-block-size: 0;
		}
	}

	.legends {
		min-inline-size: 0;
	}

	.month-agenda {
		min-block-size: 0;
		overflow-y: auto;
		scrollbar-width: thin;
	}

	@media (width < 1024px) {
		.month-agenda {
			padding-block-end: calc(var(--control-h-lg) + 20px);
		}
	}

	.resizer {
		position: absolute;
		inset-block: 0;
		inset-inline-end: calc(var(--pane-w) - 14px);
		z-index: 7;
		display: grid;
		place-items: center;
		inline-size: 14px;
		cursor: col-resize;
		touch-action: none;
		user-select: none;
		outline: none;
	}

	/* A hairline down the gap that shows where it is, and thickens under the pointer. */
	.resizer::before {
		content: '';
		position: absolute;
		inset-block: 8px;
		inset-inline: 6px;
		border-radius: var(--r-pill);
		background: var(--accent);
		opacity: 0;
		transition: opacity var(--dur-fast) var(--ease-out);
	}

	/*
	 * The icon, on a patch of the page's own colour so the handle's line doesn't run through it,
	 * shown while the pointer is over the handle (or it has focus or is dragged).
	 */
	.grip {
		--icon-scale: 1;
		position: relative;
		display: grid;
		place-items: center;
		/* Narrower than the 14px gap, so it stays clear of the calendar and of the panel's edge. */
		inline-size: 10px;
		padding-block: 10px;
		background: var(--calendar-bg, var(--bg));
		color: var(--text-muted);
		opacity: 0;
		transition:
			opacity var(--dur-fast) var(--ease-out),
			color var(--dur-fast) var(--ease-out);
	}

	.grip :global(svg) {
		inline-size: 16px;
		block-size: 16px;
	}

	@media (hover: hover) {
		.resizer:hover::before {
			opacity: 0.45;
		}

		.resizer:hover .grip {
			opacity: 1;
			color: var(--text);
		}
	}

	.resizing .resizer::before,
	.resizer:focus-visible::before {
		opacity: 0.9;
	}

	.resizer:focus-visible .grip,
	.resizing .grip {
		opacity: 1;
		color: var(--accent-text);
	}

	.resizing {
		cursor: col-resize;
		user-select: none;
	}

	.pane {
		display: flex;
		flex-direction: column;
		min-block-size: 0;
		margin: 0 var(--gutter) var(--sp-3) 14px;
		/* Rounder than the tiles inside it, which take their radius from here. */
		--tile-radius: var(--r-md);
		border-radius: var(--r-lg);
		background: var(--surface);
		box-shadow: var(--elev-1);
		overflow: hidden;
	}

	.pane-agenda {
		overflow-y: auto;
		padding: var(--sp-5);
		scrollbar-width: thin;
	}
</style>
