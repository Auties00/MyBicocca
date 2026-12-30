<script lang="ts">
	import { untrack } from 'svelte';
	import { on } from 'svelte/events';
	import IconCalendarDots from '~icons/ph/calendar-dots';
	import { monthOf, type IsoDate } from '#lib/format/days.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import Fab from '#lib/ui/Fab.svelte';
	import type { IconPlace, TextPlace } from '#lib/ui/labelRoom.ts';
	import Overlay from '#lib/ui/Overlay.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import PullToRefresh from '#lib/ui/PullToRefresh.svelte';
	import { reducedMotion } from '#lib/ui/media.ts';
	import SegmentedControl from '#lib/ui/SegmentedControl.svelte';
	import { barsUnpinned } from '#lib/ui/shellBars.ts';
	import type { CalendarController } from '../controller.svelte.ts';
	import { monthName, weekSpan, weekdayDay } from '../format.ts';
	import AgendaList from './AgendaList.svelte';
	import AgendaSheet from './AgendaSheet.svelte';
	import BusyLegend from './BusyLegend.svelte';
	import CalendarTimeline from './CalendarTimeline.svelte';
	import MiniMonth from './MiniMonth.svelte';
	import MonthGrid from './MonthGrid.svelte';
	import SyncStatus from './SyncStatus.svelte';
	import WeekStrip from './WeekStrip.svelte';

	interface Props {
		ctl: CalendarController;
	}

	let { ctl }: Props = $props();

	const view = $derived(ctl.view);
	const date = $derived(ctl.date);
	const data = $derived(ctl.data);
	const initialView = untrack(() => view);
	let switchedView = $state(false);
	$effect.pre(() => {
		if (view !== initialView) switchedView = true;
	});

	/** The gap between the agenda sheet and the legend. */
	const SHEET_GAP = 16;

	let drag = $state.raw<{ from: IsoDate; by: number }>();
	let agendaProgress = $state(0);
	/* The floating buttons fade and shrink as the month's agenda opens over them, as on Android. */
	const fabFade = $derived(view === 'month' ? agendaProgress : 0);
	/* The day's heading does not scroll away from under the button: the label gives way to it. */
	let heading = $state.raw<TextPlace>();
	let fabIcon = $state.raw<IconPlace>();
	let sheetRoom = $state(220);
	let sheetHeight = $state(0);
	/*
	 * Room below the month for a collapsed sheet that covers it, so the page scrolls past it: the page
	 * ends with the legend, and going on below it for the sheet's height and the gap it scrolls by just
	 * what is covered.
	 */
	const sheetOverlap = $derived(sheetRoom < sheetHeight ? sheetHeight + SHEET_GAP : 0);

	/*
	 * The day just picked comes out from under the folded sheet, which may still rise for its date: by
	 * what it covers of the day, and not at all where the day is in sight.
	 */
	let month = $state<HTMLElement>();
	let sheetTop = $state(0);
	let seenDate = untrack(() => date);
	let pickedAt = -Infinity;
	$effect(() => {
		const top = sheetTop;
		if (date !== seenDate) {
			seenDate = date;
			pickedAt = performance.now();
		}
		if (!month || performance.now() - pickedAt > 500 || untrack(() => agendaProgress) > 0) return;
		if (barsUnpinned()) return;
		const day = month.querySelector(`[data-date="${date}"]`);
		const covered = day ? day.getBoundingClientRect().bottom + 8 - top : 0;
		if (covered > 0)
			window.scrollBy({ top: covered, behavior: reducedMotion.current ? 'auto' : 'smooth' });
	});

	const segments = $derived([
		{ value: 'day' as const, caption: m.calendar_view_day(), label: weekdayDay(date) },
		{ value: 'week' as const, caption: m.calendar_view_week(), label: weekSpan(date) },
		{ value: 'month' as const, caption: m.calendar_view_month(), label: monthName(date) }
	]);

	/* Re-tapping the active segment opens the date picker, as on Android. */
	let tappedActive = false;
	function segmentDown(event: PointerEvent) {
		const input = (event.target as Element).closest('label')?.querySelector('input');
		tappedActive = input?.value === view;
	}
	function segmentClick() {
		if (tappedActive) ctl.picking = true;
		tappedActive = false;
	}
	function segmentKey(event: KeyboardEvent) {
		if (event.key === 'Enter' && (event.target as HTMLInputElement).value === view) {
			ctl.picking = true;
		}
	}

	/* The agenda sheet takes the room the month grid leaves, measured from the legend down. */
	function measureRoom(legend: HTMLElement) {
		const update = () => {
			// Measured as if scrolled to the top, where the sheet first opens.
			sheetRoom =
				window.innerHeight - legend.getBoundingClientRect().bottom - window.scrollY - SHEET_GAP;
		};
		// On the next frame: the room below the month is a part of the size followed here, and must not
		// change while sizes are being told, which browsers report as an error of the page.
		let frame = 0;
		const observer = new ResizeObserver(() => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(update);
		});
		observer.observe(legend);
		// The legend moves without resizing when the month above it grows (fonts, the month's events).
		if (legend.parentElement) observer.observe(legend.parentElement);
		observer.observe(document.documentElement);
		update();
		const off = on(window, 'resize', update);
		return () => {
			off();
			cancelAnimationFrame(frame);
			observer.disconnect();
		};
	}

	function pick(day: string) {
		ctl.picking = false;
		ctl.goTo(day);
	}
</script>

<PageHeader title={m.calendar_title()}>
	{#snippet subtitle()}<span aria-live="polite">{ctl.title}</span>{/snippet}
</PageHeader>
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class={['segments', { week: view === 'week' }]}
	data-sticky-join={view === 'week' ? 'below' : undefined}
	onpointerdown={segmentDown}
	onclick={segmentClick}
	onkeydown={segmentKey}
>
	<div class="views">
		<SegmentedControl
			options={segments}
			value={view}
			label={m.calendar_view_label()}
			size="lg"
			full
			onchange={(value) => ctl.setView(value)}
		/>
	</div>
</div>
<SyncStatus {data} />
{#if !data.failed}
	<PullToRefresh
		onrefresh={data.refresh}
		refreshing={data.refreshing && data.hydrated}
		label={m.calendar_refreshing()}
	>
		{#key view}
			<div class={['mode', { 'view-enter': switchedView }]}>
				{#if view === 'day'}
					<div class="day-strip">
						<WeekStrip
							{date}
							today={ctl.today}
							byDay={data.byDay}
							{drag}
							onpick={(day) => ctl.goTo(day)}
						/>
					</div>
					<CalendarTimeline {ctl} ondrag={(by) => (drag = { from: date, by })} />
				{:else if view === 'week'}
					<CalendarTimeline {ctl} />
				{:else}
					<div class="month" style:padding-block-end="{sheetOverlap}px" bind:this={month}>
						<MonthGrid
							month={monthOf(date)}
							byDay={data.byDay}
							selected={date}
							today={ctl.today}
							variant="compact"
							loading={ctl.loading}
							colors={data.colors}
							onselect={(day) => ctl.goTo(day)}
							onstep={ctl.step}
						/>
						<div {@attach measureRoom}><BusyLegend /></div>
					</div>
					<AgendaSheet
						room={sheetRoom}
						bind:collapsed={sheetHeight}
						bind:foldedTop={sheetTop}
						bind:progress={agendaProgress}
						bind:heading
						button={fabIcon}
					>
						{#snippet children(expanded)}
							<AgendaList
								{date}
								today={ctl.today}
								minute={ctl.now.minutes}
								events={ctl.dayEvents}
								loading={ctl.loading}
								expandable={expanded}
								courses={data.courses}
								colors={data.colors}
								onopen={ctl.open}
							/>
						{/snippet}
					</AgendaSheet>
				{/if}
			</div>
		{/key}
	</PullToRefresh>
{/if}

<Fab
	icon={IconCalendarDots}
	label={m.calendars_edit()}
	shortcut="C"
	flagged={ctl.anyHidden}
	flaggedHint={ctl.anyHidden ? m.calendars_some_hidden() : undefined}
	fade={fabFade}
	spacer={false}
	clearOf={view === 'month' ? heading : undefined}
	bind:iconAt={fabIcon}
	onclick={ctl.calendars.showList}
/>

<Overlay
	bind:open={ctl.picking}
	title={m.calendar_pick_day()}
	size="sm"
	instantEntrance={view === 'week'}
>
	{#if ctl.picking}
		<MiniMonth
			selected={date}
			today={ctl.today}
			range={ctl.period}
			byDay={data.byDay}
			autofocus
			onpick={pick}
		/>
	{/if}
	{#snippet footer()}
		<Button variant="tonal" onclick={() => pick(ctl.today)}>{m.calendar_today()}</Button>
	{/snippet}
</Overlay>

<style>
	.segments {
		position: relative;
		z-index: 1;
		flex: none;
		display: flex;
		align-items: center;
		padding: var(--page-padding-top) var(--gutter) var(--sp-3);
		background: var(--calendar-bg, var(--bg));
	}

	.views {
		flex: 1;
		min-inline-size: 0;
	}

	.week {
		--sticky-join-bg: var(--calendar-bg, var(--bg));
		padding-block-end: 0;
	}

	.mode {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-block-size: 0;
	}

	.day-strip {
		flex: none;
		padding: 0 var(--gutter) var(--sp-2) calc(38px + var(--sp-1));
	}

	.month {
		display: grid;
		gap: var(--sp-5);
		padding: var(--sp-1) var(--gutter) 0;
	}

	/* The agenda follows the month there (AgendaSheet): nothing covers its end. */
	:global(html[data-bars-unpinned]) .month {
		padding-block-end: var(--sp-5) !important;
	}
</style>
